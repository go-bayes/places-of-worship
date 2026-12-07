// @ts-check
// the model toggle on a place's card (portal climb, round 4, lane m). a
// reviewer or the lead turns model judging on for this one place, in one
// action, and off again; an ra is shown nothing here. with it on, the
// backend reads each open change of the place once with the model the
// deployment names; what the model judged is shown apart from the rules'
// results, with the model's name and version. mounted by panel.js after each
// refresh of a place's changes; it uses only the panel's own classes.

import { labelOf } from "./labels.js";

const CHECK_NAMES = /** @type {Record<string, string>} */ ({ C1: "Source", C2: "Reasons", C3: "Location", C4: "Duplicates", C5: "Worship use", C6: "Vocabulary", C7: "Dates", C8: "Personal details", C9: "Sensitivity" });
const WAIT_MS = 15000;
/** @param {unknown} s */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** @param {string} check */
const checkName = (check) => `${check} ${CHECK_NAMES[check] || ""}`.trim();
// the place whose toggle was just pressed: its new button takes the focus back
/** @type {string | null} */
let refocus = null;

/**
 * @param {HTMLElement} list the card's list of changes (.pow-changes)
 * @param {(kind: "query" | "mutation", path: string, args: object) => Promise<any>} call
 * @param {string} placeKey
 * @param {() => Promise<void>} refresh re-reads the place's changes and mounts this again
 */
export async function mountJudging(list, call, placeKey, refresh) {
  /** @type {any} */
  let j;
  try {
    j = await call("query", "judgements:forPlace", { placeKey });
  } catch {
    return;
  }
  if (!j.can_toggle || !list.isConnected) return;
  list.querySelectorAll(".pow-judging, .pow-model-reading").forEach((el) => el.remove());

  // what the model judged, inside each change it read, apart from the rules
  for (const r of j.readings) {
    const art = list.querySelector(`.pow-change[data-serial="${r.serial}"]`);
    const checks = art && art.querySelector(".pow-checks");
    if (!art || !checks) continue;
    const box = document.createElement("div");
    box.className = "pow-model-reading";
    box.dataset.reading = String(r.serial);
    box.dataset.model = r.model;
    if (r.status === "read") {
      box.dataset.version = r.version || "";
      const items = r.results.map((/** @type {any} */ x) => `<li class="pow-check pow-check-${esc(x.result)}" data-check="${esc(x.check)}">${esc(checkName(x.check))}: ${esc(labelOf("result", x.result))} <span class="pow-muted">(rule: ${esc(labelOf("result", x.rule_result))})${x.note ? ` · ${esc(x.note)}` : ""}</span></li>`).join("");
      box.innerHTML = `<p class="pow-muted">Model ${esc(r.model)}, version ${esc(r.version)}, read this change on ${esc(when(r.at))}. The checks above were run by rules; where the model's judgement is stricter, the check shows it. The model judged:</p><ul class="pow-checks" aria-label="The model's judgements">${items || '<li class="pow-muted">nothing</li>'}</ul>`;
      // in the rules' list, a check whose result the model set says so
      for (const x of r.results) {
        if (x.result === x.rule_result || x.result === "pass") continue;
        const li = checks.querySelector(`[data-check="${x.check}"]`);
        if (li && !li.querySelector(".pow-ran-by")) li.insertAdjacentHTML("beforeend", ` <span class="pow-muted pow-ran-by" data-ran-by="model">by model ${esc(r.model)} ${esc(r.version)}</span>`);
      }
    } else if (r.status === "sent") {
      box.dataset.sent = "1";
      box.innerHTML = `<p class="pow-muted">Model ${esc(r.model)} is reading this change (sent on ${esc(when(r.at))}).</p>`;
    } else if (r.status === "discarded") {
      box.dataset.discarded = "1";
      // say a call was made only when the reading says so (called), and
      // that none was only when it says that
      box.dataset.called = r.called === true ? "yes" : r.called === false ? "no" : "unknown";
      box.innerHTML = r.called === true
        ? `<p class="pow-muted">Judging was turned off while model ${esc(r.model)} was reading this change, on ${esc(when(r.at))}; its answer was discarded and nothing was changed. It is not sent again.</p>`
        : r.called === false
          ? `<p class="pow-muted">Judging was turned off before model ${esc(r.model)} was asked about this change, on ${esc(when(r.at))}: no call was made and nothing was changed. It is not sent again.</p>`
          : `<p class="pow-muted">Judging was turned off before model ${esc(r.model)}'s reading of this change was recorded, on ${esc(when(r.at))}. Nothing was applied, and the change is not sent again.</p>`;
    } else {
      box.dataset.error = "1";
      box.innerHTML = `<p class="pow-why-not">Model ${esc(r.model)} could not read this change on ${esc(when(r.at))}: ${esc(r.error)}. Nothing was changed; turning judging off and on again reads it again.</p>`;
    }
    checks.after(box);
  }

  const section = document.createElement("section");
  section.className = "pow-judging";
  section.dataset.judging = j.on ? "on" : "off";
  section.setAttribute("aria-label", "Model judging for this place");
  const stateText = j.on
    ? `On for this place since ${when(j.at)}, turned on by ${j.by}. ${j.configured ? `Each open change is read once by ${j.model}.` : ""}`
    : "Off for this place: no model reads its changes.";
  section.innerHTML = `<h3 class="pow-h">Model judging</h3>
    <p class="pow-muted" data-judging-state>${esc(stateText)}</p>
    ${j.configured ? "" : `<p class="pow-why-not" data-why="no-model">${esc(j.message)}</p>`}
    <div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="judging" aria-pressed="${j.on ? "true" : "false"}">${j.on ? "Turn model judging off" : "Turn model judging on"}</button></div>
    <p class="pow-muted" data-judging-status role="status" hidden></p>
    <p class="pow-error" role="alert" hidden></p>`;
  list.appendChild(section);
  const button = /** @type {HTMLButtonElement} */ (section.querySelector('[data-act="judging"]'));
  // not .pow-saved: the panel writes its own save messages into the first .pow-saved it finds
  const status = /** @type {HTMLElement} */ (section.querySelector("[data-judging-status]"));
  const error = /** @type {HTMLElement} */ (section.querySelector(".pow-error"));
  if (refocus === placeKey) { refocus = null; button.focus(); }
  button.addEventListener("click", async () => {
    button.disabled = true;
    error.hidden = true;
    try {
      const res = await call("mutation", "judgements:setJudging", { placeKey, on: !j.on });
      status.hidden = false;
      status.textContent = res.message
        || (res.on ? `Model judging is on for this place: ${res.queued === 1 ? "1 open change" : `${res.queued} open changes`} sent to ${j.model}.` : "Model judging is off for this place: nothing more is sent.");
      const before = j.readings.length;
      // the reading runs on the backend; the card shows it once it is recorded
      if (res.on && res.queued) {
        const until = Date.now() + WAIT_MS;
        while (Date.now() < until) {
          await new Promise((r) => setTimeout(r, 500));
          const now = await call("query", "judgements:forPlace", { placeKey }).catch(() => null);
          if (!now || now.readings.length >= before + res.queued) break;
        }
      }
      refocus = placeKey;
      await refresh();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      error.hidden = false;
      button.disabled = false;
    }
  });
}
