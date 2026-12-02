// proposed rules of the operational definition: passages tagged
// (proposed, 2026-12-02) that the code may follow only behind a switch.
// flags default off. turning one on needs a dated ruling by jb, named in
// PROPOSED_RULE_RULINGS, and a derivation version bump; the derivation's
// inputs hash includes the enabled set, so a change resets unconfirmed
// proposals. no other proposed passage gets code: the interface marks it
// "Proposed rule" instead.
// apps/regions/nz/js/definition-rules.js mirrors this file;
// convex/lib/definitionRules.node-test.mjs holds the two equal.
import { DEFINITION_STAMP, RULINGS, type DefinitionStamp, type RulingEntry } from "./rulingRegister.generated.ts";

export const PROPOSED_RULES = Object.freeze({
  // definition line 33 (proposed as R-2026-12-02-07 and -08, ruled as
  // R-2026-12-02-57 and -58): below "in use", the place roll-up reads site
  // not-in-use evidence before an uncertain link. on since
  // occupancy_derivation_v5; off (v4 and earlier): uncertain first
  link_rollup_not_in_use_before_uncertain: true,
});

export type ProposedRuleId = keyof typeof PROPOSED_RULES;
export type ProposedRules = Readonly<Record<ProposedRuleId, boolean>>;

// the register entries behind each switch: the proposed passages
export const PROPOSED_RULE_SOURCES: Readonly<Record<ProposedRuleId, readonly string[]>> = Object.freeze({
  link_rollup_not_in_use_before_uncertain: Object.freeze(["R-2026-12-02-07", "R-2026-12-02-08"]),
});

// the ruled register entries that turned a switch on, one for each
// proposed source; empty while the passage is still proposed
export const PROPOSED_RULE_RULINGS: Readonly<Record<ProposedRuleId, readonly string[]>> = Object.freeze({
  link_rollup_not_in_use_before_uncertain: Object.freeze(["R-2026-12-02-57", "R-2026-12-02-58"]),
});

// the switched-on rule ids, sorted; part of the derivation's inputs hash
export function enabledProposedRules(rules: ProposedRules = PROPOSED_RULES): string[] {
  return (Object.keys(rules) as ProposedRuleId[]).filter((id) => rules[id] === true).sort();
}

export function isProposedRuleEnabled(id: ProposedRuleId, rules: ProposedRules = PROPOSED_RULES): boolean {
  return rules[id] === true;
}

// defaults for decisions still open for jb (numbered as in the pull request
// that introduced them). each is read from here so a ruling changes one
// value. a change that alters a derived status also needs a
// derivation version bump
export const DECISION_DEFAULTS = Object.freeze({
  // a known founding or closure year with established worship is in use
  // (rule boundary_year_attested), read from ruled line 209
  boundary_year_attested_in_use: true,
  // years under an unknown start or end derive uncertain, as in v3
  // (the alternative is unknown)
  unbounded_years_status: "uncertain" as "uncertain" | "unknown",
  // target_year_<y>_probability stays in the wide export for one
  // release, documented as deprecated
  keep_probability_column: true,
  // no nominal radius for building-level points (deferred)
  nominal_building_radius_m: null as number | null,
  // the registry id is the public site_id; existing map refs are kept
  // as site_ids and the osm ref moves to map_ref
  grandfather_map_refs_as_site_id: true,
  // a source showing only street imagery triggers an advisory, not a
  // confidence cap
  street_imagery_only: "advisory" as "advisory" | "cap_low",
  // the date from which review_v1 acceptances and occupancy_v1 new
  // writes are refused; null keeps both accepted
  refuse_v1_writes_from: null as string | null,
});

// whether the v1 cut-over has passed: from the date in
// refuse_v1_writes_from (null: never) new occupancy_v1 periods and new
// review_v1 acceptances are refused. now is a time in ms
export function v1WritesRefused(now: number, from: string | null = DECISION_DEFAULTS.refuse_v1_writes_from): boolean {
  if (from === null) return false;
  return new Date(now).toISOString().slice(0, 10) >= from;
}

// ---- ruling register (docs/ruling-register.json) ----

export const MAX_RULINGS_CITED = 20;

const RULING_BY_ID: ReadonlyMap<string, RulingEntry> = new Map(RULINGS.map((r) => [r.ruling_id, r]));

export function rulingEntry(id: string): RulingEntry | undefined {
  return RULING_BY_ID.get(id);
}

// the cited ids, de-duplicated and sorted; refuses an id the register does
// not hold, or more than MAX_RULINGS_CITED. proposed ids are kept: the
// review pane shows their status
export function assertRulingsCited(ids: readonly string[] | undefined): string[] {
  if (ids === undefined) return [];
  const unique = [...new Set(ids.map((id) => id.trim()))].sort();
  if (unique.length > MAX_RULINGS_CITED) {
    throw new Error(`Cite at most ${MAX_RULINGS_CITED} rulings.`);
  }
  const unknown = unique.filter((id) => !RULING_BY_ID.has(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown ruling ${unknown.join(", ")}: cite an id from the ruling register.`);
  }
  return unique;
}

// the stamp of the definition text in force, set on the server on review
// decisions, confirmations and export manifests
export function currentDefinitionStamp(): DefinitionStamp {
  return { ...DEFINITION_STAMP };
}
