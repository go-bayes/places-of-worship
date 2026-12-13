// @ts-check
// batch review on the preview (batch-review climb, lane a): the reviewer's
// and the lead's panel for the frozen batches imported to the preview
// backend. one card at a time, as the local screen has it: one question
// (is this a place of worship in use now?), y, n and u, the evidence box,
// the name edit, the location correction, the source's checking guide with a
// tick box for each check, and everything else under Details. a decision
// paints the next card at once and is confirmed in the background; a save
// that cannot reach the backend waits on this device (keyed by its
// client_key, so it is sent once) and a refused save puts the card back
// with its evidence and ticks. Later parks a card; Hold batch stops the
// group sign-off. History lists the entries of a card or a batch, newest
// first, with the chain's check. opened from Contribute by panel.js, which
// hands over its own backend call; the backend checks the role and the
// batch's review location on every write.

// the Focus switch's state, the small map and this panel's stylesheet are
// shared with the contribution cards (focus.js)
import { FOCUS_KEY, coordsCopyHtml, copyCoords, creditOf as styleCredit, insetStyle as styleForInset, loadBatchReviewCss, makeInsetMap, readFocus, writeFocus } from "./focus.js";
export { FOCUS_KEY };
// decision keys are ignored this long after a card appears (as the local screen)
export const SETTLE_MS = 300;
// said when an answer is given before the card's guide has arrived; cleared when it does
const GUIDE_WAIT = "The guide is still loading; answer when it shows.";
// evidence of fewer characters than this is not evidence
export const MIN_EVIDENCE = 8;
// a sample with this many wrong or more is not signed off together (a sample of 20 or more)
export const WRONG_REFUSES = 3;
// the project's rule for the group sign-off: with a sample of n cards, 2
// wrong are allowed when n is 20 or more, floor(n / 10) below
/** @param {number} n */
export const wrongAllowed = (n) => (n >= 20 ? 2 : Math.floor(Math.max(0, n) / 10));
/** @param {number} n */
const allowedText = (n) => (wrongAllowed(n) === 0 ? "none" : `at most ${wrongAllowed(n)}`);
// full cards fetched ahead of the one on screen
const PREFETCH = 4;
// the first page of a batch's slim cards is small, so its first card paints
// at once; the rest load behind it in pages of PAGE_CARDS
const FIRST_PAGE = 40;
const PAGE_CARDS = 200;
const OUTBOX_PREFIX = "powBatchOutbox:v1:";
const DETAILS_KEY = "powBatchDetails:v1";
// the Focus switch, kept on this device (focus.js): the card fills the
// screen, with a small map of the place at its top. off on a laptop, on on a
// phone, until it is first pressed
const PHONE_MEDIA = "(max-width: 700px)";
// the sample's right and wrong marks, kept on this device until the sign-off
const SAMPLE_PREFIX = "powBatchSample:v1:";
// the backend's function names (lane b's contract, docs/development/batch-review.md)
export const PATHS = {
  listBatches: "batchReview:listBatches",
  batchCards: "batchReview:batchCards",
  card: "batchReview:card",
  cardHistory: "batchReview:cardHistory",
  batchHistory: "batchReview:batchHistory",
  verifyChain: "batchReview:verifyChain",
  sampleDraw: "batchReview:sampleDraw",
  decide: "batchReview:decide",
  later: "batchReview:later",
  holdBatch: "batchReview:holdBatch",
  signOff: "batchReview:signOff",
};
// the answers and the dispositions they record (the local screen's)
export const ANSWERS = /** @type {const} */ ({ yes: "agreed", no: "disagreed", unsure: "not_considered" });
const ANSWER_TEXT = /** @type {Record<string, string>} */ ({ yes: "Yes, a place of worship in use", no: "No, not a place of worship in use", unsure: "Can't tell", corrected: "Location corrected" });
const DISPOSITION_TEXT = /** @type {Record<string, string>} */ ({ agreed: "Yes", disagreed: "No", not_considered: "Can't tell", corrected: "Corrected" });
const KIND_TEXT = /** @type {Record<string, string>} */ ({ disposition: "Decision", correction: "Correction", later: "Later", later_undone: "Later undone", hold: "Batch held", hold_undone: "Hold lifted", batch_signoff: "Signed off together", sample_draw: "Sample drawn" });
const GROUP_TEXT = /** @type {Record<string, string>} */ ({ needs_you: "Needs you", ready: "Ready", other: "Decided or signed off" });
// the guide's check ids, when no card on this device names them
const CHECK_UNKNOWN = "a check from the card's guide";
// the grounds a sensitivity flag names, in words
const GROUND_TEXT = /** @type {Record<string, string>} */ ({
  classification_uncertain: "it is unclear which place or map entry this record is, or how to classify it",
  precise_location_harm: "publishing its exact location could cause harm (for example a marae, an urupā or a private home)",
  personal_data: "the record may hold personal details",
});
// the one ground about where a place is: only it bars map tiles
const LOCATION_GROUNDS = new Set(["precise_location_harm"]);
const COORDINATE_IN_TEXT = /-?\d{1,3}\.\d{3,}\s*[,;\s]\s*-?\d{1,3}\.\d{3,}|\d\s*°/;
const MAP_LINK = /maps\.google|google\.[a-z.]+\/maps|goo\.gl\/maps|openstreetmap\.org|osm\.org|maps\.apple|bing\.com\/maps|waze\.com|[?&](ll|q|mlat|viewpoint|destination)=-?\d/i;

/** @param {unknown} s */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** @param {string | null | undefined} h */
const shortHash = (h) => (h ? String(h).replace(/^sha256:/, "").slice(0, 12) : "none");
/** @param {string | number | null | undefined} at */
const localTime = (at) => {
  if (at === null || at === undefined || at === "") return "";
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? String(at) : d.toLocaleString("en-NZ", { dateStyle: "medium", timeStyle: "short" });
};
/** @param {string} s */
const words = (s) => String(s || "").replace(/_/g, " ");

// ---- the card, as the backend stores it ------------------------------------
/**
 * @typedef {{ id: string, text: string, short: string }} Check
 * @typedef {{ ref: string, seq: number, cardHash: string, digest: string, group: string, name: string, municipality: string,
 *   location: { latitude: number, longitude: number } | null, coordinatesPrivate: boolean, tiles: string | null, flags: string[], holds: string[],
 *   why: string[], whyShort: string[], howToCheck: Check[], doNotRely: string[], guideStatus: string | null, needsEvidenceOnYes: boolean | null,
 *   fullRelease: boolean, noFreshJudgment: boolean, licence: { status: string, line: string }, later: boolean, decision: string | null,
 *   head: string | null, links: { label: string, url: string }[], details: { label: string, value: string }[], full: boolean, signed: boolean, sampleWrong: boolean }} Card
 */

/** a row of batchCards (slim) or card (full), in the panel's terms; the
 * shapes are lane b's contract (docs/development/batch-review.md)
 * @param {any} row @param {any} [batch] @returns {Card} */
