// pow-export-bundle.v2 (docs/development/frozen-exports.md): the
// place-level rows of a bundle, built from rows the exporter has already
// read. pure, so the counting rules are tested without a database. the place registry's site_id is the unit of every
// count: each active place has one wide row and one row per target year in
// place_year_states.jsonl, however many tasks, osm objects or communities
// it carries.
import type { Doc } from "../_generated/dataModel";
import type {
  CommunityUseLinkRow,
  DefinitionStampValue,
  LinkYearStatus,
  PlaceLinkRow,
  PlaceRegistryRow,
  PlaceYearStateRow,
  TargetYearBasis,
  TargetYearStatus,
} from "./portalContracts";
import type { UseLevel } from "./occupancies";
import { wideTargetYearStatuses } from "./exportEligibility";
import { MINTED_SITE_ID_PATTERN } from "./portalContracts";
// the legal standing in a year is read with the dated-claim function the
// review pane uses, so the export and the reviewer see the same standing
import { legalStandingForYear } from "./historicalClaims";

// a task's place in the registry, as the exporter read it: the place, its
// refs, and the map ref the task itself carries
export type TaskPlace = {
  place: Pick<Doc<"places">, "site_id" | "status" | "replaced_by" | "minted_from_task_id" | "created_at"> & { replaces?: string[] };
  refs: Pick<Doc<"place_refs">, "ref" | "ref_kind">[];
  // for a retired source read while following a lineage: whether a task
  // registered under it was ever accepted with clear evidence, so its own
  // site_id was public or could have been (siteIdPublicByForm settles the
  // other ids without a read)
  id_cleared?: boolean;
};

// one task's export inputs: its authority decision, acceptance and draft,
// and the rows that hang off that draft
export type TaskExportInput = {
  task: Pick<Doc<"tasks">, "task_id" | "country_code">;
  map_ref: string | null;
  place: TaskPlace | null;
  decision: Pick<Doc<"review_decisions">, "review_decision_id" | "identity_decision" | "definition_stamp" | "created_at">;
  acceptance_created_at: number | null;
  draft: Doc<"evidence_drafts">;
  derived_states: Doc<"derived_target_year_states">[];
  occupancies: Pick<Doc<"site_occupancies">, "privacy_flag" | "link_id">[];
  claims: Doc<"historical_claims">[];
  occupancy_links: Doc<"occupancy_links">[];
  place_links: Doc<"place_links">[];
  // to_ref of each place link, resolved to the one place it names
  to_site_ids: Record<string, string | null>;
  // the refs the task itself carries (its task id, map site id, osm object,
  // candidate id and source record): the only refs a public registry row
  // may list
  own_refs: Pick<Doc<"place_refs">, "ref" | "ref_kind">[];
  // the places this task's place replaced by a split, as read: the retired
  // source enters the registry file beside its successor, so a bundle that
  // holds only the successor still records the source's retirement
  retired_sources?: TaskPlace[];
};

const SETTLED = new Set(["reviewer_confirmed", "reviewer_overridden"]);

// the categorical confidence of a year, in the definition's words
const CONFIDENCE_LEVEL: Record<string, "high" | "moderate" | "low"> = { high: "high", medium: "moderate", moderate: "moderate", low: "low" };

// a task is private when its draft, or any period on it, is not clear:
// none of its rows enter the v2 files (definition 0.1.7, line 79)
export function taskIsPrivate(input: Pick<TaskExportInput, "draft" | "occupancies" | "claims">): boolean {
  return input.draft.privacy_flag !== "clear"
    || input.occupancies.some((row) => row.privacy_flag !== "clear")
    || input.claims.some((row) => row.privacy_flag !== "clear");
}

// the clearance a task's wide row carries: the draft's own flag when it is
// not clear, else the first current period or claim that is not clear,
// else clear
export function effectivePrivacyFlag(input: Pick<TaskExportInput, "draft" | "occupancies" | "claims">): string {
  if (input.draft.privacy_flag !== "clear") return input.draft.privacy_flag ?? "";
  const held = [...input.occupancies, ...input.claims].find((row) => row.privacy_flag !== "clear");
  return held === undefined ? "clear" : held.privacy_flag ?? "restricted";
}


