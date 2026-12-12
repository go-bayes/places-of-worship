// contributor batch-nomination intake queue:
// invited contributors upload a PDF or spreadsheet (CSV, XLSX, XLS) with a
// source and licence note. files are stored privately in Convex _storage with
// server-verified byte size and SHA-256; nothing enters place_changes or
// batch review until a reviewer or the lead triages and extracts the source.
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { chooseActorRole, requireUser, type ProjectRole } from "./lib/auth";
import {
  BATCH_ID_MAX,
  MAX_ACTIVE_NOMINATIONS_PER_AUTHOR,
  MAX_UPLOAD_URLS_PER_HOUR,
  TRIAGE_NOTE_MAX,
  UPLOAD_RATE_WINDOW_MS,
  UPLOAD_TOKEN_TTL_MS,
  validateBatchNominationText,
  validateUploadedBatchFile,
} from "./lib/batchNominations";
import { holdsPersonalDetail } from "./lib/placeChangeChecks";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";
import { pseudonymOf } from "./placeChanges";

const SIGNED_IN: readonly ProjectRole[] = ["ra", "reviewer", "pi", "curator", "admin"];
const REVIEWERS: readonly ProjectRole[] = ["reviewer", "pi"];

async function requireAccount(ctx: { db: any; auth: any }, roles: readonly ProjectRole[], expectedUserKey: string): Promise<Doc<"users">> {
  const user = await requireUser(ctx as never, roles);
  if (expectedUserKey !== pseudonymOf(user._id)) {
    throw new Error("This was opened by another account. Reload the page to continue as the account now signed in.");
  }
  return user;
}