export function cardView(row, batch) {
  const c = (row && typeof row.card === "object" && row.card) || {};
  const guides = c.guides || c.check_guide || {};
  const how = guides.how || guides.how_to_check || [];
  const loc = c.location || null;
  const lat = loc ? Number(loc.lat ?? loc.latitude) : NaN;
  const lon = loc ? Number(loc.lon ?? loc.longitude) : NaN;
  const licence = row.licence || (batch && batch.licence) || { status: "", line: "" };
  const flags = (row.flags || []).map(String);
  const holds = (row.holds || []).map(String);
  const nameOnly = c.kind === "name_only" || Boolean(batch && (batch.coordinates_withheld || (batch.policy && batch.policy.coordinates_withheld)));
  const details = Array.isArray(c.details) ? c.details.map((/** @type {any} */ d) => ({ label: String(d.label ?? ""), value: String(d.value ?? "") })) : [];
  return {
    ref: String(row.candidate_ref),
    seq: Number(row.seq ?? 0),
    cardHash: String(row.card_hash || ""),
    digest: String(row.preview_card_digest || ""),
    // the backend's list group, less a park with Later (effectiveGroup adds
    // that back, so undoing Later in the session returns the card to Ready)
    group: (() => {
      const listed = String(row.list_group || row.group || "needs_you");
      return row.later && row.group === "ready" && listed === "needs_you" && !row.sample_wrong ? "ready" : listed;
    })(),
    signed: Boolean(row.signed),
    sampleWrong: Boolean(row.sample_wrong),
    name: String(c.name ?? row.name ?? "Unnamed place"),
    municipality: String(c.municipality ?? row.municipality ?? ""),
    location: !nameOnly && Number.isFinite(lat) && Number.isFinite(lon) ? { latitude: lat, longitude: lon } : null,
    coordinatesPrivate: nameOnly,
    tiles: nameOnly ? "barred" : (c.tiles === "allowed" || c.tiles === "barred" ? c.tiles : null),
    flags,
    holds,
    why: (guides.why || c.why || []).map(String),
    // the guide's short labels (optional): the why line's at the same place,
    // the check's on the check; the card shows them and keeps the whole
    // wording under More
    whyShort: Array.isArray(guides.why_short) ? guides.why_short.map((/** @type {any} */ s) => String(s || "")) : [],
    howToCheck: how.map((/** @type {any} */ h, /** @type {number} */ i) => (typeof h === "string" ? { id: `check-${i + 1}`, text: h, short: "" } : { id: String(h.id || `check-${i + 1}`), text: String(h.text || ""), short: String(h.short || "") })),
    doNotRely: (guides.dont || guides.do_not_rely_on || []).map(String),
    guideStatus: row.card ? String(guides.status || "draft") : null,
    needsEvidenceOnYes: typeof row.needs_evidence_on_yes === "boolean" ? row.needs_evidence_on_yes : null,
    fullRelease: Boolean(row.release_on_yes) && licence.status !== "needs_review",
    noFreshJudgment: Boolean(row.no_fresh_judgment),
    licence: { status: String(licence.status || ""), line: String(licence.line || "") },
    later: Boolean(row.later),
    decision: row.decided ? String(row.decided) : null,
    head: row.standing_hash ? String(row.standing_hash) : null,
    links: Array.isArray(c.links) ? c.links.map((/** @type {any} */ l) => ({ label: String(l.label || ""), url: String(l.url || "") })).filter((/** @type {any} */ l) => /^https:\/\//.test(l.url)) : [],
    details,
    full: typeof row.card === "object" && row.card !== null,
  };
}

// evidence is needed for every no and can't tell, and for a yes on a held or
// flagged record or one no judge of this batch read
/** @param {Card} card */
export const needsEvidence = (card) => (card.needsEvidenceOnYes !== null ? card.needsEvidenceOnYes : card.holds.length > 0 || card.flags.length > 0 || card.noFreshJudgment);
/** @param {Card} card @param {keyof typeof ANSWERS | "corrected"} answer */
export const evidenceRequired = (card, answer) => answer !== "yes" || needsEvidence(card);

// map tiles are barred only by a ground about the place's location, and a
// source whose coordinates stay private has no map at all
/** @param {Card} card */
export function mapState(card) {
  if (card.coordinatesPrivate) return { tiles: false, why: "No map: this source's coordinates stay private, so the card shows the name and municipality only." };
  if (!card.location) return { tiles: false, why: "No map: the source gives no location." };
  if (card.tiles === "barred" || card.flags.some((f) => LOCATION_GROUNDS.has(f))) return { tiles: false, why: "No map: the place is flagged on a ground about its location." };
  return { tiles: true, why: "" };
}

/** @param {Card} card @param {string} reviewLocation */
export function yesOutcome(card, reviewLocation = "preview") {
  if (reviewLocation !== "preview") return "This batch is reviewed on the local screen; nothing can be decided here.";
  if (card.noFreshJudgment) return "A yes records your answer; the place stays held until a judge of a later batch reads it.";
  if (card.licence.status === "needs_review") return "A yes records your answer; nothing from this source is exported while its licence needs review.";
  if (card.fullRelease) return "A yes confirms it; it is released in full, marked provisional, when your decisions are returned.";
  if (card.flags.length) return "A yes confirms it; it stays out of exports because of its flag.";
  return "A yes confirms it.";
}

// the group a card shows in: a Ready card parked with Later moves to Needs
// you until the Later is undone (the project's rule)
/** @param {{ group: string, later?: boolean }} c */
export const effectiveGroup = (c) => (c.later && c.group === "ready" ? "needs_you" : c.group);

// the panel's order: Needs you, then Ready, then the rest; in each group the
// cards parked with Later come last, then the local screen's sequence
/** @template {{ group: string, later?: boolean, seq: number }} T @param {T[]} cards @returns {T[]} */
export function sortCards(cards) {
  const rank = /** @type {Record<string, number>} */ ({ needs_you: 0, ready: 1, other: 2 });
  return [...cards].sort((x, y) => (rank[effectiveGroup(x)] ?? 3) - (rank[effectiveGroup(y)] ?? 3) || Number(Boolean(x.later)) - Number(Boolean(y.later)) || x.seq - y.seq);
}

// the counts the batch list shows, from the groups the import gave each card
// and the cards parked with Later
/** @param {{ group: string, later?: boolean }[]} cards */
export function groupCounts(cards) {
  const out = { needs_you: 0, ready: 0, other: 0 };
  for (const c of cards) {
    const e = effectiveGroup(c);
    const g = /** @type {"needs_you" | "ready" | "other"} */ (e in out ? e : "other");
    out[g] += 1;
  }
  return out;
}

// what the batch already says about a card, for the sample: an answer given
// here, or the worship use (or state) the card was settled with
/** @param {Card} card */
export function settledText(card) {
  if (card.decision) return `Decided here: ${DISPOSITION_TEXT[card.decision] || words(card.decision)}`;
  if (!card.full) return "Loading the settled answer…";
  const find = (/** @type {RegExp} */ re) => card.details.find((d) => re.test(d.label) && d.value);
  const use = find(/^worship use$/i);
  if (use) return `Settled: ${use.value}`;
  const state = find(/^state$/i);
  if (state) return `Settled state: ${state.value}`;
  return "No settled answer on the card";
}

// why the group sign-off cannot go ahead, or null when it can (option two:
// about twenty settled cards read; three or more wrong, a hold, or a source
// whose licence needs review stops it)
/** @param {{ batch: any, sample: { candidate_ref: string }[], results: Record<string, string> }} s */
export function signOffRefusal({ batch, sample, results }) {
  if (!batch) return "No batch is open.";
  if (batch.review_location && batch.review_location !== "preview") return "This batch is reviewed on the local screen, so it is signed off there.";
  if (batch.hold) return `The batch is held (${batch.hold.reason || "no reason given"}). Lift the hold first.`;
  if (batch.policy && batch.policy.group_signoff_allowed === false && !(batch.licence && batch.licence.status === "needs_review")) return "This batch is never signed off together; decide its cards one by one.";
  if (batch.licence && batch.licence.status === "needs_review") return "This source's licence needs review, so its batch is never signed off together; decide its cards one by one.";
  if (!sample.length) return "No sample is drawn: nothing in this batch is settled.";
  const marked = sample.filter((c) => results[c.candidate_ref] === "right" || results[c.candidate_ref] === "wrong");
  const wrong = sample.filter((c) => results[c.candidate_ref] === "wrong").length;
  if (wrong > wrongAllowed(sample.length)) return `${wrong} of the ${sample.length} sampled cards ${wrong === 1 ? "is" : "are"} wrong; a sample of ${sample.length} allows ${allowedText(sample.length)} wrong, so the batch is not signed off together. Decide its cards one by one.`;
  if (marked.length < sample.length) return `Read every sampled card first: ${sample.length - marked.length} still to mark right or wrong.`;
  return null;
}

// a client key for one write; the backend writes it once however often it is sent
export function newClientKey() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return `br-${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// a failure that may not have reached the backend (offline, a dropped
// connection, a gateway error) rather than a refusal
/** @param {unknown} err */
export function isTransient(err) {
  if (err instanceof TypeError) return true;
  const m = err instanceof Error ? err.message : String(err);
  return /Failed to fetch|NetworkError|Load failed|network connection|backend error (0|5\d\d)\b/i.test(m);
}

// ---- the backend ------------------------------------------------------------
/** @typedef {(kind: "query" | "mutation", path: string, args: object) => Promise<any>} Call */
/** the backend's batch-review functions through the panel's call
 * @param {Call} call */
export function backendApi(call) {
  /** @param {any} page */
  const rowsOf = (page) => (page && (page.page || page.cards || page.rows || page.entries)) || [];
  return {
    listBatches: async () => { const r = await call("query", PATHS.listBatches, {}); return Array.isArray(r) ? r : (r && r.batches) || []; },
    /** @param {string} batch_id */
    batchCards: async (batch_id) => {
      /** @type {any[]} */
      const rows = [];
      /** @type {number | null} */
      let after = null;
      for (let i = 0; i < 1000; i += 1) {
        /** @type {any} */
        const args = { batch_id, limit: 200 };
        if (after !== null) args.after_seq = after;
        const page = await call("query", PATHS.batchCards, args);
        rows.push(...rowsOf(page));
        if (!page || page.next_seq === null || page.next_seq === undefined) return rows;
        after = page.next_seq;
      }
      return rows;
    },
    /** one page of slim cards: the rows and where the next page starts (null at the end)
     * @param {string} batch_id @param {number | null} after @param {number} limit */
    batchCardsPage: async (batch_id, after, limit) => {
      /** @type {any} */
      const args = { batch_id, limit };
      if (after !== null) args.after_seq = after;
      const page = await call("query", PATHS.batchCards, args);
      return { rows: rowsOf(page), next: page && page.next_seq !== null && page.next_seq !== undefined ? Number(page.next_seq) : null };
    },
    /** @param {string} batch_id @param {string} candidate_ref */
    card: (batch_id, candidate_ref) => call("query", PATHS.card, { batch_id, candidate_ref }),
    /** @param {string} batch_id @param {string} candidate_ref */
    cardHistory: async (batch_id, candidate_ref) => { const r = await call("query", PATHS.cardHistory, { batch_id, candidate_ref }); return Array.isArray(r) ? r : rowsOf(r); },
    /** @param {string} batch_id @param {number | null} before */
    batchHistory: async (batch_id, before) => {
      /** @type {any} */
      const args = { batch_id, limit: 50 };
      if (before !== null) args.before_seq = before;
      const r = await call("query", PATHS.batchHistory, args);
      return { entries: Array.isArray(r) ? r : rowsOf(r), cursor: r && r.next_before_seq !== undefined ? r.next_before_seq : null };
    },
    /** @param {string} batch_id */
    verifyChain: (batch_id) => call("query", PATHS.verifyChain, { batch_id }),
    /** @param {string} batch_id */
    sampleDraw: (batch_id) => call("query", PATHS.sampleDraw, { batch_id }),
    /** @param {object} args */
    decide: (args) => call("mutation", PATHS.decide, args),
    /** @param {object} args */
    later: (args) => call("mutation", PATHS.later, args),
    /** @param {object} args */
    holdBatch: (args) => call("mutation", PATHS.holdBatch, args),
    /** @param {object} args */
    signOff: (args) => call("mutation", PATHS.signOff, args),
  };
}
/** @typedef {ReturnType<typeof backendApi>} Api */

// ---- the outbox: writes not yet confirmed, kept on this device ---------------
/** @typedef {{ key: string, op: "decide" | "later", args: any, label: string, batch_id: string, ref: string, restore: { evidence: string, ticks: string[], name: string, lat: string, lon: string }, prev?: { decision: string | null, head: string | null, later: boolean } }} Pending */
/** @param {string} userKey */
function outbox(userKey) {
  const key = OUTBOX_PREFIX + userKey;
  /** @returns {Pending[]} */
  const read = () => { try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  /** @param {Pending[]} items */
  const write = (items) => { try { if (items.length) localStorage.setItem(key, JSON.stringify(items)); else localStorage.removeItem(key); } catch {} };
  return {
    read,
    /** @param {Pending} p */
    add: (p) => write([...read().filter((x) => x.key !== p.key), p]),
    /** @param {string} k */
    remove: (k) => write(read().filter((x) => x.key !== k)),
  };
}

// ---- markup -------------------------------------------------------------------
/** @param {string[]} items */
const list = (items) => (items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : '<p class="pow-muted">None given.</p>');

/** @param {Card} card */
export function whyLines(card) {
  // the import writes the whole list (flags and holds in words), each line
  // with its short label where the guide gives one; a card without one is
  // described from its flags and holds here
  if (card.why.length) {
    const seen = new Set();
    return card.why.flatMap((text, i) => (seen.has(text) ? [] : (seen.add(text), [{ text, short: card.whyShort[i] || text }])));
  }
  const out = [];
  for (const f of card.flags) out.push(`Flagged: ${GROUND_TEXT[f] || words(f)}.`);
  const holds = card.holds.filter((h) => h !== "sensitivity_flag");
  if (holds.length) out.push(`Held for your read: ${holds.map(words).join("; ")}.`);
  if (card.noFreshJudgment) out.push("No judge of this batch read it.");
  if (!out.length) out.push("The source lists it, and nothing on the record needs a read.");
  return out.map((text) => ({ text, short: text }));
}

/** @param {{ label: string, value: string }[]} rows */
function detailsList(rows) {
  if (!rows.length) return '<p class="pow-muted">Nothing more on this card.</p>';
  return `<dl class="br-details-list">${rows.map((d) => `<div><dt>${esc(d.label)}</dt><dd>${esc(d.value || "(empty)")}</dd></div>`).join("")}</dl>`;
}

/** Street View at the point: a plain link out built from its coordinates
 * (no lookup, no api call), in the place card's link idiom
 * @param {{ latitude: number, longitude: number }} loc */
export function streetViewUrl(loc) {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`;
}
/** @param {{latitude: number, longitude: number}} loc */
function streetViewEmbedUrl(loc) {
  const key = typeof window !== "undefined" ? String(/** @type {any} */ (window).GOOGLE_MAPS_API_KEY || "") : "";
  if (!key) return "";
  const params = new URLSearchParams({ key, location: `${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`, radius: "100", source: "outdoor", heading: "0", pitch: "0" });
  return `https://www.google.com/maps/embed/v1/streetview?${params.toString()}`;
}
/** @param {{ latitude: number, longitude: number }} loc */
function osmUrl(loc) {
  const lat = loc.latitude.toFixed(6);
  const lon = loc.longitude.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=19/${lat}/${lon}`;
}

// a check's first sentence, its label on the card; the whole wording is under More
/** @param {string} text */
export function firstSentence(text) {
  const t = String(text || "").trim();
  const m = t.match(/^(.+?[.!?])(\s+)(?=[A-Z0-9"'(])/);
  return m ? m[1] : t;
}

// the place's one line: the municipality, and where the map cannot show the point, why
/** @param {Card} card */
export function placeLine(card) {
  const where = card.municipality || "";
  const map = mapState(card);
  const note = card.coordinatesPrivate ? "Location withheld" : !card.location ? "No exact location" : !map.tiles ? "Location flagged: no map" : "";
  return [where, note].filter(Boolean).join(" · ");
}

// the card's position: "3 of 91 · 70 need you", with its group only when it is not Needs you
/** @param {Card} card @param {{ index: number, total: number, signedOff?: boolean, remaining?: number | null }} at */
function stateHtml(card, at) {
  const shownGroup = effectiveGroup(card);
  const parts = [`${esc(card.seq || at.index + 1)} of ${esc(at.total)}`];
  if (card.later) parts.push("Later");
  else if (shownGroup !== "needs_you") parts.push(esc(GROUP_TEXT[shownGroup] || shownGroup));
  if (card.decision) parts.push(`Decided: ${esc(DISPOSITION_TEXT[card.decision] || card.decision)}`);
  // after a group sign-off each card says whether the sign-off covers it
  if (at.signedOff) parts.push(card.signed ? '<span data-signed="true">signed off together</span>' : card.sampleWrong ? '<span data-signed="false">marked wrong in the sample, so not in the sign-off</span>' : '<span data-signed="false">not in the sign-off</span>');
  if (typeof at.remaining === "number") parts.push(`<span class="br-remaining" id="br-remaining" data-remaining="${at.remaining}">${remainingText(at.remaining)}</span>`);
  return parts.join(" · ");
}

/** the card's markup; the form's values are set after (restore). the first
 * view holds the name, the place's line, the card's position, Street View,
 * at most two why lines, the ticks and the pinned question; everything else
 * is behind "More about this card" (#br-details)
 * the first view has no room for the coordinates beside Street View (the
 * row wraps and pushes the guide under the question), so they lead "More
 * about this card", where a tap copies them
 * @param {Card} card @param {{ index: number, total: number, reviewLocation: string, pending: string | null, signedOff?: boolean, remaining?: number | null, satellite?: boolean | null }} at */
export function cardHtml(card, at) {
  const readOnly = at.reviewLocation !== "preview";
  const loading = !card.full;
  const need = needsEvidence(card);
  const map = mapState(card);
  const loc = card.coordinatesPrivate ? `not shown for this source${card.municipality ? `; municipality: ${esc(card.municipality)}` : ""}`
    : `${card.location ? `${coordsCopyHtml(card.location.latitude, card.location.longitude, "br-action br-link")}` : "None given."} <button type="button" class="br-action br-fix-open" data-act="open-fix" aria-keyshortcuts="c"${readOnly ? " disabled" : ""}>${card.location ? "Correct the location" : "Add a location"}</button>`;
  const licence = card.licence.line || card.licence.status ? `<p class="br-licence" data-licence-status="${esc(card.licence.status)}">Licence: ${esc(card.licence.line || words(card.licence.status))}${card.licence.status === "needs_review" ? " <strong>(needs review: never exported, never signed off together)</strong>" : ""}</p>` : "";
  // while the guide loads, the answers wait (a key or a tap says so)
  const answer = (/** @type {string} */ k, /** @type {string} */ key, /** @type {string} */ text) => `<button type="button" class="br-action br-answer" data-answer="${k}" aria-keyshortcuts="${key}"${readOnly ? " disabled" : loading ? ' aria-disabled="true"' : ""}>${text}</button>`;
  const why = whyLines(card);
  // a check's short label from its guide, else its first sentence
  const shortChecks = card.howToCheck.map((h) => ({ ...h, short: h.short || firstSentence(h.text) }));
  const whyCut = why.slice(0, 2).some((w) => w.short !== w.text);
  const cut = shortChecks.some((h) => h.short !== h.text);
  const draft = card.guideStatus && card.guideStatus !== "approved" ? ' <span class="br-draft" id="br-guide-draft">Draft guide</span>' : "";
  const checks = shortChecks.length
    ? `<fieldset class="br-checks"><legend>How to check <span class="br-legend-note">(tick what you did)</span></legend>${shortChecks.map((h) => `<label class="br-check"><input type="checkbox" name="br-tick" value="${esc(h.id)}"> <span>${esc(h.short)}</span></label>`).join("")}</fieldset>`
    : '<p class="pow-muted br-no-guide">No checking guide for this source yet.</p>';
  const guide = loading
    ? '<p class="br-guide-loading" id="br-guide-loading" role="status">Loading the guide…</p>'
    : `<section class="br-guide" id="br-why"><h4>Why you're seeing it${draft}</h4>${list(why.slice(0, 2).map((w) => w.short))}</section>
<section class="br-guide" id="br-how">${checks}</section>`;
  const parked = card.later;
  // Street View and Satellite where the map may show the point
  const hasEmbed = Boolean(map.tiles && card.location && streetViewEmbedUrl(card.location));
  const go = map.tiles && card.location
    ? `<div class="br-go" id="br-go">${hasEmbed ? '<button type="button" class="br-action br-link" data-act="streetview-inline" aria-expanded="false">Show Street View</button>' : ""}<a class="br-action br-link" data-link="streetview" href="${esc(streetViewUrl(card.location))}" target="_blank" rel="noopener noreferrer" aria-label="${hasEmbed ? "Google ↗ Street View" : "Street View Google ↗"}">${hasEmbed ? "" : "Street View "}<span class="link-dest">Google ↗</span></a>${at.satellite === null || at.satellite === undefined ? "" : `<button type="button" class="br-action br-link" data-act="satellite" aria-pressed="${at.satellite}">Satellite</button>`}</div>${hasEmbed ? '<div class="br-sv-host" id="br-sv-host" hidden></div>' : ""}`
    : "";
  const more = [
    whyCut ? `<section class="br-guide" id="br-why-full"><h4>Why, in full</h4>${list(why.map((w) => w.text))}</section>` : why.length > 2 ? `<section class="br-guide"><h4>Also why</h4>${list(why.slice(2).map((w) => w.text))}</section>` : "",
    cut ? `<section class="br-guide" id="br-how-full"><h4>How to check, in full</h4>${list(card.howToCheck.map((h) => h.text))}</section>` : "",
    loading ? "" : `<section class="br-guide" id="br-dont"><h4>Don't rely on</h4>${list(card.doNotRely)}</section>`,
  ].join("");
  return `<div class="br-card-top" id="br-card-top"><h3 class="br-name" id="br-card-title" tabindex="-1">${esc(card.name)}</h3>
${placeLine(card) ? `<p class="br-place" id="br-place">${esc(placeLine(card))}</p>` : ""}
<p class="br-state" id="br-card-state">${stateHtml(card, at)}</p></div>
${readOnly ? '<p class="br-readonly" role="note">Reviewed on the local screen: read only here.</p>' : ""}
${go}
<div class="br-guides" id="br-guides" aria-busy="${loading}">${guide}</div>
<section class="br-ask" aria-labelledby="br-question"><p class="br-question" id="br-question">Is this a place of worship in use now?</p>
<div class="br-answers">${answer("yes", "y", "Yes")}${answer("no", "n", "No")}${answer("unsure", "u", "Can't tell")}<button type="button" class="br-action br-quiet br-later" data-act="later" aria-keyshortcuts="l" aria-describedby="br-later-line"${readOnly ? " disabled" : ""}>${parked ? "Undo Later" : "Later"}</button></div>
<p class="br-sr" id="br-later-line">${parked ? "Parked: last in Needs you until you decide it or undo Later." : "Later parks this card with no decision, your evidence as a note; it waits last in Needs you."}</p>
<label class="br-evidence-field" for="br-evidence"><span class="br-evidence-label">Evidence <span class="br-need-note" id="br-evidence-need">${need ? "needed" : "for No and Can't tell"}</span></span>
<textarea id="br-evidence" rows="1" aria-describedby="br-evidence-need br-evidence-hint" placeholder="A link, or a line on what you found"${readOnly ? " disabled" : ""}></textarea></label>
<p class="br-sr" id="br-evidence-hint">${need ? "Evidence is needed for every answer on this card, eight characters or more." : "Evidence of eight characters or more is needed for No and Can't tell."} While you type here, keys type text: Esc returns to the card (the text is kept); Enter saves an answer that waits for evidence.</p>
<p class="br-error" id="br-card-error" role="alert"></p></section>
<details class="br-more" id="br-details"><summary><span class="br-more-label">More about this card</span> <span class="br-more-what">guide, source, name, location, keys</span></summary>
<div class="br-more-body">${card.location && !card.coordinatesPrivate ? `<p class="br-coords-first" id="br-coords-more">Coordinates ${coordsCopyHtml(card.location.latitude, card.location.longitude, "br-action br-link")}</p>` : ""}${more}
<dl class="br-facts">
<div><dt>If you say yes</dt><dd id="br-yes-outcome">${esc(yesOutcome(card, at.reviewLocation))}</dd></div>
<div><dt>Name on the map</dt><dd><label class="br-inline" for="br-name-edit"><span class="br-hint">Saved with your yes</span><input id="br-name-edit" type="text" autocomplete="off" spellcheck="false" value="${esc(card.name)}"${readOnly ? " disabled" : ""}></label></dd></div>
<div><dt>Location</dt><dd id="br-location-shown">${loc}</dd></div>
</dl>
<div class="br-fix" id="br-fix" hidden>${card.coordinatesPrivate ? '<p>Locations from this source are corrected on the local screen, so no coordinate is typed here.</p>' : `<p><strong>Correct the location</strong> of ${esc(card.name)}. Saving, or answering yes with both coordinates filled, records a yes at the corrected point; give the reason in the evidence box.</p>
<div class="br-row"><label class="pow-field" for="br-fix-lat">Latitude <span class="br-hint">(decimal degrees, south negative)</span><input id="br-fix-lat" type="text" inputmode="decimal" autocomplete="off"></label>
<label class="pow-field" for="br-fix-lon">Longitude <span class="br-hint">(decimal degrees, west negative)</span><input id="br-fix-lon" type="text" inputmode="decimal" autocomplete="off"></label></div>
<div class="br-row"><button type="button" class="br-action br-primary" data-act="save-fix">Save the correction</button><button type="button" class="br-action" data-act="cancel-fix">Cancel</button></div>`}</div>
<div class="br-map" id="br-map">${map.tiles && card.location ? `<div class="br-row"><a class="br-action br-link" data-link="osm" href="${esc(osmUrl(card.location))}" target="_blank" rel="noopener noreferrer">Map <span class="link-dest">OpenStreetMap ↗</span></a></div>` : `<p class="br-hint" id="br-map-why">${esc(map.why)}</p>`}${card.links.length ? `<div class="br-row">${card.links.map((l) => `<a class="br-action br-link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} <span class="link-dest">↗</span></a>`).join("")}</div>` : ""}</div>
${licence}
<p class="br-hint">Card hash ${esc(shortHash(card.cardHash))} · preview digest ${esc(shortHash(card.digest))}${card.licence.status ? ` · licence status ${esc(words(card.licence.status))}` : ""}</p>${card.full ? detailsList(card.details) : '<p class="br-hint">Loading the rest of the card…</p>'}
<p class="br-keys">Keys: <kbd>y</kbd> Yes, <kbd>n</kbd> No, <kbd>u</kbd> Can't tell, <kbd>l</kbd> Later, <kbd>t</kbd> evidence, <kbd>e</kbd> name, <kbd>c</kbd> location, <kbd>j</kbd> and <kbd>k</kbd> next and previous card, <kbd>h</kbd> history, <kbd>b</kbd> sign-off, <kbd>i</kbd> this section, <kbd>Esc</kbd> back.</p></div></details>`;
}

