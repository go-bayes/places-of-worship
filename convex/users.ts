import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { projectRole, userStatus } from "./model";
import { assertGoogleAccepted, findUserForIdentity, googleRollbackEnabled, handLinkedRolesOf, holdsServiceRole, isWorkosIdentity, normaliseEmail, requireUser } from "./lib/auth";

declare const process: {
  env: Record<string, string | undefined>;
};

// a workos user id as workos issues it (user_ and a ulid)
const WORKOS_USER_ID = /^user_[0-9A-Za-z]+$/;

function requireSetupToken(token: string) {
  const expected = process.env.POW_CONVEX_SETUP_TOKEN;
  if (expected === undefined || expected.length < 24) {
    throw new Error("POW_CONVEX_SETUP_TOKEN must be set before bootstrap.");
  }
  if (token !== expected) {
    throw new Error("Invalid Convex setup token.");
  }
}

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      return null;
    }
    // google: by auth_subject, as before. workos: the linked row only, and
    // nothing of a disabled one
    const user = await findUserForIdentity(ctx, identity);
    if (user !== null && user.status === "disabled" && isWorkosIdentity(identity)) {
      return null;
    }
    return user;
  },
});

export const bootstrapFirstAdmin = mutation({
  args: {
    setupToken: v.string(),
    initials: v.string(),
    displayName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireSetupToken(args.setupToken);
    const existing = await ctx.db.query("users").first();
    if (existing !== null) {
      throw new Error("A project user already exists.");
    }

    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw new Error("Authentication required.");
    }
    // the first admin is made through google; a workos account is linked to
    // it afterwards by hand (users:adminLinkWorkosSubject)
    if (isWorkosIdentity(identity)) {
      throw new Error("Create the first admin through Google sign-in, then link the WorkOS account to it.");
    }

    const now = Date.now();
    const userId = await ctx.db.insert("users", {
      auth_subject: identity.tokenIdentifier,
      email: normaliseEmail(identity.email),
      display_name: args.displayName ?? identity.name,
      initials: args.initials.trim().slice(0, 12) || "admin",
      roles: ["admin", "curator", "reviewer", "ra"],
      status: "active",
      created_at: now,
      updated_at: now,
    });
    return userId;
  },
});

