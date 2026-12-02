import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  MEDIUM_TEXT_MAX,
  SHORT_TEXT_MAX,
  URL_OR_FILE_MAX,
  assertMaxString,
} from "./limits.ts";
import { sha256 } from "./sha256.ts";
import { evidenceDateFields } from "./limits.ts";
import { isCaptureSource } from "./partialDates.ts";

// collapses case and runs of whitespace so a retyped title finds the same
// register row
export function normalizeTitleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

// single home for the source#locator idempotency convention used by batch
// import; portal citations deliberately do not join this keyspace (jb 2026-09-01)
export function sourceClaimKey(title: string, locator: string): string {
  return `${title}#${locator}`;
}

// a register id is derived, not random: the same title key in the same
// country scope always yields the same id, so re-creation is idempotent
export function makeSourceId(titleKey: string, countryCode?: string): string {
  const scope = (countryCode ?? "global").toLowerCase();
  return `src:${scope}:${sha256(`${scope}:${titleKey}`).slice(0, 16)}`;
}

export function assertRealSourceTitle(title: string): void {
  if (!title.trim() || /^n\/?a$/i.test(title.trim())) {
    throw new Error("Every source needs a real title.");
  }
}

export interface SourceRecordInput {
  title: string;
  provider?: string;
  url?: string;
  archive_ref?: string;
  licence?: string;
  publication_date?: string;
  consulted_date?: string;
  access_limits?: string;
  notes?: string;
}

export function assertSourceRecordLimits(record: SourceRecordInput): void {
  assertMaxString("source title", record.title, MEDIUM_TEXT_MAX);
  assertMaxString("provider", record.provider, SHORT_TEXT_MAX);
  assertMaxString("source URL", record.url, URL_OR_FILE_MAX);
  assertMaxString("archive reference", record.archive_ref, MEDIUM_TEXT_MAX);
  assertMaxString("licence", record.licence, SHORT_TEXT_MAX);
  assertMaxString("publication date", record.publication_date, SHORT_TEXT_MAX);
  assertMaxString("consulted date", record.consulted_date, SHORT_TEXT_MAX);
  assertMaxString("access limits", record.access_limits, MEDIUM_TEXT_MAX);
  assertMaxString("notes", record.notes, MEDIUM_TEXT_MAX);
}

// resolves a cited register source; a citation may name only an active row,
// and a locator means nothing without a picked source
export async function resolveCitedSource(
  ctx: QueryCtx | MutationCtx,
  sourceId: string | undefined,
  sourceLocator: string | undefined,
): Promise<Doc<"sources"> | null> {
  if (sourceId === undefined || sourceId.trim() === "") {
    if (sourceLocator !== undefined && sourceLocator.trim() !== "") {
      throw new Error("A source locator needs a picked register source.");
    }
    return null;
  }
  assertMaxString("source id", sourceId, SHORT_TEXT_MAX);
  assertMaxString("source locator", sourceLocator, SHORT_TEXT_MAX);
  const row = await ctx.db
    .query("sources")
    .withIndex("by_source_id", (q) => q.eq("source_id", sourceId))
    .unique();
  if (row === null || row.status !== "active") {
    throw new Error("The cited source is not in the register. Clear the picked source and cite it by title instead.");
  }
  return row;
}

// deep-time stage 1: a documentary source date before 1000 rests on the
// source being documentary. a record that cites a register source which is
// imagery or a field observation keeps its source date in 1000 to 2100. the
// check runs on a first submission or activation (before is null) and on any
// write that sets the record's source date, source type, citation or the
// confirmation of its source date
type CitingRecord = {
  source_date_or_capture_date?: string;
  source_type?: string;
  source_id?: string;
  observation_contract_version?: string;
  confirmed_dates?: readonly { date: string; confirmed_by: string }[];
};
// the confirmer the record lists for its own source date, read as the date
// rules read it (a capture timestamp by its day), or ""
function sourceDateConfirmer(record: CitingRecord): string {
  const date = evidenceDateFields(record as Parameters<typeof evidenceDateFields>[0]).find((field) => field.key !== "lifecycle_date")?.value ?? "";
  return (record.confirmed_dates ?? []).find((entry) => entry.date === date)?.confirmed_by ?? "";
}
export async function assertCitedSourcePurpose(
  ctx: QueryCtx | MutationCtx,
  before: CitingRecord | null,
  record: CitingRecord,
): Promise<void> {
  const keys = ["source_date_or_capture_date", "source_type", "source_id", "observation_contract_version"] as const;
  if (before !== null && keys.every((key) => before[key] === record[key]) && sourceDateConfirmer(before) === sourceDateConfirmer(record)) return;
  const sourceId = record.source_id?.trim();
  if (!sourceId) return;
  const early = evidenceDateFields(record as Parameters<typeof evidenceDateFields>[0])
    .some((field) => field.key === "source_date:documentary" && Number(field.value.slice(0, 4)) < 1000);
  if (!early) return;
  const cited = await ctx.db.query("sources").withIndex("by_source_id", (q) => q.eq("source_id", sourceId)).unique();
  if (cited !== null && isCaptureSource(cited.source_type)) {
    throw new Error("The cited source is imagery or a field observation, so its date is a capture date: use YYYY, YYYY-MM, or YYYY-MM-DD from 1000 to 2100.");
  }
}