/** an entry in words; a later answer on a card says what it replaced
 * ("No (was Yes)"), from the entries this device holds
 * @param {any} e @param {Map<string, any>} [byHash] */
export function entryWords(e, byHash = new Map()) {
  const p = e.payload || {};
  /** @param {string | null | undefined} h */
  const answerOf = (h) => {
    const prev = h ? byHash.get(h) : null;
    const d = prev && prev.payload && prev.payload.disposition;
    return d ? DISPOSITION_TEXT[d] || words(d) : null;
  };
  if (e.kind === "disposition") {
    const prev = p.replaces ? answerOf(p.replaces) : null;
    return `${DISPOSITION_TEXT[p.disposition] || words(p.disposition)}${prev ? ` (was ${prev})` : p.replaces ? " (replaces an earlier answer)" : ""}${p.name_edit ? `, named ${p.name_edit}` : ""}${p.location_edit ? ", location corrected" : ""}`;
  }
  if (e.kind === "correction") {
    const now = answerOf(p.by);
    const prev = answerOf(p.supersedes || p.replaces);
    return `Correction: ${now && prev ? `${now} replaces ${prev}` : "a new answer replaces an earlier one"} (entry ${shortHash(p.by)} supersedes entry ${shortHash(p.supersedes || p.replaces)})`;
  }
  if (e.kind === "hold") return `Batch held: ${p.reason || ""}`;
  if (e.kind === "batch_signoff") return `Signed off together (draw ${p.draw ?? "?"}, ${p.wrong ?? (p.sample_results || []).filter((/** @type {any} */ r) => r.wrong).length} wrong)`;
  if (e.kind === "sample_draw") return `Sample drawn (draw ${p.draw ?? "?"}, ${count(Number(p.population_size ?? (p.refs || []).length), "card", "cards")} in the population)`;
  return KIND_TEXT[e.kind] || words(e.kind);
}

/** @param {any} a */
const actorText = (a) => (a && typeof a === "object" ? `${a.initials || a.user_key || "someone"}${a.role ? ` (${a.role === "pi" ? "lead" : a.role})` : ""}` : String(a || ""));

/** a check id in words: its text on a card this device holds, else a plain
 * id in words, else a general phrase (an id the import hashed means nothing
 * to a reader)
 * @param {string} id @param {Map<string, string>} checkText */
export const checkWords = (id, checkText) => checkText.get(id) || (/^chk-[0-9a-f]+$/i.test(id) ? CHECK_UNKNOWN : words(id));

/** history entries, newest first; names and check wording from the cards
 * this device holds. in a batch's history each card entry names the card by
 * its number and municipality and opens that card's history
 * @param {any[]} entries @param {Card | null} card @param {Card[]} [known] @param {any[]} [lookup] entries held only to say what a later answer replaced */
export function historyHtml(entries, card, known = [], lookup = []) {
  if (!entries.length) return '<p class="pow-muted">Nothing recorded yet.</p>';
  const checkText = new Map([...(card ? [card] : []), ...known].flatMap((c) => c.howToCheck.map((h) => [h.id, h.text])));
  const cardOf = new Map(known.map((c) => [c.ref, c]));
  const byHash = new Map([...lookup, ...entries].map((e) => [e.entry_hash, e]));
  const sorted = [...entries].sort((a, b) => (Number(b.seq ?? 0) - Number(a.seq ?? 0)) || ((Number(new Date(b.at)) || 0) - (Number(new Date(a.at)) || 0)));
  return `<ol class="br-timeline">${sorted.map((e) => {
    const p = e.payload || {};
    const supersedes = p.replaces || p.supersedes || null;
    const ticks = Array.isArray(p.checks_ticked) && p.checks_ticked.length ? `<div>Checks ticked: ${p.checks_ticked.map((/** @type {string} */ id) => esc(checkWords(id, checkText))).join("; ")}</div>` : "";
    const c = e.candidate_ref ? cardOf.get(e.candidate_ref) : null;
    const which = e.candidate_ref && !card
      ? ` <button type="button" class="pow-btn pow-btn-quiet br-open-history" data-ref="${esc(e.candidate_ref)}">${c ? `Card ${esc(c.seq)}: ${esc(c.name)}${c.municipality ? `, ${esc(c.municipality)}` : ""}` : `Card ${esc(e.candidate_ref)}`}</button>`
      : "";
    return `<li data-kind="${esc(e.kind)}" data-entry="${esc(e.entry_hash)}"><div class="br-when">${esc(localTime(e.at))} · ${esc(actorText(e.actor))}</div>
<div class="br-what"><strong>${esc(entryWords(e, byHash))}</strong>${which}</div>
${p.note ? `<div>Evidence: ${esc(p.note)}</div>` : ""}${ticks}
${supersedes && e.kind !== "correction" ? `<div class="br-supersedes">Supersedes entry ${esc(shortHash(supersedes))}</div>` : ""}
<div class="pow-muted br-hashes">entry ${esc(shortHash(e.entry_hash))} · parent ${esc(shortHash(e.parent_hash))}</div></li>`;
  }).join("")}</ol>`;
}

/** how many Needs you cards are left to answer, in words
 * @param {number} n */
export const remainingText = (n) => (n === 0 ? "none need you" : `${n} need you`);

/** the chain's check; in a card's history the count is the batch's, and says so
 * @param {any} v @param {number | null} [cardEntries] */
export function chainHtml(v, cardEntries = null) {
  if (!v) return '<p class="br-chain" data-chain="unknown">Chain: not checked.</p>';
  const n = Number(v.count ?? v.entries ?? 0);
  if (v.ok && cardEntries !== null) return `<p class="br-chain" data-chain="ok"><span aria-hidden="true">✓</span> Batch chain verified: ${count(n, "entry", "entries")} across the whole batch (${cardEntries} of them this card's), each naming the one before.</p>`;
  if (v.ok) return `<p class="br-chain" data-chain="ok"><span aria-hidden="true">✓</span> Chain verified: ${count(n, "entry", "entries")}, each naming the one before.</p>`;
  const at = v.first_break || {};
  return `<p class="br-chain" data-chain="broken"><span aria-hidden="true">✗</span> Chain broken at entry ${esc(at.seq ?? "?")}${at.reason ? `: ${esc(at.reason)}` : ""}. Nothing after it can be trusted until the lead checks it.</p>`;
}

// ---- the panel ------------------------------------------------------------------
/**
 * opens batch review over the map; Escape or Back to the map returns to the opener
 * @param {{ call?: Call, api?: Api, userKey: string, opener?: HTMLElement | null, map?: any, maplibregl?: any }} host
 */
