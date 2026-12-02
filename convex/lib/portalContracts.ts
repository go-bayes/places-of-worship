// contracts shared by the portal's definition 0.1.7 work: the types of the
// v2 period fields, the signatures of the derivation, identity and registry
// functions that other modules implement, and the row shapes of the new
// export files. the export rows follow one rule: the place registry's
// site_id is the unit every count is taken over (docs/development/frozen-exports.md,
// "Counting unit"). the helpers at the end check that rule.
import type { Infer, ObjectType } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type {
  assignLinkCommunityArgs,
  communityRole,
  asyncBasis,
  communityType,
  criteriaAssessment,
  definitionStamp,
  derivedLinkStatus,
  establishedBasis,
  functionChainDateInput,
  groupingBasis,
  identityDecision,
  identityFinding,
  linkYearStatus,
  occupancyCardKind,
  occupancyCoverage,
  occupancyLinkInput,
  occupancyOccurrence,
  occupancySourceKind,
  participationMode,
  placeLinkInput,
  placeLinkType,
  placeRefKind,
  placeStatus,
  recordBridgeArgs,
  rejectionKind,
  targetYearBasis,
  targetYearStatus,
} from "../model";
import type { ProposedRules } from "./definitionRules.ts";
import type { FunctionChainInput } from "./functionChain.ts";
import type { OccupancySegment, UseLevel } from "./occupancies.ts";

// enum types, read from the validators in convex/model.ts
export type CardKind = Infer<typeof occupancyCardKind>;
export type Occurrence = Infer<typeof occupancyOccurrence>;
export type EstablishedBasis = Infer<typeof establishedBasis>;
export type Coverage = Infer<typeof occupancyCoverage>;
export type SourceKind = Infer<typeof occupancySourceKind>;
export type LinkYearStatus = Infer<typeof linkYearStatus>;
export type CommunityRole = Infer<typeof communityRole>;
export type ParticipationMode = Infer<typeof participationMode>;
export type AsyncBasis = Infer<typeof asyncBasis>;
export type GroupingBasis = Infer<typeof groupingBasis>;
export type OccupancyLinkInput = Infer<typeof occupancyLinkInput>;
export type IdentityDecision = Infer<typeof identityDecision>;
export type IdentityFinding = Infer<typeof identityFinding>;
export type PlaceLinkType = Infer<typeof placeLinkType>;
export type PlaceLinkInput = Infer<typeof placeLinkInput>;
export type CriteriaAssessment = Infer<typeof criteriaAssessment>;
export type RejectionKind = Infer<typeof rejectionKind>;
export type CommunityType = Infer<typeof communityType>;
export type PlaceStatus = Infer<typeof placeStatus>;
export type PlaceRefKind = Infer<typeof placeRefKind>;
export type TargetYearStatus = Infer<typeof targetYearStatus>;
export type TargetYearBasis = Infer<typeof targetYearBasis>;
export type DefinitionStampValue = Infer<typeof definitionStamp>;
export type DerivedLinkStatus = Infer<typeof derivedLinkStatus>;
export type ChainDate = Infer<typeof functionChainDateInput>;
export type RecordBridgeArgs = ObjectType<typeof recordBridgeArgs>;
export type AssignLinkCommunityArgs = ObjectType<typeof assignLinkCommunityArgs>;

// segments with no link_id (every occupancy_v1 segment) form one unnamed
// link, keyed by this value in the derivation. it is never stored
export const LEGACY_LINK_KEY = "v1";
export function linkKeyOf(segment: Pick<OccupancySegment, "link_id">): string {
  return segment.link_id ?? LEGACY_LINK_KEY;
}

// ---- derivation v4 (convex/lib/occupancies.ts) ----

// the claim class of a segment: EST, worship took place as established
// practice (also every v1 segment); OCC, worship took place, not shown
// established; OTHER, the source shows worship did not take place (site
// evidence); SILENT, the source does not say
export type SegmentClass = "EST" | "OCC" | "OTHER" | "SILENT";
export type SegmentClassFn = (segment: Pick<OccupancySegment, "contract_version" | "occurrence" | "established_basis">) => SegmentClass;

// how year Y relates to a segment whose bounds contain it; null when Y lies
// outside the segment's bounds
export type TemporalRelation =
  | "START_YEAR" | "END_YEAR"
  | "START_WINDOW" | "END_WINDOW"
  | "START_UNBOUNDED" | "END_UNBOUNDED"
  | "CORE";