async function requireReviewerOrg(ctx: { auth: any }): Promise<void> {
  const refusal = reviewerOrganisationRefusal((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
  if (refusal) throw new Error(refusal);
}

function nominationView(row: Doc<"batch_nominations">, includeAuthor: boolean) {
  return {
    nomination_id: row.nomination_id,
    ...(includeAuthor ? { author: pseudonymOf(row.author_user_id) } : {}),
    title: row.title,
    country_code: row.country_code ?? null,
    source_name: row.source_name,
    licence_note: row.licence_note,
    notes: row.notes ?? null,
    file_name: row.file_name,
    content_type: row.content_type,
    byte_size: row.byte_size,
    sha256: row.sha256,
    status: row.status,
    triage: row.triage
      ? {
          status: row.triage.status,
          by: pseudonymOf(row.triage.by),
          at: row.triage.at,
          note: row.triage.note,
          batch_id: row.triage.batch_id ?? null,
        }
      : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// step 1: signed-in contributor requests a single-use upload URL (bounded per
// author per hour so abandoned uploads cannot accumulate unchecked)
export const generateUploadUrl = mutation({
  args: { expectedUserKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAccount(ctx, SIGNED_IN, args.expectedUserKey);
    const now = Date.now();
    const recent = await ctx.db
      .query("batch_nomination_upload_requests")
      .withIndex("by_author_at", (q) => q.eq("author_user_id", user._id).gte("at", now - UPLOAD_RATE_WINDOW_MS))
      .collect();
    if (recent.length >= MAX_UPLOAD_URLS_PER_HOUR) {
      throw new Error(`Upload limit reached (${MAX_UPLOAD_URLS_PER_HOUR} upload requests per hour). Wait before uploading another file.`);
    }
    const mine = await ctx.db
      .query("batch_nominations")
      .withIndex("by_author", (q) => q.eq("author_user_id", user._id))
      .collect();
    const active = mine.filter((r) => r.status === "submitted" || r.status === "in_intake").length;
    if (active >= MAX_ACTIVE_NOMINATIONS_PER_AUTHOR) {
      throw new Error(`You already have ${MAX_ACTIVE_NOMINATIONS_PER_AUTHOR} active batch nominations waiting for intake. Wait for one to be triaged or withdraw one first.`);
    }
    await ctx.db.insert("batch_nomination_upload_requests", { author_user_id: user._id, at: now, used: false });
    const uploadUrl = await ctx.storage.generateUploadUrl();
    return { upload_url: uploadUrl };
  },
});

async function deleteBlobIfPresent(ctx: { db: any; storage: any }, storageId: Doc<"batch_nominations">["storage_id"]): Promise<void> {
  if (await ctx.db.system.get(storageId)) {
    await ctx.storage.delete(storageId);
  }
}

// step 2: after uploading bytes to storage, verify ownership (unattached
// storage_id created after an unconsumed upload request issued to this
// caller), then verify size, MIME type, and SHA-256 on the server. if
// validation fails on an owned fresh blob, delete it and return { ok: false }
// (rather than throwing) so Convex commits the deletion
export const submit = mutation({
  args: {
    expectedUserKey: v.string(),
    storageId: v.id("_storage"),
    fileName: v.string(),
    title: v.string(),
    countryCode: v.optional(v.string()),
    sourceName: v.string(),
    licenceNote: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAccount(ctx, SIGNED_IN, args.expectedUserKey);
    const meta = await ctx.db.system.get(args.storageId);
    if (!meta) {
      return { ok: false as const, error: "The uploaded file could not be found in storage. Upload the file again." };
    }

    // global uniqueness check across all authors: never attach or delete a
    // storage blob that belongs to any existing nomination
    const existingAny = await ctx.db
      .query("batch_nominations")
      .withIndex("by_storage_id", (q) => q.eq("storage_id", args.storageId))
      .first();
    if (existingAny) {
      return { ok: false as const, error: "That uploaded file is already attached to a nomination." };
    }

    // ownership proof: caller must hold an unconsumed upload request issued
    // within the TTL window before (or within clock skew of) the blob's
    // creation time, preventing any user from deleting another user's or a
    // system export's storage blob
    const now = Date.now();
    const recentTokens = await ctx.db
      .query("batch_nomination_upload_requests")
      .withIndex("by_author_at", (q) => q.eq("author_user_id", user._id).gte("at", now - UPLOAD_TOKEN_TTL_MS))
      .order("desc")
      .collect();
    const token = recentTokens.find((t) => t.used !== true && meta._creationTime >= t.at - 5000);
    if (!token) {
      return { ok: false as const, error: "Request a fresh upload URL before submitting this file." };
    }
    await ctx.db.patch(token._id, { used: true });

    const rejectAndDelete = async (error: string) => {
      await deleteBlobIfPresent(ctx, args.storageId);
      return { ok: false as const, error };
    };

    const mine = await ctx.db
      .query("batch_nominations")
      .withIndex("by_author", (q) => q.eq("author_user_id", user._id))
      .collect();
    const active = mine.filter((r) => r.status === "submitted" || r.status === "in_intake").length;
    if (active >= MAX_ACTIVE_NOMINATIONS_PER_AUTHOR) {
      return rejectAndDelete(`You already have ${MAX_ACTIVE_NOMINATIONS_PER_AUTHOR} active batch nominations waiting for intake.`);
    }

    const fileCheck = validateUploadedBatchFile({
      fileName: args.fileName,
      contentType: meta.contentType,
      byteSize: meta.size,
    });
    if (!fileCheck.ok) {
      return rejectAndDelete(fileCheck.error);
    }
    if (holdsPersonalDetail(fileCheck.fileName)) {
      return rejectAndDelete("The file name holds a personal detail (an email or telephone number). Rename the file before uploading.");
    }

    const textCheck = validateBatchNominationText({
      title: args.title,
      countryCode: args.countryCode,
      sourceName: args.sourceName,
      licenceNote: args.licenceNote,
      notes: args.notes,
    });
    if (!textCheck.ok) {
      return rejectAndDelete(textCheck.error);
    }
    for (const [label, value] of [["title", textCheck.title], ["source name", textCheck.sourceName], ["licence note", textCheck.licenceNote], ["notes", textCheck.notes ?? ""]] as const) {
      if (value && holdsPersonalDetail(value)) {
        return rejectAndDelete(`The ${label} holds a personal detail (an email, a telephone number or words about a person). Write it without the detail.`);
      }
    }

    const nominationId = `bn-${now}-${crypto.randomUUID().slice(0, 8)}`;
    await ctx.db.insert("batch_nominations", {
      nomination_id: nominationId,
      author_user_id: user._id,
      author_role: chooseActorRole(user, SIGNED_IN),
      title: textCheck.title,
      ...(textCheck.countryCode ? { country_code: textCheck.countryCode } : {}),
      source_name: textCheck.sourceName,
      licence_note: textCheck.licenceNote,
      ...(textCheck.notes ? { notes: textCheck.notes } : {}),
      file_name: fileCheck.fileName,
      content_type: fileCheck.contentType,
      byte_size: meta.size,
      sha256: meta.sha256,
      storage_id: args.storageId,
      status: "submitted",
      created_at: now,
      updated_at: now,
    });
    return {
      ok: true as const,
      nomination_id: nominationId,
      status: "submitted" as const,
      sha256: meta.sha256,
      byte_size: meta.size,
    };
  },
});

// the author withdraws a nomination before intake begins; removes the stored blob
export const withdraw = mutation({
  args: { expectedUserKey: v.string(), nominationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAccount(ctx, SIGNED_IN, args.expectedUserKey);
    const row = await ctx.db
      .query("batch_nominations")
      .withIndex("by_nomination_id", (q) => q.eq("nomination_id", args.nominationId))
      .unique();
    if (!row) throw new Error(`Batch nomination ${args.nominationId} does not exist.`);
    if (row.author_user_id !== user._id) throw new Error("Only the author withdraws a batch nomination.");
    if (row.status !== "submitted") throw new Error(`Batch nomination ${args.nominationId} is ${row.status}; only a submitted nomination can be withdrawn.`);
    await ctx.db.patch(row._id, { status: "withdrawn", updated_at: Date.now() });
    await deleteBlobIfPresent(ctx, row.storage_id);
    return { nomination_id: row.nomination_id, status: "withdrawn" as const };
  },
});

// caller's own batch nominations, newest first
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const rows = await ctx.db
      .query("batch_nominations")
      .withIndex("by_author", (q) => q.eq("author_user_id", user._id))
      .order("desc")
      .take(100);
    return { nominations: rows.map((r) => nominationView(r, false)) };
  },
});

// reviewers and the lead see all nominated batches in the intake queue
export const list = query({
  args: {
    status: v.optional(v.union(
      v.literal("submitted"),
      v.literal("in_intake"),
      v.literal("queued_for_review"),
      v.literal("declined"),
      v.literal("withdrawn"),
    )),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx, REVIEWERS);
    const rows = args.status
      ? await ctx.db
          .query("batch_nominations")
          .withIndex("by_status", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(200)
      : (await ctx.db.query("batch_nominations").order("desc").take(200));
    return { nominations: rows.map((r) => nominationView(r, true)) };
  },
});

// reviewers and the lead obtain the Convex storage capability URL for
// extraction; note that Convex storage URLs are unauthenticated while the blob
// exists, so they are issued only to MFA-verified reviewers and the lead, and
// blobs are deleted when a nomination is withdrawn or declined
export const downloadUrl = query({
  args: { nominationId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, REVIEWERS);
    await requireReviewerOrg(ctx);
    const row = await ctx.db
      .query("batch_nominations")
      .withIndex("by_nomination_id", (q) => q.eq("nomination_id", args.nominationId))
      .unique();
    if (!row) throw new Error(`Batch nomination ${args.nominationId} does not exist.`);
    if (row.status === "withdrawn" || row.status === "declined") {
      throw new Error(`This batch nomination was ${row.status} and its file was removed.`);
    }
    const url = await ctx.storage.getUrl(row.storage_id);
    if (!url) throw new Error("The stored file is no longer available.");
    return { nomination_id: row.nomination_id, file_name: row.file_name, sha256: row.sha256, url };
  },
});

