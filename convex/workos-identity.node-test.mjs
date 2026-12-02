// workos sign-in, step 1 (jb, 2026-12-02): the backend decides whether
// workos sign-in is live (POW_AUTH_WORKOS=1 on the deployment, off by
// default), and a workos identity reaches only the row an admin linked to
// its workos user id (users:adminLinkWorkosSubject). no email is read for a
// workos identity, so a recycled or reassigned mailbox reaches nothing.
// unlinking (users:adminUnlinkWorkosSubject) leaves no way back by email. a
// workos session's users:me never returns a disabled row. google's path
// matches auth_subject as before, claims only with a verified email, and
// takes a workos-linked row only while POW_AUTH_GOOGLE_ROLLBACK=1; once
// workos is switched on, google sign-in is accepted only while that flag is
// set. rows carrying the service role never open to a browser session
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) { if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) { for (const ext of [".js", ".ts"]) { const candidate = new URL(`${specifier}${ext}`, context.parentURL); if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context); } } return nextResolve(specifier, context); } });
const { requireUser, isWorkosIdentity, workosSignInEnabled } = await import("./lib/auth.ts");
const { me, claimInvite, inviteUser, adminUpsertUser, bootstrapFirstAdmin, adminLinkWorkosSubject, adminUnlinkWorkosSubject } = await import("./users.ts");

const CLIENT_ID = "client_01TEST";
const ISSUER = `https://api.workos.com/user_management/${CLIENT_ID}`;
// the deployment's workos client, as convex/auth.config.ts reads it
process.env.WORKOS_CLIENT_ID = CLIENT_ID;
delete process.env.POW_AUTH_WORKOS;
delete process.env.POW_AUTH_GOOGLE_ROLLBACK;
const GOOGLE_RA = "https://accounts.google.com|google-sub-ra";
const GOOGLE_ADMIN = "https://accounts.google.com|google-sub-admin";

// a query's db reads only; a mutation's also patches and inserts
function makeDb(rows, { writable = true } = {}) {
  const db = {
    query(table) {
      const all = () => rows[table] ?? [];
      return {
        async first() { return all()[0] ?? null; },
        withIndex(_index, select) {
          const constraints = [];
          const q = { eq(field, value) { constraints.push([field, value]); return q; } };
          if (select) select(q);
          const matching = () => all().filter((row) => constraints.every(([field, value]) => row[field] === value));
          return {
            async unique() { const found = matching(); if (found.length > 1) throw new Error("not unique"); return found[0] ?? null; },
            async first() { return matching()[0] ?? null; },
            async collect() { return matching(); },
          };
        },
      };
    },
  };
  if (writable) {
    db.patch = async (id, fields) => {
      const row = Object.values(rows).flat().find((entry) => entry._id === id);
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
    };
    db.insert = async (table, fields) => {
      const id = `${table}_${(rows[table] ?? []).length + 1}`;
      (rows[table] ||= []).push({ _id: id, ...fields });
      return id;
    };
  }
  return db;
}

function fixture() {
  return {
    users: [
      // claimed through google before the switch
      { _id: "ra_1", auth_subject: GOOGLE_RA, email: "ra@example.org", initials: "RA", roles: ["ra"], status: "active" },
      { _id: "pi_1", auth_subject: "https://accounts.google.com|google-sub-pi", email: "pi@example.org", initials: "PI", roles: ["pi", "reviewer"], status: "active" },
      { _id: "adm_1", auth_subject: GOOGLE_ADMIN, email: "admin@example.org", initials: "AD", roles: ["admin", "curator", "reviewer", "ra"], status: "active" },
      // invited, never signed in
      { _id: "inv_1", email: "new@example.org", initials: "NW", roles: ["ra"], status: "pending" },
      // claimed through google, then disabled
      { _id: "off_1", auth_subject: "https://accounts.google.com|google-sub-off", email: "gone@example.org", initials: "GN", roles: ["ra"], status: "disabled" },
      // a human row that also carries the service role
      { _id: "mixed_1", auth_subject: "https://accounts.google.com|google-sub-mixed", email: "mixed@example.org", initials: "MX", roles: ["admin", "service"], status: "active" },
      // the seeding actor, and the command-line tool's service identity
      { _id: "svc_1", email: "service+claude@example.org", initials: "AI", roles: ["service"], status: "active" },
      { _id: "seed_1", auth_subject: "cli-service-subject", email: "seed@service.local", initials: "SD", roles: ["service"], status: "active" },
    ],
  };
}