export const bootstrapPendingInvites = mutation({
  args: {
    setupToken: v.string(),
    adminEmail: v.string(),
    adminInitials: v.optional(v.string()),
    adminDisplayName: v.optional(v.string()),
    raInvites: v.optional(
      v.array(
        v.object({
          email: v.string(),
          initials: v.optional(v.string()),
          displayName: v.optional(v.string()),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    requireSetupToken(args.setupToken);
    const existing = await ctx.db.query("users").first();
    if (existing !== null) {
      throw new Error("Project users already exist; use inviteUser instead.");
    }

    const adminEmail = normaliseEmail(args.adminEmail);
    if (adminEmail === undefined) {
      throw new Error("Admin email is required.");
    }

    const now = Date.now();
    const inserted = [];
    inserted.push(
      await ctx.db.insert("users", {
        email: adminEmail,
        display_name: args.adminDisplayName,
        initials: args.adminInitials?.trim().slice(0, 12) || "JB",
        roles: ["admin", "curator", "reviewer", "ra"],
        status: "pending",
        created_at: now,
        updated_at: now,
      }),
    );

    for (const invite of args.raInvites ?? []) {
      const email = normaliseEmail(invite.email);
      if (email === undefined || email === adminEmail) {
        continue;
      }
      inserted.push(
        await ctx.db.insert("users", {
          email,
          display_name: invite.displayName,
          initials: invite.initials?.trim().slice(0, 12) || email.slice(0, 2).toUpperCase(),
          roles: ["ra"],
          status: "pending",
          created_at: now,
          updated_at: now,
        }),
      );
    }

    return { inserted_user_count: inserted.length };
  },
});

export const inviteUser = mutation({
  args: {
    email: v.string(),
    initials: v.optional(v.string()),
    displayName: v.optional(v.string()),
    roles: v.array(projectRole),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx, ["admin"]);
    const email = normaliseEmail(args.email);
    if (email === undefined) {
      throw new Error("Email is required.");
    }
    if (args.roles.length === 0) {
      throw new Error("At least one role is required.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (existing !== null) {
      await ctx.db.patch(existing._id, {
        display_name: args.displayName ?? existing.display_name,
        initials: args.initials?.trim().slice(0, 12) || existing.initials,
        roles: args.roles,
        status: existing.status === "disabled" ? "disabled" : "pending",
        updated_at: now,
      });
      return existing._id;
    }

    return await ctx.db.insert("users", {
      email,
      display_name: args.displayName,
      initials: args.initials?.trim().slice(0, 12) || email.slice(0, 2).toUpperCase(),
      roles: args.roles,
      status: "pending",
      created_at: now,
      updated_at: now,
    });
  },
});

// admin-key-only user repair: patch roles on an existing user (preserving
// status, unlike inviteUser which resets active users to pending), or insert
// a pending invite when no row matches the email. run via CLI/dashboard.
export const adminUpsertUser = internalMutation({
  args: {
    email: v.string(),
    roles: v.array(projectRole),
    displayName: v.optional(v.string()),
    initials: v.optional(v.string()),
    // optional status override, e.g. to create an active service account
    // that never signs in; omitted = preserve existing, pending on insert
    status: v.optional(userStatus),
  },
  returns: v.object({ user_id: v.id("users"), created: v.boolean(), status: v.string() }),
  handler: async (ctx, args) => {
    const email = normaliseEmail(args.email);
    if (email === undefined) {
      throw new Error("Email is required.");
    }
    if (args.roles.length === 0) {
      throw new Error("At least one role is required.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (existing !== null) {
      await ctx.db.patch(existing._id, {
        roles: args.roles,
        display_name: args.displayName ?? existing.display_name,
        initials: args.initials?.trim().slice(0, 12) || existing.initials,
        status: args.status ?? existing.status,
        updated_at: now,
      });
      return { user_id: existing._id, created: false, status: args.status ?? existing.status };
    }

    const userId = await ctx.db.insert("users", {
      email,
      display_name: args.displayName,
      initials: args.initials?.trim().slice(0, 12) || email.slice(0, 2).toUpperCase(),
      roles: args.roles,
      status: args.status ?? "pending",
      created_at: now,
      updated_at: now,
    });
    return { user_id: userId, created: true, status: args.status ?? "pending" };
  },
});

export const claimInvite = mutation({
  args: {
    initials: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw new Error("Authentication required.");
    }

    // a workos session claims only the row an admin linked to its workos
    // user id: a pending row becomes active, an active one is left as it is.
    // no email is read, so nothing is bound here
    if (isWorkosIdentity(identity)) {
      const linked = await findUserForIdentity(ctx, identity);
      if (linked === null) {
        throw new Error("This WorkOS account is not linked to a project account yet. Ask the project lead to link it.");
      }
      if (linked.status === "active") {
        return linked._id;
      }
      if (linked.status !== "pending") {
        throw new Error("Authenticated user is not active in this project.");
      }
      await ctx.db.patch(linked._id, {
        display_name: linked.display_name ?? (identity.name?.trim() || undefined),
        initials: args.initials?.trim().slice(0, 12) || linked.initials,
        status: "active",
        updated_at: Date.now(),
      });
      return linked._id;
    }

    assertGoogleAccepted(identity);
    const active = await ctx.db
      .query("users")
      .withIndex("by_auth_subject", (q) => q.eq("auth_subject", identity.tokenIdentifier))
      .unique();
    if (active !== null) {
      return active._id;
    }

    const email = normaliseEmail(identity.email);
    if (email === undefined) {
      throw new Error("This invitation requires a verified email address.");
    }

    const invite = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (invite === null) {
      throw new Error("No pending project invitation found for this email.");
    }
    if (await workosManaged(ctx, invite)) {
      // a row linked to a workos account now or before: google takes it by
      // email only in the rollback window, and only with an email google
      // vouches for, never a row bound to another google account, a service
      // row or a disabled row
      if (!googleRollbackEnabled()) {
        throw new Error("This email's project account is linked to a WorkOS account. Ask the project lead.");
      }
      if (identity.emailVerified !== true) {
        throw new Error(`Google does not report ${email} as verified, so it cannot claim a project account.`);
      }
      if (invite.auth_subject !== undefined) {
        throw new Error("This email's project account is linked to another Google account. Ask the project lead.");
      }
      if (holdsServiceRole(invite) || invite.status === "disabled") {
        throw new Error("No pending project invitation found for this email.");
      }
    } else if (invite.status !== "pending") {
      // every other row: as before workos
      throw new Error("No pending project invitation found for this email.");
    }

    await ctx.db.patch(invite._id, {
      auth_subject: identity.tokenIdentifier,
      display_name: invite.display_name ?? identity.name,
      initials: args.initials?.trim().slice(0, 12) || invite.initials,
      status: "active",
      updated_at: Date.now(),
    });
    return invite._id;
  },
});

// whether a row is, or has been, linked to a workos account: it has a
// workos_subject, or user_auth_events records a link or unlink for it. an
// unlinked row stays workos-managed, so unlinking never reopens google's
// claim by email
async function workosManaged(ctx: MutationCtx, user: Doc<"users">): Promise<boolean> {
  if (user.workos_subject !== undefined) return true;
  const history = await ctx.db
    .query("user_auth_events")
    .withIndex("by_user", (q) => q.eq("user_id", user._id))
    .first();
  return history !== null;
}

// the user row an admin names by email, for the two linking mutations below
async function userByEmail(ctx: MutationCtx, rawEmail: string) {
  const email = normaliseEmail(rawEmail);
  if (email === undefined) {
    throw new Error("Email is required.");
  }
  const user = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  if (user === null) {
    throw new Error(`No project user has the email ${email}.`);
  }
  return { email, user };
}

function requireNote(note: string): string {
  const value = note.trim();
  if (!value) {
    throw new Error("A note saying why is required.");
  }
  return value;
}

// admin-key-only: links a person's workos account (its workos user id) to
// their row, ahead of their first workos sign-in. the step-2 linking script
// calls it for contributor rows; rows that review, curate or administer are
// linked by hand only, with handLinked: true, and a contributor's link is
// confirmed the same way when the row later gains such a role (called again
// with the same account and handLinked: true). each link is recorded in
// user_auth_events. it refuses a service row, a disabled row, a row already
// linked to another workos account, and a workos account already linked to
// another row. linking the same account again changes nothing
export const adminLinkWorkosSubject = internalMutation({
  args: {
    email: v.string(),
    workosSubject: v.string(),
    note: v.string(),
    handLinked: v.optional(v.boolean()),
  },
  returns: v.object({ user_id: v.id("users"), changed: v.boolean() }),
  handler: async (ctx, args) => {
    const { email, user } = await userByEmail(ctx, args.email);
    const subject = args.workosSubject.trim();
    if (!WORKOS_USER_ID.test(subject)) {
      throw new Error("workosSubject must be a WorkOS user ID (user_ followed by letters and digits).");
    }
    const note = requireNote(args.note);
    if (holdsServiceRole(user)) {
      throw new Error("Service accounts cannot be linked to a WorkOS account.");
    }
    if (user.status === "disabled") {
      throw new Error(`${email} is disabled, so it is not linked to a WorkOS account.`);
    }
    const handOnly = handLinkedRolesOf(user);
    if (handOnly.length > 0 && args.handLinked !== true) {
      throw new Error(`${email} holds the ${handOnly.join(", ")} role; link it by hand with handLinked: true.`);
    }
    if (user.workos_subject === subject) {
      // the same account again: nothing changes, unless this is the hand
      // verification a contributor's link needs once the row gains a
      // reviewer, curator, admin or pi role
      if (args.handLinked !== true) {
        return { user_id: user._id, changed: false };
      }
      const events = await ctx.db
        .query("user_auth_events")
        .withIndex("by_user", (q) => q.eq("user_id", user._id))
        .collect();
      if (events.some((event) => event.action === "link_workos" && event.workos_subject === subject && event.hand_linked === true)) {
        return { user_id: user._id, changed: false };
      }
      await ctx.db.insert("user_auth_events", {
        user_id: user._id,
        action: "link_workos",
        workos_subject: subject,
        note,
        hand_linked: true,
        created_at: Date.now(),
      });
      return { user_id: user._id, changed: true };
    }
    if (user.workos_subject !== undefined) {
      throw new Error(`${email} is already linked to another WorkOS account. Unlink it first.`);
    }
    const holder = await ctx.db
      .query("users")
      .withIndex("by_workos_subject", (q) => q.eq("workos_subject", subject))
      .unique();
    if (holder !== null) {
      throw new Error("That WorkOS account is already linked to another project user.");
    }
    const now = Date.now();
    await ctx.db.patch(user._id, { workos_subject: subject, updated_at: now });
    await ctx.db.insert("user_auth_events", {
      user_id: user._id,
      action: "link_workos",
      workos_subject: subject,
      note,
      ...(args.handLinked === true ? { hand_linked: true } : {}),
      created_at: now,
    });
    return { user_id: user._id, changed: true };
  },
});

// admin-key-only: removes a row's workos link, for a person who replaced
// their workos account. the row keeps its status and roles; the old account
// then reaches nothing, the replacement is linked with
// adminLinkWorkosSubject, and google still cannot claim the row by email
// outside the rollback window. recorded in user_auth_events
export const adminUnlinkWorkosSubject = internalMutation({
  args: {
    email: v.string(),
    note: v.string(),
  },
  returns: v.object({ user_id: v.id("users"), changed: v.boolean() }),
  handler: async (ctx, args) => {
    const { user } = await userByEmail(ctx, args.email);
    const note = requireNote(args.note);
    const previous = user.workos_subject;
    if (previous === undefined) {
      return { user_id: user._id, changed: false };
    }
    const now = Date.now();
    await ctx.db.patch(user._id, { workos_subject: undefined, updated_at: now });
    await ctx.db.insert("user_auth_events", {
      user_id: user._id,
      action: "unlink_workos",
      workos_subject: previous,
      note,
      created_at: now,
    });
    return { user_id: user._id, changed: true };
  },
});

export const listUsers = query({
  args: {
    status: v.optional(v.union(v.literal("active"), v.literal("pending"), v.literal("disabled"))),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx, ["admin"]);
    if (args.status !== undefined) {
      const status = args.status;
      return await ctx.db
        .query("users")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
    }
    return await ctx.db.query("users").collect();
  },
});