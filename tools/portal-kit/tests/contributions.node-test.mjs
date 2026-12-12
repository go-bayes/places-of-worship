// a1 of round 5: the contributor's page from its figures alone. counts with
// their denominators; the calendar's 53 weeks ending with today's week;
// the milestones; standing withheld below 20 contributors
import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { REPO } from "../lib/backend.mjs";

const m = await import(pathToFileURL(join(REPO, "apps/global/panel/contributions.js")).href);
const TODAY = new Date(Date.UTC(2026, 11, 7, 3, 0));

test("a1: every count carries its denominator", () => {
  const html = m.contributionsHtml({ pseudonym: "ra-7f3a", counts: { proposed: 30, accepted: 20, declined: 2, decided: 22, accepted_after_revision: 3, open: 6, withdrawn: 2 }, days: [], contributors: 5, standing: null, display: "shown" }, TODAY);
  assert.match(html, /Changes proposed<\/dt><dd><strong>30<\/strong> <span class="pow-muted">22 decided, 6 open, 2 withdrawn/);
  assert.match(html, /Accepted<\/dt><dd><strong>20 of 22 decided<\/strong> <span class="pow-muted">91%/);
  assert.match(html, /Accepted after revision<\/dt><dd><strong>3 of 20 accepted<\/strong>/);
  assert.match(html, /Declined<\/dt><dd><strong>2 of 22 decided<\/strong>/);
  assert.match(html, /Shown as <strong>ra-7f3a<\/strong>/);
});

test("a1: the calendar holds 53 weeks of seven days, ends with today's week and counts only the days given", () => {
  const cal = m.calendar([{ day: "2026-12-07", proposed: 4, accepted: 1 }, { day: "2026-12-01", proposed: 1 }, { day: "2025-11-01", proposed: 9 }], TODAY);
  assert.equal(cal.weeks.length, 53);
  assert.ok(cal.weeks.every((w) => w.length === 7));
  assert.equal(cal.to, "2026-12-07");
  assert.equal(cal.weeks[52][0].day, "2026-12-07", "a monday starts the last week");
  assert.equal(cal.total, 5, "a day before the calendar's first is not counted");
  assert.equal(cal.active, 2);
  assert.deepEqual(cal.top, { day: "2026-12-07", proposed: 4 });
  assert.equal(cal.weeks[52][0].level, 4);
  assert.equal(cal.weeks[52][1].future, true);
  const html = m.contributionsHtml({ pseudonym: "p", counts: {}, days: [{ day: "2026-12-07", proposed: 4, accepted: 1 }], contributors: 1, display: "shown" }, TODAY);
  assert.match(html, /aria-label="Calendar of changes proposed by day\. 4 changes proposed on 1 day from 2025-12-08 to 2026-12-07; the most on 2026-12-07 \(4\)\."/);
});

test("a1: milestones: the first accepted change, 10, 50 and 100 accepted, and 90% over 20 or more decided", () => {
  const earned = (c) => m.badgesOf(c).filter((b) => b.earned).map((b) => b.id);
  assert.deepEqual(earned({ accepted: 0, declined: 0 }), []);
  assert.deepEqual(earned({ accepted: 1, declined: 0 }), ["first"]);
  assert.deepEqual(earned({ accepted: 12, declined: 1 }), ["first", "ten"]);
  assert.deepEqual(earned({ accepted: 18, declined: 1 }), ["first", "ten"], "19 decided is under 20");
  assert.deepEqual(earned({ accepted: 18, declined: 2 }), ["first", "ten", "accurate"], "18 of 20 is 90%");
  assert.deepEqual(earned({ accepted: 17, declined: 3 }), ["first", "ten"], "17 of 20 is 85%");
  assert.deepEqual(earned({ accepted: 100, declined: 5 }), ["first", "ten", "fifty", "hundred", "accurate"]);
  assert.equal(m.badgesOf({ accepted: 3 })[1].progress, "3 of 10 accepted");
});

test("a1: standing is shown only from 20 contributors, and as a band", () => {
  assert.match(m.standingText(19, { top_percent: 5 }), /shown once 20 or more people contribute; 19 people have so far/);
  assert.match(m.standingText(undefined, null), /shown once 20 or more/);
  assert.equal(m.standingText(25, { top_percent: 10 }), "Among 25 contributors, by accepted changes: in the top 10%.");
  assert.match(m.standingText(25, null), /outside the top half/);
  const below = m.contributionsHtml({ pseudonym: "p", counts: {}, days: [], contributors: 19, standing: { top_percent: 5 }, display: "shown" }, TODAY);
  assert.match(below, /data-standing="hidden"/);
});