const workos = (claims = {}, { issuer = ISSUER, user = "user_01WORKOS" } = {}) => ({
  tokenIdentifier: `${issuer}|${user}`,
  subject: user,
  issuer,
  ...claims,
});
// a workos identity carrying a verified email, which must make no difference
const mailbox = (email, user, options = {}) => workos({ email, emailVerified: true, email_verified: true }, { user, ...options });
const google = (sub, claims = {}) => ({ tokenIdentifier: `https://accounts.google.com|${sub}`, subject: sub, issuer: "https://accounts.google.com", ...claims });
const ctxAs = (rows, identity, options) => ({ auth: { async getUserIdentity() { return identity; } }, db: makeDb(rows, options) });
const row = (rows, id) => rows.users.find((user) => user._id === id);
const claim = (rows, identity, args = {}) => claimInvite._handler(ctxAs(rows, identity), args);
const meAs = (rows, identity) => me._handler(ctxAs(rows, identity, { writable: false }), {});
const link = (rows, args) => adminLinkWorkosSubject._handler(ctxAs(rows, null), { note: "step-2 test", ...args });
const unlink = (rows, args) => adminUnlinkWorkosSubject._handler(ctxAs(rows, null), { note: "replaced account", ...args });
const events = (rows) => rows.user_auth_events ?? [];
const NOT_EXPIRY = /Authentication required|Unauthenticated|JWT|token/i;
const NOT_LINKED = /not linked to a project account yet/;

async function withEnv(name, value, run) {
  const before = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  }
}
const switchedOn = (run) => withEnv("POW_AUTH_WORKOS", "1", run);
const rollback = (value, run) => withEnv("POW_AUTH_GOOGLE_ROLLBACK", value, run);

test("the switch is off by default: every workos identity is refused, the google path is untouched", async () => {
  const rows = fixture();
  assert.equal(workosSignInEnabled(), false);
  const reason = /WorkOS sign-in is not switched on for this project yet/;
  // a linked row stays shut too while the switch is off
  row(rows, "ra_1").workos_subject = "user_ra";
  for (const value of [undefined, "", "0", "true", "yes"]) {
    await withEnv("POW_AUTH_WORKOS", value, async () => {
      for (const identity of [workos({}, { user: "user_ra" }), workos({}, { user: "user_ra", issuer: "https://api.workos.com/" }), mailbox("ra@example.org", "user_other")]) {
        assert.throws(() => isWorkosIdentity(identity), reason);
        await assert.rejects(requireUser(ctxAs(rows, identity), ["ra"]), reason);
        await assert.rejects(meAs(rows, identity), reason);
        await assert.rejects(claim(rows, identity), reason);
      }
    });
  }
  try { isWorkosIdentity(workos()); } catch (error) { assert.doesNotMatch(error.message, NOT_EXPIRY); }
  // google and the seed-service impersonation answer as before
  assert.equal((await requireUser(ctxAs(rows, google("google-sub-ra")), ["ra"]))._id, "ra_1");
  assert.equal((await meAs(rows, google("google-sub-ra")))._id, "ra_1");
  assert.equal((await requireUser(ctxAs(rows, { tokenIdentifier: "cli-service-subject" }), ["service"]))._id, "seed_1");
  assert.equal(await claim(rows, google("google-sub-ra")), "ra_1");
  // and the switch takes "1" only
  await switchedOn(async () => {
    assert.equal(workosSignInEnabled(), true);
    assert.equal((await requireUser(ctxAs(rows, workos({}, { user: "user_ra" })), ["ra"]))._id, "ra_1");
  });
});

