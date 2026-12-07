import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REVIEWERS_ORG_VARIABLE, WORKOS_ISSUER, reviewerOrganisationRefusal } from "./reviewerOrganisation.ts";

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
