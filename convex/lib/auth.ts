import type { UserIdentity } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type ProjectRole = "ra" | "reviewer" | "curator" | "admin" | "service" | "pi";

export function normaliseEmail(email: string | undefined): string | undefined {
  const value = email?.trim().toLowerCase();
  return value || undefined;
}

export function chooseActorRole(
  user: Doc<"users">,
  allowedRoles: readonly ProjectRole[],
): ProjectRole {
  return allowedRoles.find((role) => user.roles.includes(role)) ?? user.roles[0] ?? "ra";
}

// checks whether a user may inspect review queues and other users' evidence.
export function canReview(
  userRoles: readonly ProjectRole[],
): boolean {
  return userRoles.includes("reviewer")
    || userRoles.includes("curator")
    || userRoles.includes("admin")
    || userRoles.includes("service")
    || userRoles.includes("pi");
}

// workos authkit sessions. the plan (jb, 2026-12-02): workos becomes the
// sole sign-in, and the project's users table stays the authority for roles
// and access. two rules hold here:
// - the backend, not the page, decides whether workos sign-in is live: the
//   deployment setting POW_AUTH_WORKOS=1. unset (the default), every workos
//   identity is refused, whatever the page's workosClientId says.
// - a workos identity reaches only the row whose workos_subject equals its
//   workos user id (the token's sub). no email is read at sign-in: a verified
//   mailbox proves who controls it now, not who held the row's roles. rows
//   are linked ahead of time by an admin (users:adminLinkWorkosSubject).
// the google path matches auth_subject against tokenIdentifier, as before.
// refusal messages avoid the words the portal reads as an expired sign-in
// (token, jwt, authentication required), so the reason reaches the person
export const WORKOS_ISSUER_PREFIX = "https://api.workos.com/";
export const WORKOS_SWITCH_VARIABLE = "POW_AUTH_WORKOS";

type IdentityLike = Pick<UserIdentity, "tokenIdentifier"> & Partial<UserIdentity>;

declare const process: { env: Record<string, string | undefined> };

export const GOOGLE_ISSUER = "https://accounts.google.com";

// the deployment's switch for workos sign-in; read, never set, by this code
export function workosSignInEnabled(): boolean {
  return process.env[WORKOS_SWITCH_VARIABLE] === "1";
}

// the google rollback window (docs/development/workos-sessions.md). once
// workos is switched on, google sign-in is accepted only while the
// deployment sets POW_AUTH_GOOGLE_ROLLBACK=1; the same flag lets google's
// claimInvite take a row linked to a workos account. the project lead sets
// it only for the transition window or an actual rollback. read, never set,
// by this code
export function googleRollbackEnabled(): boolean {
  return process.env.POW_AUTH_GOOGLE_ROLLBACK === "1";
}

// the two issuers convex/auth.config.ts accepts for this deployment's
// workos client
export function workosIssuers(): string[] {
  const clientId = process.env.WORKOS_CLIENT_ID;
  return clientId ? [WORKOS_ISSUER_PREFIX, `${WORKOS_ISSUER_PREFIX}user_management/${clientId}`] : [];
}

// the token's issuer: identity.issuer, or the part of tokenIdentifier
// before the subject
function identityIssuer(identity: IdentityLike): string {
  if (identity.issuer) return String(identity.issuer);
  const token = String(identity.tokenIdentifier ?? "");
  const cut = token.lastIndexOf("|");
  return cut < 0 ? "" : token.slice(0, cut);
}

// a workos identity is one whose issuer is on workos's host. it is refused
// while the deployment's switch is off, and when its issuer is not exactly
// one of this client's two forms, rather than read down the google path
export function isWorkosIdentity(identity: IdentityLike): boolean {
  const issuer = identityIssuer(identity);
  if (!issuer.startsWith(WORKOS_ISSUER_PREFIX)) return false;
  if (!workosSignInEnabled()) {
    throw new Error("WorkOS sign-in is not switched on for this project yet. Sign in with Google.");
  }
  if (!workosIssuers().includes(issuer)) {
    throw new Error("This sign-in comes from a WorkOS client this project does not use.");
  }
  return true;
}

