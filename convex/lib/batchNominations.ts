// pure rules and schema for contributor batch nominations:
// invited contributors can upload a PDF or spreadsheet (CSV, XLSX, XLS)
// with a source and licence note into a private intake queue. extraction
// and licence review run before any cards enter batch review; nothing here
// writes directly to places or place_changes.
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { readsAsContactDetail } from "./contactDetail";

export const MAX_BATCH_NOMINATION_BYTES = 25 * 1024 * 1024;
export const MAX_ACTIVE_NOMINATIONS_PER_AUTHOR = 20;
export const MAX_UPLOAD_URLS_PER_HOUR = 10;
export const UPLOAD_RATE_WINDOW_MS = 60 * 60 * 1000;
export const UPLOAD_TOKEN_TTL_MS = 15 * 60 * 1000;
export const TITLE_MAX = 160;
export const SOURCE_NAME_MAX = 200;
export const LICENCE_NOTE_MAX = 500;
export const NOTES_MAX = 1000;
export const FILE_NAME_MAX = 180;
export const TRIAGE_NOTE_MAX = 500;
export const BATCH_ID_MAX = 120;

export const NOMINATION_STATUSES = ["submitted", "in_intake", "queued_for_review", "declined", "withdrawn"] as const;
export type NominationStatus = (typeof NOMINATION_STATUSES)[number];
export const TRIAGE_STATUSES = ["in_intake", "queued_for_review", "declined"] as const;
export type TriageStatus = (typeof TRIAGE_STATUSES)[number];

const EXTENSION_MIME_ALLOWLIST: Record<string, readonly string[]> = {
  pdf: ["application/pdf"],
  csv: ["text/csv", "application/csv", "text/plain", "application/vnd.ms-excel"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  xls: ["application/vnd.ms-excel", "application/octet-stream"],
};

export const ALLOWED_EXTENSIONS = Object.keys(EXTENSION_MIME_ALLOWLIST) as readonly string[];

export function sanitiseFileName(raw: string): string {
  const base = raw.trim().replace(/^.*[\\/]/, "").replace(/[\u0000-\u001f\u007f]/g, "");
  return base.slice(0, FILE_NAME_MAX);
}

export function extensionOf(fileName: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  return m ? m[1]!.toLowerCase() : "";
}

// validates file name, extension, stored byte size, and stored content type;
// returns null on success or a plain-language refusal reason
export function validateUploadedBatchFile(input: {
  fileName: string;
  contentType?: string | null;
  byteSize: number;
}): { ok: true; fileName: string; contentType: string } | { ok: false; error: string } {
  const fileName = sanitiseFileName(input.fileName);
  if (!fileName || fileName.length < 3) {
    return { ok: false, error: "File name is required (PDF, CSV, XLSX, or XLS)." };
  }
  if (readsAsContactDetail(fileName)) {
    return { ok: false, error: "The file name holds a personal detail (an email or telephone number). Rename the file before uploading." };
  }
  const ext = extensionOf(fileName);
  const allowedMimes = EXTENSION_MIME_ALLOWLIST[ext];
  if (!allowedMimes) {
    return { ok: false, error: "Only PDF, CSV, XLSX, and XLS files are accepted for batch nominations." };
  }
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, error: "The uploaded file is empty." };
  }
  if (input.byteSize > MAX_BATCH_NOMINATION_BYTES) {
    return { ok: false, error: "Files must be 25 MB or smaller." };
  }
  const mime = (input.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  // browsers sometimes omit content-type on CSV/XLSX uploads; when supplied,
  // it must match the extension's allowlist
  if (mime && !allowedMimes.includes(mime)) {
    return { ok: false, error: `The file type (${mime}) does not match .${ext}. Upload a PDF, CSV, XLSX, or XLS file.` };
  }
  return { ok: true, fileName, contentType: mime || allowedMimes[0]! };
}

export function validateBatchNominationText(input: {
  title: string;
  countryCode?: string;
  sourceName: string;
  licenceNote: string;
  notes?: string;
}): { ok: true; title: string; countryCode?: string; sourceName: string; licenceNote: string; notes?: string } | { ok: false; error: string } {
  const title = input.title.trim();
  const sourceName = input.sourceName.trim();
  const licenceNote = input.licenceNote.trim();
  const notes = input.notes?.trim() || undefined;
  const ccRaw = input.countryCode?.trim().toUpperCase() || undefined;

  if (title.length < 3 || title.length > TITLE_MAX) {
    return { ok: false, error: `Title must be between 3 and ${TITLE_MAX} characters.` };
  }
  if (sourceName.length < 3 || sourceName.length > SOURCE_NAME_MAX) {
    return { ok: false, error: `Source name must be between 3 and ${SOURCE_NAME_MAX} characters.` };
  }
  if (licenceNote.length < 3 || licenceNote.length > LICENCE_NOTE_MAX) {
    return { ok: false, error: `Licence and permission note must be between 3 and ${LICENCE_NOTE_MAX} characters.` };
  }
  if (notes && notes.length > NOTES_MAX) {
    return { ok: false, error: `Notes must be ${NOTES_MAX} characters or fewer.` };
  }
  if (ccRaw && !/^[A-Z]{2}$/.test(ccRaw)) {
    return { ok: false, error: "Country code must be a two-letter ISO code (for example NZ or VU), or left blank." };
  }
  for (const [label, value] of [["title", title], ["source name", sourceName], ["licence note", licenceNote], ["notes", notes ?? ""]] as const) {
    if (value && readsAsContactDetail(value)) {
      return { ok: false, error: `The ${label} holds a personal detail (an email, a telephone number or words about a person). Write it without the detail.` };
    }
  }
  return { ok: true, title, ...(ccRaw ? { countryCode: ccRaw } : {}), sourceName, licenceNote, ...(notes ? { notes } : {}) };
}

export const batchNominationTables = {
  batch_nomination_upload_requests: defineTable({
    author_user_id: v.id("users"),
    at: v.number(),
    used: v.optional(v.boolean()),
  }).index("by_author_at", ["author_user_id", "at"]),
  batch_nominations: defineTable({
    nomination_id: v.string(),
    author_user_id: v.id("users"),
    author_role: v.string(),
    title: v.string(),
    country_code: v.optional(v.string()),
    source_name: v.string(),
    licence_note: v.string(),
    notes: v.optional(v.string()),
    file_name: v.string(),
    content_type: v.string(),
    byte_size: v.number(),
    sha256: v.string(),
    storage_id: v.id("_storage"),
    status: v.union(
      v.literal("submitted"),
      v.literal("in_intake"),
      v.literal("queued_for_review"),
      v.literal("declined"),
      v.literal("withdrawn"),
    ),
    triage: v.optional(v.object({
      status: v.union(v.literal("in_intake"), v.literal("queued_for_review"), v.literal("declined")),
      by: v.id("users"),
      at: v.number(),
      note: v.string(),
      batch_id: v.optional(v.string()),
    })),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_nomination_id", ["nomination_id"])
    .index("by_storage_id", ["storage_id"])
    .index("by_author", ["author_user_id", "created_at"])
    .index("by_status", ["status", "created_at"]),
};