test("a workos identity is recognised by either documented issuer", () => switchedOn(() => {
  assert.equal(isWorkosIdentity(workos()), true);
  assert.equal(isWorkosIdentity(workos({}, { issuer: "https://api.workos.com/" })), true);
  assert.equal(isWorkosIdentity({ tokenIdentifier: GOOGLE_RA, issuer: "https://accounts.google.com" }), false);
  // the identities the existing tests and pow-cli impersonation send
  assert.equal(isWorkosIdentity({ tokenIdentifier: "cli-service-subject" }), false);
  // the issuer read from tokenIdentifier when identity.issuer is absent
  assert.equal(isWorkosIdentity({ tokenIdentifier: `${ISSUER}|user_x` }), true);
}));

test("an issuer on workos's host naming another client is refused, not read as google", () => switchedOn(async () => {
  const rows = fixture();
  const reason = /WorkOS client this project does not use/;
  for (const issuer of ["https://api.workos.com/user_management/client_01OTHER", "https://api.workos.com/sso", "https://api.workos.com/user_management/"]) {
    const identity = mailbox("ra@example.org", "user_ra", { issuer });
    assert.throws(() => isWorkosIdentity(identity), reason);
    await assert.rejects(requireUser(ctxAs(rows, identity), ["ra"]), reason);
    await assert.rejects(meAs(rows, identity), reason);
    await assert.rejects(claim(rows, identity), reason);
  }
  assert.equal(row(rows, "ra_1").workos_subject, undefined);
  // a deployment without WORKOS_CLIENT_ID accepts no workos issuer
  await withEnv("WORKOS_CLIENT_ID", undefined, async () => {
    assert.throws(() => isWorkosIdentity(workos()), reason);
  });
}));

test("no email binding: an unlinked workos identity reaches no row, whatever email it carries", () => switchedOn(async () => {
  const rows = fixture();
  const before = JSON.stringify(rows);
  // an existing contributor, a privileged row, a pending invitation, a
  // disabled row and a service row, each named by a verified email
  for (const email of ["ra@example.org", "pi@example.org", "new@example.org", "gone@example.org", "service+claude@example.org", "mixed@example.org"]) {
    const identity = mailbox(email, "user_stranger");
    assert.equal(await meAs(rows, identity), null, `${email}: users:me names nobody`);
    await assert.rejects(claim(rows, identity), NOT_LINKED);
    await assert.rejects(requireUser(ctxAs(rows, identity), ["ra", "admin", "pi", "service"]), /not active in this project/);
  }
  try { await claim(rows, mailbox("ra@example.org", "user_stranger")); } catch (error) { assert.doesNotMatch(error.message, NOT_EXPIRY); }
  assert.equal(JSON.stringify(rows), before, "nothing is written");
}));

test("adminLinkWorkosSubject links a contributor row; the row's roles then follow that workos user only", () => switchedOn(async () => {
  const rows = fixture();
  const result = await link(rows, { email: " RA@Example.org ", workosSubject: "user_ra" });
  assert.deepEqual(result, { user_id: "ra_1", changed: true });
  assert.equal(row(rows, "ra_1").workos_subject, "user_ra");
  assert.equal(row(rows, "ra_1").auth_subject, GOOGLE_RA, "the google identity stays");
  assert.equal(row(rows, "ra_1").status, "active");
  assert.deepEqual(events(rows).map(({ user_id, action, workos_subject, note }) => ({ user_id, action, workos_subject, note })), [
    { user_id: "ra_1", action: "link_workos", workos_subject: "user_ra", note: "step-2 test" },
  ]);
  // either issuer form, and no email claim needed
  for (const identity of [workos({}, { user: "user_ra" }), workos({}, { user: "user_ra", issuer: "https://api.workos.com/" }), workos({ email: "changed@example.org", emailVerified: false }, { user: "user_ra" })]) {
    assert.equal((await requireUser(ctxAs(rows, identity), ["ra"]))._id, "ra_1");
    assert.equal((await meAs(rows, identity))._id, "ra_1");
    assert.equal(await claim(rows, identity), "ra_1");
  }
  await assert.rejects(requireUser(ctxAs(rows, workos({}, { user: "user_ra" })), ["pi"]), /Project role does not permit/);
  // the google identity still reaches the row in the rollback window
  await rollback("1", async () => {
    assert.equal((await requireUser(ctxAs(rows, google("google-sub-ra")), ["ra"]))._id, "ra_1");
  });
  // a claim on a linked, active row writes nothing
  const before = { ...row(rows, "ra_1") };
  assert.equal(await claim(rows, workos({}, { user: "user_ra" })), "ra_1");
  assert.deepEqual(row(rows, "ra_1"), before);
  // another workos account with the same verified email is refused
  assert.equal(await meAs(rows, mailbox("ra@example.org", "user_newcomer")), null);
  await assert.rejects(claim(rows, mailbox("ra@example.org", "user_newcomer")), NOT_LINKED);
  // linking the same account again changes nothing and records nothing
  assert.deepEqual(await link(rows, { email: "ra@example.org", workosSubject: "user_ra" }), { user_id: "ra_1", changed: false });
  assert.equal(events(rows).length, 1);
}));

