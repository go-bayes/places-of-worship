// batch review's caller check with workos identities (the kit's issuer is
// not workos, so this runs on a stand-in context): a reviewer or lead write
// through workos needs a hand-confirmed link and the reviewers'
// organisation; an ra is refused whatever the organisation. synthetic ids
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|js|mjs|json)$/i.test(specifier)) {
      for (const ext of [".ts", ".js"]) {
        const candidate = new URL(`${specifier}${ext}`, context.parentURL);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const CLIENT = "client_synthetic";
const ORG = "org_synthetic_reviewers";
process.env.POW_AUTH_WORKOS = "1";
process.env.WORKOS_CLIENT_ID = CLIENT;
const { requireDecider } = await import("./batchReview.ts");
const { pseudonymOf } = await import("./placeChanges.ts");

function ctxFor({ roles, handLinked = true, org }) {
  const user = { _id: "users:synthetic1", roles, status: "active", initials: "SY", workos_subject: "user_syn" };
  const events = handLinked ? [{ action: "link_workos", workos_subject: "user_syn", hand_linked: true }] : [{ action: "link_workos", workos_subject: "user_syn", hand_linked: false }];
  const identity = { tokenIdentifier: `https://api.workos.com/user_management/${CLIENT}|user_syn`, issuer: `https://api.workos.com/user_management/${CLIENT}`, subject: "user_syn", ...(org ? { org_id: org } : {}) };
  const db = {
    query: (table) => ({
      withIndex: () => ({
        unique: async () => (table === "users" ? user : null),
        collect: async () => (table === "user_auth_events" ? events : []),
      }),
    }),
  };
  return { ctx: { auth: { getUserIdentity: async () => identity }, db }, key: pseudonymOf(user._id) };
}

test("a workos reviewer through the reviewers' organisation may write", async () => {
  process.env.POW_REVIEWERS_ORG_ID = ORG;
  const { ctx, key } = ctxFor({ roles: ["reviewer"], org: ORG });
  const { actor } = await requireDecider(ctx, key);
  assert.equal(actor.role, "reviewer");
});

test("an organisation-less workos reviewer or lead is refused", async () => {
  process.env.POW_REVIEWERS_ORG_ID = ORG;
  for (const roles of [["reviewer"], ["pi", "reviewer"]]) {
    const { ctx, key } = ctxFor({ roles });
    await assert.rejects(requireDecider(ctx, key), /reviewers' organisation/);
  }
  const other = ctxFor({ roles: ["reviewer"], org: "org_other" });
  await assert.rejects(requireDecider(other.ctx, other.key), /reviewers' organisation/);
});

test("with no organisation set on the deployment, every workos decider write is refused", async () => {
  delete process.env.POW_REVIEWERS_ORG_ID;
  const { ctx, key } = ctxFor({ roles: ["pi"], org: ORG });
  await assert.rejects(requireDecider(ctx, key), /organisation set on this deployment/);
});

test("a reviewer whose workos link was not confirmed by hand is refused, organisation or not", async () => {
  process.env.POW_REVIEWERS_ORG_ID = ORG;
  const { ctx, key } = ctxFor({ roles: ["reviewer"], handLinked: false, org: ORG });
  await assert.rejects(requireDecider(ctx, key), /confirmed by hand/);
});

test("an ra is refused even through the reviewers' organisation, and another account's key is refused", async () => {
  process.env.POW_REVIEWERS_ORG_ID = ORG;
  const ra = ctxFor({ roles: ["ra"], org: ORG });
  await assert.rejects(requireDecider(ra.ctx, ra.key), /role does not permit/);
  const rev = ctxFor({ roles: ["reviewer"], org: ORG });
  await assert.rejects(requireDecider(rev.ctx, "contributor-000000"), /another account/);
});
