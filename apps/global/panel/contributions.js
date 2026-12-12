// @ts-check
// the contributor's own page (portal climb, round 5, lane a; extended with
// the contributor's own submissions list and batch-nomination upload queue): counts with denominators; individual submissions with state
// and reviewer outcome; batch nomination (PDF/spreadsheet) upload to private
// intake; calendar of contributions by day; milestone badges; standing among
// contributors once 20 or more take part; and pseudonym display choice.
// opened from Contribute by panel.js, which hands over its own backend call;
// uses the panel's classes and tokens.

/** @param {unknown} s */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** @param {number} part @param {number} whole */
const share = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "none yet");

// standing is shown only at or above this many contributors: with fewer it
// identifies people and means little
export const STANDING_FROM = 20;
// the calendar: 53 weeks, monday first, ending with the week holding today
export const WEEKS = 53;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_EXT = /\.(pdf|csv|xlsx|xls)$/i;

/** @type {Record<string, string>} */
const STATE_LABELS = {
  open: "Open",
  accepted: "Accepted",
  released: "Released",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** @type {Record<string, string>} */
const FACET_LABELS = {
  name: "Name",
  tradition: "Tradition",
  denomination: "Denomination",
  worship_use: "Worship use",
  earliest_attested: "Earliest attested",
  latest_attested: "Latest attested",
  location: "Location",
};

/** @type {Record<string, string>} */
const NOMINATION_STATUS_LABELS = {
  submitted: "Submitted for intake",
  in_intake: "In extraction",
  queued_for_review: "Queued for batch review",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** @typedef {{ proposed?: number, accepted?: number, declined?: number, decided?: number, accepted_after_revision?: number, open?: number, withdrawn?: number, withheld?: number }} Counts */
/** @typedef {{ serial: number, place_key: string, place_label?: string | null, country_code?: string | null, state: string, lane?: number, facets?: string[], place_id?: string | null, location?: { lat: number, lon: number } | null, created_at: number, updated_at: number, released_at?: number | null, outcome?: { status: string, note: string, at: number, by?: string, withheld?: boolean } | null }} Submission */
/** @typedef {{ nomination_id: string, author?: string, title: string, country_code?: string | null, source_name: string, licence_note: string, notes?: string | null, file_name: string, content_type: string, byte_size: number, sha256: string, status: string, triage?: { status: string, by: string, at: number, note: string, batch_id?: string | null } | null, created_at: number, updated_at: number }} BatchNomination */

/** @param {number} ms */
function shortDate(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Date(ms).toISOString().slice(0, 10);
}

/** @param {number} bytes */
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** @param {string} s */
const stateWord = (s) => STATE_LABELS[s] || s.replace(/_/g, " ");
/** @param {string} s */
const facetWord = (s) => FACET_LABELS[s] || s.replace(/_/g, " ");
/** @param {string} s */
const nominationStatusWord = (s) => NOMINATION_STATUS_LABELS[s] || s.replace(/_/g, " ");

/** @param {Counts} c */
export function tallies(c) {
  const accepted = c.accepted || 0;
  const declined = c.declined || 0;
  const decided = typeof c.decided === "number" ? c.decided : accepted + declined;
  return { proposed: c.proposed || 0, accepted, declined, decided, revised: c.accepted_after_revision || 0, open: c.open || 0, withdrawn: c.withdrawn || 0, withheld: c.withheld || 0 };
}

// the milestones: first accepted change; 10, 50 and 100 accepted; 90% of
// decided changes accepted, over 20 or more decided
/** @param {Counts} counts */
export function badgesOf(counts) {
  const t = tallies(counts);
  const at = (/** @type {number} */ n) => ({ earned: t.accepted >= n, progress: `${Math.min(t.accepted, n)} of ${n} accepted` });
  const accurate = t.decided >= 20 && t.accepted / t.decided >= 0.9;
  return [
    { id: "first", label: "First accepted change", ...at(1) },
    { id: "ten", label: "10 accepted", ...at(10) },
    { id: "fifty", label: "50 accepted", ...at(50) },
    { id: "hundred", label: "100 accepted", ...at(100) },
    { id: "accurate", label: "90% accepted over 20 or more decided", earned: accurate, progress: t.decided >= 20 ? `${share(t.accepted, t.decided)} of ${t.decided} decided accepted` : `${t.decided} of 20 decided` },
  ];
}

/** @param {Date} d */
const isoDay = (d) => d.toISOString().slice(0, 10);

// the calendar's cells, week by week (monday first, utc days, as the backend
// counts them), ending with the week that holds today; a day after today is
// left out. level 0 to 4 by the day's proposed changes against the busiest day
/** @param {{ day: string, proposed?: number, accepted?: number }[]} days @param {Date} [today] */
export function calendar(days, today = new Date()) {
  const by = new Map(days.map((d) => [d.day, d]));
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const monday = new Date(end);
  monday.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const start = new Date(monday);
  start.setUTCDate(monday.getUTCDate() - 7 * (WEEKS - 1));
  // the busiest day within the calendar sets the scale
  let busiest = 0;
  const first = isoDay(start);
  const last = isoDay(end);
  for (const d of days) if (d.day >= first && d.day <= last) busiest = Math.max(busiest, d.proposed || 0);
  /** @type {{ day: string, proposed: number, accepted: number, level: number, future: boolean }[][]} */
  const weeks = [];
  let total = 0;
  let active = 0;
  /** @type {{ day: string, proposed: number } | null} */
  let top = null;
  for (let w = 0; w < WEEKS; w += 1) {
    const week = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(start);
      d.setUTCDate(start.getUTCDate() + 7 * w + i);
      const day = isoDay(d);
      const got = by.get(day);
      const proposed = got ? got.proposed || 0 : 0;
      const accepted = got ? got.accepted || 0 : 0;
      const future = d > end;
      if (!future) {
        total += proposed;
        if (proposed || accepted) active += 1;
        if (proposed && (!top || proposed > top.proposed)) top = { day, proposed };
      }
      const level = future || !proposed ? 0 : Math.max(1, Math.ceil((4 * proposed) / Math.max(busiest, 1)));
      week.push({ day, proposed, accepted, level, future });
    }
    weeks.push(week);
  }
  return { weeks, total, active, top, from: isoDay(start), to: isoDay(end) };
}

/** @param {number} contributors @param {{ top_percent: number } | null | undefined} standing */
export function standingText(contributors, standing) {
  if (typeof contributors !== "number") return `Standing among contributors is shown once ${STANDING_FROM} or more people contribute.`;
  if (contributors < STANDING_FROM) return `Standing among contributors is shown once ${STANDING_FROM} or more people contribute; ${count(contributors, "person has", "people have")} so far.`;
  if (!standing) return `Among ${contributors} contributors, by accepted changes: outside the top half so far.`;
  return `Among ${contributors} contributors, by accepted changes: in the top ${standing.top_percent}%.`;
}

/**
 * renders the contributor's own submission list
 * @param {Submission[] | null | undefined} submissions
 * @param {{ filter?: string, total?: number }} [opts]
 */
export function submissionsHtml(submissions, opts = {}) {
  if (!Array.isArray(submissions)) {
    return '<p class="pow-muted" data-submissions="unavailable">Your list of individual submissions is not available from this backend yet.</p>';
  }
  const filter = opts.filter || "all";
  const states = ["all", "open", "accepted", "released", "declined", "withdrawn"];
  const filtered = filter === "all" ? submissions : submissions.filter((s) => s.state === filter);
  const filters = `<div class="pow-row pow-sub-filters" role="group" aria-label="Filter submissions by state">${states.map((st) => {
    const n = st === "all" ? submissions.length : submissions.filter((s) => s.state === st).length;
    const label = st === "all" ? `All (${n})` : `${stateWord(st)} (${n})`;
    const pressed = st === filter;
    return `<button type="button" class="pow-btn pow-btn-quiet${pressed ? "" : " pow-filter"}" data-sub-filter="${st}" aria-pressed="${pressed}">${esc(label)}</button>`;
  }).join("")}</div>`;
  const totalNote = typeof opts.total === "number" && opts.total > submissions.length
    ? `<p class="pow-muted">Showing your ${submissions.length} most recent submissions of ${opts.total}.</p>`
    : "";
  if (!filtered.length) {
    const emptyMsg = submissions.length ? `No ${stateWord(filter).toLowerCase()} submissions.` : "You have not proposed any place changes yet.";
    return `${filters}${totalNote}<p class="pow-muted" data-submissions-empty="true">${esc(emptyMsg)}</p>`;
  }
  const items = filtered.map((s) => {
    const title = s.place_label || s.place_key || `Change #${s.serial}`;
    const cc = s.country_code ? ` · ${s.country_code}` : "";
    const date = shortDate(s.created_at);
    const facets = Array.isArray(s.facets) && s.facets.length ? s.facets.map(facetWord).join(", ") : "";
    const outcomeLine = s.outcome
      ? `<p class="pow-sub-outcome"><strong>${esc(s.outcome.withheld ? "Withheld" : stateWord(s.outcome.status))}</strong>${s.outcome.at ? ` (${esc(shortDate(s.outcome.at))})` : ""}${s.outcome.note ? `: ${esc(s.outcome.note)}` : ""}</p>`
      : (s.state === "released" && s.released_at ? `<p class="pow-sub-outcome"><strong>Released</strong> (${esc(shortDate(s.released_at))})${s.place_id ? ` · ${esc(s.place_id)}` : ""}</p>` : "");
    const fly = s.location && Number.isFinite(s.location.lat) && Number.isFinite(s.location.lon)
      ? `<button type="button" class="pow-link" data-act="fly-sub" data-lat="${s.location.lat}" data-lon="${s.location.lon}">Show on map</button>`
      : "";
    return `<li class="pow-sub-item" data-sub-serial="${s.serial}" data-sub-state="${esc(s.state)}">
      <div class="pow-sub-head"><strong>${esc(title)}</strong> <span class="pow-state">${esc(stateWord(s.state))}</span></div>
      <div class="pow-sub-meta pow-muted">#${s.serial}${esc(cc)}${date ? ` · ${esc(date)}` : ""}${facets ? ` · ${esc(facets)}` : ""}${fly ? ` · ${fly}` : ""}</div>
      ${outcomeLine}
    </li>`;
  }).join("");
  return `${filters}${totalNote}<ul class="pow-sub-list" data-submissions-count="${filtered.length}">${items}</ul>`;
}

/**
 * renders the contributor's batch nominations and upload form
 * @param {BatchNomination[] | null | undefined} nominations
 * @param {{ intake?: BatchNomination[] | null, canTriage?: boolean }} [opts]
 */
export function batchNominationsHtml(nominations, opts = {}) {
  if (!Array.isArray(nominations)) {
    return '<p class="pow-muted" data-batch-nominations="unavailable">Batch nomination uploads are not available from this backend yet.</p>';
  }
  const ownList = nominations.length
    ? `<ul class="pow-nom-list" data-own-nominations="${nominations.length}">${nominations.map((n) => {
        const triage = n.triage
          ? `<p class="pow-sub-outcome"><strong>${esc(nominationStatusWord(n.triage.status))}</strong> (${esc(shortDate(n.triage.at))}): ${esc(n.triage.note)}${n.triage.batch_id ? ` · batch ${esc(n.triage.batch_id)}` : ""}</p>`
          : "";
        const withdraw = n.status === "submitted"
          ? ` <button type="button" class="pow-link" data-act="withdraw-ask" data-nom-id="${esc(n.nomination_id)}">Withdraw</button>`
          : "";
        const withdrawConfirm = n.status === "submitted"
          ? `<div class="pow-confirm" data-confirm-withdraw="${esc(n.nomination_id)}" hidden><p>Withdraw this batch nomination and permanently delete the uploaded file?</p><div class="pow-row"><button type="button" class="pow-btn" data-act="withdraw-yes" data-nom-id="${esc(n.nomination_id)}">Confirm withdraw</button><button type="button" class="pow-btn pow-btn-quiet" data-act="withdraw-no" data-nom-id="${esc(n.nomination_id)}">Keep</button></div></div>`
          : "";
        return `<li class="pow-nom-item" data-nom-id="${esc(n.nomination_id)}" data-nom-status="${esc(n.status)}">
          <div class="pow-sub-head"><strong>${esc(n.title)}</strong> <span class="pow-state">${esc(nominationStatusWord(n.status))}</span></div>
          <div class="pow-sub-meta pow-muted">${esc(n.file_name)} (${esc(formatBytes(n.byte_size))})${n.country_code ? ` · ${esc(n.country_code)}` : ""} · ${esc(shortDate(n.created_at))}${withdraw}</div>
          <div class="pow-sub-meta pow-muted">Source: ${esc(n.source_name)} · Licence: ${esc(n.licence_note)}</div>
          ${withdrawConfirm}
          ${triage}
        </li>`;
      }).join("")}</ul>`
    : '<p class="pow-muted" data-own-nominations="0">You have not uploaded any batch files yet.</p>';

  const form = `<details class="pow-fold" data-nomination-form>
    <summary>Nominate a PDF or spreadsheet batch</summary>
    <form class="pow-nom-form" novalidate>
      <p class="pow-muted">Upload a PDF, CSV, or Excel file (up to 25 MB) into the private intake queue. A reviewer checks the source and licence and runs extraction before any places enter review.</p>
      <label class="pow-field">File (PDF, CSV, XLSX, or XLS)<input type="file" name="file" accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" required></label>
      <label class="pow-field">Batch title<input type="text" name="title" maxlength="160" placeholder="e.g. Vanuatu parish list 1967" required></label>
      <label class="pow-field">Country code (optional, 2 letters)<input type="text" name="countryCode" maxlength="2" placeholder="e.g. NZ or VU"></label>
      <label class="pow-field">Source name or origin<input type="text" name="sourceName" maxlength="200" placeholder="e.g. Archival directory or published survey" required></label>
      <label class="pow-field">Licence and permission note<input type="text" name="licenceNote" maxlength="500" placeholder="e.g. Public domain, CC BY, or author permission granted" required></label>
      <label class="pow-field">Notes for intake (optional)<textarea name="notes" rows="2" maxlength="1000" placeholder="Page range, date coverage, or caveats (no personal emails or phone numbers)"></textarea></label>
      <div class="pow-row"><button type="submit" class="pow-btn" data-act="upload-nom">Upload batch to intake</button></div>
      <p class="pow-nom-status pow-muted" role="status"></p>
    </form>
  </details>`;

  let intakeHtml = "";
  if (opts.canTriage && Array.isArray(opts.intake)) {
    const rows = opts.intake.filter((n) => n.status !== "withdrawn");
    const items = rows.length
      ? `<ul class="pow-nom-list" data-intake-nominations="${rows.length}">${rows.map((n) => `<li class="pow-nom-item" data-intake-id="${esc(n.nomination_id)}">
          <div class="pow-sub-head"><strong>${esc(n.title)}</strong> <span class="pow-state">${esc(nominationStatusWord(n.status))}</span></div>
          <div class="pow-sub-meta pow-muted">By ${esc(n.author || "contributor")} · ${esc(n.file_name)} (${esc(formatBytes(n.byte_size))})${n.country_code ? ` · ${esc(n.country_code)}` : ""} · ${esc(shortDate(n.created_at))}</div>
          <div class="pow-sub-meta pow-muted">Source: ${esc(n.source_name)} · Licence: ${esc(n.licence_note)}</div>
          ${n.notes ? `<div class="pow-sub-meta pow-muted">Notes: ${esc(n.notes)}</div>` : ""}
          <div class="pow-row">
            ${n.status !== "declined" ? `<button type="button" class="pow-btn pow-btn-quiet" data-act="download-nom" data-nom-id="${esc(n.nomination_id)}">Prepare download link</button><span class="pow-download-slot" data-download-slot="${esc(n.nomination_id)}"></span>` : '<span class="pow-muted">File removed when declined.</span>'}
          </div>
          <form class="pow-triage-form" data-triage-id="${esc(n.nomination_id)}" novalidate>
            <label class="pow-field">Intake status
              <select name="status">
                <option value="in_intake"${n.status === "in_intake" ? " selected" : ""}>In extraction</option>
                <option value="queued_for_review"${n.status === "queued_for_review" ? " selected" : ""}>Queued for batch review</option>
                <option value="declined"${n.status === "declined" ? " selected" : ""}>Declined</option>
              </select>
            </label>
            <label class="pow-field">Triage note<input type="text" name="note" maxlength="500" value="${esc(n.triage?.note || "")}" placeholder="Licence check or extraction status" required></label>
            <label class="pow-field">Batch id (optional)<input type="text" name="batchId" maxlength="120" value="${esc(n.triage?.batch_id || "")}" placeholder="e.g. vu-1967-batch-01"></label>
            <button type="submit" class="pow-btn pow-btn-quiet">Save triage</button>
            <span class="pow-triage-status pow-muted" role="status"></span>
          </form>
        </li>`).join("")}</ul>`
      : '<p class="pow-muted" data-intake-nominations="0">No batch nominations are waiting for intake.</p>';
    intakeHtml = `<h3 class="pow-h">Batch nominations for intake</h3>${items}`;
  }

  return `<p class="pow-nom-feedback pow-muted" role="status"></p>${ownList}${form}${intakeHtml}`;
}

// what a contributor who stops sharing their pseudonym is told, before and
// after. DRAFT wording, waiting for the project lead's ruling (as is the
// same passage in apps/guides/ra.html)
const HIDE_CONFIRM = 'Stop sharing your pseudonym? From now on, other contributors and the public see your changes as by "a contributor": on a place\'s card, in a place\'s history, in lists of contributors and in the project\'s releases, later releases too. Reviewers and the project lead still see who made each change. Releases already published keep your pseudonym. You still see your pseudonym on your own changes. You can share it again at any time.';
const HIDDEN_LINE = "Other contributors and the public see your changes as by \"a contributor\"; reviewers and the project lead still see your pseudonym, and you still see it here.";

// the page's markup from the figures (no request); data.days, data.display,
// data.submissions and data.batchNominations are absent when the backend
// does not give them
/** @param {{ pseudonym: string, counts: Counts, days?: { day: string, proposed?: number, accepted?: number }[] | null, contributors?: number, standing?: { top_percent: number } | null, display?: "shown" | "hidden" | null, submissions?: Submission[] | null, submissions_total?: number, batchNominations?: BatchNomination[] | null, intakeNominations?: BatchNomination[] | null, canTriage?: boolean }} data @param {Date} [today] */
export function contributionsHtml(data, today = new Date()) {
  const t = tallies(data.counts);
  const name = data.display === "hidden" ? HIDDEN_LINE : `Shown as <strong>${esc(data.pseudonym)}</strong>, your pseudonym; your name is never shown.`;
  const rows = [
    ["proposed", "Changes proposed", `${t.proposed}`, `${t.decided} decided, ${t.open} open, ${t.withdrawn} withdrawn${t.withheld ? `, ${t.withheld} withheld` : ""}`],
    ["accepted", "Accepted", `${t.accepted} of ${t.decided} decided`, share(t.accepted, t.decided)],
    ["revised", "Accepted after revision", `${t.revised} of ${t.accepted} accepted`, share(t.revised, t.accepted)],
    ["declined", "Declined", `${t.declined} of ${t.decided} decided`, share(t.declined, t.decided)],
  ];
  const countsHtml = `<dl class="pow-tallies">${rows.map(([id, label, value, note]) => `<div data-tally="${id}"><dt>${label}</dt><dd><strong>${esc(value)}</strong> <span class="pow-muted">${esc(note)}</span></dd></div>`).join("")}</dl>`;
  const subsSection = data.submissions !== undefined
    ? `<h3 class="pow-h">Your submissions</h3><div id="pow-my-submissions">${submissionsHtml(data.submissions, { total: data.submissions_total })}</div>`
    : "";
  const nomSection = data.batchNominations !== undefined
    ? `<h3 class="pow-h">Batch nominations</h3><div id="pow-batch-nominations">${batchNominationsHtml(data.batchNominations, { intake: data.intakeNominations, canTriage: Boolean(data.canTriage) })}</div>`
    : "";
  let graph;
  if (Array.isArray(data.days)) {
    const cal = calendar(data.days, today);
    const summary = cal.total
      ? `${count(cal.total, "change", "changes")} proposed on ${count(cal.active, "day", "days")} from ${cal.from} to ${cal.to}${cal.top ? `; the most on ${cal.top.day} (${cal.top.proposed})` : ""}.`
      : `No changes proposed from ${cal.from} to ${cal.to}.`;
    const cells = cal.weeks.map((w) => `<span class="pow-cal-week">${w.map((d) => d.future ? '<span class="pow-cal-day pow-cal-future"></span>' : `<span class="pow-cal-day" data-level="${d.level}" data-day="${d.day}" title="${d.day}: ${d.proposed} proposed, ${d.accepted} accepted"></span>`).join("")}</span>`).join("");
    graph = `<div class="pow-cal-scroll" tabindex="0" role="region" aria-label="Contributions by day, scrolls sideways"><div class="pow-cal" role="img" aria-label="Calendar of changes proposed by day. ${esc(summary)}">${cells}</div></div>
      <p class="pow-cal-legend pow-muted" aria-hidden="true">Fewer <span class="pow-cal-day" data-level="0"></span><span class="pow-cal-day" data-level="1"></span><span class="pow-cal-day" data-level="2"></span><span class="pow-cal-day" data-level="3"></span><span class="pow-cal-day" data-level="4"></span> more</p>
      <p class="pow-cal-summary" data-cal-total="${cal.total}">${esc(summary)}</p>`;
  } else {
    graph = '<p class="pow-muted" data-cal="unavailable">The calendar of contributions by day is not available from this backend yet.</p>';
  }
  const badges = badgesOf(data.counts);
  const badgesHtml = `<ul class="pow-badges">${badges.map((b) => `<li class="pow-badge${b.earned ? " pow-badge-earned" : ""}" data-badge="${b.id}" data-earned="${b.earned}"><span class="pow-badge-mark" aria-hidden="true">${b.earned ? "★" : "☆"}</span> <span>${esc(b.label)}</span> <span class="pow-muted">${b.earned ? "earned" : `not yet: ${esc(b.progress)}`}</span></li>`).join("")}</ul>`;
  const display = data.display === "shown" || data.display === "hidden"
    ? `<fieldset class="pow-field" data-display="${data.display}"><legend>Sharing your pseudonym with other people</legend>
        <label class="pow-radio"><input type="radio" name="pow-display" value="shown"${data.display === "shown" ? " checked" : ""}> Share it: other contributors see it on my changes and in lists of contributors</label>
        <label class="pow-radio"><input type="radio" name="pow-display" value="hidden"${data.display === "hidden" ? " checked" : ""}> Do not share it: other contributors and the public see my changes as by "a contributor"</label>
        <div class="pow-confirm" data-confirm="hide" hidden><p>${esc(HIDE_CONFIRM)}</p><div class="pow-row"><button type="button" class="pow-btn" data-act="hide-yes">Stop sharing</button><button type="button" class="pow-btn pow-btn-quiet" data-act="hide-no">Keep sharing</button></div></div>
        <p class="pow-muted">You can change this at any time.</p></fieldset>`
    : '<p class="pow-muted" data-display="unavailable">Choosing whether your pseudonym is shown is not available from this backend yet.</p>';
  return `<div class="pow-row pow-queue-head"><h2 class="pow-h" id="pow-page-title" tabindex="-1">Your contributions</h2><button type="button" class="pow-btn pow-btn-quiet" data-act="close-page">Back to the map</button></div>
    <p class="pow-page-name">${name}</p>
    <h3 class="pow-h">Your changes</h3>${countsHtml}
    <p class="pow-muted">Counted from the change records: a change revised before it was decided counts once.</p>
    ${subsSection}
    ${nomSection}
    <h3 class="pow-h">By day, the past year</h3>${graph}
    <h3 class="pow-h">Milestones</h3>${badgesHtml}
    <h3 class="pow-h">Standing</h3><p data-standing="${typeof data.contributors === "number" && data.contributors >= STANDING_FROM && data.standing ? data.standing.top_percent : "hidden"}">${esc(standingText(/** @type {number} */ (data.contributors), data.standing))}</p>
    ${display}
    <p class="pow-status pow-muted" role="status"></p>`;
}

/**
 * opens the page over the map; Escape or Back returns to the opener
 * @param {{ call: (kind: "query" | "mutation", path: string, args: object) => Promise<any>, pseudonym: string, opener: HTMLElement | null, decorate?: (pane: HTMLElement) => void, isReviewer?: boolean, flyTo?: (loc: { lat: number, lon: number }) => void }} host
 */
export async function openContributions(host) {
  document.querySelector(".pow-page")?.remove();
  const pane = document.createElement("section");
  pane.className = "pow-queue pow-page";
  pane.setAttribute("role", "dialog");
  pane.setAttribute("aria-modal", "true");
  pane.setAttribute("aria-labelledby", "pow-page-title");
  pane.innerHTML = '<h2 class="pow-h" id="pow-page-title" tabindex="-1">Your contributions</h2><p class="pow-muted" role="status">Loading your figures…</p>';
  // inside the map's chrome, where the map's tokens (surface, ink) are defined;
  // appended to the body the page had no background and pale text over the map
  (document.querySelector(".map-chrome") || document.body).appendChild(pane);
  /** @type {HTMLElement} */ (pane.querySelector("#pow-page-title")).focus();
  // escape closes the page wherever focus is (safari leaves it on the page's
  // body after a click on a radio button), before the map's own escape
  /** @param {KeyboardEvent} e */
  const onKey = (e) => {
    if (e.key !== "Escape" || !pane.isConnected) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    pane.remove();
    host.opener?.focus();
  };
  document.addEventListener("keydown", onKey, true);

  /** @type {any} */
  let data = null;
  try {
    data = await host.call("query", "placeChanges:contributorPage", {});
  } catch {
    data = null;
  }
  try {
    if (!data || !data.counts) {
      // a backend without the page's query: the counts alone, from the change records
      const res = await host.call("query", "placeChanges:contributorCounts", { mine: true });
      const rows = (res && res.contributors) || [];
      const row = rows.length === 1 ? rows[0] : rows.find((/** @type {any} */ x) => x.pseudonym === host.pseudonym);
      data = { pseudonym: host.pseudonym, counts: row || {}, days: null, contributors: undefined, standing: null, display: null, submissions: null };
    }
  } catch (err) {
    pane.innerHTML = `<div class="pow-row pow-queue-head"><h2 class="pow-h" id="pow-page-title" tabindex="-1">Your contributions</h2><button type="button" class="pow-btn pow-btn-quiet" data-act="close-page">Back to the map</button></div><p class="pow-error" role="alert">Your figures did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
    pane.querySelector('[data-act="close-page"]')?.addEventListener("click", close);
    host.decorate?.(pane);
    /** @type {HTMLElement} */ (pane.querySelector("#pow-page-title")).focus();
    return pane;
  }

  // load batch nominations (own + reviewer intake queue) if the backend has them
  /** @type {BatchNomination[] | null} */
  let batchNominations = null;
  /** @type {BatchNomination[] | null} */
  let intakeNominations = null;
  try {
    const mineNom = await host.call("query", "batchNominations:mine", {});
    if (mineNom && Array.isArray(mineNom.nominations)) batchNominations = mineNom.nominations;
  } catch {
    batchNominations = null;
  }
  if (host.isReviewer && batchNominations !== null) {
    try {
      const allNom = await host.call("query", "batchNominations:list", {});
      if (allNom && Array.isArray(allNom.nominations)) intakeNominations = allNom.nominations;
    } catch {
      intakeNominations = null;
    }
  }

  if (!pane.isConnected) return pane;
  pane.innerHTML = contributionsHtml({
    ...data,
    pseudonym: data.pseudonym || host.pseudonym,
    submissions: Array.isArray(data.submissions) ? data.submissions : null,
    submissions_total: typeof data.submissions_total === "number" ? data.submissions_total : undefined,
    batchNominations,
    intakeNominations,
    canTriage: Boolean(host.isReviewer),
  });
  pane.dataset.loaded = "true";
  /** @type {HTMLElement} */ (pane.querySelector("#pow-page-title")).focus();
  pane.querySelector('[data-act="close-page"]')?.addEventListener("click", close);
  // the panel's grip and Focus switch in the page's header (panel.js)
  host.decorate?.(pane);
  // the most recent weeks in view on a narrow screen
  const scroller = /** @type {HTMLElement | null} */ (pane.querySelector(".pow-cal-scroll"));
  if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  const status = /** @type {HTMLElement} */ (pane.querySelector(".pow-status"));

  // interactive state filter + Show on map for Your submissions
  const subsHost = /** @type {HTMLElement | null} */ (pane.querySelector("#pow-my-submissions"));
  /** @type {Submission[] | null} */
  const allSubs = Array.isArray(data.submissions) ? data.submissions : null;
  const bindSubmissions = () => {
    if (!subsHost || !allSubs) return;
    subsHost.querySelectorAll("[data-sub-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = /** @type {HTMLElement} */ (btn).dataset.subFilter || "all";
        subsHost.innerHTML = submissionsHtml(allSubs, { filter: chosen, total: data.submissions_total });
        bindSubmissions();
        // keep keyboard focus on the selected filter button after re-render
        /** @type {HTMLElement | null} */ (subsHost.querySelector(`[data-sub-filter="${chosen}"]`))?.focus();
      });
    });
    subsHost.querySelectorAll('[data-act="fly-sub"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const el = /** @type {HTMLElement} */ (btn);
        const lat = Number(el.dataset.lat);
        const lon = Number(el.dataset.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon) && host.flyTo) {
          close();
          host.flyTo({ lat, lon });
        }
      });
    });
  };
  bindSubmissions();

  // interactive upload, withdraw, download, and triage for Batch nominations
  const nomHost = /** @type {HTMLElement | null} */ (pane.querySelector("#pow-batch-nominations"));
  /** @param {string} msg */
  const setNomFeedback = (msg) => {
    const fb = /** @type {HTMLElement | null} */ (nomHost?.querySelector(".pow-nom-feedback"));
    if (fb) {
      fb.textContent = msg;
      fb.setAttribute("tabindex", "-1");
      fb.focus();
    }
    status.textContent = msg;
  };
  /** @param {string} [feedback] */
  const refreshNominations = async (feedback) => {
    if (!nomHost) return;
    try {
      const mineNom = await host.call("query", "batchNominations:mine", {});
      batchNominations = mineNom && Array.isArray(mineNom.nominations) ? mineNom.nominations : [];
      if (host.isReviewer) {
        const allNom = await host.call("query", "batchNominations:list", {});
        intakeNominations = allNom && Array.isArray(allNom.nominations) ? allNom.nominations : [];
      }
      nomHost.innerHTML = batchNominationsHtml(batchNominations, { intake: intakeNominations, canTriage: Boolean(host.isReviewer) });
      bindNominations();
      if (feedback) setNomFeedback(feedback);
    } catch (err) {
      setNomFeedback(`Batch list did not refresh: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const bindNominations = () => {
    if (!nomHost) return;
    const form = /** @type {HTMLFormElement | null} */ (nomHost.querySelector(".pow-nom-form"));
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const nomStatus = /** @type {HTMLElement | null} */ (form.querySelector(".pow-nom-status"));
        const submitBtn = /** @type {HTMLButtonElement | null} */ (form.querySelector('[data-act="upload-nom"]'));
        const fileInput = /** @type {HTMLInputElement | null} */ (form.querySelector('input[name="file"]'));
        const file = fileInput?.files?.[0];
        const title = (/** @type {HTMLInputElement | null} */ (form.querySelector('input[name="title"]'))?.value || "").trim();
        const countryCode = (/** @type {HTMLInputElement | null} */ (form.querySelector('input[name="countryCode"]'))?.value || "").trim();
        const sourceName = (/** @type {HTMLInputElement | null} */ (form.querySelector('input[name="sourceName"]'))?.value || "").trim();
        const licenceNote = (/** @type {HTMLInputElement | null} */ (form.querySelector('input[name="licenceNote"]'))?.value || "").trim();
        const notes = (/** @type {HTMLTextAreaElement | null} */ (form.querySelector('textarea[name="notes"]'))?.value || "").trim();
        const say = (/** @type {string} */ msg) => { if (nomStatus) nomStatus.textContent = msg; };
        if (!file) { say("Choose a PDF, CSV, XLSX, or XLS file to upload."); return; }
        if (!ALLOWED_EXT.test(file.name)) { say("Only PDF, CSV, XLSX, and XLS files are accepted."); return; }
        if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) { say("Files must be between 1 byte and 25 MB."); return; }
        if (title.length < 3 || sourceName.length < 3 || licenceNote.length < 3) {
          say("Enter a batch title, source name, and licence note (at least 3 characters each).");
          return;
        }
        if (submitBtn) submitBtn.disabled = true;
        say("Uploading file to private intake storage…");
        try {
          const { upload_url } = await host.call("mutation", "batchNominations:generateUploadUrl", {});
          const uploadRes = await fetch(upload_url, {
            method: "POST",
            headers: { "content-type": file.type || "application/octet-stream" },
            body: file,
          });
          if (!uploadRes.ok) throw new Error(`File upload failed (${uploadRes.status}).`);
          const uploaded = await uploadRes.json();
          const storageId = uploaded && typeof uploaded.storageId === "string" ? uploaded.storageId : "";
          if (!storageId) throw new Error("Upload completed without a storage reference.");
          say("Recording nomination…");
          const created = await host.call("mutation", "batchNominations:submit", {
            storageId,
            fileName: file.name,
            title,
            ...(countryCode ? { countryCode } : {}),
            sourceName,
            licenceNote,
            ...(notes ? { notes } : {}),
          });
          if (!created || created.ok === false) {
            throw new Error((created && created.error) || "Batch nomination was refused.");
          }
          await refreshNominations(`Uploaded "${title}" to the private intake queue (${created.nomination_id}).`);
        } catch (err) {
          say(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    nomHost.querySelectorAll('[data-act="withdraw-ask"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = /** @type {HTMLElement} */ (btn).dataset.nomId || "";
        const box = /** @type {HTMLElement | null} */ (nomHost.querySelector(`[data-confirm-withdraw="${id}"]`));
        if (box) {
          box.hidden = false;
          /** @type {HTMLElement | null} */ (box.querySelector('[data-act="withdraw-yes"]'))?.focus();
        }
      });
    });
    nomHost.querySelectorAll('[data-act="withdraw-no"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = /** @type {HTMLElement} */ (btn).dataset.nomId || "";
        const box = /** @type {HTMLElement | null} */ (nomHost.querySelector(`[data-confirm-withdraw="${id}"]`));
        if (box) box.hidden = true;
        /** @type {HTMLElement | null} */ (nomHost.querySelector(`[data-act="withdraw-ask"][data-nom-id="${id}"]`))?.focus();
      });
    });
    nomHost.querySelectorAll('[data-act="withdraw-yes"]').forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = /** @type {HTMLElement} */ (btn).dataset.nomId || "";
        if (!id) return;
        status.textContent = "Withdrawing batch nomination…";
        try {
          await host.call("mutation", "batchNominations:withdraw", { nominationId: id });
          await refreshNominations("Withdrawn: the uploaded file has been removed from intake.");
        } catch (err) {
          setNomFeedback(`Withdraw failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    });
    nomHost.querySelectorAll('[data-act="download-nom"]').forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = /** @type {HTMLElement} */ (btn).dataset.nomId || "";
        const slot = /** @type {HTMLElement | null} */ (nomHost.querySelector(`[data-download-slot="${id}"]`));
        if (!id) return;
        if (slot) slot.textContent = "Preparing link…";
        try {
          const res = await host.call("query", "batchNominations:downloadUrl", { nominationId: id });
          if (res && res.url && slot) {
            // render a real anchor so popup blockers never swallow the download
            slot.innerHTML = `<a class="pow-btn" href="${esc(res.url)}" target="_blank" rel="noopener noreferrer" download="${esc(res.file_name || "batch")}">Open ${esc(res.file_name || "file")}</a> <span class="pow-muted">SHA-256 ${esc(String(res.sha256 || "").slice(0, 12))}…</span>`;
            /** @type {HTMLElement | null} */ (slot.querySelector("a"))?.focus();
          }
        } catch (err) {
          if (slot) slot.textContent = `Download link failed: ${err instanceof Error ? err.message : String(err)}`;
        }
      });
    });
    nomHost.querySelectorAll(".pow-triage-form").forEach((tForm) => {
      tForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const formEl = /** @type {HTMLFormElement} */ (tForm);
        const id = formEl.dataset.triageId || "";
        const stEl = /** @type {HTMLSelectElement | null} */ (formEl.querySelector('select[name="status"]'));
        const noteEl = /** @type {HTMLInputElement | null} */ (formEl.querySelector('input[name="note"]'));
        const batchEl = /** @type {HTMLInputElement | null} */ (formEl.querySelector('input[name="batchId"]'));
        const msgEl = /** @type {HTMLElement | null} */ (formEl.querySelector(".pow-triage-status"));
        const triageStatus = stEl?.value || "in_intake";
        const note = (noteEl?.value || "").trim();
        const batchId = (batchEl?.value || "").trim();
        if (note.length < 3) { if (msgEl) msgEl.textContent = "Add a short triage note."; return; }
        if (msgEl) msgEl.textContent = "Saving…";
        try {
          await host.call("mutation", "batchNominations:triage", {
            nominationId: id,
            status: triageStatus,
            note,
            ...(batchId ? { batchId } : {}),
          });
          await refreshNominations(`Saved triage status (${nominationStatusWord(triageStatus)}).`);
        } catch (err) {
          if (msgEl) msgEl.textContent = err instanceof Error ? err.message : String(err);
        }
      });
    });
  };
  bindNominations();

  // turning sharing off asks first, saying what changes; turning it back on
  // saves at once
  const confirmBox = /** @type {HTMLElement | null} */ (pane.querySelector('[data-confirm="hide"]'));
  /** @param {"shown" | "hidden"} display */
  const radio = (display) => /** @type {HTMLInputElement | null} */ (pane.querySelector(`input[name="pow-display"][value="${display}"]`));
  confirmBox?.querySelector('[data-act="hide-no"]')?.addEventListener("click", () => {
    confirmBox.hidden = true;
    const on = radio("shown");
    if (on) { on.checked = true; on.focus(); }
    status.textContent = "Nothing changed: your pseudonym is still shared.";
  });
  confirmBox?.querySelector('[data-act="hide-yes"]')?.addEventListener("click", () => {
    confirmBox.hidden = true;
    void save("hidden");
  });
  pane.querySelectorAll('input[name="pow-display"]').forEach((el) => el.addEventListener("change", () => {
    const input = /** @type {HTMLInputElement} */ (el);
    if (!input.checked) return;
    if (input.value === "hidden" && confirmBox) {
      confirmBox.hidden = false;
      status.textContent = "";
      /** @type {HTMLElement | null} */ (confirmBox.querySelector('[data-act="hide-yes"]'))?.focus();
      return;
    }
    if (confirmBox) confirmBox.hidden = true;
    void save(input.value === "hidden" ? "hidden" : "shown");
  }));
  /** @param {"shown" | "hidden"} display */
  async function save(display) {
    status.textContent = "Saving your choice…";
    try {
      const res = await host.call("mutation", "placeChanges:setContributorDisplay", { display });
      const now = res && res.display === "hidden" ? "hidden" : "shown";
      status.textContent = now === "hidden" ? `Saved: from now on other contributors and the public see your changes as by "a contributor".` : "Saved: other contributors see your pseudonym on your changes again.";
      status.dataset.saved = now;
      const nameEl = pane.querySelector(".pow-page-name");
      if (nameEl) nameEl.innerHTML = now === "hidden" ? HIDDEN_LINE : `Shown as <strong>${esc(data.pseudonym || host.pseudonym)}</strong>, your pseudonym; your name is never shown.`;
    } catch (err) {
      status.textContent = `Your choice was not saved: ${err instanceof Error ? err.message : String(err)}`;
      const other = radio(display === "hidden" ? "shown" : "hidden");
      if (other) other.checked = true;
    }
  }
  return pane;
}