test("adminLinkWorkosSubject refuses what it must not link", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "ra@example.org", workosSubject: "user_ra" });
  const cases = [
    [{ email: "nobody@example.org", workosSubject: "user_x" }, /No project user has the email nobody@example\.org/],
    [{ email: "", workosSubject: "user_x" }, /Email is required/],
    [{ email: "new@example.org", workosSubject: "https://api.workos.com/|user_x" }, /must be a WorkOS user ID/],
    [{ email: "new@example.org", workosSubject: "" }, /must be a WorkOS user ID/],
    [{ email: "new@example.org", workosSubject: "user_x", note: "  " }, /A note saying why is required/],
    [{ email: "service+claude@example.org", workosSubject: "user_svc" }, /Service accounts cannot be linked/],
    [{ email: "mixed@example.org", workosSubject: "user_mixed", handLinked: true }, /Service accounts cannot be linked/],
    [{ email: "gone@example.org", workosSubject: "user_gone" }, /gone@example\.org is disabled/],
    [{ email: "ra@example.org", workosSubject: "user_other" }, /already linked to another WorkOS account\. Unlink it first/],
    [{ email: "new@example.org", workosSubject: "user_ra" }, /already linked to another project user/],
    // admin, reviewer, curator and pi rows are linked by hand only
    [{ email: "pi@example.org", workosSubject: "user_pi" }, /holds the reviewer, pi role; link it by hand with handLinked: true/],
    [{ email: "admin@example.org", workosSubject: "user_admin", handLinked: false }, /holds the admin, reviewer, curator role/],
  ];
  const before = JSON.stringify(rows);
  for (const [args, reason] of cases) {
    await assert.rejects(link(rows, args), reason, JSON.stringify(args));
  }
  assert.equal(JSON.stringify(rows), before, "a refused link writes nothing");
  // by hand, a privileged row links
  assert.deepEqual(await link(rows, { email: "pi@example.org", workosSubject: "user_pi", handLinked: true }), { user_id: "pi_1", changed: true });
  assert.equal((await requireUser(ctxAs(rows, workos({}, { user: "user_pi" })), ["pi"]))._id, "pi_1");
  // a service row linked behind the mutation's back stays shut
  row(rows, "svc_1").workos_subject = "user_svc";
  await assert.rejects(requireUser(ctxAs(rows, workos({}, { user: "user_svc" })), ["service"]), /Service accounts cannot sign in/);
  await assert.rejects(meAs(rows, workos({}, { user: "user_svc" })), /Service accounts cannot sign in/);
}));

