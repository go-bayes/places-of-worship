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
// name): an import's label or name equal to its source's own name, where that
// name passes rulesLabelScreen, is not typed, and an existing place's label is a copy the browser sends, never
// published, so neither is listed
export function typedNames(input: NameInput): string[] {
  // the source's own name rides the rules only when it passes the rules-label
  // screen (round 5 repair); otherwise it is a name a reviewer confirms (lane 2)
  const source = input.authorKind === "import" ? sourceOwnName(input.sourceClaim) : null;
  const own = source !== null && rulesLabelScreen(source) === null ? source : null;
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
const UNIT = /\b(?:flat|unit|apartment|apt|po box|p\.o\. box|private bag|rd \d{1,2}\b|rural delivery \d{1,2}\b)/i;
// a cardinal number in words (english)
const CARDINAL = "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand";
// a street address with its number in words ("twenty-three Rimu Road")
const ADDRESS_IN_WORDS = new RegExp(`\\b(?:${CARDINAL})(?:[\\s-]+(?:${CARDINAL}|and))*\\s+(?:[\\p{L}'’-]+\\s+){1,3}(?:${STREET})\\b`, "iu");
// a web address with a path ("facebook.com/hemi.tane.5", "www.…", "https://…")
const WEB_PATH = /\b(?:https?:\/\/|www\.)\S+|\b[\p{L}\p{N}-]+\.(?:com|org|net|nz|co|io|me|info|church|app|page|site)(?:\.[a-z]{2})?\/\S+/iu;
// care of: "c/- J. Smith", "c/o", "care of"
const CARE_OF = /\bc\s*\/\s*[-o]|\bcare\s+of\b/i;
// a telephone number in words, or a verb that gives one ("ring Hemi", "mob.")
const NUMBER_WORD = "zero|oh|o|one|two|three|four|five|six|seven|eight|nine|double|triple";
const NUMBER_WORDS = new RegExp(`\\b(?:${NUMBER_WORD})\\b(?:[\\s,.-]+\\b(?:${NUMBER_WORD})\\b){3,}`, "i");
const PHONE_VERB = /\b(?:ring|rang|call|phone|ph|tel|txt|text|mob|mobile|cell)\b\.?\s+(?:[\p{L}.]+\s+){0,2}(?:\d|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/iu;
// words about a household: a home is a private location
const HOUSEHOLD = /\b(?:family home|family'?s (?:house|home)|(?:his|her|their|our|my) (?:house|home)|at home|lounge|garage|living room|sitting room|front room|bedroom|back ?yard|sleep-?out|granny flat|residence|wh[aā]nau whare|family whare)\b/iu;
// a person by title ("Mrs Tane's", "Mr Smith", "Rev. J. Tane")
const TITLE = /\b(?:Mr|Mrs|Ms|Miss|MR|MRS)\.?\s+[A-Z]|\bRev(?:d)?\.?\s+[A-Z]\.\s/;

// why a name reads as a personal detail or a private location, or null: an
// address, a care-of form, five or more digits, a number in words, a
// household word or a person by title
export function nameScreen(text: string): string | null {
  // nfkc folds full-width letters and digits to their plain forms; digits of
  // every script are counted (\p{Nd}), so "０２１…" and "٠٢١…" are read as numbers
  const t = text.normalize("NFKC");
  if (ADDRESS.test(t) || UNIT.test(t) || ADDRESS_IN_WORDS.test(t)) return "a street address";
  if (CARE_OF.test(t)) return "a care-of form";
  if ((t.match(/\p{Nd}/gu) ?? []).length >= 5) return "a number pattern";
  if (WEB_PATH.test(t)) return "a web address";
  if (NUMBER_WORDS.test(t) || PHONE_VERB.test(t)) return "a telephone number";
  if (HOUSEHOLD.test(t)) return "words about a household";
  if (TITLE.test(t)) return "a person by title";
  return null;
}

// a telephone number in words in any text (the general c8 screen): five
// number words in a row
const LONG_NUMBER_WORDS = new RegExp(`\\b(?:${NUMBER_WORD})\\b(?:[\\s,.-]+\\b(?:${NUMBER_WORD})\\b){4,}`, "i");
export const holdsNumberInWords = (text: string): boolean => LONG_NUMBER_WORDS.test(text);

// ---- the rules-label screen (round 5 repair) ---------------------------------
// an import's label goes out on the rules alone (lane 1, no reviewer) only when
// it equals the source's own published name and holds none of the forms below;
// a label that holds one is a name a reviewer confirms (lane 2). the screen is
// wide on purpose: a miss here publishes with no person, a hit costs only a
// reviewer's Confirm. "St Mary's" is a saint's possessive, not a person's
const NUMBER_WORD_ANY = new RegExp(`\\b(?:${CARDINAL}|oh|double|triple)\\b`, "i");
const URL_OR_PATH = /\bdot\s+(?:com|org|net|nz|co|io)\b|:\/\/|\bwww\.|[/\\@]|\b[\p{L}\p{N}-]+\.(?:com|org|net|nz|co|io|me|info|church|app|page|site|au|uk)\b/iu;
// a person by title, then a name
const TITLE_NAME = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Rev|Revd|Pastor|Fr|Imam|Rabbi|Sheikh|Pandit|Whaea|Matua|Koro|Kuia)\.?\s+\p{Lu}/u;
// a person named after "with", "hosted by", "led by" ("Bible study with Aroha Ngata")
const WITH_PERSON = /\b(?:with|hosted by|led by|run by)\s+(?!(?:St|Saint|Holy|Christ|Our|All|The|God|Jesus)\b)\p{Lu}[\p{Ll}\p{M}'’-]+\s+\p{Lu}[\p{Ll}\p{M}'’-]+/u;
// a home or a residence, in english or te reo maori
const HOME_WORD = /\b(?:homes?|residences?|residential|house|houses|lounge|sitting[- ]room|living[- ]room|front[- ]room|garage|whare|k[aā]inga|wh[aā]nau|rural delivery)\b/iu;
const RD_WORD = /\bR\.?D\b/;
// worship phrases that hold a home word and name no home
const WORSHIP_HOUSE = /\b(?:meeting[- ]house|house of (?:prayer|god|worship|the lord|praise)|whare karakia|whare k[aā]rakia|whare tapu|whare wh?akapono)\b/giu;
// a possessive after a saint's title is a saint's ("St Mary's", "Saint Paul's")
const SAINT_BEFORE = /(?:^|[\s(])(?:st|saint|sainte|ste|sts|saints|san|santa|santo|são|sankt|our lady of)\.?\s+$/iu;
// possessors that are not a household ("Christ's", "Jehovah's Witnesses", "Women's")
const NOT_A_PERSON = new Set(["god", "christ", "jesus", "jehovah", "lord", "people", "women", "woman", "men", "children", "seamen", "sailors", "soldiers", "friends", "workers", "pilgrims", "martyrs", "apostles", "saints", "mariners", "nurses", "miners", "citizens", "king", "shepherd", "lady"]);
const POSSESSIVE = /([\p{L}-]+)['’](s?)(?![\p{L}\p{N}])/gu;

function possessiveOfPerson(t: string): boolean {
  for (const m of t.matchAll(POSSESSIVE)) {
    const word = m[1]!;
    // "Tanes'" (a plural possessive) or "Mary's": an apostrophe after a word, then s or nothing
    if (!m[2] && !/s$/i.test(word)) continue;
    if (NOT_A_PERSON.has(word.toLowerCase())) continue;
    if (SAINT_BEFORE.test(t.slice(0, m.index))) continue;
    return true;
  }
  return false;
}

// why an import's own label cannot go out on the rules alone, or null
export function rulesLabelScreen(text: string): string | null {
  const second = nameScreen(text);
  if (second) return second;
  const t = text.normalize("NFKC");
  if (/\p{Nd}/u.test(t)) return "a digit";
  if (NUMBER_WORD_ANY.test(t)) return "a number in words";
  if (URL_OR_PATH.test(t)) return "a web address or a path";
  if (possessiveOfPerson(t)) return "a possessive of a person";
  if (TITLE_NAME.test(t)) return "a person by title";
  if (WITH_PERSON.test(t)) return "a person's name";
  const plain = t.replace(WORSHIP_HOUSE, " ");
  if (HOME_WORD.test(plain) || RD_WORD.test(plain)) return "a home or residence word";
  return null;
}