export type TemporalRelationFn = (segment: OccupancySegment, year: number) => TemporalRelation | null;

// what a link contributes to the place's site-level evidence for a year
export type SiteClaim = "founded" | "reopened" | "closed" | "gap" | "other_purposes_only";

export type Bridgeable = { link_id: string; from_year: number; to_year: number; gap_years: number };
export type ActiveBridge = Bridgeable & { status: "active" | "stale" };

export type LinkYearResult = {
  link_id: string;
  link_status: LinkYearStatus;
  rule_id: string;
  use_level?: UseLevel;
  basis?: "bridged";
  gap_years?: number;
  site_claim?: SiteClaim;
  bridgeable?: Bridgeable;
  occupancy_ids: string[];
};
export type DeriveLinkYearInput = {
  link_id: string;
  // the link's own segments, and every segment of the place (an OTHER
  // segment of any link blocks a bridge)
  linkSegments: readonly OccupancySegment[];
  allSegments: readonly OccupancySegment[];
  year: number;
  bridges: readonly ActiveBridge[];
  rules?: ProposedRules;
};
export type DeriveLinkYearFn = (input: DeriveLinkYearInput) => LinkYearResult;

export type PlaceYearStatus = "present" | "absent" | "uncertain" | "unknown";
export type PlaceYearResult = {
  target_year: number;
  derived_status: PlaceYearStatus;
  rule_id: string;
  use_level?: UseLevel;
  basis?: "bridged";
  gap_years?: number;
  link_statuses: LinkYearResult[];
  // null when any link in use is unnamed (every v1 record)
  communities_in_use: number | null;
  // the gap a bridge applies to when a bridged link makes the year present,
  // else the first eligible gap; every eligible gap, one per link, when
  // there are several, so the reviewer can choose which to bridge
  bridgeable?: Bridgeable;
  bridgeable_gaps?: Bridgeable[];
};
export type RollUpPlaceYearInput = {
  year: number;
  links: readonly LinkYearResult[];
  // site-level not-in-use evidence for the year, or null
  siteNotInUse: SiteClaim | null;
  hasAnySegment: boolean;
  // link keys that carry a community label or a community_id
  namedLinks: ReadonlySet<string>;
  rules?: ProposedRules;
};
// null when the place has no segment at all: the year stays not_assessed
export type RollUpPlaceYearFn = (input: RollUpPlaceYearInput) => PlaceYearResult | null;

// ---- identity (convex/lib/identityFindings.ts, convex/lib/identityLinks.ts) ----

export type IdentityPassageKind = "resumption" | "move" | "community_change";
export type IdentityPassage = {
  // stable for the same segments, links and chain, so a finding can name it
  passage_key: string;
  kind: IdentityPassageKind;
  passage_date: ChainDate;
  link_ids: string[];
  occupancy_ids: string[];
};
export type ListIdentityPassagesFn = (
  segments: readonly OccupancySegment[],
  links: readonly OccupancyLinkInput[],
  chain: FunctionChainInput | undefined,
) => IdentityPassage[];

// refuses a missing required link type or a type the basis does not allow
export type AssertPlaceLinksFn = (decision: IdentityDecision, links: readonly PlaceLinkInput[]) => void;

// ---- place registry (convex/lib/placeRegistry.ts) ----

export type ResolvedPlace = {
  site_id: string;
  // reused: the task's place, or the one place its link names; minted: a
  // new pow: id; grandfathered: the task's own map ref became the site_id
  outcome: "reused" | "minted" | "grandfathered";
};
export type ResolveOrMintPlaceFn = (ctx: MutationCtx, task: Doc<"tasks">, acceptanceId: string) => Promise<ResolvedPlace>;

// a minted site_id: "pow:" and 26 base32 characters
export const MINTED_SITE_ID_PATTERN = /^pow:[a-z2-7]{26}$/;

// ---- export rows (pow-export-bundle.v2) ----

// the unit of every count: one place of worship is one site_id
export const PLACE_COUNT_UNIT = "site_id";

// place_year_states.jsonl: exactly one row for each active site_id and each
// target year of the bundle's country. a year with no confirmed or
// overridden status is written not_assessed, so the file is a full grid and
// counting distinct site_id gives the number of places
export type PlaceYearStateRow = {
  site_id: string;
  map_ref: string | null;
  task_id: string;
  country_code: string;
  target_year: number;
  status: TargetYearStatus;
  basis: TargetYearBasis | null;
  use_level: UseLevel | null;
  gap_years: number | null;
  rule_id: string | null;
  link_statuses: DerivedLinkStatus[];
  communities_in_use: number | null;
  derivation_version: string | null;
  definition_stamp: DefinitionStampValue | null;
};

