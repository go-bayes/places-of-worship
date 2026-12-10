// the batch-review panel's browser tests share this: a harness page that
// opens the panel, the synthetic batches (no real name, place or coordinate)
// and a stand-in for the backend's batch-review functions, answering the
// panel's call(kind, path, args) in the page (docs/development/batch-review.md)
export const HARNESS_PATH = "/apps/global/panel/__batch-review-harness.html";
export const HARNESS_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Batch review (kit)</title>
<link rel="stylesheet" href="../../shared/map-shell.min.css"><link rel="stylesheet" href="panel.css"></head>
<body><main class="map-chrome" style="position:fixed;inset:0"><h1 style="position:absolute;left:-9999px">Kit page</h1><button type="button" id="opener">Batch review</button></main>
<script type="module">
import { openBatchReview } from "./batch-review.js";
window.__open = () => openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener") });
window.__ready = true;
</script></body></html>`;

// ---- the synthetic batches, in lane b's shapes (docs/development/batch-review.md)
// guides as long as a real source's (three checks of two or three lines on a phone), synthetic text,
// with the guide's short labels (labelled false: a guide without them, as before the labels)
const SHORT = { why: ["The synthetic source lists it as in use.", "A synthetic map entry lies 40 m away."], how: { web: "Search name and town for current services", street: "Street imagery: signage or a building in use", "chk-0a1b2c3d4e": "Check the movement's directory of congregations" } };
export const guides = (i, labelled = true) => ({ status: "draft", why: [`The synthetic source lists it (${i}) as in use at its last observation, with no later record.`, "A synthetic map entry lies 40 m away under a similar name."], ...(labelled ? { why_short: SHORT.why } : {}), how: [{ id: "web", text: "Search the name with the town. A current website or social page with service times from the last year confirms use." }, { id: "street", text: "Look at the street imagery at the point for signage, a noticeboard, or a building in use for worship." }, { id: "chk-0a1b2c3d4e", text: "Check the synthetic movement's own directory of congregations for this name and town." }].map((h) => (labelled ? { ...h, short: SHORT.how[h.id] } : h)), dont: ["Business listings alone: they keep closed places and mislabel venues.", "Social pages with no post in the last year, or event pages for a one-off service.", "Street imagery more than a few years old without another check."] });
export const card = (i, extra = {}) => ({ kind: "standard", name: `Synthetic Chapel ${i}`, municipality: `Synthetic Town ${String.fromCharCode(64 + i)}`, location: { lat: -40 - i / 100, lon: 170 + i / 100 }, tiles: "allowed", guides: guides(i), details: [{ label: "State", value: "undecided" }, { label: "Worship use", value: i === 6 ? "not in use" : "in use" }, { label: "Built by", value: "the kit's fixture" }], links: [], ...extra });
export const row = (seq, group, extra = {}) => ({ seq, group, holds: [], flags: [], needs_evidence_on_yes: false, release_on_yes: false, sample: group === "ready" ? "eligible" : null, decided: null, standing_hash: null, later: false, ...extra });
export const FIXTURE = {
  batches: [
    { batch_id: "synth-a batch-01", source_id: "synth-a", label: "synthetic-a", review_location: "preview", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: true, release_allowed: true, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence, accepted for review" } },
    { batch_id: "synth-local batch-01", source_id: "synth-local", label: "synthetic-local", review_location: "local", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: true, release_allowed: true, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-private batch-01", source_id: "synth-private", label: "synthetic-private", review_location: "preview", hold: null, coordinates_withheld: true, policy: { coordinates_withheld: true, group_signoff_allowed: true, release_allowed: false, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-review batch-01", source_id: "synth-review", label: "synthetic-review", review_location: "preview", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: false, release_allowed: false, licence_status: "needs_review" }, licence: { status: "needs_review", line: "Synthetic licence, needs review" } },
  ],
  cards: {
    "synth-a batch-01": [
      { ...row(1, "needs_you", { holds: ["classification_uncertain"], flags: ["classification_uncertain"], needs_evidence_on_yes: true, release_on_yes: true }), card: card(1) },
      { ...row(2, "needs_you"), card: card(2) },
      { ...row(3, "needs_you", { flags: ["precise_location_harm"], needs_evidence_on_yes: true }), card: card(3, { tiles: "barred" }) },
      { ...row(4, "needs_you"), card: card(4) },
      { ...row(5, "ready"), card: card(5) },
      { ...row(6, "ready"), card: card(6) },
      { ...row(7, "other"), card: card(7) },
    ],
    "synth-local batch-01": [{ ...row(1, "needs_you"), card: card(8) }],
    "synth-private batch-01": [{ ...row(1, "needs_you"), card: { kind: "name_only", name: "Synthetic Hall 9", municipality: "Synthetic Municipality", guides: guides(9, false), details: [], links: [] } }],
    "synth-review batch-01": [{ ...row(1, "ready", { sample: "would_be" }), card: card(10) }, { ...row(2, "ready", { sample: "would_be" }), card: card(11) }],
  },
};
for (const [id, rows] of Object.entries(FIXTURE.cards)) rows.forEach((r) => { r.candidate_ref = `${id.split(" ")[0]}:c${r.seq}`; r.card_hash = `sha256:${"a".repeat(8)}${r.seq}`; r.preview_card_digest = `sha256:${"d".repeat(8)}${r.seq}`; });

// a stand-in for the backend's batch-review functions, answering the panel's
// call(kind, path, args) in the page. its record (calls, entries, holds) is
// kept in localStorage so it outlives a reload, as a backend would; a
// function named in __brRefuse throws that message; __brOffline (in
// localStorage) or the browser offline fails a write as a lost connection
export function installStub(fixture) {
  const KEY = "__brStub";
  const load = () => { try { return { signoffs: {}, ...(JSON.parse(localStorage.getItem(KEY) || "null") || { calls: [], entries: [], holds: {} }) }; } catch { return { calls: [], entries: [], holds: {}, signoffs: {} }; } };
  const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__brDelay = 400;
  window.__brRefuse = {};
  const rowsOf = (id) => fixture.cards[id];
  // a card decided yes or no here leaves the draw's population, as on the backend
  const decidedOneByOne = (s, id, ref) => { const d = s.entries.filter((e) => e.batch_id === id && e.candidate_ref === ref && e.kind === "disposition").pop(); return Boolean(d && (d.payload.disposition === "agreed" || d.payload.disposition === "disagreed")); };
  const population = (s, id) => { const pop = rowsOf(id).filter((r) => r.sample === "eligible" && !decidedOneByOne(s, id, r.candidate_ref)); return pop.length ? { kind: "eligible", rows: pop } : { kind: "would_be", rows: rowsOf(id).filter((r) => r.sample === "would_be") }; };
  const drawOf = (s, id) => { const p = population(s, id); return { draw: 1, seed: "12345", population_kind: p.kind, population_size: p.rows.length, refs: p.rows.map((r) => r.candidate_ref).sort() }; };
  const counts = (id) => { const o = { needs_you: 0, ready: 0, other: 0, decided: 0, later: 0 }; rowsOf(id).forEach((r) => { o[r.group] += 1; }); return o; };
  const append = (s, args, kind, ref, payload) => {
    const mine = s.entries.filter((e) => e.batch_id === args.batch_id);
    const parent = mine.length ? mine[mine.length - 1].entry_hash : null;
    const seq = mine.length + 1;
    const hash = "sha256:" + String(s.entries.length + 1).padStart(12, "0");
    s.entries.push({ batch_id: args.batch_id, seq, candidate_ref: ref, kind, payload, parent_hash: parent, entry_hash: hash, actor: { user_key: "kit-lead", initials: "KL", role: "pi" }, at: Date.UTC(2026, 0, 1, 0, seq), client_key: args.client_key || null });
    return { entry_hash: hash, seq, duplicate: false };
  };
  const writes = {
    "batchReview:decide": (s, a) => {
      const out = append(s, a, "disposition", a.candidate_ref, { card_hash: a.card_hash, preview_card_digest: a.preview_card_digest, disposition: a.disposition, note: a.note, checks_ticked: a.checks_ticked, name_edit: a.name_edit || null, location_edit: a.location_edit || null, replaces: a.replaces || null });
      if (a.replaces) append(s, { batch_id: a.batch_id }, "correction", a.candidate_ref, { supersedes: a.replaces, by: out.entry_hash });
      return out;
    },
    "batchReview:later": (s, a) => append(s, a, a.undo ? "later_undone" : "later", a.candidate_ref, { card_hash: a.card_hash, preview_card_digest: a.preview_card_digest, note: a.note || "" }),
    "batchReview:holdBatch": (s, a) => { s.holds[a.batch_id] = a.undo ? null : { reason: a.reason }; return append(s, a, a.undo ? "hold_undone" : "hold", null, { reason: a.reason }); },
    "batchReview:signOff": (s, a) => {
      const d = drawOf(s, a.batch_id);
      const given = a.sample_results.map((r) => r.candidate_ref).sort();
      if (given.join("|") !== d.refs.join("|")) throw new Error("The results do not cover exactly the cards of this draw. Reload the sample.");
      const wrong = a.sample_results.filter((r) => r.wrong).map((r) => r.candidate_ref).sort();
      const signed = d.refs.filter((ref) => !wrong.includes(ref));
      const out = append(s, a, "batch_signoff", null, { draw: a.draw, sample_results: a.sample_results, wrong: wrong.length, candidates_signed: signed });
      s.signoffs[a.batch_id] = { entry_hash: out.entry_hash, at: Date.UTC(2026, 0, 2), draw: a.draw, signed, wrong };
      return { ...out, signed_count: signed.length, wrong_refs: wrong };
    },
  };
  const reads = {
    "batchReview:listBatches": () => fixture.batches.map((b) => { const so = load().signoffs[b.batch_id]; return { ...b, hold: load().holds[b.batch_id] || null, signoff: so ? { entry_hash: so.entry_hash, at: so.at, draw: so.draw } : b.signoff || null, card_count: rowsOf(b.batch_id).length, counts: counts(b.batch_id), head_hash: null, entry_count: 0 }; }),
    // two cards a page, so the panel's paging is exercised
    // pages after the first wait __brPageDelay ms (the first card paints before them)
    "batchReview:batchCards": async (a) => {
      if (a.after_seq && window.__brPageDelay) await wait(window.__brPageDelay);
      window.__brPagesAnswered = (window.__brPagesAnswered || 0) + 1;
      const so = load().signoffs[a.batch_id] || { signed: [], wrong: [] };
      const all = rowsOf(a.batch_id).filter((r) => r.seq > (a.after_seq || 0));
      const page = all.slice(0, 2);
      return { cards: page.map(({ card, ...slim }) => {
        const signed = so.signed.includes(slim.candidate_ref);
        const wrong = so.wrong.includes(slim.candidate_ref);
        return { ...slim, name: card.name, municipality: card.municipality, decided: slim.decided ?? null, signed, sample_wrong: wrong, list_group: signed ? "other" : wrong && slim.group === "ready" ? "needs_you" : slim.group };
      }), next_seq: all.length > 2 ? page[page.length - 1].seq : null };
    },
    "batchReview:card": async (a) => { await wait(window.__brCardDelay ?? 60); const b = fixture.batches.find((x) => x.batch_id === a.batch_id); return { ...rowsOf(a.batch_id).find((r) => r.candidate_ref === a.candidate_ref), licence: b.licence, review_location: b.review_location, standing: null, later_entry: null }; },
    "batchReview:cardHistory": (a) => load().entries.filter((e) => e.batch_id === a.batch_id && e.candidate_ref === a.candidate_ref).reverse(),
    "batchReview:batchHistory": (a) => ({ entries: load().entries.filter((e) => e.batch_id === a.batch_id).reverse(), next_before_seq: null }),
    "batchReview:verifyChain": (a) => { const mine = load().entries.filter((e) => e.batch_id === a.batch_id); if (window.__brBroken) return { ok: false, count: mine.length, first_break: window.__brBroken }; return { ok: true, count: mine.length, head_hash: mine.length ? mine[mine.length - 1].entry_hash : null }; },
    "batchReview:sampleDraw": (a) => drawOf(load(), a.batch_id),
  };
  window.__brStubState = load;
  window.__brCall = async (kind, path, args) => {
    if (kind === "query") return reads[path](args);
    if (!navigator.onLine || localStorage.getItem("__brOffline")) throw new TypeError("Failed to fetch");
    await wait(window.__brDelay);
    const name = path.split(":")[1];
    if (window.__brRefuse[name]) throw new Error(window.__brRefuse[name]);
    const s = load();
    s.calls.push({ name, args });
    const dup = args.client_key && s.entries.find((e) => e.client_key === args.client_key);
    const out = dup ? { entry_hash: dup.entry_hash, seq: dup.seq, duplicate: true } : writes[path](s, args);
    save(s);
    return out;
  };
}
