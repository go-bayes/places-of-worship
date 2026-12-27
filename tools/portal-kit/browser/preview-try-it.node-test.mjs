// the preview (round 3, p2 and p5) inside the kit: the preview sign-in route
// on the loopback backend refuses a wrong passphrase, an unknown account and
// a foreign origin, and its tokens reach the seeded accounts; then the try-it
// steps run at 375 px on a simulated branch preview host, in the pass's
// engine; then the no-fallback check that try-it also runs on the hosted
// preview (round 5, p2), with its control. needs the kit's --preview run;
// skipped otherwise
import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { KEYS_PATH } from "../lib/backend.mjs";
import { LAPTOP, guardedContext, launch, openMainMap } from "../lib/browser.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { runNoFallback, runTryIt } from "../preview/try-it.mjs";

const passphrase = process.env.POW_KIT_PREVIEW_PASSPHRASE;
const origin = process.env.POW_KIT_PREVIEW_ORIGIN;
const skip = !passphrase || !process.env.POW_KIT_CLOUD ? "needs node tools/portal-kit/run.mjs --preview" : false;
const cloud = process.env.POW_KIT_CLOUD || "";
const site = `http://127.0.0.1:${process.env.POW_KIT_SITE_PORT || 3261}`;
const engine = process.env.POW_KIT_BROWSER || "chromium";
const ROOT = process.env.POW_KIT_ROOT || process.cwd();

async function token(subject, phrase, from = origin) {
  const res = await fetch(`${site}/preview/token`, { method: "POST", headers: { "content-type": "application/json", ...(from ? { origin: from } : {}) }, body: JSON.stringify({ subject, passphrase: phrase }) });
  return { status: res.status, allow: res.headers.get("access-control-allow-origin"), body: await res.json().catch(() => ({})) };
}

test("p2: the preview route refuses a wrong passphrase, an unknown account and a foreign origin's read", { skip }, async () => {
  assert.equal((await token("kit-ra", "wrong-passphrase")).status, 401);
  assert.equal((await token("kit-service", passphrase)).status, 404, "the service account has no preview sign-in");
  assert.equal((await token("kit-unlinked", passphrase)).status, 404);
  const foreign = await token("kit-ra", passphrase, "https://example.org");
  assert.equal(foreign.allow, null, "a foreign origin may not read the answer");
  const preflight = await fetch(`${site}/preview/token`, { method: "OPTIONS", headers: { origin: "https://example.org", "access-control-request-method": "POST" } });
  assert.equal(preflight.status, 403);
});

test("p2: a preview token reaches the seeded account with its role, and expires within two hours", { skip }, async () => {
  for (const [subject, role] of [["kit-ra", "ra"], ["kit-reviewer", "reviewer"], ["kit-lead", "pi"]]) {
    const got = await token(subject, passphrase);
    assert.equal(got.status, 200);
    assert.equal(got.allow, origin);
    const claims = JSON.parse(Buffer.from(got.body.token.split(".")[1], "base64url").toString());
    assert.equal(claims.iss, "https://bold-fly-61.convex.site/preview-issuer");
    assert.ok(claims.exp - claims.iat <= 2 * 3600);
    const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${got.body.token}` }, body: JSON.stringify({ path: "placeChanges:session", args: {}, format: "json" }) });
    const body = await res.json();
    assert.equal(body.status, "success", String(body.errorMessage));
    assert.ok(body.value.roles.includes(role), `${subject}: ${body.value.roles}`);
  }
});

test(`p5: the try-it steps at 375 px on a simulated branch preview (${engine})`, { skip, timeout: 300000 }, async () => {
  const result = await runTryIt({
    site: origin.replace(/^http:/, "https:"),
    passphrase,
    engine,
    out: join(ROOT, "tools/portal-kit/out", `try-it-${engine}`),
    // the committed pages, unchanged: the portals keep the live address
    local: { kitSite: process.env.POW_KIT_SITE, cloud, site, root: ROOT },
    log: (line) => console.log(line),
  });
  assert.deepEqual(result.liveAttempts, [], "no request reaches the live backend");
  const failedStep = result.steps.find((s) => !s.ok);
  assert.equal(failedStep, undefined, failedStep ? `${failedStep.name}: ${failedStep.error}` : "");
  assert.equal(result.steps.length, 9);
});

// the no-fallback check try-it runs on the hosted preview, here on the
// simulated preview host: the committed pages, unchanged, so the portals keep
// their live address and any attempt on it is seen (and blocked)
test(`p6: the hosted no-fallback check at laptop and 375 px on a simulated branch preview (${engine})`, { skip, timeout: 300000 }, async () => {
  const result = await runNoFallback({ site: origin.replace(/^http:/, "https:"), passphrase, engine, local: { kitSite: process.env.POW_KIT_SITE, cloud, site, root: ROOT }, log: (line) => console.log(line) });
  assert.deepEqual(result.sizes.map((s) => s.size), ["laptop", "375 px"]);
  for (const s of result.sizes) {
    assert.equal(s.error, null, `${s.size}: ${s.error}`);
    assert.deepEqual(s.attempts, [], `${s.size}: no request or socket reaches the live backend`);
    assert.equal(s.portalKey, false, `${s.size}: the portals' key is never written`);
    assert.equal(s.previewKey, true, `${s.size}: the preview session is kept under its own key`);
  }
  assert.equal(result.ok, true);
});