test("a contributor's link does not carry a reviewer, curator, admin or pi role granted later", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "ra@example.org", workosSubject: "user_ra" });
  const identity = workos({}, { user: "user_ra" });
  assert.equal((await requireUser(ctxAs(rows, identity), ["ra"]))._id, "ra_1");
  const reason = /needs its WorkOS link confirmed by hand/;
  for (const roles of [["ra", "reviewer"], ["ra", "curator"], ["admin"], ["pi"]]) {
    await adminUpsertUser._handler(ctxAs(rows, null), { email: "ra@example.org", roles });
    await assert.rejects(requireUser(ctxAs(rows, identity), roles), reason, roles.join(","));
    await assert.rejects(requireUser(ctxAs(rows, identity), ["ra", "admin", "pi", "reviewer", "curator"]), reason);
    await assert.rejects(meAs(rows, identity), reason);
    await assert.rejects(claim(rows, identity), reason);
  }
  try { await meAs(rows, identity); } catch (error) { assert.doesNotMatch(error.message, NOT_EXPIRY); }
  // the google identity is untouched by this rule
  await rollback("1", async () => {
    assert.equal((await requireUser(ctxAs(rows, google("google-sub-ra")), ["pi"]))._id, "ra_1");
  });
  // confirming the same account by hand records the confirmation
  assert.deepEqual(await link(rows, { email: "ra@example.org", workosSubject: "user_ra", handLinked: true, note: "pi confirmed by hand" }), { user_id: "ra_1", changed: true });
  assert.equal(events(rows).at(-1).hand_linked, true);
  assert.equal(events(rows).at(-1).note, "pi confirmed by hand");
  assert.equal((await requireUser(ctxAs(rows, identity), ["pi"]))._id, "ra_1");
  // confirming again records nothing more
  assert.deepEqual(await link(rows, { email: "ra@example.org", workosSubject: "user_ra", handLinked: true }), { user_id: "ra_1", changed: false });
  assert.equal(events(rows).length, 2);
  // an unlink retires the confirmation: the same account relinked as a
  // contributor is refused the role until confirmed by hand again
  await unlink(rows, { email: "ra@example.org" });
  await adminUpsertUser._handler(ctxAs(rows, null), { email: "ra@example.org", roles: ["ra"] });
  await link(rows, { email: "ra@example.org", workosSubject: "user_ra" });
  await adminUpsertUser._handler(ctxAs(rows, null), { email: "ra@example.org", roles: ["pi"] });
  await assert.rejects(requireUser(ctxAs(rows, identity), ["pi"]), /needs its WorkOS link confirmed by hand/);
  assert.deepEqual(await link(rows, { email: "ra@example.org", workosSubject: "user_ra", handLinked: true }), { user_id: "ra_1", changed: true });
  assert.equal((await requireUser(ctxAs(rows, identity), ["pi"]))._id, "ra_1");
  // a hand link of one account does not carry over to a replacement
  await unlink(rows, { email: "ra@example.org" });
  await assert.rejects(link(rows, { email: "ra@example.org", workosSubject: "user_ra2" }), /link it by hand/);
  await link(rows, { email: "ra@example.org", workosSubject: "user_ra2", handLinked: true });
  assert.equal((await requireUser(ctxAs(rows, workos({}, { user: "user_ra2" })), ["pi"]))._id, "ra_1");
  await assert.rejects(requireUser(ctxAs(rows, identity), ["pi"]), /not active in this project/);
}));

test("a linked pending invitation is activated by its first workos claim, with the ra's initials", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "new@example.org", workosSubject: "user_new" });
  const identity = workos({ name: "New Person" }, { user: "user_new" });
  await assert.rejects(requireUser(ctxAs(rows, identity), ["ra"]), /not active in this project/, "pending until claimed");
  assert.equal((await meAs(rows, identity)).status, "pending");
  assert.equal(await claim(rows, identity, { initials: "NP" }), "inv_1");
  const invite = row(rows, "inv_1");
  assert.equal(invite.status, "active");
  assert.equal(invite.initials, "NP");
  assert.equal(invite.display_name, "New Person");
  assert.equal(invite.auth_subject, undefined);
  assert.equal((await requireUser(ctxAs(rows, identity), ["ra"]))._id, "inv_1");
}));