// a google identity once workos is the sign-in: refused unless the rollback
// window is open, so a google session cannot step round the two-factor sign-in
// workos requires. while workos is off, google is accepted as before. other
// identities (the cli's service impersonation) are not google's
export function assertGoogleAccepted(identity: IdentityLike): void {
  if (identityIssuer(identity) !== GOOGLE_ISSUER) return;
  if (workosSignInEnabled() && !googleRollbackEnabled()) {
    throw new Error("Google sign-in has been replaced by WorkOS for this project. Reload the page, then sign in again.");
  }
}

// roles that review, curate or administer: a workos account reaches a row
// holding one only through a link the project lead verified by hand
// (users:adminLinkWorkosSubject with handLinked: true), whenever the role
// was granted
export const HAND_LINKED_ROLES = ["admin", "reviewer", "curator", "pi"] as const;

export function handLinkedRolesOf(user: Doc<"users">): string[] {
  return HAND_LINKED_ROLES.filter((role) => user.roles.includes(role));
}

// whether the row's current workos link, for this subject, was confirmed by
// hand: the row's latest link or unlink event (user_auth_events, in the
// order written) is a link of this subject with hand_linked. an unlink
// retires every confirmation before it, so a relink starts unconfirmed
export async function currentLinkHandConfirmed(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  subject: string,
): Promise<boolean> {
  const events = await ctx.db
    .query("user_auth_events")
    .withIndex("by_user", (q) => q.eq("user_id", userId))
    .collect();
  const latest = events.at(-1);
  return latest !== undefined
    && latest.action === "link_workos"
    && latest.workos_subject === subject
    && latest.hand_linked === true;
}

// a row carrying the service role is an internal actor; it never opens to a
// browser session, whatever other roles it holds
export function holdsServiceRole(user: Doc<"users">): boolean {
  return user.roles.includes("service");
}

// the workos user id (the token's sub). the key leaves out the issuer, since
// both accepted issuer forms name the same workos user
export function workosSubject(identity: IdentityLike): string {
  const subject = identity.subject || String(identity.tokenIdentifier ?? "").split("|").pop() || "";
  if (!subject) throw new Error("This WorkOS sign-in names no user.");
  return subject;
}

// the row this identity is linked to, or null. google: by auth_subject,
// while google is accepted. workos: by workos_subject alone, so no email or
// other claim decides the row, and an unlinked workos user reaches no row
export async function findUserForIdentity(
  ctx: QueryCtx | MutationCtx,
  identity: IdentityLike,
): Promise<Doc<"users"> | null> {
  if (!isWorkosIdentity(identity)) {
    assertGoogleAccepted(identity);
    return await ctx.db
      .query("users")
      .withIndex("by_auth_subject", (q) => q.eq("auth_subject", identity.tokenIdentifier))
      .unique();
  }
  const subject = workosSubject(identity);
  const linked = await ctx.db
    .query("users")
    .withIndex("by_workos_subject", (q) => q.eq("workos_subject", subject))
    .unique();
  if (linked === null) return null;
  if (holdsServiceRole(linked)) throw new Error("Service accounts cannot sign in.");
  // a contributor's link that predates a reviewer, curator, admin or pi role
  // does not carry that role: the current link must have been verified by
  // hand
  if (handLinkedRolesOf(linked).length > 0) {
    if (!(await currentLinkHandConfirmed(ctx, linked._id, subject))) {
      throw new Error("This account's role needs its WorkOS link confirmed by hand before it can be used. Ask the project lead.");
    }
  }
  return linked;
}

export async function requireUser(
  ctx: QueryCtx | MutationCtx,
  allowedRoles: readonly ProjectRole[],
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) {
    throw new Error("Authentication required.");
  }

  const user = await findUserForIdentity(ctx, identity);

  if (user === null || user.status !== "active") {
    throw new Error("Authenticated user is not active in this project.");
  }

  if (!allowedRoles.some((role) => user.roles.includes(role))) {
    throw new Error("Project role does not permit this action.");
  }

  return user;
}

export function assertOwnsOrCanReview(
  userId: Id<"users">,
  userRoles: readonly ProjectRole[],
  ownerId: Id<"users"> | undefined,
): void {
  if (ownerId === undefined || ownerId === userId) {
    return;
  }
  if (canReview(userRoles)) {
    return;
  }
  throw new Error("Task is assigned to another user.");
}
