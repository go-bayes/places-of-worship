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

// the deployment's switch for workos sign-in; read, never set, by this code
export function workosSignInEnabled(): boolean {
  return process.env[WORKOS_SWITCH_VARIABLE] === "1";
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

// the row this identity is linked to, or null. google: by auth_subject.
// workos: by workos_subject alone, so no claim in the jwt beyond its subject
// matters, and an unlinked workos user reaches no row at all
export async function findUserForIdentity(
  ctx: QueryCtx | MutationCtx,
  identity: IdentityLike,
): Promise<Doc<"users"> | null> {
  if (!isWorkosIdentity(identity)) {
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
  if (linked !== null && holdsServiceRole(linked)) throw new Error("Service accounts cannot sign in.");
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
