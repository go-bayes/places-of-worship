// prospective contributor waitlist: records an email address for verification
// once the contributor workspace opens to new accounts.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser, type ProjectRole } from "./lib/auth";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";

const LEAD_ROLES: readonly ProjectRole[] = ["pi", "admin"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_MAX = 254;
const NOTE_MAX = 300;
const GLOBAL_HOURLY_CAP = 200;
const ONE_HOUR_MS = 60 * 60 * 1000;

export const register = mutation({
  args: {
    email: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    if (!email || email.length > EMAIL_MAX || !EMAIL_RE.test(email)) {
      return { ok: false as const, error: "Enter a valid email address." };
    }
    const rawNote = typeof args.note === "string" ? args.note.trim() : "";
    if (rawNote.length > NOTE_MAX) {
      return { ok: false as const, error: `Keep the note to ${NOTE_MAX} characters or fewer.` };
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("contributor_interest")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (existing) {
      // update silently without revealing whether the address was already stored
      await ctx.db.patch(existing._id, {
        ...(rawNote ? { note: rawNote } : {}),
        updated_at: now,
      });
      return { ok: true as const };
    }
    const recent = await ctx.db
      .query("contributor_interest")
      .withIndex("by_created_at", (q) => q.gte("created_at", now - ONE_HOUR_MS))
      .take(GLOBAL_HOURLY_CAP);
    if (recent.length >= GLOBAL_HOURLY_CAP) {
      return { ok: false as const, error: "Too many requests right now. Please try again later." };
    }
    await ctx.db.insert("contributor_interest", {
      email,
      ...(rawNote ? { note: rawNote } : {}),
      created_at: now,
      updated_at: now,
    });
    return { ok: true as const };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx, LEAD_ROLES);
    const refusal = reviewerOrganisationRefusal((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
    if (refusal) throw new Error(refusal);
    const rows = await ctx.db
      .query("contributor_interest")
      .withIndex("by_created_at")
      .order("desc")
      .take(500);
    return rows.map((row) => ({
      id: row._id,
      email: row.email,
      note: row.note ?? "",
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  },
});