// community_use_links.jsonl: one row per link, with the link status for
// each target year. a link is not a place: never count these rows as places
export type CommunityUseLinkRow = {
  site_id: string;
  task_id: string;
  parent_draft_id: string;
  link_id: string;
  community_id: string | null;
  community_label: string | null;
  community_role: CommunityRole | null;
  participation_mode: ParticipationMode | null;
  async_basis: AsyncBasis | null;
  space_label: string | null;
  organising_body_label: string | null;
  worship_form_label: string | null;
  tradition_label: string | null;
  grouping_basis: GroupingBasis | null;
  link_status_by_year: Record<string, LinkYearStatus>;
};

// place_links.jsonl: one row per typed link, read from from_site_id to the
// other place
export type PlaceLinkRow = {
  place_link_id: string;
  review_decision_id: string;
  task_id: string;
  from_site_id: string;
  from_ref: string;
  to_ref: string;
  to_site_id: string | null;
  link_type: PlaceLinkType;
  start: ChainDate | null;
  end: ChainDate | null;
  note: string | null;
};

// place_registry.jsonl: one row per site_id, retired ids included with the
// ids that replace them
export type PlaceRegistryRow = {
  site_id: string;
  status: PlaceStatus;
  replaced_by: string[];
  refs: { ref: string; ref_kind: PlaceRefKind }[];
  // null unless the minting task is a clear task of the bundle
  minted_from_task_id: string | null;
  created_at: number;
};

// site ids never contain "|" (identityLinks.ts and MINTED_SITE_ID_PATTERN)
function placeYearKey(row: { site_id: string; target_year: number }): string {
  return row.site_id + "|" + row.target_year;
}

// refuses a place-year file that is not exactly one row for each active
// site_id and each target year, or that carries a retired site_id
export function assertPlaceYearGrid(
  rows: readonly Pick<PlaceYearStateRow, "site_id" | "target_year">[],
  registry: readonly Pick<PlaceRegistryRow, "site_id" | "status">[],
  targetYears: readonly number[],
): void {
  const active = new Set(registry.filter((p) => p.status === "active").map((p) => p.site_id));
  const retired = new Set(registry.filter((p) => p.status === "retired").map((p) => p.site_id));
  const years = new Set(targetYears);
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const row of rows) {
    const key = placeYearKey(row);
    if (seen.has(key)) problems.push(`${row.site_id} has more than one row for ${row.target_year}`);
    seen.add(key);
    if (retired.has(row.site_id)) problems.push(`${row.site_id} is retired; its years belong to the places that replace it`);
    else if (!active.has(row.site_id)) problems.push(`${row.site_id} is not in the place registry`);
    if (!years.has(row.target_year)) problems.push(`${row.site_id} has a row for ${row.target_year}, which is not a target year`);
  }
  for (const siteId of active) {
    for (const year of years) {
      if (!seen.has(placeYearKey({ site_id: siteId, target_year: year }))) problems.push(`${siteId} has no row for ${year}`);
    }
  }
  if (problems.length > 0) throw new Error(`place_year_states breaks the one-row-per-place-year rule: ${problems.slice(0, 10).join("; ")}`);
}

// refuses a place-level file (the wide csv, the registry) with two rows for
// one site_id
export function assertOneRowPerPlace(rows: readonly { site_id: string }[]): void {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.site_id)) repeated.add(row.site_id);
    seen.add(row.site_id);
  }
  if (repeated.size > 0) throw new Error(`more than one row for site_id ${[...repeated].sort().slice(0, 10).join(", ")}`);
}

// the number of places with a given status in each year: distinct site_id
// values, never rows, tasks, osm objects or communities
export function countPlacesByYear(
  rows: readonly Pick<PlaceYearStateRow, "site_id" | "target_year" | "status">[],
  status: TargetYearStatus = "present",
): Map<number, number> {
  const sites = new Map<number, Set<string>>();
  for (const row of rows) {
    if (row.status !== status) continue;
    const set = sites.get(row.target_year) ?? new Set<string>();
    set.add(row.site_id);
    sites.set(row.target_year, set);
  }
  return new Map([...sites.entries()].sort((a, b) => a[0] - b[0]).map(([year, set]) => [year, set.size]));
}