function settledState(input: TaskExportInput, year: number): Doc<"derived_target_year_states"> | undefined {
  return input.derived_states.find((row) =>
    row.parent_evidence_draft_id === input.draft.evidence_draft_id && row.target_year === year && SETTLED.has(row.review_state));
}

// the v2 columns of one task's wide row
export function wideV2Columns(input: TaskExportInput, targetYears: readonly number[]): Record<string, unknown> {
  const out: Record<string, unknown> = {
    site_id: input.place?.place.site_id ?? "",
    map_ref: input.map_ref ?? "",
    definition_sha256: input.decision.definition_stamp?.definition_sha256 ?? "",
  };
  // the row's privacy flag is always the task's effective clearance, read
  // from the authority draft and its current periods and claims, never from
  // a row generated earlier: a clear draft with a period or claim that is
  // not clear is not clear, so the wide row and the place files agree, and
  // pow-cli refuses the row
  out.privacy_flag = effectivePrivacyFlag(input);
  const gaps = (input.draft.target_year_gap_years ?? {}) as Record<string, number>;
  const confidence = (input.draft.target_year_confidence ?? {}) as Record<string, string>;
  for (const year of targetYears) {
    const key = String(year);
    const settled = settledState(input, year);
    out[`target_year_${year}_gap_years`] = gaps[key] ?? "";
    out[`target_year_${year}_derivation_version`] = settled?.derivation_version ?? "";
    out[`target_year_${year}_confidence_level`] = CONFIDENCE_LEVEL[confidence[key] ?? ""] ?? "";
    out[`target_year_${year}_legal_standing`] = legalStandingForYear(input.claims, year);
    const communities = settled?.communities_in_use;
    out[`target_year_${year}_communities_in_use`] = typeof communities === "number" ? communities : "";
  }
  return out;
}

// an openstreetmap object ref, in either spelling: osm:node/1, or n1, w1, r1
function isOsmRef(ref: string): boolean {
  return /^osm:(node|way|relation)\/[1-9][0-9]*$/.test(ref) || /^[nwr][1-9][0-9]*$/.test(ref);
}

// a site_id whose form makes it public whoever holds it: an openstreetmap
// object (public map data), or a minted pow: id ("pow:" and 26 random base32
// characters, which say nothing about any task). any other site_id was
// taken from a task's candidate id or source record
export function siteIdPublicByForm(siteId: string): boolean {
  return isOsmRef(siteId) || MINTED_SITE_ID_PATTERN.test(siteId);
}