export async function openBatchReview(host) {
  document.querySelector(".br-pane")?.remove();
  loadBatchReviewCss();
  const api = host.api || backendApi(/** @type {Call} */ (host.call));
  const box = outbox(host.userKey);
  const pane = document.createElement("section");
  pane.className = "shell-sheet br-pane";
  pane.setAttribute("role", "dialog");
  pane.setAttribute("aria-modal", "true");
  pane.setAttribute("aria-labelledby", "br-title");
  // the status line follows the header; on a phone it sits at the foot of
  // the panel (batch-review.css), so the header stays short
  pane.innerHTML = `<div class="sheet-head br-head"><div class="sheet-titles"><h2 id="br-title" tabindex="-1">Batch review</h2><p class="br-sub" id="br-sub">Choose a batch</p></div><button type="button" class="br-focus-btn" data-act="focus" aria-pressed="false" title="The card fills the screen">Focus</button><button type="button" class="panel-close" data-act="close" aria-label="Back to the map" title="Back to the map"><span aria-hidden="true">×</span></button></div>
<nav class="br-views" aria-label="Batch review views" hidden></nav>
<div class="br-hold" id="br-hold" hidden></div>
<p class="br-status" id="br-status" role="status" aria-live="polite"></p>
<div class="br-mapnote" id="br-mapnote" role="status" hidden><p class="br-mapnote-text" id="br-mapnote-text"></p><button type="button" class="br-action br-mapnote-retry" data-act="map-retry">Retry</button></div>
<div class="br-inset" id="br-inset" hidden><div class="br-inset-map" id="br-inset-map" aria-hidden="true"></div><button type="button" class="br-inset-go" data-act="inset" aria-label="Show this place on the big map"><span class="br-inset-label">Big map</span></button><p class="br-inset-credit" id="br-inset-credit"></p></div>
<div class="br-body" id="br-body"><p class="pow-muted" role="status">Loading the batches…</p></div>`;
  (document.querySelector(".map-chrome") || document.body).appendChild(pane);
  // the map's controls step aside while the panel is open (batch-review.css)
  document.body.classList.add("br-open");
  const body = /** @type {HTMLElement} */ (pane.querySelector("#br-body"));
  const statusEl = /** @type {HTMLElement} */ (pane.querySelector("#br-status"));
  const subEl = /** @type {HTMLElement} */ (pane.querySelector("#br-sub"));
  // Hold batch lives in the batch's own view (Sign-off)
  const holdBox = () => /** @type {HTMLElement | null} */ (pane.querySelector("#br-hold"));
  const viewsEl = /** @type {HTMLElement} */ (pane.querySelector(".br-views"));
  /** @type {HTMLElement} */ (pane.querySelector("#br-title")).focus();

  /** @type {any[]} */
  let batches = [];
  /** @type {any} */
  let batch = null;
  /** @type {Card[]} */
  let cards = [];
  let index = 0;
  /** @typedef {"batches" | "card" | "done" | "card-history" | "batch-history" | "signoff"} View */
  /** @type {View} */
  let view = "batches";
  // A reviewer can leave the batch while a page of cards is in flight.
  const batchVisible = () => view !== "batches";
  /** @type {Map<string, Card>} */
  const full = new Map();
  /** @type {Map<string, Promise<void>>} */
  const fetching = new Map();
  let appearedAt = 0;
  /** @type {string | null} */
  let waiting = null;
  let marker = /** @type {any} */ (null);
  /** @type {Record<string, { evidence: string, ticks: string[], name: string, lat: string, lon: string }>} */
  const drafts = {};
  // References are unique only within a batch.
  /** @param {string} ref */
  const cardKey = (ref) => JSON.stringify([batch.batch_id, ref]);
  let sending = false;
  /** @type {any} */
  let retryTimer = null;

  // ---- status line: saving, saved, unsent --------------------------------
  /** @param {string} text @param {"" | "ok" | "error" | "saving"} [kind] */
  const say = (text, kind = "") => { statusEl.textContent = text; statusEl.dataset.kind = kind; };
  const unsentLine = () => {
    const n = box.read().length;
    pane.dataset.unsent = String(n);
    return n ? `${n} unsent: kept on this device and sent when the connection returns.` : "";
  };

  // ---- close ------------------------------------------------------------------
  /** @param {KeyboardEvent} e */
  const onKey = (e) => handleKey(e);
  const onOnline = () => void flush();
  // a card opened by a pointer focuses its name with no drawn ring (the ring
  // is the keyboard's); a screen reader hears the same name either way
  let byPointer = false;
  const onPointer = () => { byPointer = true; };
  const onAnyKey = () => { byPointer = false; pane.querySelectorAll(".br-focus-quiet").forEach((el) => el.classList.remove("br-focus-quiet")); };
  // set once the panel closes: a page or a card still loading then draws
  // nothing, makes no small map and never moves the map
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdropSelect()?.removeEventListener("pow-style", syncSatellite);
    opening += 1;
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("keydown", onAnyKey, true);
    document.removeEventListener("pointerdown", onPointer, true);
    window.removeEventListener("online", onOnline);
    clearTimeout(retryTimer);
    bannerWatch?.disconnect();
    phoneQuery?.removeEventListener?.("change", syncMapNote);
    leaveMap();
    dropInset();
    pane.remove();
    document.body.classList.remove("br-open", "br-focus");
    host.opener?.focus();
  };
  // sign-out or an account change in another tab (panel.js) closes the panel,
  // its marker and its keys at once
  pane.addEventListener("pow-leave", () => close());
  pane.addEventListener("click", (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    const act = t.closest("[data-act]")?.getAttribute("data-act");
    if (act === "close") close();
    else if (act === "focus") setFocus(!focus);
    else if (act === "map-retry") /** @type {HTMLElement | null} */ (document.getElementById("map-banner-retry"))?.click();
    // the inset: Focus off, and the big map on the place
    else if (act === "inset") { setFocus(false); /** @type {HTMLElement | null} */ (pane.querySelector('[data-act="focus"]'))?.focus(); }
  });
  document.addEventListener("keydown", onAnyKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("online", onOnline);

  // ---- views ------------------------------------------------------------------
  // the views: All batches as the way back, then a segmented control (the
  // site's basemap switch idiom: the view in force pressed); the header's
  // line names the batch and says when it is held
  function renderViews() {
    const hold = holdBox();
    if (!batch) { viewsEl.innerHTML = ""; viewsEl.hidden = true; subEl.textContent = "Choose a batch"; if (hold) hold.hidden = true; return; }
    viewsEl.hidden = false;
    // Hold batch shows in the batch's own view, Sign-off
    if (hold) { hold.hidden = view !== "signoff"; if (!hold.hidden && !hold.querySelector("form")) renderHold(); }
    const name = String(batch.name || batch.label || batch.source_id || batch.batch_id);
    subEl.innerHTML = `${esc(name)}${batch.hold ? ' · <span class="br-held" id="br-held">Held</span>' : ""}`;
    const pressed = (/** @type {string} */ v) => (v === "card" ? view === "card" || view === "done" : v === "history" ? view === "card-history" || view === "batch-history" : view === v);
    const seg = (/** @type {string} */ v, /** @type {string} */ label, /** @type {string} */ key) => `<button type="button" class="br-seg-btn" data-view="${v}" aria-pressed="${pressed(v)}"${key ? ` aria-keyshortcuts="${key}"` : ""}>${label}</button>`;
    viewsEl.innerHTML = `<button type="button" class="br-back" data-view="batches"><span aria-hidden="true">‹</span> Batches</button><div class="br-seg" role="group" aria-label="View">${seg("card", "Cards", "r")}${seg("history", "History", "h")}${seg("signoff", "Sign-off", "b")}</div>`;
    viewsEl.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => setView(/** @type {any} */ (b.getAttribute("data-view")))));
  }
  function renderHold() {
    const el = holdBox();
    if (!batch || !el) return;
    const readOnly = batch.review_location !== "preview";
    if (batch.hold) {
      el.innerHTML = `<div class="br-hold-row" data-held="true"><button type="button" class="br-action" data-act="unhold"${readOnly ? " disabled" : ""}>Lift the hold</button><span class="br-hold-line">Held: ${esc(String(batch.hold.reason || "").replace(/[.\s]+$/, ""))}. No group sign-off until lifted.</span></div>`;
    } else {
      el.innerHTML = `<div class="br-hold-row" data-held="false"><button type="button" class="br-action" data-act="hold"${readOnly ? " disabled" : ""}>Hold batch</button><span class="br-hold-line">Stops the group sign-off until you lift it; cards can still be decided.</span></div>`;
    }
    el.querySelector('[data-act="hold"]')?.addEventListener("click", askHold);
    el.querySelector('[data-act="unhold"]')?.addEventListener("click", () => void setHold(false, ""));
  }
  function askHold() {
    const el = holdBox();
    if (!el) return;
    el.innerHTML = `<form class="br-hold-form"><label class="pow-field" for="br-hold-reason">Why hold this batch? <span class="br-hint">(shown in History)</span><input id="br-hold-reason" type="text" autocomplete="off" required minlength="8"></label><div class="br-row"><button type="submit" class="br-action br-primary">Hold batch</button><button type="button" class="br-action" data-act="cancel-hold">Cancel</button></div></form>`;
    const input = /** @type {HTMLInputElement} */ (el.querySelector("#br-hold-reason"));
    input.focus();
    el.querySelector('[data-act="cancel-hold"]')?.addEventListener("click", renderHold);
    el.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const reason = input.value.trim();
      if (reason.length < MIN_EVIDENCE) { say("Not held: give a reason of eight characters or more.", "error"); input.focus(); return; }
      void setHold(true, reason);
    });
  }
  /** @param {boolean} on @param {string} reason */
  async function setHold(on, reason) {
    const before = batch.hold;
    batch.hold = on ? { reason } : null;
    renderHold();
    renderViews();
    say(on ? "Holding the batch…" : "Lifting the hold…", "saving");
    try {
      await api.holdBatch(on ? { batch_id: batch.batch_id, reason, client_key: newClientKey() } : { batch_id: batch.batch_id, reason: reason || "hold lifted", undo: true, client_key: newClientKey() });
      say(on ? "Saved: the batch is held; the group sign-off is stopped." : "Saved: the hold is lifted.", "ok");
    } catch (err) {
      batch.hold = before;
      renderHold();
      renderViews();
      say(`Not saved: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
    if (view === "signoff") void renderSignoff();
  }

  /** @param {View} v */
  function setView(v) {
    if (!batch && v !== "batches") return;
    // History opens the card's history when a card is at hand, else the batch's
    if (/** @type {string} */ (v) === "history") v = cards[index] ? "card-history" : "batch-history";
    view = v;
    renderViews();
    if (v === "batches") { leaveMap(); batches = []; void renderBatches(); }
    else if (v === "card") renderCard();
    else if (v === "done") renderDone();
    else if (v === "card-history") void renderCardHistory();
    else if (v === "batch-history") void renderBatchHistory();
    else if (v === "signoff") void renderSignoff();
    // history and the sample show the batch, not the last card's street
    if (v === "card-history" || v === "batch-history" || v === "signoff") showBatch();
  }

  // ---- the batch list ------------------------------------------------------------
  async function renderBatches() {
    try {
      if (!batches.length) batches = await api.listBatches();
    } catch (err) {
      body.innerHTML = `<p class="pow-error" role="alert">The batches did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
      return;
    }
    if (!pane.isConnected) return;
    if (!batches.length) { body.innerHTML = '<p class="pow-muted">No batch is on this backend yet.</p>'; return; }
    // one row a batch, in the Places list's idiom: the name over one muted
    // line, the counts at the right
    body.innerHTML = `<p class="br-intro">Needs you: cards to read. Ready: settled cards a group sign-off covers.</p>
<ul class="br-batches">${batches.map((b, i) => {
      const c = b.counts || b.group_counts || {};
      const notes = [b.review_location === "preview" ? "" : "read only here", b.signoff ? '<span data-signed="true">signed off together</span>' : "", b.hold ? "held" : "", b.licence && b.licence.status === "needs_review" ? "licence needs review" : "", Number(c.later) > 0 ? `<span data-count="later">${esc(Number(c.later))} ${Number(c.later) === 1 ? "card" : "cards"} parked with Later</span>` : ""].filter(Boolean);
      return `<li><button type="button" class="place-row br-batch" data-batch="${i}" data-batch-id="${esc(b.batch_id)}"><span class="place-row-name br-batch-name">${esc(b.name || b.label || b.source_id)}</span>
<span class="place-row-meta br-batch-meta">${esc(b.card_count ?? "?")} ${b.card_count === 1 ? "card" : "cards"}${notes.length ? ` · ${notes.join(" · ")}` : ""}</span>
<span class="place-row-distance br-counts"><span data-count="needs_you"><strong>${esc(c.needs_you ?? "?")}</strong> need you</span><span data-count="ready"><strong>${esc(c.ready ?? "?")}</strong> ready</span></span></button></li>`;
    }).join("")}</ul>`;
    body.querySelectorAll(".br-batch").forEach((el) => el.addEventListener("click", () => void openBatch(batches[Number(el.getAttribute("data-batch"))])));
    /** @type {HTMLElement | null} */ (body.querySelector(".br-batch"))?.focus();
  }

  // the batch's slim cards: the first page paints its first actionable card
  // (Needs you, not parked) at once; the later pages load behind it, and the
  // card on screen keeps its place as they join the panel's order
  let opening = 0;
  let loadedAll = true;
  /** @type {Promise<void>} */
  let loaded = Promise.resolve();
  /** @param {any} b */
  async function openBatch(b) {
    batch = b;
    full.clear();
    fetching.clear();
    // a reopened batch draws every mark again: what the loader tried on an
    // earlier visit is read afresh
    pointsTried.clear();
    draw = null;
    results = {};
    cards = [];
    index = 0;
    const token = (opening += 1);
    loadedAll = false;
    /** @type {() => void} */
    let done = () => {};
    loaded = new Promise((r) => { done = r; });
    body.innerHTML = '<p class="pow-muted" role="status">Loading the cards…</p>';
    view = "card";
    renderViews();
    let painted = false;
    /** @type {number | null} */
    let after = null;
    for (;;) {
      let page;
      try {
        page = await api.batchCardsPage(b.batch_id, after, painted || after !== null ? PAGE_CARDS : FIRST_PAGE);
      } catch (err) {
        if (closed || token !== opening) { done(); return; }
        const text = `The cards did not load: ${err instanceof Error ? err.message : String(err)}`;
        if (!painted) body.innerHTML = `<p class="pow-error" role="alert">${esc(text)}</p>`;
        else say(`${text}. Reopen the batch to load the rest.`, "error");
        loadedAll = true;
        done();
        return;
      }
      if (closed || token !== opening || batch !== b) { done(); return; }
      const here = painted && cards[index] ? cards[index].ref : null;
      const fresh = Array.from(page.rows, (r) => cardView(r, b));
      for (const c of fresh) if (c.full) full.set(c.ref, c);
      cards = cards.concat(fresh);
      // unsent writes of this batch keep their place: the card shows as decided
      for (const p of box.read()) if (p.batch_id === b.batch_id && fresh.some((c) => c.ref === p.ref)) applyLocal(p);
      cards = sortCards(cards);
      if (here) index = Math.max(0, cards.findIndex((c) => c.ref === here));
      // a page after the first: its located cards get their marks
      if (painted && batchVisible()) drawMarks();
      const last = page.next === null;
      if (!painted && (last || cards.some((c) => effectiveGroup(c) === "needs_you" && !c.later))) {
        painted = true;
        index = 0;
        say(unsentLine(), box.read().length ? "error" : "");
        if (view === "card") renderCard();
        void flush();
      }
      if (last) break;
      after = page.next;
    }
    loadedAll = true;
    done();
    if (view === "card") updateRemaining();
  }
  // the cards still to answer in Needs you (a can't tell stays there, as on
  // the local screen): counted on this device once every card is loaded,
  // the backend's count until then
  function remaining() {
    if (!batch) return null;
    if (!loadedAll) return batch.counts && typeof batch.counts.needs_you === "number" ? batch.counts.needs_you : null;
    return cards.filter((c) => effectiveGroup(c) === "needs_you" && c.decision !== ANSWERS.yes && c.decision !== ANSWERS.no).length;
  }
  function updateRemaining() {
    const el = body.querySelector("#br-remaining");
    const n = remaining();
    if (el && n !== null) { el.textContent = remainingText(n); el.setAttribute("data-remaining", String(n)); }
  }

  // ---- cards -------------------------------------------------------------------------
  /** @param {number} i */
  function prefetch(i) {
    const token = opening;
    const source = batch;
    for (let k = i; k < Math.min(cards.length, i + PREFETCH + 1); k += 1) {
      const c = cards[k];
      if (full.has(c.ref) || fetching.has(c.ref)) continue;
      const ref = c.ref;
      fetching.set(ref, api.card(source.batch_id, ref).then((row) => {
        if (closed || token !== opening) return;
        const v = cardView(row, source);
        const now = cards.find((x) => x.ref === ref);
        if (now) { v.group = now.group; v.later = now.later; v.decision = now.decision; v.head = v.head || now.head; v.signed = v.signed || now.signed; v.sampleWrong = v.sampleWrong || now.sampleWrong; }
        full.set(ref, v);
        // the guide paints now, so the settle guard starts again from here,
        // and a line asking the reviewer to wait for it is cleared
        if (view === "card" && cards[index] && cards[index].ref === ref) {
          // the wait line goes first: the status line's height changes the
          // card's room, so the refill measures the room it will keep
          if (statusEl.textContent === GUIDE_WAIT) say("", "");
          renderCard(true);
          appearedAt = performance.now();
        }
      }).catch(() => { if (token === opening) fetching.delete(ref); }));
    }
  }
  /** @param {string} ref */
  const cardOf = (ref) => full.get(ref) || cards.find((c) => c.ref === ref) || null;

  // the pinned question box covers the foot of the card's scroll, so the
  // scroll keeps that much clear (scroll-padding): a line scrolled or
  // focused into view, such as the end of the guide, stops above the box
  /** @type {ResizeObserver | null} */
  let askWatch = null;
  function watchAsk() {
    const ask = /** @type {HTMLElement | null} */ (body.querySelector(".br-ask"));
    const setPad = () => { if (ask) body.style.setProperty("--br-ask-h", `${Math.ceil(ask.getBoundingClientRect().height)}px`); };
    if (askWatch) askWatch.disconnect();
    if (!ask) { body.style.removeProperty("--br-ask-h"); return; }
    setPad();
    if (typeof ResizeObserver === "function") { askWatch = new ResizeObserver(setPad); askWatch.observe(ask); }
  }

  /** @param {boolean} [refill] the same card again, now complete */
  function renderCard(refill = false) {
    if (closed || !batch) return;
    if (!cards.length) { body.innerHTML = '<p class="pow-muted">This batch has no cards.</p>'; return; }
    index = Math.max(0, Math.min(index, cards.length - 1));
    const slim = cards[index];
    const card = cardOf(slim.ref) || slim;
    const keep = refill ? snapshot() : null;
    const focusId = refill && document.activeElement && body.contains(document.activeElement) ? document.activeElement.id : "";
    body.innerHTML = `<article class="br-card" data-ref="${esc(card.ref)}" data-full="${card.full}">${cardHtml(card, { index, total: Number(batch.card_count) || cards.length, reviewLocation: batch.review_location, pending: waiting, signedOff: Boolean(batch.signoff), remaining: remaining(), satellite: satelliteState() })}</article>`;
    if (!refill) { appearedAt = performance.now(); waiting = null; }
    watchAsk();
    restore(card.ref, keep || drafts[cardKey(card.ref)]);
    wireCard(card);
    // the shown coordinates copy on a tap
    body.querySelectorAll("[data-copy-coords]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); void copyCoords(/** @type {HTMLElement} */ (b)); }));
    showOnMap(card);
    // the first card may have just switched the backdrop to Satellite
    body.querySelector('[data-act="satellite"]')?.setAttribute("aria-pressed", String(satelliteState() === true));
    prefetch(index + 1);
    if (!card.full) prefetch(index);
    try { if (localStorage.getItem(DETAILS_KEY) === "open") /** @type {HTMLDetailsElement} */ (body.querySelector("#br-details")).open = true; } catch {}
    const scrolled = body.scrollTop;
    // a new card opens at its top, its title focused where it stands (no
    // engine's own focus scroll, which WebKit makes after this returns)
    // the name keeps the quiet focus while the last input was a pointer (a
    // refill redraws it with the full card)
    const name = /** @type {HTMLElement | null} */ (body.querySelector("#br-card-title"));
    name?.classList.toggle("br-focus-quiet", byPointer);
    if (!refill) { body.scrollTop = 0; name?.focus({ preventScroll: true }); }
    else if (focusId) /** @type {HTMLElement | null} */ (body.querySelector(`#${focusId}`))?.focus({ preventScroll: true });
    // a card opening, or its guide arriving before the reviewer has scrolled
    if (card.full && (!refill || scrolled === 0)) liftSoon(card.ref);
  }

  // lifted now, and again once layout settles (a late font or focus scroll
  // can move the guide after the first measure), unless the reviewer has
  // scrolled or moved on since
  // (the lift is kept for each frame of the card's first second: an engine
  // may restore or move the scroll after the card paints; a wheel, touch,
  // press or key on the card ends it, so a reviewer's own scroll is never undone)
  function liftSoon(/** @type {string} */ ref) {
    const token = (liftToken += 1);
    const until = performance.now() + 1000;
    const kinds = ["wheel", "touchstart", "pointerdown", "keydown"];
    let mine = true;
    const stop = () => { mine = false; };
    for (const type of kinds) body.addEventListener(type, stop, { passive: true });
    const frame = () => {
      if (mine && token === liftToken && view === "card" && cards[index] && cards[index].ref === ref) {
        liftGuideEnd();
        if (performance.now() < until) { requestAnimationFrame(frame); return; }
      }
      for (const type of kinds) body.removeEventListener(type, stop);
    };
    frame();
  }

  // the guide's last line is never under the pinned question box when a card
  // opens: the box's height is measured now (the body keeps that much clear
  // as its scroll padding), and the card scrolls just enough to lift the line
  // above the box. the card's name, its state and the instruction are pinned
  // at the top (.br-card-top), so they always show; the guide scrolls beneath
  // them only as far as the first line under them (Street View, or the
  // guide's heading and its draft line) stays in view
  let liftToken = 0;
  function liftGuideEnd() {
    const ask = /** @type {HTMLElement | null} */ (body.querySelector(".br-ask"));
    const last = /** @type {HTMLElement | null} */ (body.querySelector("#br-how .br-check:last-of-type") || body.querySelector("#br-why li:last-child"));
    // the first line under the pinned top: Street View and Satellite where the card has them, else the guide's heading
    const first = /** @type {HTMLElement | null} */ (body.querySelector("#br-go") || body.querySelector("#br-why"));
    const top = /** @type {HTMLElement | null} */ (body.querySelector(".br-card-top"));
    if (!ask || !last) return;
    const boxH = Math.ceil(ask.getBoundingClientRect().height);
    const topH = top ? Math.ceil(top.getBoundingClientRect().height) : 0;
    body.style.setProperty("--br-ask-h", `${boxH}px`);
    body.style.setProperty("--br-top-h", `${topH}px`);
    // Leave the selected panorama in view. The guide follows it in the scroll.
    if (body.querySelector("#br-sv-host:not([hidden])")) return;
    const view = body.getBoundingClientRect();
    const need = last.getBoundingClientRect().bottom + 4 - (view.bottom - boxH);
    if (need <= 0) return;
    const below = (/** @type {HTMLElement | null} */ el) => (el ? el.getBoundingClientRect().top - view.top - topH - 2 : need);
    // on a laptop, never past the first line under the pinned top, so nothing
    // is tucked beneath it; on a phone a guide too tall for the screen scrolls
    // beneath the pinned top, so its last line clears the question box, while
    // one that nearly fits (within 8 px, the line's foot at the box's edge)
    // keeps Street View and the guide's heading in view
    const cap = below(first);
    const room = window.matchMedia(PHONE_MEDIA).matches && need - cap > 8 ? need : cap;
    body.scrollTop += Math.max(0, Math.min(need, room));
  }

  // ---- the map follows the card -------------------------------------------------
  // a card with a point flies the map there at street zoom with a selected
  // marker, padded so the panel never covers it (beside the panel on a
  // laptop, in the strip above it on a phone); a card with no point fits the
  // located cards of its municipality this device holds, or leaves the map;
  // a card whose point must not reach the tile host (a location flag, or a
  // source whose coordinates stay private) never moves the map. leaving the
  // cards returns the map, and its backdrop, to where they were
  /** @type {{ center: any, zoom: number, bearing: number, pitch: number, padding: any } | null} */
  let camera = null;
  /** @type {string | null} */
  let backdropWas = null;
  const STREET_ZOOM = 17;
  const backdropSelect = () => /** @type {HTMLSelectElement | null} */ (document.getElementById("basemapSelect"));
  const hasBackdrop = (/** @type {string} */ id) => Boolean(backdropSelect() && Array.from(/** @type {HTMLSelectElement} */ (backdropSelect()).options).some((o) => o.value === id));
  /** @param {string} id */
  function setBackdrop(id) {
    const sel = backdropSelect();
    if (!sel || sel.value === id || !hasBackdrop(id)) return;
    sel.value = id;
    // the panel's own switch, not the person's choice (panel.js keeps a choice)
    const ev = new Event("change", { bubbles: true });
    Object.assign(ev, { powAuto: true });
    sel.dispatchEvent(ev);
  }
  // whether Satellite is on (null when the site offers no satellite backdrop)
  const satelliteState = () => {
    const sel = backdropSelect();
    if (!sel || !host.map || !hasBackdrop("satellite")) return null;
    return (sel.value === "auto" ? sel.selectedOptions[0]?.dataset.style : sel.value) === "satellite";
  };
  function syncSatellite() {
    body.querySelector('[data-act="satellite"]')?.setAttribute("aria-pressed", String(satelliteState() === true));
  }
  backdropSelect()?.addEventListener("pow-style", syncSatellite);
  function cameraPadding() {
    // Focus: the panel covers the map, so the map is centred plainly
    if (focus) return { top: 0, bottom: 0, left: 0, right: 0 };
    const r = pane.getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    // the panel at the right: the map's open part is to its left
    if (r.left > W * 0.3) return { top: 70, bottom: 90, left: 40, right: Math.max(40, Math.round(W - r.left + 24)) };
    // the panel below a strip of map: the strip, under the site's top pill
    return { top: Math.min(64, Math.max(8, Math.round(r.top / 3))), left: 24, right: 24, bottom: Math.max(16, Math.round(H - r.top + 12)) };
  }
  function keepCamera() {
    if (closed || camera || !host.map) return;
    const m = host.map;
    try {
      camera = { center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing ? m.getBearing() : 0, pitch: m.getPitch ? m.getPitch() : 0, padding: m.getPadding ? m.getPadding() : undefined };
    } catch { camera = null; }
    // On maps with automatic styles, the camera alone controls the switch.
    if (hasBackdrop("auto")) return;
    // Satellite at card zoom, from the site's own backdrops, or the backdrop
    // the person chose in the menu while signed in (panel.js keeps that
    // choice). the switch to Satellite outlines the menu until it is first
    // opened or changed, so the way to another backdrop shows
    const sel = backdropSelect();
    /** @type {string | null} */
    let chosen = null;
    let seen = false;
    try { chosen = localStorage.getItem("powBackdropChoice:v1"); seen = localStorage.getItem("powBackdropSeen:v1") === "1"; } catch {}
    const want = chosen && hasBackdrop(chosen) ? chosen : hasBackdrop("satellite") ? "satellite" : null;
    if (sel && backdropWas === null && want && sel.value !== want) {
      backdropWas = sel.value;
      setBackdrop(want);
      if (want === "satellite" && !chosen && !seen) sel.classList.add("pow-backdrop-auto");
    }
  }
  function dropMarker() { try { marker?.remove(); } catch {} marker = null; }
  // ---- the batch's places on the map ---------------------------------------------
  // every card of the open batch with a point the map may show has its own
  // mark: a hollow ring while it waits for a decision, a filled disc with a
  // tick once decided (shape, not colour alone), and the card on screen
  // larger with a thicker ring. a click on a mark opens its card. a flagged
  // card (whatever the flag), or one whose coordinates stay private, never
  // has a mark. marks are the page's own elements, so they
  // ask nothing of the tile host and outlive a change of backdrop
  /** @type {Map<string, { marker: any, el: HTMLButtonElement, at: string }>} */
  const marks = new Map();
  function dropMarks() {
    for (const m of marks.values()) { try { m.marker.remove(); } catch {} }
    marks.clear();
  }
  function drawMarks() {
    const gl = host.maplibregl;
    if (closed || !batch || !host.map || !gl || typeof gl.Marker !== "function") { dropMarks(); return; }
    const current = view === "card" && cards[index] ? cards[index].ref : null;
    const keep = new Set();
    for (const row of cards) {
      const c = cardOf(row.ref) || row;
      if (!c.location || c.coordinatesPrivate || c.flags.length || !mapState(c).tiles) continue;
      keep.add(c.ref);
      const at = [c.location.longitude, c.location.latitude];
      let m = marks.get(c.ref);
      // a mark kept from an earlier draw moves to the card's point if that has changed
      if (m && m.at !== at.join(",")) {
        try { m.marker.setLngLat(at); m.at = at.join(","); } catch {}
      }
      if (!m) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "br-mark";
        el.dataset.ref = c.ref;
        const ref = c.ref;
        el.addEventListener("click", (e) => { e.stopPropagation(); openCardByRef(ref); });
        try {
          m = { el, marker: new gl.Marker({ element: el, anchor: "center" }).setLngLat(at).addTo(host.map), at: at.join(",") };
        } catch { continue; }
        marks.set(c.ref, m);
      }
      const decided = Boolean(c.decision);
      const here = c.ref === current;
      m.el.dataset.state = decided ? "decided" : "open";
      m.el.dataset.current = String(here);
      m.el.setAttribute("aria-label", `${c.name || "Unnamed place"}: ${decided ? "decided" : "waiting for a decision"}${here ? ", the card on screen" : ""}`);
      m.el.title = `${c.name || "Unnamed place"} (${decided ? "decided" : "waiting"})`;
    }
    for (const [ref, m] of marks) if (!keep.has(ref)) { try { m.marker.remove(); } catch {} marks.delete(ref); }
    void fillPoints();
  }
  // a card's point arrives with its full card: the batch's other cards are
  // read in the background, a few at a time, and each located one gets its
  // mark as it arrives. one pass at a time; a card that fails to load is not
  // asked for again in this batch
  /** @type {number | null} */
  let pointsFor = null;
  /** @type {Set<string>} */
  const pointsTried = new Set();
  async function fillPoints() {
    if (closed || !batch || !host.map || pointsFor === opening) return;
    const token = opening;
    pointsFor = token;
    try {
      for (let round = 0; round < 500; round += 1) {
        if (closed || token !== opening || view === "batches") return;
        const want = cards.map((c) => c.ref).filter((r) => !full.has(r) && !fetching.has(r) && !pointsTried.has(r)).slice(0, 12);
        if (!want.length) return;
        want.forEach((r) => pointsTried.add(r));
        await ensureFull(want);
        if (!closed && token === opening && batchVisible()) drawMarks();
      }
    } finally {
      if (pointsFor === token) pointsFor = null;
    }
  }
  /** @param {string} ref */
  function openCardByRef(ref) {
    if (closed) return;
    const i = cards.findIndex((c) => c.ref === ref);
    if (i < 0) return;
    index = i;
    view = "card";
    renderViews();
    renderCard();
  }
  // the map back where it was before the first card moved it
  function leaveMap() {
    dropMarks();
    dropMarker();
    insetFor(null);
    // the backdrop as it was, unless the person has since chosen one in the menu
    const sel = backdropSelect();
    /** @type {string | null} */
    let chosen = null;
    try { chosen = localStorage.getItem("powBackdropChoice:v1"); } catch {}
    if (backdropWas !== null && !(chosen && sel && sel.value === chosen)) setBackdrop(backdropWas);
    backdropWas = null;
    sel?.classList.remove("pow-backdrop-auto");
    if (!camera || !host.map) { camera = null; return; }
    try { host.map.jumpTo(camera); } catch {}
    camera = null;
  }
  /** @param {Card} card */
  function showOnMap(card) {
    if (closed) return;
    dropMarker();
    drawMarks();
    const m = host.map;
    if (!m) { insetFor(null); return; }
    const state = mapState(card);
    try {
      if (state.tiles && card.location) {
        keepCamera();
        // the small map once the backdrop switch is asked for, so it is made
        // on the new backdrop rather than drawn on the old one and reloaded
        insetFor(card);
        const at = [card.location.longitude, card.location.latitude];
        const maxZoom = typeof m.getMaxZoom === "function" ? Number(m.getMaxZoom()) : STREET_ZOOM;
        m.jumpTo({ center: at, zoom: Math.min(STREET_ZOOM, Number.isFinite(maxZoom) ? maxZoom : STREET_ZOOM), bearing: 0, pitch: 0, padding: cameraPadding() });
        // the card's own marker only where it has no mark of the batch's (a
        // flagged card on a ground not about its location)
        if (host.maplibregl && host.maplibregl.Marker && !marks.get(card.ref)) {
          const el = document.createElement("div");
          el.className = "br-marker";
          el.setAttribute("aria-hidden", "true");
          el.dataset.ref = card.ref;
          marker = new host.maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(at).addTo(m);
        }
        return;
      }
      insetFor(null);
      // no point: the municipality's located cards, where the map may show them
      if (!card.location && !card.coordinatesPrivate && state.why.includes("no location") && card.municipality) {
        const near = [...full.values()].filter((c) => c.municipality === card.municipality && c.location && mapState(c).tiles).map((c) => /** @type {{ latitude: number, longitude: number }} */ (c.location));
        if (near.length && typeof m.fitBounds === "function") { keepCamera(); fitPoints(near); return; }
      }
    } catch {}
    // a point the map may not show, or no place to fit: the batch view, so
    // the map never stays on an earlier card's street
    showBatch();
  }
  /** @param {{ latitude: number, longitude: number }[]} pts */
  function fitPoints(pts) {
    const lons = pts.map((p) => p.longitude);
    const lats = pts.map((p) => p.latitude);
    const pad = 0.01;
    host.map.fitBounds([[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]], { padding: cameraPadding(), maxZoom: 14, duration: 0 });
  }
  // the batch view: the batch's located cards this device holds (those the
  // map may show), fitted at zoom 14 or wider; with none, the camera from
  // before the batch moved the map. History, Sign-off, the end of Needs you
  // and a card whose point may not be shown all show it
  function showBatch() {
    if (closed) return;
    dropMarker();
    drawMarks();
    insetFor(null);
    const m = host.map;
    if (!m) return;
    try {
      const refs = new Set(cards.map((c) => c.ref));
      const pts = [...full.values()].filter((c) => refs.has(c.ref) && c.location && mapState(c).tiles).map((c) => /** @type {{ latitude: number, longitude: number }} */ (c.location));
      if (pts.length && typeof m.fitBounds === "function") { keepCamera(); fitPoints(pts); return; }
      if (camera) m.jumpTo(camera);
    } catch {}
  }
  // Satellite: the site's satellite backdrop on, or back to Toner where offered
  // Treat a press as a manual choice for later cards and visits.
  function toggleSatellite() {
    const sel = backdropSelect();
    const on = satelliteState() === true;
    const want = on ? (hasBackdrop("toner") ? "toner" : "streets") : "satellite";
    if (!sel || !hasBackdrop(want)) return;
    if (!on && !hasBackdrop("auto") && backdropWas === null) backdropWas = sel.value;
    sel.value = want;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    sel.classList.remove("pow-backdrop-auto");
    const btn = body.querySelector('[data-act="satellite"]');
    if (btn) btn.setAttribute("aria-pressed", String(!on));
  }

  // ---- Focus: the card fills the screen, with a small map of the place ---------
  // the switch in the header; its state is kept on this device. with Focus
  // on, the panel fills the screen between the site's top bar and its bottom
  // bar, and a small map at the card's top shows the place at street zoom (a
  // second map, not interactive, made the first time it is needed from the
  // big map's own style, removed when the panel closes). a tap on it turns
  // Focus off with the big map on the place. where the map library or the
  // style fails, it shows the place's coordinates
  const phoneQuery = typeof window.matchMedia === "function" ? window.matchMedia(PHONE_MEDIA) : null;
  let focus = (() => {
    const kept = readFocus();
    if (kept !== null) return kept;
    return Boolean(phoneQuery && phoneQuery.matches);
  })();
  const focusBtn = /** @type {HTMLElement} */ (pane.querySelector('[data-act="focus"]'));
  const insetBox = /** @type {HTMLElement} */ (pane.querySelector("#br-inset"));
  const insetMapEl = /** @type {HTMLElement} */ (pane.querySelector("#br-inset-map"));
  const creditEl = /** @type {HTMLElement} */ (pane.querySelector("#br-inset-credit"));
  /** @type {{ map: any, marker: any, failed: boolean } | null} */
  let inset = null;
  // the wait for the big map's new style, and whether its style.load is watched
  /** @type {any} */
  let insetWait = 0;
  let bigStyleWatched = false;
  // the card on screen, when the view is the card
  const shownCard = () => (view === "card" && batch && cards.length ? cardOf(cards[index].ref) || cards[index] : null);
  /** @param {boolean} on */
  function applyFocus(on) {
    focus = on;
    document.body.classList.toggle("br-focus", on);
    focusBtn.setAttribute("aria-pressed", String(on));
    syncMapNote();
  }
  /** @param {boolean} on */
  function setFocus(on) {
    applyFocus(on);
    writeFocus(on);
    // the map and the inset follow the card again, padded for the new layout
    const card = shownCard();
    if (card) showOnMap(card);
  }
  // the big map's style for the inset, and its credit lines (focus.js)
  const insetStyle = () => styleForInset(host.map);
  const creditOf = styleCredit;
  /** the place's coordinates as text, when the inset cannot draw a map @param {Card} card */
  function insetText(card) {
    insetBox.dataset.inset = "text";
    creditEl.textContent = "";
    const loc = /** @type {{ latitude: number, longitude: number }} */ (card.location);
    insetMapEl.innerHTML = `<p class="br-inset-text">${esc(loc.latitude.toFixed(5))}, ${esc(loc.longitude.toFixed(5))}</p>`;
  }
  /** @param {[number, number]} at */
  function makeInset(at) {
    const gl = host.maplibregl;
    /** @type {{ map: any, marker: any, failed: boolean }} */
    const made = { map: null, marker: null, failed: false };
    const fail = () => {
      made.failed = true;
      try { made.map?.remove(); } catch {}
      made.map = null;
      made.marker = null;
      const card = shownCard();
      if (inset === made && card && card.location) insetText(card);
    };
    try {
      const style = insetStyle();
      // the shared small map (focus.js); the style failing before the map
      // loads leaves the coordinates instead
      const got = makeInsetMap({ gl, container: insetMapEl, style, at, zoom: STREET_ZOOM, markerClass: "br-inset-marker", onFail: fail });
      made.map = got.map;
      made.marker = got.marker;
      creditEl.textContent = creditOf(style);
      insetBox.dataset.inset = "map";
    } catch {
      made.failed = true;
      made.map = null;
      made.marker = null;
    }
    return made;
  }
  // the inset shows the card on screen while Focus is on, when the card has a
  // point the map may show; otherwise it is hidden
  /** @param {Card | null} card */
  function insetFor(card) {
    const show = Boolean(!closed && focus && card && host.map && card.location && !card.coordinatesPrivate && mapState(card).tiles);
    insetBox.hidden = !show;
    if (!show || !card || !card.location) return;
    /** @type {[number, number]} */
    const at = [card.location.longitude, card.location.latitude];
    insetBox.dataset.ref = card.ref;
    insetBox.dataset.at = at.join(",");
    watchBigStyle();
    // the big map between backdrops (a card's switch to Satellite) has no
    // style to copy yet: the inset is made once that style has loaded
    if (!inset && bigStyleLoading()) {
      if (!insetWait) {
        insetBox.dataset.inset = "wait";
        creditEl.textContent = "";
        insetMapEl.textContent = "";
        insetWait = setTimeout(() => {
          insetWait = 0;
          if (inset) return;
          // no style after ten seconds: the coordinates, as when the style fails
          inset = { map: null, marker: null, failed: true };
          const c = shownCard();
          if (!insetBox.hidden && c && c.location) insetText(c);
        }, 10000);
      }
      return;
    }
    if (!inset) inset = makeInset(at);
    if (inset.failed || !inset.map) { insetText(card); return; }
    try {
      inset.map.resize();
      inset.map.jumpTo({ center: at, zoom: STREET_ZOOM });
      inset.marker?.setLngLat(at);
    } catch { insetText(card); }
  }
  // whether the big map is loading a new style (getStyle() gives nothing until it has)
  function bigStyleLoading() {
    const m = host.map;
    if (!m || typeof m.once !== "function" || typeof m.isStyleLoaded !== "function" || typeof m.getStyle !== "function") return false;
    try { return !m.isStyleLoaded() && !m.getStyle(); } catch { return false; }
  }
  // the big map's backdrop changed: the inset is made now if it was waiting,
  // or takes the new style, so the two maps show the same backdrop
  function onBigStyle() {
    clearTimeout(insetWait);
    insetWait = 0;
    if (closed) return;
    const card = shownCard();
    if (!inset) { if (card && !insetBox.hidden) insetFor(card); return; }
    if (inset.failed || !inset.map || typeof inset.map.setStyle !== "function") return;
    const style = insetStyle();
    if (!style) return;
    try {
      inset.map.setStyle(style, { diff: false });
      creditEl.textContent = creditOf(style);
    } catch {}
  }
  function watchBigStyle() {
    if (bigStyleWatched || !host.map || typeof host.map.on !== "function") return;
    host.map.on("style.load", onBigStyle);
    bigStyleWatched = true;
  }
  function dropInset() {
    clearTimeout(insetWait);
    insetWait = 0;
    if (bigStyleWatched) { try { host.map.off("style.load", onBigStyle); } catch {} bigStyleWatched = false; }
    try { inset?.marker?.remove(); } catch {}
    try { inset?.map?.remove(); } catch {}
    inset = null;
    insetMapEl.textContent = "";
  }
  // the site's load notice (places that could not load, with Retry) sits
  // where the panel is with Focus on, and over the strip of map on a phone;
  // there it hides (batch-review.css) and the panel carries its words and
  // its Retry
  const noteEl = /** @type {HTMLElement} */ (pane.querySelector("#br-mapnote"));
  function syncMapNote() {
    const banner = document.getElementById("map-banner");
    const on = Boolean(banner && !banner.hidden && (focus || (phoneQuery && phoneQuery.matches)));
    noteEl.hidden = !on;
    if (!on || !banner) return;
    /** @type {HTMLElement} */ (noteEl.querySelector("#br-mapnote-text")).textContent = banner.querySelector("#map-banner-text")?.textContent || "";
    /** @type {HTMLElement} */ (noteEl.querySelector('[data-act="map-retry"]')).textContent = banner.querySelector("#map-banner-retry")?.textContent || "Retry";
  }
  const bannerEl = document.getElementById("map-banner");
  const bannerWatch = bannerEl && typeof MutationObserver === "function" ? new MutationObserver(() => syncMapNote()) : null;
  bannerWatch?.observe(/** @type {HTMLElement} */ (bannerEl), { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true, characterData: true });
  phoneQuery?.addEventListener?.("change", syncMapNote);
  applyFocus(focus);

  /** the form's state for the card on screen */
  function snapshot() {
    const v = (/** @type {string} */ id) => /** @type {HTMLInputElement | null} */ (body.querySelector(id))?.value ?? "";
    return {
      evidence: v("#br-evidence"),
      ticks: Array.from(body.querySelectorAll('input[name="br-tick"]:checked'), (el) => /** @type {HTMLInputElement} */ (el).value),
      name: v("#br-name-edit"),
      lat: v("#br-fix-lat"),
      lon: v("#br-fix-lon"),
    };
  }
  /** @param {string} ref @param {{ evidence: string, ticks: string[], name: string, lat: string, lon: string } | undefined | null} s */
  function restore(ref, s) {
    if (!s) return;
    const set = (/** @type {string} */ id, /** @type {string} */ value) => { const el = /** @type {HTMLInputElement | null} */ (body.querySelector(id)); if (el && value) el.value = value; };
    set("#br-evidence", s.evidence);
    set("#br-name-edit", s.name);
    set("#br-fix-lat", s.lat);
    set("#br-fix-lon", s.lon);
    if (s.lat || s.lon) { const fix = /** @type {HTMLElement | null} */ (body.querySelector("#br-fix")); if (fix) { fix.hidden = false; openMore(); } }
    for (const el of body.querySelectorAll('input[name="br-tick"]')) /** @type {HTMLInputElement} */ (el).checked = s.ticks.includes(/** @type {HTMLInputElement} */ (el).value);
    drafts[cardKey(ref)] = s;
  }

  // Keep a reviewer's choice when the same card is redrawn.
  const hiddenPanoramas = new Set();
  /** @param {Card} card */
  function wireCard(card) {
    body.querySelectorAll("[data-answer]").forEach((b) => b.addEventListener("click", () => void answer(/** @type {any} */ (b.getAttribute("data-answer")), true)));
    body.querySelector('[data-act="later"]')?.addEventListener("click", () => void later());
    body.querySelector('[data-act="save-fix"]')?.addEventListener("click", () => void answer("corrected", true));
    body.querySelector('[data-act="open-fix"]')?.addEventListener("click", () => openFix());
    body.querySelector('[data-act="satellite"]')?.addEventListener("click", () => toggleSatellite());
    const btn = /** @type {HTMLButtonElement | null} */ (body.querySelector('[data-act="streetview-inline"]'));
    function toggleStreetView() {
      if (!btn) return;
      const svHost = /** @type {HTMLElement | null} */ (body.querySelector("#br-sv-host"));
      if (!svHost || !card.location) return;
      if (!svHost.hidden) {
        svHost.hidden = true;
        hiddenPanoramas.add(cardKey(card.ref));
        btn.setAttribute("aria-expanded", "false");
        btn.textContent = "Show Street View";
        return;
      }
      hiddenPanoramas.delete(cardKey(card.ref));
      if (svHost.firstChild) {
        svHost.hidden = false;
        btn.setAttribute("aria-expanded", "true");
        btn.textContent = "Hide Street View";
        return;
      }
      const url = streetViewEmbedUrl(card.location);
      if (!url) return;
      const frame = document.createElement("iframe");
      frame.title = `Street View near ${card.name}`;
      frame.src = url;
      frame.allowFullscreen = true;
      frame.allow = "accelerometer; gyroscope";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
      svHost.textContent = "";
      svHost.appendChild(frame);
      svHost.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      btn.textContent = "Hide Street View";
    }
    btn?.addEventListener("click", toggleStreetView);
    // Only a complete, selected preview card may start an embed. Never prefetch a panorama.
    if (btn && card.full && batch?.review_location === "preview" && card.licence.status === "accepted" &&
        card.tiles === "allowed" && mapState(card).tiles && !hiddenPanoramas.has(cardKey(card.ref))) toggleStreetView();
    body.querySelector('[data-act="cancel-fix"]')?.addEventListener("click", () => { const f = /** @type {HTMLElement} */ (body.querySelector("#br-fix")); f.hidden = true; say("Correction cancelled; nothing was saved."); });
    body.querySelector("#br-details")?.addEventListener("toggle", (e) => { try { localStorage.setItem(DETAILS_KEY, /** @type {HTMLDetailsElement} */ (e.target).open ? "open" : "closed"); } catch {} });
    // typing is kept for the card while the reviewer moves about
    body.querySelector(".br-card")?.addEventListener("input", () => { drafts[cardKey(card.ref)] = snapshot(); });
    const ev = /** @type {HTMLTextAreaElement | null} */ (body.querySelector("#br-evidence"));
    ev?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && waiting) { e.preventDefault(); void answer(/** @type {any} */ (waiting), true); }
    });
  }

  // the location correction's fields, opened by c or its button
  function openFix() {
    const fix = /** @type {HTMLElement | null} */ (body.querySelector("#br-fix"));
    if (!fix) return;
    openMore();
    fix.hidden = false;
    /** @type {HTMLElement | null} */ (fix.querySelector("input, button"))?.focus();
  }
  // "More about this card", opened for a key that reaches into it (e, c)
  function openMore() {
    const d = /** @type {HTMLDetailsElement | null} */ (body.querySelector("#br-details"));
    if (d && !d.open) d.open = true;
  }
  /** @param {string} text */
  function cardError(text) {
    const el = body.querySelector("#br-card-error");
    if (el) el.textContent = text;
    say(text, "error");
  }

  /** record a decision on the card at once, before the backend answers
   * @param {Pending} p */
  function applyLocal(p) {
    const c = cards.find((x) => x.ref === p.ref);
    if (!c) return;
    const f = full.get(p.ref);
    for (const x of f ? [c, f] : [c]) {
      if (p.op === "later") x.later = !p.args.undo;
      else { x.decision = p.args.disposition; x.later = false; }
    }
  }

  /** @param {"yes" | "no" | "unsure" | "corrected"} kind @param {boolean} byHand */
  async function answer(kind, byHand) {
    if (!batch || view !== "card") return;
    if (batch.review_location !== "preview") { cardError("Not saved: this batch is reviewed on the local screen."); return; }
    if (!byHand && performance.now() - appearedAt < SETTLE_MS) return;
    if (byHand && performance.now() - appearedAt < SETTLE_MS && !waiting) return;
    const card = cardOf(cards[index].ref);
    if (!card) return;
    // the guide decides what to check and whether a yes needs evidence: no
    // answer is taken before it shows
    if (!card.full) { say(GUIDE_WAIT, "saving"); return; }
    const s = snapshot();
    const evidence = s.evidence.trim();
    // a yes with the corrected coordinates filled saves the point: it is the
    // correction, never a plain yes that drops what was typed
    const fixShown = !(/** @type {HTMLElement | null} */ (body.querySelector("#br-fix"))?.hidden ?? true);
    if (kind === "yes" && fixShown && !card.coordinatesPrivate && (s.lat.trim() || s.lon.trim())) kind = "corrected";
    // a source whose coordinates stay private: nothing typed may carry a coordinate or a map link
    if (card.coordinatesPrivate && (COORDINATE_IN_TEXT.test(`${evidence} ${s.name}`) || MAP_LINK.test(`${evidence} ${s.name}`))) {
      cardError("Not saved: this source's coordinates stay private, so the evidence and the name may not hold a coordinate or a map link. Describe what you found in words, or link a page that is not a map.");
      return;
    }
    // a name or location correction says what the place is, so it goes with a yes
    const fixOpen = !(/** @type {HTMLElement | null} */ (body.querySelector("#br-fix"))?.hidden ?? true);
    if ((kind === "no" || kind === "unsure") && ((s.name.trim() && s.name.trim() !== card.name) || (fixOpen && (s.lat.trim() || s.lon.trim())))) {
      waiting = null;
      cardError(`Not saved: a name or location correction goes with a yes. Answer yes with the correction, or undo the correction to answer ${kind === "no" ? "no" : "can't tell"}.`);
      return;
    }
    if (evidenceRequired(card, kind === "corrected" ? "corrected" : kind) && evidence.length < MIN_EVIDENCE) {
      waiting = kind;
      const ev = /** @type {HTMLTextAreaElement | null} */ (body.querySelector("#br-evidence"));
      ev?.classList.add("br-need");
      ev?.focus();
      cardError(kind === "yes" ? "This record is held or flagged, so a yes needs evidence: type a link or a line (eight characters or more), then Enter. Esc returns to the card."
        : kind === "corrected" ? "Your yes saves the corrected location, which needs a reason: type a link or a line (eight characters or more) in the evidence box, then Enter. Esc returns to the card; Cancel drops the correction."
        : `${ANSWER_TEXT[kind]} needs evidence: type a link or a line (eight characters or more), then Enter. Esc returns to the card.`);
      return;
    }
    /** @type {any} */
    const args = {
      batch_id: batch.batch_id,
      candidate_ref: card.ref,
      card_hash: card.cardHash,
      preview_card_digest: card.digest,
      // a location correction is a yes at the corrected point (the contract's dispositions are the local screen's y, n and u)
      disposition: kind === "corrected" ? ANSWERS.yes : ANSWERS[kind],
      note: evidence,
      checks_ticked: s.ticks,
      client_key: newClientKey(),
    };
    if (card.head) args.replaces = card.head;
    const name = s.name.trim();
    if ((kind === "yes" || kind === "corrected") && name && name !== card.name) args.name_edit = name;
    if (kind === "corrected") {
      if (card.coordinatesPrivate) { cardError("Not saved: locations from this source are corrected on the local screen."); return; }
      const num = /^-?\d{1,3}(\.\d+)?$/;
      if (!num.test(s.lat.trim()) || !num.test(s.lon.trim()) || Math.abs(Number(s.lat)) > 90 || Math.abs(Number(s.lon)) > 180) {
        waiting = null;
        cardError("Not saved: give the latitude (-90 to 90) and the longitude (-180 to 180) in decimal degrees.");
        /** @type {HTMLElement | null} */ (body.querySelector("#br-fix-lat"))?.focus();
        return;
      }
      args.location_edit = { lat: Number(s.lat), lon: Number(s.lon) };
    }
    const label = `${ANSWER_TEXT[kind]}: ${card.name}${args.name_edit ? `, named ${args.name_edit}` : ""}`;
    /** @type {Pending} */
    const p = { key: args.client_key, op: "decide", args, label, batch_id: batch.batch_id, ref: card.ref, restore: s, prev: { decision: card.decision, head: card.head, later: card.later } };
    enqueue(p);
  }

  async function later() {
    if (!batch || view !== "card" || batch.review_location !== "preview") return;
    const card = cardOf(cards[index].ref);
    if (!card) return;
    const s = snapshot();
    /** @type {any} */
    const args = { batch_id: batch.batch_id, candidate_ref: card.ref, card_hash: card.cardHash, preview_card_digest: card.digest, client_key: newClientKey() };
    if (card.later) args.undo = true;
    else if (s.evidence.trim()) args.note = s.evidence.trim();
    const label = card.later ? `Later undone: ${card.name}` : `Later: ${card.name}`;
    enqueue({ key: args.client_key, op: "later", args, label, batch_id: batch.batch_id, ref: card.ref, restore: s, prev: { decision: card.decision, head: card.head, later: card.later } });
  }

  // the write goes to the device's outbox, the screen moves on, and the
  // backend is asked in the background
  /** @param {Pending} p */
  // after a decision or a Later the next card in the panel's order opens;
  // after the last card of Needs you the panel says so and offers the sample
  // (renderDone); an undone Later keeps its card on screen
  function enqueue(p) {
    const here = cards[index];
    const wasNeeds = Boolean(here) && effectiveGroup(here) === "needs_you";
    // whether the card was parked before this write (applyLocal changes it)
    const wasParked = Boolean(here && here.later);
    // the cards loaded so far: those that arrive later are new to the reviewer
    const known = loadedAll ? null : new Set(cards.map((c) => c.ref));
    const nextRef = cards[index + 1] ? cards[index + 1].ref : null;
    box.add(p);
    applyLocal(p);
    delete drafts[cardKey(p.ref)];
    waiting = null;
    say(`Saving… ${p.label}`, "saving");
    const undoLater = p.op === "later" && p.args.undo;
    // a decision changes the draw's population: the next sample view draws again
    if (p.op === "decide") draw = null;
    cards = sortCards(cards);
    const at = (/** @type {string | null} */ ref) => cards.findIndex((c) => c.ref === ref);
    if (undoLater) { index = Math.max(0, at(p.ref)); renderCard(); }
    else {
      const next = nextRef ? cards[at(nextRef)] : null;
      // while later pages load, a parked card or the end of Needs you among
      // the cards loaded so far waits for the rest, so no card is skipped
      if (next && (!wasNeeds || effectiveGroup(next) === "needs_you") && (loadedAll || !next.later || wasParked)) { index = at(nextRef); renderCard(); }
      else if (wasNeeds && !loadedAll) {
        index = Math.max(0, at(p.ref));
        view = "done";
        body.innerHTML = '<p class="pow-muted" role="status" id="br-loading-rest">Loading the rest of the batch…</p>';
        const ref = p.ref;
        const b = batch;
        void loaded.then(() => {
          if (batch !== b || view !== "done" || !body.querySelector("#br-loading-rest")) return;
          const i = cards.findIndex((c) => c.ref === ref);
          const needs = (/** @type {Card | undefined} */ c) => Boolean(c) && effectiveGroup(/** @type {Card} */ (c)) === "needs_you";
          // the Needs you cards that arrived while the rest loaded come
          // first, in the panel's order (a card parked here waits behind
          // them); then the card that followed this one before it moved
          // an arriving Needs you card counts whatever its decision (a Can't
          // tell card is Needs you); the end of Needs you shows only when no
          // Needs you card but the parked ones is left after this one
          const arrived = cards.findIndex((c) => known && !known.has(c.ref) && needs(c) && !c.later);
          const after = nextRef ? cards.findIndex((c) => c.ref === nextRef) : -1;
          const rest = cards.findIndex((c, k) => k > i && needs(c) && !c.later);
          view = "card";
          if (arrived >= 0) { index = arrived; renderCard(); }
          else if (after >= 0 && needs(cards[after])) { index = after; renderCard(); }
          else if (needs(cards[i + 1])) { index = i + 1; renderCard(); }
          else if (rest >= 0) { index = rest; renderCard(); }
          else { index = Math.max(0, i); renderDone(); }
        });
      }
      else if (wasNeeds) { index = Math.max(0, at(p.ref)); renderDone(); }
      else { index = Math.max(0, at(p.ref)); renderCard(); }
    }
    void flush();
  }

  // the end of Needs you: what is left, and the way to the sample
  function renderDone() {
    view = "done";
    renderViews();
    showBatch();
    const parked = cards.filter((c) => c.later && effectiveGroup(c) === "needs_you").length;
    const open = cards.filter((c) => effectiveGroup(c) === "needs_you" && !c.later && !c.decision).length;
    const ready = cards.filter((c) => effectiveGroup(c) === "ready").length;
    const signed = Boolean(batch && batch.signoff);
    body.innerHTML = `<section class="br-done" id="br-done"><h3 class="pow-h" id="br-done-title" tabindex="-1">No more cards need you in this batch</h3>
<p>You have reached the end of Needs you${open ? ` (${count(open, "card is", "cards are")} still without an answer; Esc and the Cards view take you back)` : ""}${parked ? `; ${count(parked, "card waits", "cards wait")} parked with Later` : ""}.</p>
<p>${signed ? "The batch is signed off together." : ready ? `${count(ready, "Ready card is", "Ready cards are")} settled. The group sign-off covers them once a sample of them is read.` : "No Ready card is left for a sample."}</p>
<div class="pow-row br-done-acts">${signed ? "" : '<button type="button" class="pow-btn" data-view-go="signoff" aria-keyshortcuts="b"><kbd>b</kbd> Sample and sign-off</button>'}${ready ? '<button type="button" class="pow-btn pow-btn-quiet" data-act="read-ready">Read the Ready cards</button>' : ""}${parked ? '<button type="button" class="pow-btn pow-btn-quiet" data-act="read-parked">Read the parked cards</button>' : ""}</div></section>`;
    body.querySelector('[data-view-go="signoff"]')?.addEventListener("click", () => setView("signoff"));
    const go = (/** @type {(c: Card) => boolean} */ pick) => { const i = cards.findIndex(pick); if (i >= 0) { index = i; setView("card"); } };
    body.querySelector('[data-act="read-ready"]')?.addEventListener("click", () => go((c) => effectiveGroup(c) === "ready"));
    body.querySelector('[data-act="read-parked"]')?.addEventListener("click", () => go((c) => c.later && effectiveGroup(c) === "needs_you"));
    /** @type {HTMLElement | null} */ (body.querySelector("#br-done-title"))?.focus();
  }

  // sends what waits, oldest first; a refusal puts its card back, a lost
  // connection keeps it for later
  /** @type {Promise<void> | null} */
  let flushing = null;
  // one pass at a time; a caller during a pass waits for that pass
  function flush() {
    if (!flushing) flushing = flushPass().finally(() => { flushing = null; });
    return flushing;
  }
  async function flushPass() {
    if (sending) return;
    sending = true;
    clearTimeout(retryTimer);
    try {
      // the outbox is read again before each send, so a decision made while
      // an earlier one is in flight goes in the same pass; each entry is
      // tried once a pass (a refusal leaves the outbox, a lost connection
      // ends the pass and the retry timer starts another)
      const tried = new Set();
      for (;;) {
        const p = box.read().find((x) => !tried.has(x.key));
        if (!p) break;
        tried.add(p.key);
        if (!navigator.onLine) throw new TypeError("offline");
        try {
          const res = p.op === "decide" ? await api.decide(p.args) : await api.later(p.args);
          box.remove(p.key);
          // the confirmed entry stands for the card: a later answer on it names it
          if (p.op === "decide" && res && res.entry_hash) for (const x of [cards.find((c) => c.ref === p.ref), full.get(p.ref)]) if (x && batch && p.batch_id === batch.batch_id) x.head = String(res.entry_hash);
          const left = unsentLine();
          say(`Saved: ${p.label}.${left ? ` ${left}` : ""}`, left ? "error" : "ok");
          pane.dataset.saved = String(Number(pane.dataset.saved || 0) + 1);
        } catch (err) {
          if (isTransient(err)) throw err;
          box.remove(p.key);
          refused(p, err instanceof Error ? err.message : String(err));
        }
      }
    } catch {
      say(unsentLine(), "error");
      retryTimer = setTimeout(() => void flush(), 5000);
    } finally {
      sending = false;
    }
  }

  /** @param {Pending} p @param {string} raw */
  function refused(p, raw) {
    // the backend's reason, without its request id and error class
    const reason = raw.replace(/^\[Request ID:[^\]]*\]\s*Server Error\s*/i, "").replace(/^(Uncaught )?[A-Za-z]*Error:\s*/, "").split("\n")[0];
    if (!batch || p.batch_id !== batch.batch_id) { say(`Not saved: ${p.label}: ${reason}`, "error"); return; }
    const c = cards.find((x) => x.ref === p.ref);
    const f = full.get(p.ref);
    for (const x of f ? [c, f] : [c]) {
      if (!x) continue;
      if (p.prev) { x.decision = p.prev.decision; x.head = p.prev.head; x.later = p.prev.later; }
      else if (p.op === "later") x.later = Boolean(p.args.undo);
      else x.decision = null;
    }
    cards = sortCards(cards);
    index = Math.max(0, cards.findIndex((x) => x.ref === p.ref));
    drafts[cardKey(p.ref)] = p.restore;
    view = "card";
    renderViews();
    renderCard();
    cardError(`Not saved: ${p.label}. The backend refused it: ${reason}. Your evidence and ticks are back on the card.`);
  }

  // ---- history --------------------------------------------------------------------
  // the full cards of these refs (their guides name the checks), a few at a time
  /** @param {string[]} refs */
  async function ensureFull(refs) {
    const token = opening;
    const source = batch;
    const want = [...new Set(refs)].filter((r) => !full.has(r)).slice(0, 40);
    for (let i = 0; i < want.length; i += 6) {
      if (closed || token !== opening) return;
      await Promise.all(want.slice(i, i + 6).map(async (ref) => {
        try {
          const row = await api.card(source.batch_id, ref);
          if (closed || token !== opening) return;
          const v = cardView(row, source);
          const now = cards.find((x) => x.ref === ref);
          if (now) { v.group = now.group; v.later = now.later; v.decision = now.decision; v.head = v.head || now.head; v.signed = v.signed || now.signed; v.sampleWrong = v.sampleWrong || now.sampleWrong; }
          full.set(ref, v);
        } catch {}
      }));
    }
  }
  /** @param {any[]} entries */
  const tickedRefs = (entries) => entries.filter((e) => e.candidate_ref && e.payload && Array.isArray(e.payload.checks_ticked) && e.payload.checks_ticked.length).map((e) => String(e.candidate_ref));
  // a card entry in a batch's history opens that card's history
  function wireHistory() {
    body.querySelectorAll(".br-seg-sub [data-view]").forEach((b) => b.addEventListener("click", () => setView(/** @type {any} */ (b.getAttribute("data-view")))));
    body.querySelectorAll(".br-open-history").forEach((el) => el.addEventListener("click", () => {
      const i = cards.findIndex((c) => c.ref === el.getAttribute("data-ref"));
      if (i >= 0) { index = i; setView("card-history"); }
    }));
  }
  async function renderCardHistory() {
    const slim = cards[index];
    if (!slim) { body.innerHTML = '<p class="pow-muted">Open a card first.</p>'; return; }
    let card = cardOf(slim.ref) || slim;
    body.innerHTML = `<h3 class="pow-h">History: ${esc(card.name)}</h3><p class="pow-muted" role="status">Loading…</p>`;
    try {
      const [entries, chain] = await Promise.all([api.cardHistory(batch.batch_id, card.ref), api.verifyChain(batch.batch_id).catch(() => null), ensureFull([card.ref])]);
      if (view !== "card-history") return;
      card = cardOf(slim.ref) || card;
      const pending = box.read().filter((p) => p.ref === card.ref).map((p) => `<li class="br-unsent">${esc(p.label)}: not yet confirmed</li>`).join("");
      body.innerHTML = `<div class="br-seg br-seg-sub" role="group" aria-label="History of"><button type="button" class="br-seg-btn" data-view="card-history" aria-pressed="true">This card</button><button type="button" class="br-seg-btn" data-view="batch-history" aria-pressed="false">Whole batch</button></div><h3 class="pow-h" id="br-history-title" tabindex="-1">History: ${esc(card.name)} <span class="pow-muted">(card ${esc(card.seq)}${card.municipality ? `, ${esc(card.municipality)}` : ""})</span></h3>${chainHtml(chain, entries.length)}<p class="pow-muted">Newest first. A correction is a new entry naming the one it supersedes; nothing is rewritten.</p>${pending ? `<ul>${pending}</ul>` : ""}${historyHtml(entries, card)}`;
      wireHistory();
    } catch (err) {
      body.innerHTML = `<p class="pow-error" role="alert">The history did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
    }
  }
  async function renderBatchHistory() {
    body.innerHTML = `<h3 class="pow-h">History of ${esc(batch.batch_id)}</h3><p class="pow-muted" role="status">Loading…</p>`;
    try {
      const [first, chain] = await Promise.all([api.batchHistory(batch.batch_id, null), api.verifyChain(batch.batch_id).catch(() => null)]);
      if (view !== "batch-history") return;
      let entries = first.entries;
      let cursor = first.cursor;
      /** @type {any[]} */
      const lookup = [];
      // what a later answer replaced, when the replaced entry is on an older
      // page, and the checks' wording, from the cards' own guides
      const fill = async (/** @type {any[]} */ page) => {
        const have = new Set([...entries, ...lookup].map((e) => e.entry_hash));
        const missing = [...new Set(page.filter((e) => e.kind === "disposition" && e.payload && e.payload.replaces && !have.has(e.payload.replaces)).map((e) => String(e.candidate_ref)))].slice(0, 10);
        await Promise.all([ensureFull(tickedRefs(page)), ...missing.map((ref) => api.cardHistory(batch.batch_id, ref).then((r) => { lookup.push(...r); }).catch(() => {}))]);
      };
      await fill(entries);
      if (view !== "batch-history") return;
      const draw = () => {
        body.innerHTML = `<div class="br-seg br-seg-sub" role="group" aria-label="History of"><button type="button" class="br-seg-btn" data-view="card-history" aria-pressed="false">This card</button><button type="button" class="br-seg-btn" data-view="batch-history" aria-pressed="true">Whole batch</button></div><h3 class="pow-h" id="br-history-title" tabindex="-1">History of ${esc(batch.batch_id)}</h3>${chainHtml(chain)}<p class="pow-muted">Newest first: decisions, corrections, Later, holds, samples and sign-offs. Each card's entry opens its history.</p>${historyHtml(entries, null, [...cards.map((c) => full.get(c.ref) || c)], lookup)}${cursor ? '<button type="button" class="pow-btn pow-btn-quiet" data-act="older">Show older entries</button>' : ""}`;
        wireHistory();
        body.querySelector('[data-act="older"]')?.addEventListener("click", async () => {
          const next = await api.batchHistory(batch.batch_id, cursor);
          entries = entries.concat(next.entries);
          cursor = next.cursor;
          await fill(next.entries);
          draw();
        });
      };
      draw();
    } catch (err) {
      body.innerHTML = `<p class="pow-error" role="alert">The history did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
    }
  }

  // ---- sample and sign-off -----------------------------------------------------------
  /** @type {Record<string, string>} */
  let results = {};
  /** @type {any} */
  let draw = null;
  // how many cards the last sign-off sent back to Needs you (its answer's wrong_refs)
  let wrongBack = 0;
  // after a sign-off: the backend's groups, the signed set and the sample's
  // wrong marks replace the panel's, without reopening the batch
  /** @param {any} b */
  async function regroup(b) {
    /** @type {any[]} */
    const rows = [];
    /** @type {number | null} */
    let after = null;
    try {
      for (let i = 0; i < 1000; i += 1) {
        const page = await api.batchCardsPage(b.batch_id, after, PAGE_CARDS);
        rows.push(...page.rows);
        if (page.next === null) break;
        after = page.next;
      }
    } catch { return; }
    if (batch !== b) return;
    const byRef = new Map(rows.map((r) => [String(r.candidate_ref), cardView(r, b)]));
    const here = cards[index] ? cards[index].ref : null;
    for (const c of [...cards, ...full.values()]) {
      const v = byRef.get(c.ref);
      if (!v) continue;
      c.signed = v.signed;
      c.sampleWrong = v.sampleWrong;
      if (!box.read().some((p) => p.ref === c.ref)) c.group = v.group;
    }
    cards = sortCards(cards);
    if (here) index = Math.max(0, cards.findIndex((c) => c.ref === here));
    pane.dataset.regrouped = String(Number(pane.dataset.regrouped || 0) + 1);
    if (view === "card") renderCard(true);
    else if (view === "signoff") void renderSignoff();
  }
  async function renderSignoff() {
    if (batch.signoff) {
      // a signed-off batch offers no second draw; History holds the sign-off.
      // the cards its sample marked wrong are not signed: they need you
      const wrongCards = cards.filter((c) => c.sampleWrong && c.decision !== ANSWERS.yes && c.decision !== ANSWERS.no);
      const n = Math.max(wrongCards.length, cards.length ? 0 : wrongBack);
      body.innerHTML = `<h3 class="pow-h" id="br-signoff-title" tabindex="-1">Sample and sign-off</h3>
<p class="br-signed" data-signed="true"><strong>Signed off together</strong>${batch.signoff.at ? ` on ${esc(localTime(batch.signoff.at))}` : ""}${batch.signoff.draw ? ` (draw ${esc(batch.signoff.draw)})` : ""}. Nothing more to draw; the sign-off is in Batch history.</p>
${n ? `<p class="br-wrong-back" id="br-wrong-back" data-wrong-back="${n}">${esc(count(n, "card marked wrong in the sample is", "cards marked wrong in the sample are"))} not in the sign-off: ${n === 1 ? "it is" : "they are"} back in Needs you, unsigned, to decide one by one.</p>` : ""}
<div class="pow-row br-done-acts">${wrongCards.length ? '<button type="button" class="pow-btn" data-act="decide-wrong">Decide them</button>' : ""}<button type="button" class="pow-btn pow-btn-quiet" data-view-go="batch-history">Open Batch history</button></div>`;
      body.querySelector('[data-view-go="batch-history"]')?.addEventListener("click", () => setView("batch-history"));
      body.querySelector('[data-act="decide-wrong"]')?.addEventListener("click", () => { const i = cards.findIndex((c) => c.sampleWrong && c.decision !== ANSWERS.yes && c.decision !== ANSWERS.no); if (i >= 0) { index = i; setView("card"); } });
      return;
    }
    body.innerHTML = '<h3 class="pow-h">Sample and sign-off</h3><p class="pow-muted" role="status">Drawing the sample…</p>';
    // the draw is taken from the batch as the backend holds it: decisions
    // still on their way are saved first, so a card decided one by one has
    // left the population before the sample is drawn
    const mine = () => box.read().filter((p) => batch && p.batch_id === batch.batch_id).length;
    if (mine()) {
      draw = null;
      await flush();
      if (view !== "signoff") return;
      if (mine()) {
        body.innerHTML = `<h3 class="pow-h" id="br-signoff-title" tabindex="-1">Sample and sign-off</h3><p class="br-refusal" id="br-signoff-why" role="status">${esc(count(mine(), "decision is", "decisions are"))} not yet saved. The sample is drawn once they reach the backend, so it covers the batch as it stands.</p>`;
        return;
      }
    }
    try {
      if (!draw || draw.batch_id !== batch.batch_id) { draw = await api.sampleDraw(batch.batch_id); draw.batch_id = batch.batch_id; results = readMarks(); }
    } catch (err) {
      body.innerHTML = `<h3 class="pow-h">Sample and sign-off</h3><p class="pow-error" role="alert">The sample did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
      return;
    }
    if (view !== "signoff") return;
    /** @type {{ candidate_ref: string, name?: string }[]} */
    const sample = (draw.refs || draw.cards || []).map((/** @type {any} */ c) => (typeof c === "string" ? { candidate_ref: c } : c));
    const paint = () => {
      const refusal = signOffRefusal({ batch, sample, results });
      const wrong = sample.filter((c) => results[c.candidate_ref] === "wrong").length;
      body.innerHTML = `<h3 class="pow-h" id="br-signoff-title" tabindex="-1">Sample and sign-off</h3>
<p class="br-instruction">Read each sampled card and mark it right or wrong. The batch is signed off together only with no hold and, for this sample of ${sample.length}, ${allowedText(sample.length)} wrong.</p>
<p class="pow-muted">Draw ${esc(draw.draw ?? 1)} from ${count(Number(draw.population_size ?? sample.length), "settled card", "settled cards")}; ${count(sample.length, "card", "cards")} drawn; ${wrong} wrong so far.</p>
<ol class="br-sample">${sample.map((c) => {
        const known = cardOf(c.candidate_ref);
        const name = c.name || (known || { name: c.candidate_ref }).name;
        const r = results[c.candidate_ref] || "";
        return `<li data-sample="${esc(c.candidate_ref)}"><span class="br-sample-name">${esc(name)}${known ? ` <span class="pow-muted">(card ${esc(known.seq)}${known.municipality ? `, ${esc(known.municipality)}` : ""})</span>` : ""}</span><span class="br-sample-answer" data-settled>${known ? esc(settledText(known)) : ""}</span><span class="pow-row" role="group" aria-label="${esc(name)}"><button type="button" class="pow-btn pow-btn-quiet" data-mark="right" aria-pressed="${r === "right"}">Right</button><button type="button" class="pow-btn pow-btn-quiet" data-mark="wrong" aria-pressed="${r === "wrong"}">Wrong</button><button type="button" class="pow-btn pow-btn-quiet" data-open-card>Open the card</button></span></li>`;
      }).join("")}</ol>
<p class="br-refusal" id="br-signoff-why" role="status">${refusal ? esc(refusal) : `Ready: every sampled card is read and no more are wrong than a sample of ${sample.length} allows.`}</p>
<button type="button" class="pow-btn" data-act="sign-off" aria-keyshortcuts="g" aria-describedby="br-signoff-why"${refusal ? ' aria-disabled="true"' : ""}><kbd>g</kbd> Sign off together</button>`;
      body.querySelectorAll("[data-sample]").forEach((li) => {
        const ref = /** @type {string} */ (li.getAttribute("data-sample"));
        li.querySelectorAll("[data-mark]").forEach((b) => b.addEventListener("click", () => { results[ref] = /** @type {string} */ (b.getAttribute("data-mark")); saveMarks(); paint(); /** @type {HTMLElement | null} */ (body.querySelector(`[data-sample="${CSS.escape(ref)}"] [data-mark="${results[ref]}"]`))?.focus(); }));
        li.querySelector("[data-open-card]")?.addEventListener("click", () => { const i = cards.findIndex((c) => c.ref === ref); if (i >= 0) { index = i; setView("card"); } });
      });
      body.querySelector('[data-act="sign-off"]')?.addEventListener("click", () => void signOff(sample));
    };
    paint();
    // the settled answers come with the full cards
    const missing = sample.map((c) => c.candidate_ref).filter((ref) => !full.has(ref));
    if (missing.length) {
      await ensureFull(missing);
      if (view === "signoff" && draw && body.querySelector("[data-sample]")) {
        const focusRef = document.activeElement && document.activeElement.closest ? document.activeElement.closest("[data-sample]")?.getAttribute("data-sample") : null;
        const focusMark = document.activeElement ? document.activeElement.getAttribute("data-mark") : null;
        paint();
        if (focusRef && focusMark) /** @type {HTMLElement | null} */ (body.querySelector(`[data-sample="${CSS.escape(focusRef)}"] [data-mark="${focusMark}"]`))?.focus();
      }
    }
  }
  // the marks of the draw on screen, kept on this device so a reload keeps them
  const marksKey = () => `${SAMPLE_PREFIX}${host.userKey}:${batch ? batch.batch_id : ""}:${draw ? draw.draw ?? 1 : ""}`;
  /** @returns {Record<string, string>} */
  function readMarks() {
    try { const v = JSON.parse(localStorage.getItem(marksKey()) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
  }
  function saveMarks() {
    try { localStorage.setItem(marksKey(), JSON.stringify(results)); } catch {}
  }
  // a sign-off in flight: a second press waits for its answer
  let signingOff = false;
  /** @param {{ candidate_ref: string }[]} sample */
  async function signOff(sample) {
    // a draw dropped after a refusal is being drawn again: the button on
    // screen belongs to the old draw, and a press on it does nothing
    if (!batch || !draw || signingOff) return;
    const refusal = signOffRefusal({ batch, sample, results });
    if (refusal) { say(`Not signed off: ${refusal}`, "error"); return; }
    signingOff = true;
    body.querySelector('[data-act="sign-off"]')?.setAttribute("aria-disabled", "true");
    say("Signing off…", "saving");
    try {
      const wrongRefs = sample.filter((c) => results[c.candidate_ref] === "wrong").map((c) => c.candidate_ref);
      const done = await api.signOff({ batch_id: batch.batch_id, draw: draw.draw ?? 1, sample_results: sample.map((c) => ({ candidate_ref: c.candidate_ref, wrong: results[c.candidate_ref] === "wrong" })), client_key: newClientKey() });
      batch.signoff = { entry_hash: done && done.entry_hash, at: Date.now(), draw: draw.draw ?? 1 };
      try { localStorage.removeItem(marksKey()); } catch {}
      draw = null;
      results = {};
      // the open session regroups at once: the cards marked wrong are not
      // signed and need a reviewer one by one, so they join Needs you; the
      // backend's groups then replace the panel's, card by card
      const backWrong = done && Array.isArray(done.wrong_refs) ? done.wrong_refs.map(String) : wrongRefs;
      wrongBack = backWrong.length;
      const rightRefs = sample.map((c) => c.candidate_ref).filter((ref) => !backWrong.includes(ref));
      for (const c of [...cards, ...full.values()]) {
        if (backWrong.includes(c.ref)) { c.sampleWrong = true; c.signed = false; if (c.group === "ready") c.group = "needs_you"; }
        else if (rightRefs.includes(c.ref)) { c.signed = true; c.group = "other"; }
      }
      cards = sortCards(cards);
      say(`Saved: the batch is signed off together (${wrongRefs.length} wrong of ${sample.length}).${backWrong.length ? ` ${count(backWrong.length, "card marked wrong in the sample now needs", "cards marked wrong in the sample now need")} you, unsigned.` : ""}`, "ok");
      if (view === "signoff") { await renderSignoff(); /** @type {HTMLElement | null} */ (body.querySelector("#br-signoff-title"))?.focus(); }
      void regroup(batch);
    } catch (err) {
      // a refused sign-off may mean the batch changed under the draw: the
      // draw is dropped and the sign-off view drawn again in place, so no
      // control of the old draw stays live
      draw = null;
      say(`Not signed off: ${err instanceof Error ? err.message : String(err)}`, "error");
      if (view === "signoff") void renderSignoff();
    } finally {
      signingOff = false;
    }
  }

  // ---- keys --------------------------------------------------------------------------
  /** @param {KeyboardEvent} e */
  function handleKey(e) {
    if (!pane.isConnected) return;
    const t = /** @type {HTMLElement} */ (e.target);
    const typing = t instanceof HTMLInputElement && t.type !== "checkbox" || t instanceof HTMLTextAreaElement;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      // Esc closes the innermost open thing and returns focus to what opened it;
      // the panel closes only from the batch list (or its close control)
      const focusOn = (/** @type {string} */ sel) => /** @type {HTMLElement | null} */ (pane.querySelector(sel))?.focus();
      if (holdBox()?.querySelector("form")) { renderHold(); focusOn('[data-act="hold"]'); return; }
      if (typing) { t.blur(); waiting = null; focusOn("#br-card-title"); return; }
      const fix = /** @type {HTMLElement | null} */ (body.querySelector("#br-fix"));
      if (fix && !fix.hidden) { fix.hidden = true; focusOn('[data-act="open-fix"]'); return; }
      const details = /** @type {HTMLDetailsElement | null} */ (body.querySelector("#br-details"));
      if (details && details.open) { details.open = false; try { localStorage.setItem(DETAILS_KEY, "closed"); } catch {} /** @type {HTMLElement | null} */ (details.querySelector("summary"))?.focus(); return; }
      if (view === "card-history" || view === "batch-history" || view === "signoff") { setView("card"); focusOn("#br-card-title"); return; }
      if ((view === "card" || view === "done") && batch) {
        const id = batch.batch_id;
        view = "batches";
        renderViews();
        leaveMap();
        batches = [];
        void renderBatches().then(() => /** @type {HTMLElement | null} */ (body.querySelector(`.br-batch[data-batch-id="${CSS.escape(id)}"]`))?.focus());
        return;
      }
      close();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!pane.contains(t) && t !== document.body) return;
    const k = e.key;
    const act = (/** @type {() => void} */ f) => { e.preventDefault(); e.stopPropagation(); f(); };
    if (view === "signoff" && k === "g") return act(() => /** @type {HTMLElement | null} */ (body.querySelector('[data-act="sign-off"]'))?.click());
    if (k === "r" && batch) return act(() => setView("card"));
    if (k === "h" && batch) return act(() => setView(view === "card-history" ? "card" : "card-history"));
    if (k === "b" && batch) return act(() => setView("signoff"));
    if (view !== "card") return;
    if (k === "y") return act(() => void answer("yes", false));
    if (k === "n") return act(() => void answer("no", false));
    if (k === "u") return act(() => void answer("unsure", false));
    if (k === "l") return act(() => { if (performance.now() - appearedAt >= SETTLE_MS) void later(); });
    if (k === "t") return act(() => /** @type {HTMLElement | null} */ (body.querySelector("#br-evidence"))?.focus());
    if (k === "e") return act(() => { openMore(); const n = /** @type {HTMLInputElement | null} */ (body.querySelector("#br-name-edit")); n?.focus(); n?.select(); });
    if (k === "c") return act(() => openFix());
    if (k === "i") return act(() => { const d = /** @type {HTMLDetailsElement | null} */ (body.querySelector("#br-details")); if (d) d.open = !d.open; });
    if (k === "j" || k === "k") return act(() => { const i = index + (k === "j" ? 1 : -1); if (i >= 0 && i < cards.length) { drafts[cardKey(cards[index].ref)] = snapshot(); index = i; renderCard(); } });
  }

  await renderBatches();
  say(unsentLine(), box.read().length ? "error" : "");
  if (box.read().length) void flush();
  return pane;
}
