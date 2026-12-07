import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REVIEWERS_ORG_VARIABLE, WORKOS_ISSUER, releaseActorRefusal, reviewerOrganisationRefusal, workosOrganisation } from "./reviewerOrganisation.ts";

const workos = (org) => ({ tokenIdentifier: `${WORKOS_ISSUER}user_management/client_x|user_1`, issuer: `${WORKOS_ISSUER}user_management/client_x`, ...(org ? { org_id: org } : {}) });

test("the workos prefix is the one auth.ts uses", () => {
  const auth = readFileSync(new URL("./auth.ts", import.meta.url), "utf8");
  assert.match(auth, new RegExp(`WORKOS_ISSUER_PREFIX = "${WORKOS_ISSUER.replace(/[.\/]/g, "\\$&")}"`));
});

test("b6: other issuers are not affected, set or unset", () => {
  const local = { tokenIdentifier: "http://127.0.0.1:3261/kit|kit-reviewer", issuer: "http://127.0.0.1:3261/kit" };
  assert.equal(reviewerOrganisationRefusal(local, {}), null);
  assert.equal(reviewerOrganisationRefusal({ tokenIdentifier: "https://accounts.google.com|123" }, { [REVIEWERS_ORG_VARIABLE]: "org_r" }), null);
});

test("b6: a workos reviewer write needs the reviewers' organisation", () => {
  assert.match(reviewerOrganisationRefusal(workos("org_r"), {}), /organisation set on this deployment/);
  assert.match(reviewerOrganisationRefusal(workos(undefined), { [REVIEWERS_ORG_VARIABLE]: "org_r" }), /second factor/);
  assert.match(reviewerOrganisationRefusal(workos("org_other"), { [REVIEWERS_ORG_VARIABLE]: "org_r" }), /second factor/);
  assert.equal(reviewerOrganisationRefusal(workos("org_r"), { [REVIEWERS_ORG_VARIABLE]: "org_r" }), null);
});

test("closure b2: each step of a release in steps rechecks the lead who started it", () => {
  const lead = { status: "active", roles: ["pi"] };
  assert.equal(releaseActorRefusal(lead, undefined, {}), null);
  assert.match(releaseActorRefusal(null, undefined, {}), /no longer an active account/);
  assert.match(releaseActorRefusal({ ...lead, status: "inactive" }, undefined, {}), /no longer an active account/);
  assert.match(releaseActorRefusal({ status: "active", roles: ["reviewer"] }, undefined, {}), /no longer holds the lead role/);
  // started through the reviewers' organisation: the deployment must still name it
  assert.equal(releaseActorRefusal(lead, "org_r", { [REVIEWERS_ORG_VARIABLE]: "org_r" }), null);
  assert.match(releaseActorRefusal(lead, "org_r", {}), /no longer names/);
  assert.match(releaseActorRefusal(lead, "org_r", { [REVIEWERS_ORG_VARIABLE]: "org_other" }), /no longer names/);
  assert.equal(workosOrganisation(workos("org_r")), "org_r");
  assert.equal(workosOrganisation({ tokenIdentifier: "http://127.0.0.1:3261/kit|kit-lead", issuer: "http://127.0.0.1:3261/kit", org_id: "org_r" }), null);
});
