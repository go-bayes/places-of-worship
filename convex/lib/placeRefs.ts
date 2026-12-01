import type { Doc } from "../_generated/dataModel";
import { CANDIDATE_SITE_ID, MAP_SITE_ID, OSM_REFERENCE } from "./identityLinks";
import type { PlaceRefKind } from "./portalContracts";

// the place a task is about, as the refs a judgment or first-pass record
// could name: the matched osm object and the source record id
export function taskPlaceRefs(task: Doc<"tasks">): Set<string> {
  const refs = new Set<string>();
  if (task.osm_object_type !== undefined && task.matched_osm_id !== undefined) refs.add(`osm:${task.osm_object_type}/${task.matched_osm_id}`);
  if (task.source_record_id !== undefined) refs.add(task.source_record_id);
  return refs;
}

// the task fields the place registry reads
export type RegistryTask = Pick<
  Doc<"tasks">,
  "task_id" | "matched_current_site_id" | "candidate_site_id" | "source_record_id" | "osm_object_type" | "matched_osm_id"
>;

const OSM_TYPE_BY_PREFIX: Record<string, string> = { n: "node", w: "way", r: "relation" };

function trimmed(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text === undefined || text.length === 0 ? undefined : text;
}

function osmRefOf(task: RegistryTask): string | undefined {
  return task.osm_object_type !== undefined && trimmed(task.matched_osm_id) !== undefined
    ? `osm:${task.osm_object_type}/${trimmed(task.matched_osm_id)}`
    : undefined;
}

// the task's own map ref: the map site id it was matched to, else its
// candidate id, else its osm object. this is the ref a place minted from the
// task keeps as its site_id when no place holds it yet (decision d10), and
// the wide csv's map_ref column. null when the task carries none
export function mapRefOf(task: RegistryTask): string | null {
  return trimmed(task.matched_current_site_id) ?? trimmed(task.candidate_site_id) ?? osmRefOf(task) ?? null;
}

// the kind of a ref, read from its form
export function refKindOf(ref: string): Exclude<PlaceRefKind, "task"> {
  if (MAP_SITE_ID.test(ref) || OSM_REFERENCE.test(ref)) return "osm";
  if (CANDIDATE_SITE_ID.test(ref)) return "candidate";
  return "source_record";
}

// every ref a place minted or reused for this task records: the task id, its
// map site id, its osm object, its candidate id and its source record, each
// once. osm ids are refs, not identifiers: two places may share one
export function registryRefsOf(task: RegistryTask): { ref: string; ref_kind: PlaceRefKind }[] {
  const out: { ref: string; ref_kind: PlaceRefKind }[] = [{ ref: task.task_id, ref_kind: "task" }];
  const seen = new Set([task.task_id]);
  const add = (ref: string | undefined, kind?: PlaceRefKind) => {
    if (ref === undefined || seen.has(ref)) return;
    seen.add(ref);
    out.push({ ref, ref_kind: kind ?? refKindOf(ref) });
  };
  add(trimmed(task.matched_current_site_id));
  add(osmRefOf(task), "osm");
  add(trimmed(task.candidate_site_id), "candidate");
  add(trimmed(task.source_record_id), "source_record");
  return out;
}

// the spellings under which a ref may be stored: n123 and osm:node/123 name
// one osm object, so a lookup tries both
export function refSpellings(ref: string): string[] {
  const text = ref.trim();
  const site = MAP_SITE_ID.exec(text);
  if (site !== null) return [text, `osm:${OSM_TYPE_BY_PREFIX[site[1]]}/${site[2]}`];
  const osm = OSM_REFERENCE.exec(text);
  if (osm !== null) return [text, `${osm[1][0]}${osm[2]}`];
  return [text];
}
