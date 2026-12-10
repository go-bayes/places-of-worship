// @ts-check
// the contributor's own page (portal climb, round 5, lane a): the counts of
// their changes, each with its denominator; a calendar of contributions by
// day; milestone badges; standing among contributors only once 20 or more
// take part; and the contributor's choice whether their pseudonym is shown.
// everything is counted on the backend from the change records; the page
// reads the caller's own figures only. opened from Contribute by panel.js,
// which hands over its own backend call; it uses the panel's classes.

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

/** @typedef {{ proposed?: number, accepted?: number, declined?: number, decided?: number, accepted_after_revision?: number, open?: number, withdrawn?: number, withheld?: number }} Counts */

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

// what a contributor who stops sharing their pseudonym is told, before and
// after. DRAFT wording, waiting for the project lead's ruling (as is the
// same passage in apps/guides/ra.html)
const HIDE_CONFIRM = 'Stop sharing your pseudonym? From now on, other contributors and the public see your changes as by "a contributor": on a place\'s card, in a place\'s history, in lists of contributors and in the project\'s releases, later releases too. Reviewers and the project lead still see who made each change. Releases already published keep your pseudonym. You still see your pseudonym on your own changes. You can share it again at any time.';
const HIDDEN_LINE = "Other contributors and the public see your changes as by \"a contributor\"; reviewers and the project lead still see your pseudonym, and you still see it here.";
// the page's markup from the figures (no request); data.days and
// data.display are absent when the backend does not give them
/** @param {{ pseudonym: string, counts: Counts, days?: { day: string, proposed?: number, accepted?: number }[] | null, contributors?: number, standing?: { top_percent: number } | null, display?: "shown" | "hidden" | null }} data @param {Date} [today] */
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
    <h3 class="pow-h">By day, the past year</h3>${graph}
    <h3 class="pow-h">Milestones</h3>${badgesHtml}
    <h3 class="pow-h">Standing</h3><p data-standing="${typeof data.contributors === "number" && data.contributors >= STANDING_FROM && data.standing ? data.standing.top_percent : "hidden"}">${esc(standingText(/** @type {number} */ (data.contributors), data.standing))}</p>
    ${display}
    <p class="pow-status pow-muted" role="status"></p>`;
}

/**
 * opens the page over the map; Escape or Back returns to the opener
 * @param {{ call: (kind: "query" | "mutation", path: string, args: object) => Promise<any>, pseudonym: string, opener: HTMLElement | null, decorate?: (pane: HTMLElement) => void }} host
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
      data = { pseudonym: host.pseudonym, counts: row || {}, days: null, contributors: undefined, standing: null, display: null };
    }
  } catch (err) {
    pane.innerHTML = `<div class="pow-row pow-queue-head"><h2 class="pow-h" id="pow-page-title" tabindex="-1">Your contributions</h2><button type="button" class="pow-btn pow-btn-quiet" data-act="close-page">Back to the map</button></div><p class="pow-error" role="alert">Your figures did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
    pane.querySelector('[data-act="close-page"]')?.addEventListener("click", close);
    host.decorate?.(pane);
    /** @type {HTMLElement} */ (pane.querySelector("#pow-page-title")).focus();
    return pane;
  }
  if (!pane.isConnected) return pane;
  pane.innerHTML = contributionsHtml({ ...data, pseudonym: data.pseudonym || host.pseudonym });
  pane.dataset.loaded = "true";
  /** @type {HTMLElement} */ (pane.querySelector("#pow-page-title")).focus();
  pane.querySelector('[data-act="close-page"]')?.addEventListener("click", close);
  // the panel's grip and Focus switch in the page's header (panel.js)
  host.decorate?.(pane);
  // the most recent weeks in view on a narrow screen
  const scroller = /** @type {HTMLElement | null} */ (pane.querySelector(".pow-cal-scroll"));
  if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  const status = /** @type {HTMLElement} */ (pane.querySelector(".pow-status"));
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