test("after an unlink the old workos account cannot reclaim the row by email", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "new@example.org", workosSubject: "user_original" });
  await claim(rows, workos({}, { user: "user_original" }));
  assert.equal(row(rows, "inv_1").status, "active");
  assert.deepEqual(await unlink(rows, { email: "new@example.org" }), { user_id: "inv_1", changed: true });
  assert.equal("workos_subject" in row(rows, "inv_1"), false);
  assert.equal(row(rows, "inv_1").status, "active", "the status is kept");
  assert.deepEqual(events(rows).map((event) => [event.action, event.workos_subject, event.note]), [
    ["link_workos", "user_original", "step-2 test"],
    ["unlink_workos", "user_original", "replaced account"],
  ]);
  // the old account, still holding the row's verified email, gets nothing
  const old = mailbox("new@example.org", "user_original");
  assert.equal(await meAs(rows, old), null);
  await assert.rejects(claim(rows, old), NOT_LINKED);
  await assert.rejects(requireUser(ctxAs(rows, old), ["ra"]), /not active in this project/);
  assert.equal("workos_subject" in row(rows, "inv_1"), false, "nothing rebinds");
  // the replacement is linked by hand, and then reaches the row
  await link(rows, { email: "new@example.org", workosSubject: "user_replacement" });
  assert.equal((await requireUser(ctxAs(rows, workos({}, { user: "user_replacement" })), ["ra"]))._id, "inv_1");
  await assert.rejects(requireUser(ctxAs(rows, workos({}, { user: "user_original" })), ["ra"]), /not active in this project/);
  // unlinking a row with no link changes and records nothing
  assert.deepEqual(await unlink(rows, { email: "ra@example.org" }), { user_id: "ra_1", changed: false });
  assert.equal(events(rows).length, 3);
  await assert.rejects(unlink(rows, { email: "new@example.org", note: "" }), /A note saying why is required/);
}));

test("a workos session's users:me returns nothing of a disabled row", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "ra@example.org", workosSubject: "user_ra" });
  row(rows, "ra_1").status = "disabled";
  const identity = workos({}, { user: "user_ra" });
  assert.equal(await meAs(rows, identity), null);
  await assert.rejects(claim(rows, identity), /not active in this project/);
  await assert.rejects(requireUser(ctxAs(rows, identity), ["ra"]), /not active in this project/);
  assert.equal(row(rows, "ra_1").status, "disabled");
  // a stranger naming the disabled row's email sees nothing either
  assert.equal(await meAs(rows, mailbox("gone@example.org", "user_gone")), null);
}));

test("a workos-linked row an admin re-invites is not claimed through google without the rollback flag", () => switchedOn(async () => {
  const rows = fixture();
  // a person who joined through workos only, then re-invited by an admin
  await link(rows, { email: "new@example.org", workosSubject: "user_new" });
  await claim(rows, workos({}, { user: "user_new" }));
  // with workos off, as during steps 1 and 2
  const holder = google("google-sub-holder", { email: "new@example.org", emailVerified: true });
  await withEnv("POW_AUTH_WORKOS", undefined, async () => {
    const admin = google("google-sub-admin");
    assert.equal(await inviteUser._handler(ctxAs(rows, admin), { email: "new@example.org", roles: ["ra", "reviewer"] }), "inv_1");
    assert.equal(row(rows, "inv_1").status, "pending");
    assert.equal(row(rows, "inv_1").workos_subject, "user_new");
    // a google account holding the (perhaps reassigned) mailbox
    for (const value of [undefined, "", "0", "true"]) {
      await rollback(value, async () => {
        await assert.rejects(claim(rows, holder), /linked to a WorkOS account\. Ask the project lead/);
      });
    }
    try { await claim(rows, holder); } catch (error) { assert.doesNotMatch(error.message, NOT_EXPIRY); }
  });
  assert.equal(row(rows, "inv_1").auth_subject, undefined);
  assert.equal(row(rows, "inv_1").status, "pending");
  // the linked workos user still reaches its own row, once the project lead
  // has confirmed the link by hand for the reviewer role the re-invite added
  await assert.rejects(claim(rows, workos({}, { user: "user_new" })), /needs its WorkOS link confirmed by hand/);
  assert.deepEqual(await link(rows, { email: "new@example.org", workosSubject: "user_new", handLinked: true, note: "reviewer confirmed" }), { user_id: "inv_1", changed: true });
  assert.equal(await claim(rows, workos({}, { user: "user_new" })), "inv_1");
  assert.equal(row(rows, "inv_1").status, "active");
}));