// the portals use the live address on the production site only, so the
// control reads the simulated host as production for the config alone
test(`p6 control (${engine}, laptop): with the preview session under the portals' key, the check sees the attempts and fails`, { skip, timeout: 180000 }, async () => {
  const result = await runNoFallback({ site: origin.replace(/^http:/, "https:"), passphrase, engine, local: { kitSite: process.env.POW_KIT_SITE, cloud, site, root: ROOT }, sizes: ["laptop"], control: true, log: (line) => console.log(line) });
  assert.equal(result.sizes[0].error, null, "the control must observe the attempt without a navigation error");
  assert.ok(result.sizes[0].attempts.length > 0, "the committed portal page tries the live backend with that token");
  assert.ok(result.sizes[0].attempts.every((u) => /pastel-goshawk-398/.test(u)));
  assert.equal(result.ok, false);
});

// the try-it steps when the cathedral already holds three open changes (round
// 5, a4: a card shows three and a count, the rest one action away): try-it's
// own change is found wherever the card lists it. the three are proposed by
// the kit's own research assistant and withdrawn afterwards
async function kitApi(who, kind, path, args) {
  const res = await fetch(`${assertLocalBackend(cloud)}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}

test(`p5 (a4): the try-it steps find their change on a card already holding three open changes (${engine})`, { skip, timeout: 300000 }, async () => {
  // the cathedral's place key, read from the map signed out
  const browser = await launch(engine);
  let placeKey = null;
  try {
    const { context } = await guardedContext(browser, LAPTOP);
    const page = await context.newPage();
    await openMainMap(page);
    await page.waitForFunction(() => map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === "Wellington Cathedral of Saint Paul"), null, { timeout: 60000 });
    placeKey = await page.evaluate(() => `osm:${map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((f) => f.properties.name === "Wellington Cathedral of Saint Paul").properties.id}`);
    await context.close();
  } finally {
    await browser.close();
  }
  const userKey = (await kitApi("kit-ra", "query", "placeChanges:session", {})).user_key;
  const { version } = await kitApi("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
  const made = [];
  try {
    for (let i = 0; i < 3; i += 1) {
      const r = await kitApi("kit-ra", "mutation", "placeChanges:propose", { expectedUserKey: userKey, clientSubmissionId: `p5a4-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: "Wellington Cathedral of Saint Paul", baseVersion: version, basis: "https://example.org/preview-trial", proposal: [{ facet: "denomination", value: ["Methodist", "Presbyterian", "Baptist"][i], reason: `An earlier preview trial left this open (${i + 1}, ${randomUUID().slice(0, 8)})` }] });
      made.push(r.serial);
    }
    const open = (await kitApi("kit-reviewer", "query", "placeChanges:forPlace", { placeKey })).changes.filter((c) => c.state === "open").length;
    assert.ok(open >= 3, `the cathedral holds ${open} open changes`);
    const result = await runTryIt({
      site: origin.replace(/^http:/, "https:"),
      passphrase,
      engine,
      out: join(ROOT, "tools/portal-kit/out", `try-it-a4-${engine}`),
      local: { kitSite: process.env.POW_KIT_SITE, cloud, site, root: ROOT },
      log: (line) => console.log(line),
    });
    assert.deepEqual(result.liveAttempts, [], "no request reaches the live backend");
    const failedStep = result.steps.find((s) => !s.ok);
    assert.equal(failedStep, undefined, failedStep ? `${failedStep.name}: ${failedStep.error}` : "");
    assert.equal(result.steps.length, 9);
    console.log(`try-it: its change was behind the card's count ${result.revealed} time(s)`);
  } finally {
    for (const serial of made) await kitApi("kit-ra", "mutation", "placeChanges:withdraw", { expectedUserKey: userKey, serial }).catch(() => {});
  }
});