test("a1: without the backend's page query the page says what is missing and offers no choice it cannot keep", () => {
  const html = m.contributionsHtml({ pseudonym: "p", counts: { proposed: 2 }, days: null, display: null }, TODAY);
  assert.match(html, /data-cal="unavailable"/);
  assert.match(html, /data-display="unavailable"/);
  assert.doesNotMatch(html, /name="pow-display"/);
  const hidden = m.contributionsHtml({ pseudonym: "ra-secret", counts: {}, days: [], display: "hidden" }, TODAY);
  assert.doesNotMatch(hidden, /ra-secret/, "a hidden pseudonym is not written on the page");
});

const TSC = join(REPO, "node_modules/.bin/tsc");
test("submissionsHtml lists own submissions in plain language with state filter and reviewer outcome", () => {
  const subs = [
    { serial: 41, place_key: "osm:n10", place_label: "St Mary's Church", country_code: "NZ", state: "released", facets: ["tradition", "worship_use"], place_id: "NZ-12-34-56789", location: { lat: -41.28, lon: 174.77 }, created_at: Date.UTC(2026, 11, 1), updated_at: Date.UTC(2026, 11, 2), released_at: Date.UTC(2026, 11, 3), outcome: { status: "accepted", note: "Confirmed against parish roll", at: Date.UTC(2026, 11, 2) } },
    { serial: 42, place_key: "change:42", place_label: "New Chapel", country_code: "VU", state: "open", facets: ["name"], location: null, created_at: Date.UTC(2026, 11, 5), updated_at: Date.UTC(2026, 11, 5), outcome: null },
    { serial: 43, place_key: "osm:n11", place_label: "Sensitive Site", country_code: "NZ", state: "declined", facets: ["location"], location: null, created_at: Date.UTC(2026, 11, 6), updated_at: Date.UTC(2026, 11, 6), outcome: { status: "declined", note: "withheld: community request", at: Date.UTC(2026, 11, 6), withheld: true } },
  ];
  const all = m.submissionsHtml(subs);
  assert.match(all, /St Mary&#39;s Church/);
  assert.match(all, /Confirmed against parish roll/);
  assert.match(all, /Tradition, Worship use/);
  assert.match(all, /Show on map/);
  assert.match(all, /All \(3\)/);
  assert.match(all, /Open \(1\)/);
  assert.match(all, /Withheld/);
  const onlyOpen = m.submissionsHtml(subs, { filter: "open" });
  assert.match(onlyOpen, /New Chapel/);
  assert.doesNotMatch(onlyOpen, /St Mary&#39;s Church/);
  assert.match(m.submissionsHtml(null), /data-submissions="unavailable"/);
});

test("batchNominationsHtml renders own uploads, upload form, withdraw control and reviewer intake queue", () => {
  const own = [
    { nomination_id: "bn-1", title: "Vanuatu 1967", country_code: "VU", source_name: "Yearbook", licence_note: "Author permission", file_name: "vanuatu.pdf", content_type: "application/pdf", byte_size: 2048, sha256: "abc", status: "submitted", triage: null, created_at: Date.UTC(2026, 11, 10), updated_at: Date.UTC(2026, 11, 10) },
    { nomination_id: "bn-2", title: "NZ roll", country_code: "NZ", source_name: "Archive", licence_note: "CC BY 4.0", file_name: "nz.csv", content_type: "text/csv", byte_size: 512, sha256: "def", status: "queued_for_review", triage: { status: "queued_for_review", by: "lead-1", at: Date.UTC(2026, 11, 11), note: "Extracted 40 rows", batch_id: "nz-roll-01" }, created_at: Date.UTC(2026, 11, 9), updated_at: Date.UTC(2026, 11, 11) },
  ];
  const contribView = m.batchNominationsHtml(own, { canTriage: false });
  assert.match(contribView, /Vanuatu 1967/);
  assert.match(contribView, /2\.0 KB/);
  assert.match(contribView, /data-act="withdraw-ask" data-nom-id="bn-1"/);
  assert.doesNotMatch(contribView, /data-act="withdraw-ask" data-nom-id="bn-2"/);
  assert.match(contribView, /Extracted 40 rows/);
  assert.match(contribView, /Nominate a PDF or spreadsheet batch/);
  assert.doesNotMatch(contribView, /Batch nominations for intake/);
  const reviewerView = m.batchNominationsHtml(own, { intake: own.map((x) => ({ ...x, author: "ra-7f3a" })), canTriage: true });
  assert.match(reviewerView, /Batch nominations for intake/);
  assert.match(reviewerView, /Prepare download link/);
  assert.match(reviewerView, /Save triage/);
  assert.match(m.batchNominationsHtml(null), /data-batch-nominations="unavailable"/);
});

test("a1: the page's module type-checks under strict", { skip: existsSync(TSC) ? false : "the repository's typescript is not installed" }, () => {
  const r = spawnSync(TSC, ["--noEmit", "--allowJs", "--checkJs", "--strict", "--lib", "es2022,dom,dom.iterable", "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler", "apps/global/panel/contributions.js", "apps/global/panel/judging.js"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