test("rollback: google takes a workos-linked row only while POW_AUTH_GOOGLE_ROLLBACK=1, never a disabled one", () => switchedOn(async () => {
  const rows = fixture();
  await link(rows, { email: "new@example.org", workosSubject: "user_new" });
  await claim(rows, workos({}, { user: "user_new" }));
  const owner = google("google-sub-new", { email: "new@example.org", emailVerified: true });
  await rollback("1", async () => {
    assert.equal(await claim(rows, owner), "inv_1");
    assert.equal(row(rows, "inv_1").auth_subject, owner.tokenIdentifier);
    assert.equal((await requireUser(ctxAs(rows, owner), ["ra"]))._id, "inv_1");
    // a second google account with the same verified email never takes it over
    await assert.rejects(claim(rows, google("google-sub-other", { email: "new@example.org", emailVerified: true })), /linked to another Google account/);
    assert.equal(row(rows, "inv_1").auth_subject, owner.tokenIdentifier);
    // nor a google-claimed row never linked to workos, as before workos
    await assert.rejects(claim(rows, google("google-sub-x", { email: "ra@example.org", emailVerified: true })), /No pending project invitation/);
    assert.equal(row(rows, "ra_1").auth_subject, GOOGLE_RA);
    // nor a disabled workos-linked row
    rows.users.push({ _id: "off_2", workos_subject: "user_off", email: "off2@example.org", initials: "O2", roles: ["ra"], status: "disabled" });
    await assert.rejects(claim(rows, google("google-sub-off2", { email: "off2@example.org", emailVerified: true })), /No pending project invitation/);
    assert.equal(row(rows, "off_2").auth_subject, undefined);
  });
}));

test("the rollback flag works with the workos switch off, which is how a rollback runs", async () => {
  const rows = fixture();
  await switchedOn(async () => {
    await link(rows, { email: "new@example.org", workosSubject: "user_new" });
    await claim(rows, workos({}, { user: "user_new" }));
  });
  const owner = google("google-sub-new", { email: "new@example.org", emailVerified: true });
  await assert.rejects(claim(rows, owner), /linked to a WorkOS account/);
  await rollback("1", async () => {
    assert.equal(await claim(rows, owner), "inv_1");
  });
  await assert.rejects(meAs(rows, workos({}, { user: "user_new" })), /not switched on/);
});

test("google claimInvite on a row never linked to workos works as before", async () => {
  const rows = fixture();
  // an ordinary pending invitation: email match and pending status suffice,
  // whatever google says of the email's verification, as before workos
  assert.equal(await claim(rows, google("google-sub-new", { email: "new@example.org" })), "inv_1");
  assert.equal(row(rows, "inv_1").auth_subject, "https://accounts.google.com|google-sub-new");
  assert.equal(row(rows, "inv_1").status, "active");
  // an active row is not an invitation
  await assert.rejects(claim(rows, google("google-sub-x", { email: "ra@example.org", emailVerified: true })), /No pending project invitation/);
  await assert.rejects(claim(rows, google("google-sub-y", { email: "nobody@example.org", emailVerified: true })), /No pending project invitation/);
  await assert.rejects(claim(rows, google("google-sub-z")), /requires a verified email address/);
});

test("once workos is switched on, google sign-in is accepted only in the rollback window", () => switchedOn(async () => {
  const rows = fixture();
  const reason = /Google sign-in has been replaced by WorkOS for this project/;
  const reviewer = google("google-sub-pi");
  for (const value of [undefined, "", "0", "true"]) {
    await rollback(value, async () => {
      await assert.rejects(requireUser(ctxAs(rows, reviewer), ["reviewer"]), reason);
      await assert.rejects(meAs(rows, reviewer), reason);
      await assert.rejects(claim(rows, reviewer), reason);
      await assert.rejects(claim(rows, google("google-sub-new", { email: "new@example.org", emailVerified: true })), reason);
    });
  }
  try { await meAs(rows, reviewer); } catch (error) { assert.doesNotMatch(error.message, NOT_EXPIRY); }
  assert.equal(row(rows, "inv_1").status, "pending");
  await rollback("1", async () => {
    assert.equal((await requireUser(ctxAs(rows, reviewer), ["reviewer"]))._id, "pi_1");
    assert.equal((await meAs(rows, reviewer))._id, "pi_1");
  });
  // the command-line tool's service identity is not google's
  assert.equal((await requireUser(ctxAs(rows, { tokenIdentifier: "cli-service-subject" }), ["service"]))._id, "seed_1");
}));

