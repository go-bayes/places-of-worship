// a place's name as a person typed it (portal climb, round 5). a name or a
// label a person typed never goes out on the rules: a new place's label and
// every proposed name send the change to lane 2, where a reviewer confirms
// each name as its own step before accepting it, and a release publishes a
// name only once it was confirmed, or when an import's label is the source's
// own published name field. the screens below are the second line: c8 reads
// names with them (a hit is lane 3), and the public row and the signed-in
// overlay drop a name they catch. `pow export verify` refuses the same forms
// (crates/pow-cli/src/export.rs, name_reads_as_address_or_number).
import { sha256 } from "./sha256";

export interface NameInput {
  // a new place (its key is "new", or "change:<its own serial>")
  isNew: boolean;
  authorKind: string;
  placeLabel?: string | null;
  proposal: readonly { facet: string; value: string }[];
  sourceClaim?: unknown;
}

// the source's own published name field: an import claim's verbatim.name
export function sourceOwnName(claim: unknown): string | null {
  const verbatim = (claim as { verbatim?: unknown } | null | undefined)?.verbatim as { name?: unknown } | null | undefined;
  const name = verbatim && typeof verbatim === "object" && typeof verbatim.name === "string" ? verbatim.name.trim() : "";
  return name.length ? name : null;
}

// the names a person typed, in order (a new place's label, then each proposed
// name): an import's label or name equal to its source's own name is not
// typed, and an existing place's label is a copy the browser sends, never
// published, so neither is listed
export function typedNames(input: NameInput): string[] {
  const own = input.authorKind === "import" ? sourceOwnName(input.sourceClaim) : null;
  const out: string[] = [];
  const label = (input.placeLabel ?? "").trim();
  if (input.isNew && label) out.push(label);
  for (const p of input.proposal) if (p.facet === "name" && p.value.trim()) out.push(p.value.trim());
  return out.filter((n) => own === null || n !== own);
}

export const namesHash = (names: readonly string[]): string => sha256(`place-names:${JSON.stringify(names)}`);

// a change row as typedNames reads it
export function rowNames(row: { place_key: string; change_serial: number; author_kind: string; place_label?: string | null; proposal: readonly { facet: string; value: string }[]; source_claim?: unknown }): string[] {
  return typedNames({ isNew: row.place_key === "new" || row.place_key === `change:${row.change_serial}`, authorKind: row.author_kind, placeLabel: row.place_label, proposal: row.proposal, sourceClaim: row.source_claim });
}

// whether every typed name of the row was confirmed by a reviewer as shown
export function namesConfirmed(row: Parameters<typeof rowNames>[0] & { name_confirmed?: { names_hash: string } | null }): boolean {
  const names = rowNames(row);
  return names.length === 0 || row.name_confirmed?.names_hash === namesHash(names);
}

// the lane a change with a typed name may be in: never lane 1
export const laneWithNames = (lane: 1 | 2 | 3, names: readonly string[]): 1 | 2 | 3 => (lane === 1 && names.length ? 2 : lane);

const STREET = "road|rd|street|st|avenue|ave|lane|ln|drive|dr|place|pl|crescent|cres|terrace|tce|way|close|court|ct|grove|parade|highway|hwy|boulevard|blvd|square|sq|quay|rise|heights|mews|esplanade|esp";
// a street address: a house number (or range, or flat/number) then one to
// three words and a street word ("23 Rimu Road", "5 Kowhai St", "2/14 Tui Tce")
const ADDRESS = new RegExp(`\\b\\d{1,5}[a-z]?(?:[/-]\\d{1,5}[a-z]?)?,?\\s+(?:[\\p{L}'’-]+\\s+){1,3}(?:${STREET})\\b`, "iu");
const UNIT = /\b(?:flat|unit|apartment|apt|po box|p\.o\. box|private bag|rd \d{1,2}\b)/i;
// care of: "c/- J. Smith", "c/o", "care of"
const CARE_OF = /\bc\s*\/\s*[-o]|\bcare\s+of\b/i;
// a telephone number in words, or a verb that gives one ("ring Hemi", "mob.")
const NUMBER_WORD = "zero|oh|o|one|two|three|four|five|six|seven|eight|nine|double|triple";
const NUMBER_WORDS = new RegExp(`\\b(?:${NUMBER_WORD})\\b(?:[\\s,.-]+\\b(?:${NUMBER_WORD})\\b){3,}`, "i");
const PHONE_VERB = /\b(?:ring|rang|call|phone|ph|tel|txt|text|mob|mobile|cell)\b\.?\s+(?:[\p{L}.]+\s+){0,2}(?:\d|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/iu;
// words about a household: a home is a private location
const HOUSEHOLD = /\b(?:family home|family'?s (?:house|home)|(?:his|her|their|our|my) (?:house|home)|at home|lounge|garage|living room|front room|bedroom|back ?yard|sleep-?out|granny flat)\b/i;
// a person by title ("Mrs Tane's", "Mr Smith", "Rev. J. Tane")
const TITLE = /\b(?:Mr|Mrs|Ms|Miss|MR|MRS)\.?\s+[A-Z]|\bRev(?:d)?\.?\s+[A-Z]\.\s/;

// why a name reads as a personal detail or a private location, or null: an
// address, a care-of form, five or more digits, a number in words, a
// household word or a person by title
export function nameScreen(text: string): string | null {
  const t = text.normalize("NFC");
  if (ADDRESS.test(t) || UNIT.test(t)) return "a street address";
  if (CARE_OF.test(t)) return "a care-of form";
  if ((t.match(/\d/g) ?? []).length >= 5) return "a number pattern";
  if (NUMBER_WORDS.test(t) || PHONE_VERB.test(t)) return "a telephone number";
  if (HOUSEHOLD.test(t)) return "words about a household";
  if (TITLE.test(t)) return "a person by title";
  return null;
}

// a telephone number in words in any text (the general c8 screen): five
// number words in a row
const LONG_NUMBER_WORDS = new RegExp(`\\b(?:${NUMBER_WORD})\\b(?:[\\s,.-]+\\b(?:${NUMBER_WORD})\\b){4,}`, "i");
export const holdsNumberInWords = (text: string): boolean => LONG_NUMBER_WORDS.test(text);