// reviewers and the lead record intake triage (in_intake, queued_for_review, declined);
// declining a nomination removes its stored blob from Convex storage
export const triage = mutation({
  args: {
    expectedUserKey: v.string(),
    nominationId: v.string(),
    status: v.union(v.literal("in_intake"), v.literal("queued_for_review"), v.literal("declined")),
    note: v.string(),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAccount(ctx, REVIEWERS, args.expectedUserKey);
    await requireReviewerOrg(ctx);
    const note = args.note.trim();
    if (note.length < 3 || note.length > TRIAGE_NOTE_MAX) {
      throw new Error(`Triage note must be between 3 and ${TRIAGE_NOTE_MAX} characters.`);
    }
    if (holdsPersonalDetail(note)) {
      throw new Error("The triage note holds a personal detail (an email, a telephone number or words about a person). Write it without the detail.");
    }
    const batchId = args.batchId?.trim() || undefined;
    if (batchId && (batchId.length > BATCH_ID_MAX || !/^[A-Za-z0-9_.:-]+$/.test(batchId))) {
      throw new Error("Batch identifier may hold only letters, digits, hyphens, underscores, dots, and colons.");
    }
    const row = await ctx.db
      .query("batch_nominations")
      .withIndex("by_nomination_id", (q) => q.eq("nomination_id", args.nominationId))
      .unique();
    if (!row) throw new Error(`Batch nomination ${args.nominationId} does not exist.`);
    if (row.status === "withdrawn" || row.status === "declined") {
      throw new Error(`A ${row.status} nomination's file was removed and cannot be triaged.`);
    }
    const now = Date.now();
    await ctx.db.patch(row._id, {
      status: args.status,
      triage: { status: args.status, by: user._id, at: now, note, ...(batchId ? { batch_id: batchId } : {}) },
      updated_at: now,
    });
    if (args.status === "declined") {
      await deleteBlobIfPresent(ctx, row.storage_id);
    }
    return { nomination_id: row.nomination_id, status: args.status };
  },
});