test("an unlinked row stays workos-managed: google cannot claim it by email outside the rollback window", () => switchedOn(async () => {
  const rows = fixture();
  // linked while pending, then unlinked before the first sign-in
  await link(rows, { email: "new@example.org", workosSubject: "user_new" });
  await unlink(rows, { email: "new@example.org" });
  assert.equal(row(rows, "inv_1").status, "pending");
  assert.equal("workos_subject" in row(rows, "inv_1"), false);
  const holder = google("google-sub-holder", { email: "new@example.org", emailVerified: true });
  await withEnv("POW_AUTH_WORKOS", undefined, async () => {
    await assert.rejects(claim(rows, holder), /linked to a WorkOS account/);
  });
  // claimed through workos, unlinked, then re-invited by an admin
  await link(rows, { email: "new@example.org", workosSubject: "user_new2" });
  await claim(rows, workos({}, { user: "user_new2" }));
  await unlink(rows, { email: "new@example.org" });
  await rollback("1", async () => {
    assert.equal(await inviteUser._handler(ctxAs(rows, google("google-sub-admin")), { email: "new@example.org", roles: ["ra"] }), "inv_1");
  });
  assert.equal(row(rows, "inv_1").status, "pending");
  await withEnv("POW_AUTH_WORKOS", undefined, async () => {
    await assert.rejects(claim(rows, holder), /linked to a WorkOS account/);
  });
  assert.equal(row(rows, "inv_1").auth_subject, undefined);
  // in the rollback window, with a verified email only
  await rollback("1", async () => {
    await assert.rejects(claim(rows, google("google-sub-holder", { email: "new@example.org" })), /Google does not report new@example\.org as verified/);
    assert.equal(await claim(rows, holder), "inv_1");
  });
}));

test("two rows with one email: google's lookup and the linking mutation throw rather than pick one", () => switchedOn(async () => {
  const rows = fixture();
  rows.users.push({ _id: "dup_1", email: "ra@example.org", initials: "R2", roles: ["ra"], status: "pending" });
  await withEnv("POW_AUTH_WORKOS", undefined, async () => {
    await assert.rejects(claim(rows, google("google-sub-new", { email: "ra@example.org", emailVerified: true })), /not unique/);
  });
  await assert.rejects(link(rows, { email: "ra@example.org", workosSubject: "user_ra" }), /not unique/);
  assert.equal(row(rows, "ra_1").workos_subject, undefined);
}));

test("bootstrapFirstAdmin is made through google, never by a workos identity", () => withEnv("POW_CONVEX_SETUP_TOKEN", "x".repeat(32), async () => {
  const setup = { setupToken: "x".repeat(32), initials: "JB" };
  await assert.rejects(bootstrapFirstAdmin._handler(ctxAs({ users: [] }, workos({}, { user: "user_first" })), setup), /not switched on/);
  await switchedOn(async () => {
    const rows = { users: [] };
    await assert.rejects(bootstrapFirstAdmin._handler(ctxAs(rows, workos({}, { user: "user_first" })), setup), /Create the first admin through Google sign-in/);
    assert.equal(rows.users.length, 0);
    const id = await bootstrapFirstAdmin._handler(ctxAs(rows, google("google-sub-first", { email: "first@example.org" })), setup);
    assert.equal(row(rows, id).auth_subject, "https://accounts.google.com|google-sub-first");
  });
}));

test("a google identity is matched by auth_subject only; its email is not read", async () => {
  const rows = fixture();
  const stranger = { tokenIdentifier: "https://accounts.google.com|other", issuer: "https://accounts.google.com", email: "ra@example.org", emailVerified: true };
  assert.equal(await meAs(rows, stranger), null);
  await assert.rejects(requireUser(ctxAs(rows, stranger), ["ra"]), /not active in this project/);
});
