#!/usr/bin/env node
// the kit's timing table. with the kit up (node run.mjs up), takes N cold
// runs per profile (default 20) and reports median and 90th centile:
//   card       click on a place to its card painted (main map)
//   prompt     "Correct this record" to the portal's sign-in prompt, signed out
//   ready      "Correct this record" to "Revise this place" offered, seeded ra signed in
//   form       "Correct this record" to the evidence form, seeded ra, with the two
//              clicks between (Revise this place, Confirm building location) made at once
//   next       in the map's review queue, the reviewer's accept key to the next
//              item painted (clean changes proposed for the run beforehand)
//   first load requests and bytes of the signed-out main map, by party, the
//              service worker's script included at its compressed size
//   batch review (round 1 of the batch-review climb, p5), reviewer signed in,
//   in the panel's first batch on the kit backend, throttled from the moment
//   the first card shows:
//     card next          the next-card key (j) to the next card painted
//     acknowledged       a decision key (y, evidence typed) to "Saving…" painted
//     confirmed          the same key to "Saved" painted (the backend's answer)
//     decision to next   the same key to the next card painted
//     batch open         a click on the batch to its first card painted
//     queued save        round 2 (p7): with every decision's save held 800 ms,
//                        a second decision made while the first is unsaved;
//                        the second key to both saved, with no further input,
//                        and each card's history then read from the backend
//                        (one disposition each)
//   printed beside the round-0 baseline and the targets (next card and
//   acknowledgement within 100 ms, confirmation within 1 s). each run decides
//   three cards, so the batch needs three cards per run and profile; a run without
//   the figures names why
// profiles: unthrottled, and throttled (9 Mbps down, 1.5 Mbps up, 60 ms
// round trip, cpu 4x slower) through the page's devtools session; the
// throttle does not reach the map's workers or the service worker. the
// queue's figure is throttled from the moment its first item shows: the
// figure timed is the key to the next item, and the queue's first read under
// the throttle outlasted the wait in earlier runs, which lost the figure
// without timing it. a run whose other figures fail still takes the
// queue's, and a run without it names why. the backend's scale timings
// (out/scale-timings.txt, written by the integration step) follow the table.
// options: POW_KIT_RUNS, POW_KIT_PROFILES (unthrottled,throttled), POW_KIT_OUT,
// POW_KIT_FIGURES (map,batch-review; default both: map takes every figure
// above the batch review's), POW_KIT_BR_BATCH (the batch id to time; default
// the panel's first batch)
// the basemap stand-in first, for every browser this table starts: no run
// reaches maptiler, whichever command started it
import "./lib/maptiler-stub.mjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { KEYS_PATH, KIT_DIR } from "./lib/backend.mjs";
import { HAS_BACKEND, LAPTOP, SITE, findPlace, guardedContext, launch, openMainMap, signInStored } from "./lib/browser.mjs";
import { loadOrCreateKeys, mintToken } from "./lib/issuer.mjs";
import { assertLocalBackend } from "./lib/local-switch.mjs";
import { queuedSaves } from "./lib/preview.mjs";

const RUNS = Number(process.env.POW_KIT_RUNS || 20);
const PROFILES = (process.env.POW_KIT_PROFILES || "unthrottled,throttled").split(",");
const FIGURES = new Set((process.env.POW_KIT_FIGURES || "map,batch-review").split(",").map((s) => s.trim()));
const BR_BATCH = process.env.POW_KIT_BR_BATCH || "";
const OUT = process.env.POW_KIT_OUT || join(KIT_DIR, "out");
const QUIET_MS = 2000;
const THROTTLE = { network: { offline: false, latency: 60, downloadThroughput: (9e6 / 8), uploadThroughput: (1.5e6 / 8) }, cpu: 4 };
const firstParty = new URL(SITE).host;
const swBytes = gzipSync(Buffer.from(await (await fetch(`${SITE}/apps/global/map-sw.js`)).arrayBuffer())).length;

async function throttle(context, page, profile) {
  if (profile !== "throttled") return;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", THROTTLE.network);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE.cpu });
}