// which task's row stands for each active place in the bundle: a decision
// other than duplicate first, then the latest acceptance, then the task id.
// the other tasks of the place stay in the history files
export function rowTaskBySite(inputs: readonly TaskExportInput[]): Map<string, string> {
  const bySite = new Map<string, TaskExportInput[]>();
  for (const input of inputs) {
    if (input.place === null || input.place.place.status !== "active") continue;
    const list = bySite.get(input.place.place.site_id) ?? [];
    list.push(input);
    bySite.set(input.place.place.site_id, list);
  }
  const out = new Map<string, string>();
  for (const [siteId, list] of [...bySite.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const ranked = [...list].sort((a, b) => {
      const dupA = a.decision.identity_decision === "duplicate" ? 1 : 0;
      const dupB = b.decision.identity_decision === "duplicate" ? 1 : 0;
      if (dupA !== dupB) return dupA - dupB;
      const atA = a.acceptance_created_at ?? a.decision.created_at;
      const atB = b.acceptance_created_at ?? b.decision.created_at;
      if (atA !== atB) return atB - atA;
      return a.task.task_id < b.task.task_id ? -1 : 1;
    });
    out.set(siteId, ranked[0].task.task_id);
  }
  return out;
}

// which tasks form a wide row: a task with no place yet (registered by the
// backfill later), and the row task of each active place. a task whose
// place is retired, or whose place another task's row stands for, is left
// out, so the wide csv holds one row per site_id
export function wideRowTaskIds(inputs: readonly TaskExportInput[]): Set<string> {
  const rowTasks = rowTaskBySite(inputs);
  const out = new Set<string>();
  for (const input of inputs) {
    if (input.place === null) out.add(input.task.task_id);
    else if (rowTasks.get(input.place.place.site_id) === input.task.task_id) out.add(input.task.task_id);
  }
  return out;
}

export type PlaceFiles = {
  place_year_states: PlaceYearStateRow[];
  community_use_links: CommunityUseLinkRow[];
  place_links: PlaceLinkRow[];
  place_registry: PlaceRegistryRow[];
  // manifest notes: tasks with no place yet, tasks left out for privacy,
  // tasks whose place is retired, and places several tasks share
  unregistered_task_ids: string[];
  private_task_ids: string[];
  retired_place_task_ids: string[];
  places_with_several_tasks: { site_id: string; task_ids: string[]; row_task_id: string }[];
};

// the four v2 files. private tasks enter none of them; a retired place is
// in the registry, never in place_year_states
export function buildPlaceFiles(
  inputs: readonly TaskExportInput[],
  targetYears: readonly number[],
  // places outside the bundle whose own evidence is cleared, so a public
  // row may name them; any other place outside the bundle is never named
  options: { externalClearSites?: ReadonlySet<string> } = {},
): PlaceFiles {
  const externalClear = options.externalClearSites ?? new Set<string>();
  const rowTasks = rowTaskBySite(inputs);
  const sorted = [...inputs].sort((a, b) => (a.task.task_id < b.task.task_id ? -1 : 1));
  const privateIds = new Set(sorted.filter((input) => taskIsPrivate(input)).map((input) => input.task.task_id));
  const clearIds = new Set(sorted.filter((input) => !privateIds.has(input.task.task_id)).map((input) => input.task.task_id));
  const placeYearStates: PlaceYearStateRow[] = [];
  const communityUseLinks: CommunityUseLinkRow[] = [];
  const placeLinks: PlaceLinkRow[] = [];
  const registry = new Map<string, PlaceRegistryRow>();
  const sharing = new Map<string, string[]>();
  // a registry row lists only refs that a clear task of this bundle,
  // registered under that same place, carries, so a private sibling's task
  // id or source record never reaches a public file, and one place never
  // lists another place's refs
  const publicRefsBySite = new Map<string, Set<string>>();
  for (const input of sorted) {
    if (privateIds.has(input.task.task_id) || input.place === null) continue;
    const siteId = input.place.place.site_id;
    const keys = publicRefsBySite.get(siteId) ?? new Set<string>();
    for (const ref of input.own_refs) keys.add(ref.ref_kind + " " + ref.ref);
    publicRefsBySite.set(siteId, keys);
  }
  // the places of this bundle whose rows are written: a clear task's place,
  // unless it is an active place whose row task is private
  const writesPlace = (input: TaskExportInput): input is TaskExportInput & { place: TaskPlace } => {
    if (input.place === null || privateIds.has(input.task.task_id)) return false;
    const rowTaskId = rowTasks.get(input.place.place.site_id);
    return !(input.place.place.status === "active" && rowTaskId !== undefined && privateIds.has(rowTaskId));
  };
  // the places of this bundle left out for privacy (a place whose row task
  // is private, or that only private tasks carry) are never named as a
  // successor or as the other end of a link. a retired one is still listed
  // as retired, with no refs, when a written place replaced it (below)
  const listedSites = new Set<string>();
  const seenSites = new Set<string>();
  for (const input of sorted) {
    if (input.place === null) continue;
    seenSites.add(input.place.place.site_id);
    if (writesPlace(input)) listedSites.add(input.place.place.site_id);
  }
  // a retired place listed only for its retirement (beside a place of this
  // bundle it was retired into) has its own site_id published only when
  // that id is already public or cleared: an openstreetmap object or a
  // minted pow: id, a place this bundle writes, a ref a clear task of this
  // bundle carries, a cleared place outside the bundle, or the id of a place
  // some task registered under it was once accepted with clear evidence.
  // the candidate id or source record of a place no task ever cleared is
  // never published, so its retirement is not listed (no bundle can have
  // counted it)
  const clearRefNames = new Set([...publicRefsBySite.values()].flatMap((keys) => [...keys].map((key) => key.slice(key.indexOf(" ") + 1))));
  const retirementListed = (source: TaskPlace): boolean => {
    const id = source.place.site_id;
    return source.place.status === "retired" && (
      siteIdPublicByForm(id)
      || listedSites.has(id)
      || clearRefNames.has(id)
      || (!seenSites.has(id) && externalClear.has(id))
      || source.id_cleared === true
    );
  };
  // the retired places listed beside a place of this bundle they were
  // retired into (below), whether that successor is written or withheld:
  // each is in the registry, so naming it as another retired place's
  // successor discloses nothing more
  const carriedRetired = new Set<string>();
  for (const input of sorted) {
    if (input.place === null) continue;
    for (const source of input.retired_sources ?? []) if (retirementListed(source)) carriedRetired.add(source.place.site_id);
  }
  // a place a public row may name: a listed place of this bundle, or a
  // place outside it whose evidence is cleared
  const nameable = (siteId: string) => listedSites.has(siteId) || (!seenSites.has(siteId) && externalClear.has(siteId));
  // whether a ref that resolves to a nameable place may itself be written
  const publicRefNamesBySite = new Map([...publicRefsBySite.entries()].map(([id, keys]) => [id, new Set([...keys].map((key) => key.slice(key.indexOf(" ") + 1)))]));
  const refCleared = (ref: string, siteId: string) =>
    ref === siteId
    || isOsmRef(ref)
    || (publicRefNamesBySite.get(siteId)?.has(ref) ?? false)
    || (!seenSites.has(siteId) && externalClear.has(siteId));
  const registryRow = (place: TaskPlace["place"], refs: TaskPlace["refs"], known: PlaceRegistryRow | undefined): PlaceRegistryRow => {
    const publicRefs = publicRefsBySite.get(place.site_id) ?? new Set<string>();
    const mergedRefs = new Map((known?.refs ?? []).map((ref) => [ref.ref_kind + " " + ref.ref, ref]));
    for (const ref of refs) {
      const key = ref.ref_kind + " " + ref.ref;
      if (publicRefs.has(key)) mergedRefs.set(key, { ref: ref.ref, ref_kind: ref.ref_kind });
    }
    return {
      site_id: place.site_id,
      status: place.status,
      replaced_by: place.replaced_by.filter((id) => nameable(id) || carriedRetired.has(id)).sort(),
      refs: [...mergedRefs.values()].sort((a, b) => (a.ref_kind + a.ref < b.ref_kind + b.ref ? -1 : 1)),
      // the minting task is named only when it is a clear task of this
      // bundle
      minted_from_task_id: clearIds.has(place.minted_from_task_id) ? place.minted_from_task_id : null,
      created_at: place.created_at,
    };
  };

  for (const input of sorted) {
    if (input.place === null) continue;
    const siteId = input.place.place.site_id;
    if (input.place.place.status === "active") sharing.set(siteId, [...(sharing.get(siteId) ?? []), input.task.task_id]);
  }

  // a place retired into a place of this bundle is listed beside it when
  // its own id may be published (retirementListed), so pooling drops it
  // wherever an earlier bundle counted it. it is listed whether or not the
  // successor is itself written: a restricted successor's identity stays
  // withheld (it is not in the registry, and replaced_by leaves it out, so
  // a source whose successors are all withheld is listed with replaced_by
  // []), while the retirement of the public source is still carried. its
  // site_id, its retired status and the nameable successors are not
  // evidence; its refs and minting task follow the rules above, so a source
  // whose evidence is not cleared is listed with no refs and no minting task
  for (const input of sorted) {
    if (input.place === null) continue;
    for (const source of input.retired_sources ?? []) {
      if (!retirementListed(source)) continue;
      const sourceId = source.place.site_id;
      registry.set(sourceId, registryRow(source.place, source.refs, registry.get(sourceId)));
    }
  }

  for (const input of sorted) {
    // a place whose row task is private is left out whole
    if (!writesPlace(input)) continue;
    const { place, refs } = input.place;
    const siteId = place.site_id;
    const rowTaskId = rowTasks.get(siteId);

    registry.set(siteId, registryRow(place, refs, registry.get(siteId)));

    for (const link of [...input.place_links].sort((a, b) => (a.place_link_id < b.place_link_id ? -1 : 1))) {
      if (link.review_decision_id !== input.decision.review_decision_id) continue;
      // a link to a place left out for privacy, or one that names a private
      // task of this bundle, is left out with it
      // the other end is a place a public row may name, or an
      // openstreetmap object no registered place holds (public map data);
      // any other ref (a task id or candidate id outside the bundle) is
      // left out
      const toSiteId = input.to_site_ids[link.to_ref] ?? null;
      if (privateIds.has(link.to_ref)) continue;
      if (toSiteId !== null ? !nameable(toSiteId) : !isOsmRef(link.to_ref)) continue;
      placeLinks.push({
        place_link_id: link.place_link_id,
        review_decision_id: link.review_decision_id,
        task_id: input.task.task_id,
        from_site_id: siteId,
        from_ref: link.from_ref,
        // the ref as recorded is written only when that ref is itself
        // cleared: the place's own site_id, an openstreetmap object, a ref
        // a clear task of this bundle carries for that place, or any ref of
        // a cleared place outside the bundle. otherwise (a restricted
        // sibling's task id or candidate id, say) the link names the place
        // the ref resolves to by its site_id
        to_ref: toSiteId === null || refCleared(link.to_ref, toSiteId) ? link.to_ref : toSiteId,
        to_site_id: toSiteId,
        link_type: link.link_type,
        start: link.start ?? null,
        end: link.end ?? null,
        note: link.note ?? null,
      });
    }

    if (place.status !== "active" || rowTaskId !== input.task.task_id) continue;
    const statuses = wideTargetYearStatuses(input.draft.target_year_statuses as Record<string, unknown> | undefined, targetYears);
    const bases = (input.draft.target_year_basis ?? {}) as Record<string, string>;
    const useLevels = (input.draft.target_year_use_levels ?? {}) as Record<string, string>;
    const gaps = (input.draft.target_year_gap_years ?? {}) as Record<string, number>;
    const linkYears = new Map<string, Record<string, LinkYearStatus>>();
    for (const year of targetYears) {
      const key = String(year);
      const status = statuses[key] as TargetYearStatus;
      const settled = settledState(input, year);
      for (const link of settled?.link_statuses ?? []) {
        const byYear = linkYears.get(link.link_id) ?? {};
        byYear[key] = link.link_status;
        linkYears.set(link.link_id, byYear);
      }
      placeYearStates.push({
        site_id: siteId,
        map_ref: input.map_ref,
        task_id: input.task.task_id,
        country_code: input.task.country_code,
        target_year: year,
        status,
        basis: status === "not_assessed" ? null : ((bases[key] ?? "source_observation") as TargetYearBasis),
        use_level: (useLevels[key] as UseLevel | undefined) ?? null,
        gap_years: gaps[key] ?? null,
        rule_id: settled?.rule_id ?? null,
        link_statuses: settled?.link_statuses ?? [],
        communities_in_use: typeof settled?.communities_in_use === "number" ? settled.communities_in_use : null,
        derivation_version: settled?.derivation_version ?? null,
        definition_stamp: (settled?.confirmed_definition_stamp as DefinitionStampValue | undefined) ?? null,
      });
    }
    // a link no current period names stays on record but is not exported:
    // it would add a community the record no longer shows
    const namedLinks = new Set(input.occupancies.map((row) => row.link_id).filter((id): id is string => typeof id === "string"));
    for (const link of [...input.occupancy_links].sort((a, b) => (a.link_id < b.link_id ? -1 : 1))) {
      if (link.parent_draft_id !== input.draft.evidence_draft_id || !namedLinks.has(link.link_id)) continue;
      communityUseLinks.push({
        site_id: siteId,
        task_id: input.task.task_id,
        parent_draft_id: link.parent_draft_id,
        link_id: link.link_id,
        community_id: link.community_id ?? null,
        community_label: link.community_label ?? null,
        community_role: link.community_role ?? null,
        participation_mode: link.participation_mode ?? null,
        async_basis: link.async_basis ?? null,
        space_label: link.space_label ?? null,
        organising_body_label: link.organising_body_label ?? null,
        worship_form_label: link.worship_form_label ?? null,
        tradition_label: link.tradition_label ?? null,
        grouping_basis: link.grouping_basis ?? null,
        link_status_by_year: linkYears.get(link.link_id) ?? {},
      });
    }
  }

  return {
    place_year_states: placeYearStates,
    community_use_links: communityUseLinks,
    place_links: placeLinks,
    place_registry: [...registry.values()].sort((a, b) => (a.site_id < b.site_id ? -1 : 1)),
    unregistered_task_ids: sorted.filter((input) => input.place === null).map((input) => input.task.task_id),
    private_task_ids: [...privateIds].sort(),
    retired_place_task_ids: sorted.filter((input) => input.place?.place.status === "retired").map((input) => input.task.task_id),
    places_with_several_tasks: [...sharing.entries()]
      .filter(([, ids]) => ids.length > 1)
      .map(([siteId, ids]) => ({ site_id: siteId, task_ids: ids, row_task_id: rowTasks.get(siteId) as string }))
      .sort((a, b) => (a.site_id < b.site_id ? -1 : 1)),
  };
}

// pooling bundles (frozen-exports.md, counting unit): for each site_id, the
// bundle frozen last whose registry lists it stands for the place. a place
// that bundle lists as retired drops out; otherwise that bundle's rows for
// it are kept, so the pooled rows hold one row per site_id and year again
export type PoolableBundle = {
  frozen_at: number;
  place_year_states: readonly PlaceYearStateRow[];
  place_registry: readonly Pick<PlaceRegistryRow, "site_id" | "status">[];
};
export function poolPlaceYearStates(bundles: readonly PoolableBundle[]): PlaceYearStateRow[] {
  const latest = new Map<string, { bundle: number; frozenAt: number; status: string }>();
  // every bundle that lists each place, by the moment it was frozen
  const listedAt = new Map<string, Map<number, number>>();
  bundles.forEach((bundle, index) => {
    for (const row of bundle.place_registry) {
      // two bundles frozen at the same moment that both list a place are
      // refused, whichever moment it is and in whatever order the bundles
      // come, so the counts never depend on input order
      const times = listedAt.get(row.site_id) ?? new Map<number, number>();
      const other = times.get(bundle.frozen_at);
      if (other !== undefined && other !== index) {
        throw new Error(`Two bundles frozen at ${bundle.frozen_at} both list site_id ${row.site_id}; pool bundles with distinct frozen_at times.`);
      }
      times.set(bundle.frozen_at, index);
      listedAt.set(row.site_id, times);
      const known = latest.get(row.site_id);
      if (known === undefined || bundle.frozen_at > known.frozenAt) {
        latest.set(row.site_id, { bundle: index, frozenAt: bundle.frozen_at, status: row.status });
      }
    }
  });
  const out: PlaceYearStateRow[] = [];
  bundles.forEach((bundle, index) => {
    for (const row of bundle.place_year_states) {
      const chosen = latest.get(row.site_id);
      if (chosen !== undefined && chosen.bundle === index && chosen.status === "active") out.push(row);
    }
  });
  return out.sort((a, b) => (a.site_id < b.site_id ? -1 : a.site_id > b.site_id ? 1 : a.target_year - b.target_year));
}

// definition 0.1.7: the rejections a curator may list and download. a
// rejection as a data problem or a system test is not a candidate place
export const REJECTED_CANDIDATE_KINDS: readonly string[] = Object.freeze([
  "criteria_not_met",
  "civic_observance",
  "component_of_other_place",
]);

export type RejectedCandidateRow = {
  review_decision_id: string;
  task_id: string;
  country_code: string;
  name: string;
  map_ref: string | null;
  rejection_kind: string;
  criteria_assessment: unknown;
  decision_note: string;
  decided_at: number;
  // withheld when the rejected evidence is not cleared for publication
  latitude: number | null;
  longitude: number | null;
};

export function rejectedCandidateRow(
  decision: Pick<Doc<"review_decisions">, "review_decision_id" | "task_id" | "rejection_kind" | "criteria_assessment" | "decision_note" | "created_at">,
  task: Pick<Doc<"tasks">, "task_id" | "country_code" | "name" | "geometry">,
  mapRef: string | null,
  privacyFlag: string | undefined,
): RejectedCandidateRow {
  const point = task.geometry as { type?: unknown; coordinates?: unknown } | null | undefined;
  const coords = point?.type === "Point" && Array.isArray(point.coordinates) ? point.coordinates : [];
  const open = privacyFlag === "clear";
  return {
    review_decision_id: decision.review_decision_id,
    task_id: task.task_id,
    country_code: task.country_code,
    name: task.name,
    map_ref: mapRef,
    rejection_kind: decision.rejection_kind as string,
    criteria_assessment: decision.criteria_assessment ?? null,
    decision_note: decision.decision_note ?? "",
    decided_at: decision.created_at,
    latitude: open && typeof coords[1] === "number" ? coords[1] : null,
    longitude: open && typeof coords[0] === "number" ? coords[0] : null,
  };
}