async function clickToCard(page) {
  const target = await findPlace(page);
  if (!target) return null;
  await page.evaluate(() => {
    window.__kit = {};
    document.addEventListener("click", (e) => { if (!window.__kit.click) window.__kit.click = e.timeStamp; }, { capture: true });
    new MutationObserver((_, obs) => {
      if (document.querySelector(".place-card-popup") && !window.__kit.inserted) {
        window.__kit.inserted = performance.now();
        requestAnimationFrame(() => requestAnimationFrame(() => { window.__kit.painted = performance.now(); }));
        obs.disconnect();
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.mouse.click(target.x, target.y);
  await page.locator(".place-card-popup").first().waitFor({ state: "visible", timeout: 15000 });
  await page.waitForFunction(() => window.__kit.painted, null, { polling: 16, timeout: 5000 });
  const r = await page.evaluate(() => window.__kit);
  return r.painted - r.click;
}

// clicks "Correct this record" and returns the click's epoch time
async function correctThisRecord(page) {
  return page.evaluate(() => new Promise((res) => {
    document.addEventListener("click", (e) => res(performance.timeOrigin + e.timeStamp), { capture: true, once: true });
    document.querySelector(".place-card-popup a.popup-revise").click();
  }));
}
const epochNow = (page) => page.evaluate(() => performance.timeOrigin + performance.now());

async function signedOutRun(browser, profile) {
  const { context, record } = await guardedContext(browser, LAPTOP);
  const page = await context.newPage();
  const log = [];
  context.on("requestfinished", async (r) => {
    if (!/^https?:/.test(r.url())) return;
    let s = null;
    try { s = await r.sizes(); } catch {}
    const resp = await r.response().catch(() => null);
    log.push({ url: r.url().split("?")[0], host: new URL(r.url()).host, body: s ? Math.max(0, s.responseBodySize) : 0, headers: s ? Math.max(0, s.responseHeadersSize) : 0, cached: resp ? resp.fromServiceWorker() : false });
  });
  await throttle(context, page, profile);
  const t0 = Date.now();
  await openMainMap(page);
  const idle = Date.now() - t0;
  for (let last = record.requests.length; ; ) {
    await page.waitForTimeout(QUIET_MS);
    if (record.requests.length === last || Date.now() - t0 > 30000) break;
    last = record.requests.length;
  }
  const seen = new Set();
  const counted = log.filter((x) => {
    const repeat = seen.has(x.url) && x.body === 0;
    seen.add(x.url);
    return !repeat;
  });
  const sw = counted.some((x) => x.url.endsWith("/map-sw.js") && x.body === 0) ? swBytes : 0;
  const bytes = (xs) => xs.reduce((a, x) => a + x.body + x.headers, 0);
  const fp = counted.filter((x) => x.host === firstParty);
  const firstLoad = { msToFirstIdle: idle, requests: counted.length, uniqueUrls: seen.size, bytes: bytes(counted) + sw, firstPartyRequests: fp.length, firstPartyBytes: bytes(fp) + sw, thirdPartyBytes: bytes(counted) - bytes(fp), serviceWorkerScriptBytes: sw, hosts: [...new Set(counted.map((x) => x.host))] };
  const card = await clickToCard(page);
  const clickAt = await correctThisRecord(page);
  await page.waitForURL(/verification\.html/, { timeout: 20000 });
  await page.locator("text=/Sign in to revise/ >> visible=true").first().waitFor({ timeout: 30000 });
  const prompt = (await epochNow(page)) - clickAt;
  await context.close();
  return { firstLoad, card, prompt, liveAttempts: record.liveAttempts, foreign: record.foreignBackendCalls, errors: record.errors };
}

async function signedInRun(browser, profile, token) {
  const { context, record } = await guardedContext(browser, LAPTOP);
  await signInStored(context, token);
  const page = await context.newPage();
  await throttle(context, page, profile);
  await openMainMap(page);
  await clickToCard(page);
  const clickAt = await correctThisRecord(page);
  await page.waitForURL(/verification\.html/, { timeout: 20000 });
  await page.locator("#reviseWithEvidenceButton").waitFor({ state: "visible", timeout: 30000 });
  const ready = (await epochNow(page)) - clickAt;
  await page.locator("#reviseWithEvidenceButton").click();
  await page.locator("#pinLocationMode").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#pinConfirmButton").click();
  await page.locator("#pinNameInput").waitFor({ state: "visible", timeout: 15000 });
  const form = (await epochNow(page)) - clickAt;
  await context.close();
  return { ready, form, liveAttempts: record.liveAttempts, foreign: record.foreignBackendCalls, errors: record.errors };
}

// the queue's next item: clean changes on new places, proposed for the run
async function api(who, kind, path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
async function seedQueue(n) {
  const { user_key } = await api("kit-ra", "query", "placeChanges:session", {});
  for (let i = 0; i < n; i += 1) {
    const location = { lat: Number((-45.5 + Math.random()).toFixed(6)), lon: Number((168.5 + Math.random()).toFixed(6)) };
    await api("kit-ra", "mutation", "placeChanges:propose", { expectedUserKey: user_key, clientSubmissionId: `timing-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}`, placeKey: "new", placeLabel: "", location, baseVersion: "v0", basis: "https://example.org/timing", proposal: [{ facet: "tradition", value: "christian", reason: "Cross on the roof" }], nearbyKnown: [] });
  }
}
async function queueNextRun(browser, profile, token) {
  const { context, record } = await guardedContext(browser, LAPTOP);
  await signInStored(context, token);
  const page = await context.newPage();
  await openMainMap(page);
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  // the queue opens unthrottled; the throttle starts once its first item
  // shows, before the key that is timed
  const wait = 60000;
  await page.click("#contribute-toggle");
  await page.locator("#pow-queue-open").click({ timeout: wait });
  await page.locator('.pow-queue [data-lane="1"]').click({ timeout: wait });
  const first = page.locator('.pow-queue-item .pow-change:has([data-act="accept"])');
  await first.waitFor({ timeout: wait });
  const old = await first.getAttribute("data-serial");
  await throttle(context, page, profile);
  await page.evaluate((was) => {
    window.__q = {};
    document.addEventListener("keydown", (e) => { if (!window.__q.key) window.__q.key = e.timeStamp; }, { capture: true });
    const item = document.querySelector(".pow-queue-item");
    new MutationObserver((_, obs) => {
      const c = item.querySelector(".pow-change");
      if (c && c.dataset.serial !== was && !window.__q.inserted) {
        window.__q.inserted = performance.now();
        obs.disconnect();
        requestAnimationFrame(() => requestAnimationFrame(() => { window.__q.painted = performance.now(); }));
      }
    }).observe(item, { childList: true, subtree: true });
  }, old);
  await first.focus();
  await page.keyboard.press("a");
  await page.waitForFunction(() => window.__q.painted, null, { polling: 16, timeout: 10000 });
  const q = await page.evaluate(() => window.__q);
  await context.close();
  return { next: q.painted - q.key, liveAttempts: record.liveAttempts, foreign: record.foreignBackendCalls, errors: record.errors };
}

// the batch-review panel's figures. the selectors are the panel's own
// (apps/global/panel/batch-review.js); a change there is made here too
export const BR = Object.freeze({
  open: "#pow-batch-review-open",
  batch: ".br-pane .br-batch",
  card: ".br-pane article.br-card",
  status: "#br-status",
  evidence: "#br-evidence",
});
const SETTLE_WAIT_MS = 400;
async function batchReviewRun(browser, profile, token) {
  const { context, record } = await guardedContext(browser, LAPTOP);
  await signInStored(context, token);
  const page = await context.newPage();
  await openMainMap(page);
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  const wait = 60000;
  await page.click("#contribute-toggle");
  await page.locator(BR.open).click({ timeout: wait });
  const row = BR_BATCH ? page.locator(`${BR.batch}[data-batch-id="${BR_BATCH}"]`) : page.locator(BR.batch).first();
  await row.waitFor({ timeout: wait });
  const batchId = await row.getAttribute("data-batch-id");
  // the batch's opening is throttled with the rest: a click on its row to the
  // first card painted, every slim card loaded on the way
  await throttle(context, page, profile);
  await page.evaluate((sel) => {
    window.__open = {};
    document.addEventListener("click", (e) => { if (!window.__open.click) window.__open.click = e.timeStamp; }, { capture: true, once: true });
    new MutationObserver((_, obs) => {
      if (document.querySelector(sel.card) && !window.__open.inserted) {
        window.__open.inserted = performance.now();
        obs.disconnect();
        requestAnimationFrame(() => requestAnimationFrame(() => { window.__open.painted = performance.now(); }));
      }
    }).observe(document.querySelector(".br-pane"), { childList: true, subtree: true });
  }, BR);
  await row.click();
  await page.locator(BR.card).first().waitFor({ timeout: wait });
  await page.waitForFunction(() => window.__open.painted, null, { polling: 16, timeout: wait });
  const opened = await page.evaluate(() => window.__open.painted - window.__open.click);
  // one key, timed to the frame after each change it makes
  const timeKey = async (key, prepare) => {
    if (prepare) await prepare();
    // the panel takes no answer before the card's guide shows, and its settle
    // guard restarts when the guide paints: a batch opened on its first page
    // may still be fetching the next card's guide, so the key waits for it
    await page.locator(`${BR.card}[data-full="true"]`).first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const was = await page.locator(BR.card).first().getAttribute("data-ref");
    await page.evaluate(({ was, sel }) => {
      window.__br = {};
      const frame = (name) => { if (!window.__br[name]) { window.__br[`${name}At`] = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => { window.__br[name] = performance.now(); })); } };
      document.addEventListener("keydown", (e) => { if (!window.__br.key) window.__br.key = e.timeStamp; }, { capture: true, once: true });
      new MutationObserver((_, obs) => {
        const card = document.querySelector(sel.card);
        const status = document.querySelector(sel.status)?.textContent || "";
        if (/Saving/.test(status)) frame("saving");
        if (/^\s*Saved/.test(status)) frame("saved");
        if (card && card.getAttribute("data-ref") !== was) frame("next");
        if (window.__br.next && window.__br.saved) obs.disconnect();
      }).observe(document.querySelector(".br-pane"), { childList: true, subtree: true, characterData: true, attributes: true });
    }, { was, sel: BR });
    await page.keyboard.press(key);
    return was;
  };
  const read = async (names) => {
    await page.waitForFunction((ns) => ns.every((n) => window.__br[n]), names, { polling: 16, timeout: 15000 });
    const r = await page.evaluate(() => window.__br);
    return Object.fromEntries(names.map((n) => [n, r[n] - r.key]));
  };
  const out = { brOpen: opened };
  await timeKey("j");
  out.brNext = (await read(["next"])).next;
  await timeKey("y", async () => {
    // evidence typed, then back to the card, so the yes is saved whatever the card needs
    await page.fill(BR.evidence, "https://example.org/kit-timing evidence line");
    await page.keyboard.press("Escape");
  });
  const decided = await read(["saving", "next"]);
  out.brAck = decided.saving;
  out.brToNext = decided.next;
  out.brConfirmed = (await read(["saved"])).saved;
  // p7: every save held 800 ms; a yes, then a second yes on the next card
  // while the first is unsaved. timed from the second key to both saved,
  // with no key, click or reload after it
  Object.assign(out, await queuedSaves(page));
  await context.close();
  // each queued card's history from the backend: one disposition each
  if (out.brQueuedRefs) {
    const counts = [];
    for (const ref of out.brQueuedRefs) {
      const entries = await api("kit-reviewer", "query", "batchReview:cardHistory", { batch_id: batchId, candidate_ref: ref });
      counts.push(entries.filter((e) => e.kind === "disposition").length);
    }
    out.brQueuedDispositions = counts;
    out.brQueuedOnce = counts.every((n) => n === 1);
    delete out.brQueuedRefs;
  }
  return { ...out, liveAttempts: record.liveAttempts, foreign: record.foreignBackendCalls, errors: record.errors };
}

// the round-0 baseline, 90th centile in ms: the reference screen on loopback,
// headless chromium, synthetic batches of 12 and 840 cards, with the kit's
// throttle for the last column. its "Saving…" shown is the acknowledgement,
// and its last-saved box (the server's answer) the confirmation
export const BASELINE = Object.freeze({
  columns: ["12 cards", "840 cards", "840 cards, throttled"],
  brNext: [8.2, 29.1, 64.4],
  brAck: [2.3, 0.7, 0.8],
  brConfirmed: [20.7, 12.8, 85.6],
  brToNext: [38.6, 282.3, 5224.8],
});
export const TARGETS = Object.freeze({ brNext: 100, brAck: 100, brConfirmed: 1000 });

const centile = (xs, p) => {
  const s = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : null;
};
const token = HAS_BACKEND ? mintToken(loadOrCreateKeys(KEYS_PATH), "kit-ra") : null;
const reviewerToken = HAS_BACKEND ? mintToken(loadOrCreateKeys(KEYS_PATH), "kit-reviewer") : null;
if (HAS_BACKEND && FIGURES.has("map")) await seedQueue(RUNS * PROFILES.length + 5);
const results = {};
let version = "";
for (const profile of PROFILES) {
  results[profile] = [];
  for (let run = 1; run <= RUNS; run += 1) {
    const browser = await launch();
    version = browser.version();
    /** @type {Record<string, any>} */
    let out = {};
    try {
      try {
        if (FIGURES.has("map")) {
          out = await signedOutRun(browser, profile);
          if (token) Object.assign(out, await signedInRun(browser, profile, token));
        }
      } catch (error) {
        out.failed = String(error).replace(/\x1b\[[0-9;]*m/g, "").slice(0, 300);
      }
      // a failed queue run loses its own figure only, not the run's others;
      // it is tried twice, and a run still without the figure says why
      if (reviewerToken && FIGURES.has("map")) {
        for (let attempt = 1; attempt <= 2 && out.next === undefined; attempt += 1) {
          try {
            const q = await queueNextRun(browser, profile, reviewerToken);
            out.next = q.next;
            out.nextAttempts = attempt;
            out.liveAttempts = [...(out.liveAttempts || []), ...q.liveAttempts];
            out.foreign = [...(out.foreign || []), ...q.foreign];
            delete out.nextFailed;
          } catch (error) {
            out.nextFailed = String(error).replace(/\x1b\[[0-9;]*m/g, "").slice(0, 300);
          }
        }
      }
      if (reviewerToken && FIGURES.has("batch-review")) {
        try {
          Object.assign(out, await batchReviewRun(browser, profile, reviewerToken));
          delete out.brFailed;
        } catch (error) {
          out.brFailed = String(error).replace(/\x1b\[[0-9;]*m/g, "").slice(0, 300);
        }
      }
      results[profile].push(out);
    } finally {
      await browser.close();
    }
    process.stderr.write(`${profile} ${run}/${RUNS}\n`);
  }
}
const figures = [
  ["card", "click on a place to its card painted (ms)", (r) => r.card],
  ["prompt", "\"Correct this record\" to the sign-in prompt, signed out (ms)", (r) => r.prompt],
  ["ready", "\"Correct this record\" to \"Revise this place\" offered, signed in (ms)", (r) => r.ready],
  ["form", "\"Correct this record\" to the evidence form, signed in, two clicks scripted (ms)", (r) => r.form],
  ["next", "review queue: the accept key to the next item painted, reviewer (ms)", (r) => r.next],
  ["brOpen", "batch review: a click on the batch to its first card painted (ms)", (r) => r.brOpen],
  ["brNext", "batch review: the next-card key to the next card painted (ms)", (r) => r.brNext],
  ["brAck", "batch review: a decision key to \"Saving…\" painted (ms)", (r) => r.brAck],
  ["brConfirmed", "batch review: a decision key to \"Saved\" painted (ms)", (r) => r.brConfirmed],
  ["brToNext", "batch review: a decision key to the next card painted (ms)", (r) => r.brToNext],
  ["brQueued", "batch review: saves held 800 ms, a second decision queued; its key to both saved, no further input (ms)", (r) => r.brQueued],
  ["firstLoadRequests", "signed-out first load: requests", (r) => r.firstLoad?.requests],
  ["firstLoadUniqueUrls", "signed-out first load: distinct urls", (r) => r.firstLoad?.uniqueUrls],
  ["firstLoadBytes", "signed-out first load: bytes on the wire", (r) => r.firstLoad?.bytes],
  ["firstPartyBytes", "signed-out first load: first-party bytes (gzip)", (r) => r.firstLoad?.firstPartyBytes],
  ["msToFirstIdle", "navigation to the map's first idle (ms)", (r) => r.firstLoad?.msToFirstIdle],
];
const table = {};
for (const [profile, rows] of Object.entries(results)) {
  table[profile] = {};
  for (const [key, , pick] of figures) {
    const xs = rows.map(pick).filter((x) => typeof x === "number").map((x) => Math.round(x * 10) / 10);
    table[profile][key] = { n: xs.length, median: centile(xs, 50), p90: centile(xs, 90), min: xs.length ? Math.min(...xs) : null, max: xs.length ? Math.max(...xs) : null };
  }
}
const meta = { batch_review_figures: "reviewer signed in, the panel's first batch, throttled from the first card; one card decided per run", queue_figure: "throttle applied once the queue's first item shows; the key to the next item is timed", measured_at: new Date().toISOString(), site: SITE, root: process.env.POW_KIT_ROOT || null, browser: `chromium ${version}`, viewport: "1280x800 dpr 1, signed out except ready and form", runs_per_profile: RUNS, profiles: { unthrottled: "none", throttled: THROTTLE }, quiet_window_ms: QUIET_MS, service_worker_script_gzip_bytes: swBytes, centile: "nearest rank" };
const issues = Object.values(results).flat().flatMap((r) => [...(r.liveAttempts || []), ...(r.foreign || [])]);
const failures = Object.values(results).flat().filter((r) => r.failed).map((r) => r.failed);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "timings.json"), JSON.stringify({ meta, table, liveOrForeignBackendAttempts: issues, failures, raw: results }, null, 1));
const lines = [`portal kit timings · ${meta.measured_at} · ${meta.browser} · ${RUNS} runs per profile · median / p90 (min to max)`, ""];
const brKey = (key) => key.startsWith("br");
for (const [key, label] of figures) {
  if (brKey(key) ? !FIGURES.has("batch-review") : !FIGURES.has("map")) continue;
  lines.push(label);
  for (const profile of PROFILES) {
    const t = table[profile][key];
    lines.push(`  ${profile.padEnd(12)} n=${t.n}  ${t.median ?? "-"} / ${t.p90 ?? "-"}  (${t.min ?? "-"} to ${t.max ?? "-"})`);
  }
  if (BASELINE[key]) lines.push(`  round 0      p90 ${BASELINE[key].map((v, i) => `${v} (${BASELINE.columns[i]})`).join(", ")}${TARGETS[key] ? `; target p90 ≤ ${TARGETS[key]}` : ""}`);
}
lines.push("", `live or foreign backend attempts: ${issues.length}`, `failed runs: ${failures.length}`);
// a run without the queue figure is named with its reason, never dropped silently
for (const profile of PROFILES) {
  results[profile].forEach((r, i) => {
    if (reviewerToken && FIGURES.has("map") && typeof r.next !== "number") lines.push(`queue figure missing: ${profile} run ${i + 1}: ${(r.nextFailed || r.failed || "no figure").split("\n")[0]}`);
  });
}
// a run without the batch-review figures is named with its reason too
for (const profile of PROFILES) {
  results[profile].forEach((r, i) => {
    if (!reviewerToken || !FIGURES.has("batch-review")) return;
    if (typeof r.brToNext !== "number") lines.push(`batch-review figures missing: ${profile} run ${i + 1}: ${(r.brFailed || "no figure").split("\n")[0]}`);
    else if (typeof r.brQueued !== "number") lines.push(`queued save not completed without further input: ${profile} run ${i + 1}: saved ${r.brQueuedHeld ?? "?"} held, dispositions ${(r.brQueuedDispositions || []).join(" and ")}`);
    if (r.brQueuedDispositions && !r.brQueuedOnce) lines.push(`queued save: a card's history does not hold exactly one disposition: ${profile} run ${i + 1}: ${r.brQueuedDispositions.join(" and ")}`);
  });
}
// the backend's scale timings, when the integration step wrote them
const scale = join(OUT, "scale-timings.txt");
if (existsSync(scale)) lines.push("", "backend at scale (integration step)", ...readFileSync(scale, "utf8").trimEnd().split("\n").map((l) => `  ${l}`));
writeFileSync(join(OUT, "timings.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
process.exit(issues.length ? 1 : 0);
