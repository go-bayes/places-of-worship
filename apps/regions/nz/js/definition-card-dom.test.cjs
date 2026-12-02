// definition 0.1.7 on the ra form: the yearly
// statuses read in the definition's words with a non-colour cue, the period
// card asks what the card is, what the source shows, its coverage and its
// community, the one-body gate decides between a second community and a
// second place, and the form's own checks mirror the server's v2 rules
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const values = new Map();
const localStorage = {
    get length() { return values.size; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    key(index) { return [...values.keys()][index] ?? null; },
};
const elements = new Map();
const element = (id, extra = {}) => {
    const item = { id, value: "", hidden: true, textContent: "", focus() {}, setAttribute(name, value) { this[name] = value; }, ...extra };
    elements.set(id, item);
    return item;
};
const document = {
    getElementById(id) { return elements.get(id) || null; },
    querySelector() { return null; },
};
const window = {
    __POW_TEST_NO_BOOTSTRAP__: true,
    location: { search: "", pathname: "/apps/regions/nz/verification.html" },
    localStorage,
    sessionStorage: localStorage,
    // a fresh draw on each call, as a browser's would be
    crypto: (() => { let draw = 0; return { getRandomValues(bytes) { draw += 1; bytes.forEach((_, i) => { bytes[i] = (i * 37 + draw * 101) % 256; }); return bytes; } }; })(),
    PowRapidEntry: { secureSubmissionId: () => "11111111-1111-4111-8111-111111111111", localIsoDate: () => "2026-12-02" },
};
const context = vm.createContext({
    window, document, localStorage, sessionStorage: localStorage,
    URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout, Uint8Array,
    L: { divIcon: (options) => options, latLng: (lat, lng) => ({ lat, lng }) },
});
for (const file of ["status-vocabulary.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
}
const fn = (name) => vm.runInContext(name, context);
// values made in the portal's context have that context's prototypes, so
// they are compared as plain json
const deepEqual = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)), message);
const app = Object.create(window.NzVerificationMap.prototype);

// a stub card: inputs by data-field, checkboxes by data-multi, and the card
// choice select
function stubCard(fields, multi = [], choice = "period_of_worship") {
    const items = Object.entries(fields).flatMap(([key, value]) => {
        if (Array.isArray(value)) return value.map(([optionValue, checked]) => ({ dataset: { field: key }, type: "radio", value: optionValue, checked }));
        if (typeof value === "boolean") return [{ dataset: { field: key }, type: "checkbox", checked: value }];
        return [{ dataset: { field: key }, type: "text", value }];
    });
    const boxes = multi.map(([optionValue, checked]) => ({ dataset: { multi: "establishedBasis" }, type: "checkbox", value: optionValue, checked }));
    return {
        querySelectorAll(selector) {
            if (selector === "[data-field]") return items;
            if (selector === "[data-multi]") return boxes;
            return [];
        },
        querySelector(selector) {
            return selector === "[data-card-choice]" ? { value: choice } : null;
        },
    };
}

// 1. the yearly statuses: the definition's words, the five in order,
//    a glyph for each, and the gloss on the pill
{
    const statusLabel = fn("statusLabel");
    deepEqual(["present", "absent", "uncertain", "unknown", "not_assessed", "anything"].map(statusLabel),
        ["In use", "Not in use", "Uncertain", "Unknown", "Not assessed", "Not assessed"]);
    const pill = fn("statusPillHtml")("unknown", "2023: ");
    assert.match(pill, /class="status-pill status-unknown" title="no source covers this year"/);
    assert.match(pill, /<span class="status-glyph" aria-hidden="true">\?<\/span>2023: Unknown<\/span>$/);
    assert.doesNotMatch(fn("statusPillHtml")("present"), /title=/, "in use needs no gloss");
    assert.equal(fn("statusColor")("unknown"), "var(--unknown)");
    const grid = fn("statusOptionsHtml")();
    deepEqual([...grid.matchAll(/<option value="(\w+)">([^<]+)<\/option>/g)].map(match => [match[1], match[2]]),
        [["not_assessed", "Not assessed"], ["present", "In use"], ["absent", "Not in use"], ["uncertain", "Uncertain"], ["unknown", "Unknown"]]);
    // existence is not worship use: the existence select keeps existence words
    deepEqual(fn("EXISTENCE_STATUS_OPTIONS"), [["present", "Exists"], ["absent", "No longer exists"], ["uncertain", "Uncertain"]], "existence words");
    const page = fs.readFileSync(path.join(__dirname, "..", "verification.html"), "utf8");
    const filter = page.slice(page.indexOf('<select id="statusFilter">'), page.indexOf("</select>", page.indexOf('<select id="statusFilter">')));
    deepEqual([...filter.matchAll(/<option value="(\w+)">([^<]+)<\/option>/g)].map(match => match[2]),
        ["All statuses", "In use", "Not in use", "Uncertain", "Unknown", "Not assessed"]);
    assert.ok(page.indexOf("js/status-vocabulary.js") < page.indexOf("js/verification-map.js"), "the label table loads before the portal");
}

// 2. the period card
{
    const blank = app.occupancyBlankSegment({ referenceDate: "2026-12-02", referenceDateFromParent: true });
    assert.equal(blank.cardKind, "period");
    assert.equal(blank.occurrence, "took_place");
    assert.equal(blank.coverage, "", "coverage has no default");
    const html = app.occupancyCardHtml(blank, 0, 1, [blank]);
    const choices = [...html.matchAll(/<option value="(\w+)"[^>]*>\s*([^<]+?)\s*<\/option>/g)].map(match => match[2]);
    for (const label of ["A period of worship", "One dated record of worship", "The site was used only for other purposes", "The source says nothing either way about worship"]) {
        assert.ok(choices.includes(label), label);
    }
    for (const label of ["Names it as a functioning place of worship", "Names its minister, priest or other officiant", "Records an endowment for its worship", "Records worship there more than once"]) {
        assert.ok(html.includes(label), label);
    }
    assert.ok(html.includes("Without one of these, the source shows worship took place but not that it was established."));
    assert.ok(html.includes("Does the source show worship across all these years, or at some time within them?"));
    assert.ok(html.includes("Across all these years") && html.includes("At some time within them"));
    assert.ok(html.includes("If you have two separate records, such as a founding and a later directory entry, enter each as its own card. A reviewer can bridge the years between."));
    for (const label of ["Weekly or more often", "Monthly", "Several times a year", "Annual", "Occasional (more than once)", "On occasion of need", "Not stated"]) {
        assert.ok(choices.includes(label), label);
    }
    assert.ok(!choices.some(label => label.startsWith("Uncertain")), "uncertain is not offered on a new card");
    assert.ok(html.includes("This community began worshipping here; the source says nothing about earlier worship"));
    assert.ok(html.includes("The community left; the source says nothing about other worship here"));
    assert.ok(html.includes("The source states that all worship here stopped"));
    assert.ok(choices.includes("Worship stopped") && choices.includes("Moved to a different property"));
    assert.doesNotMatch(html, /\(a new place\)|parcel/, "no new-place or parcel wording");
    assert.ok(html.includes("The destination may already be a place of worship; name it if so."));
    assert.ok(html.includes("its precinct, compound or customary holding"));
    assert.ok(html.includes("Which community worshipped here? (if the source names it)"));
    assert.ok(html.includes('list="occupancyCommunityLabels"'));
    for (const label of ["Role", "How did participants come?", "Why does worship by people who come separately count here?", "The part of the place used", "The organising body", "The form of worship", "The tradition"]) {
        assert.ok(html.includes(label), label);
    }
    // a stored legacy frequency still shows, labelled as no longer offered
    const legacy = app.occupancyCardHtml({ ...blank, useFrequency: "uncertain" }, 0, 1, []);
    assert.match(legacy, /<option value="uncertain"\s+selected>\s*Uncertain \(no longer offered: choose a frequency or Not stated\)/);
}

// 3. which fields show: attestation, other purposes, coverage and the
//    established help line
{
    const tokens = (segment) => [...fn("cardShowTokens")(segment)].sort();
    const span = { startMode: "known", startDate: "1920", startBasis: "founding_stated", endMode: "known", endDate: "1929", endBasis: "closure_stated" };
    deepEqual(tokens({ ...span, cardKind: "period", occurrence: "took_place", establishedBasis: [] }), ["coverage", "established-none", "kind:period", "worship", "worship-period"], "tokens");
    deepEqual(tokens({ ...span, cardKind: "period", occurrence: "took_place", establishedBasis: ["officiant_named"] }), ["coverage", "kind:period", "worship", "worship-period"], "tokens");
    deepEqual(tokens({ ...span, endDate: "1920", cardKind: "period", occurrence: "took_place", establishedBasis: ["officiant_named"] }), ["kind:period", "worship", "worship-period"], "a one-year period asks no coverage");
    deepEqual(tokens({ ...span, cardKind: "period", occurrence: "did_not_take_place" }), ["kind:period"], "other purposes only: no worship fields");
    deepEqual(tokens({ ...span, cardKind: "attestation", occurrence: "took_place", establishedBasis: ["named_as_functioning"] }), ["kind:attestation", "worship"], "tokens");
    assert.ok(tokens({ participationMode: "separately", cardKind: "period", occurrence: "took_place" }).includes("mode:separately"));
}

// 4. reading a card: radios, the established-basis list, the card choice,
//    and an attestation's one date
{
    const segment = {};
    fn("readCardFields")(stubCard({ startMode: "known", startDate: "1920", startBasis: "founding_stated", endMode: "known", endDate: "1929", endBasis: "last_seen_only", coverage: [["throughout", false], ["somewhere_within", true]], useFrequency: "annual" },
        [["named_as_functioning", true], ["officiant_named", false], ["endowment_recorded", true], ["repeated_worship_recorded", false]]), segment);
    assert.equal(segment.cardKind, "period");
    assert.equal(segment.occurrence, "took_place");
    assert.equal(segment.coverage, "somewhere_within");
    deepEqual(segment.establishedBasis, ["named_as_functioning", "endowment_recorded"]);

    const record = {};
    fn("readCardFields")(stubCard({ startMode: "between", startNotEarlierThan: "1887", startNotLaterThan: "1889", useFrequency: "regular", coverage: [["throughout", true]] }, [["repeated_worship_recorded", true]], "record_of_worship"), record);
    assert.equal(record.cardKind, "attestation");
    assert.equal(record.endMode, "between");
    assert.equal(record.endNotEarlierThan, "1887");
    assert.equal(record.endNotLaterThan, "1889");
    assert.equal(record.startBasis, "first_seen_only");
    assert.equal(record.endBasis, "last_seen_only");
    assert.equal(record.coverage, "", "an attestation has no coverage");

    const other = {};
    fn("readCardFields")(stubCard({ startMode: "known", startDate: "1990", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2020", useFrequency: "regular" }, [["officiant_named", true]], "other_purposes_only"), other);
    assert.equal(other.occurrence, "did_not_take_place");
    deepEqual(other.establishedBasis, [], "a period with no worship carries no established basis");
    assert.equal(other.useFrequency, "", "nor a frequency");
    // nor a statement about worship at either end
    deepEqual([other.startBasis, other.endReason], ["first_seen_only", "unknown"], "neutral bases");
    const otherHtml = app.occupancyCardHtml({ ...other }, 0, 1, []);
    assert.match(otherHtml, /<legend>Other use 1<\/legend>/);
    assert.match(otherHtml, />From<\/div>/);
    assert.match(otherHtml, /data-show="dated" data-kind="worship-period">\s*How is the start date known\?/);

    // trying another kind and coming back restores the period's own values
    const period = { startMode: "known", startDate: "1950", startBasis: "founding_stated", endMode: "known", endDate: "1990", endBasis: "closure_stated", endReason: "relocated", successorSiteId: "n77", useFrequency: "regular", coverage: [["throughout", true]] };
    const tried = {};
    fn("readCardFields")(stubCard(period, [["named_as_functioning", true]]), tried);
    fn("readCardFields")(stubCard(period, [["named_as_functioning", true]], "record_of_worship"), tried);
    assert.equal(tried.endDate, "1950", "a record repeats its date");
    // the record card shows its own values; reading it back as a period
    const asRecord = { startMode: "known", startDate: "1950", endMode: "known", endDate: "1950", startBasis: "first_seen_only", endBasis: "last_seen_only", endReason: "", useFrequency: "regular" };
    fn("readCardFields")(stubCard(asRecord, [["named_as_functioning", true]], "other_purposes_only"), tried);
    // the other-use card shows the period's dates again, with no worship fields
    const asOther = { startMode: "known", startDate: "1950", endMode: tried.endMode, endDate: tried.endDate, startBasis: tried.startBasis, endBasis: tried.endBasis, endReason: tried.endReason, successorSiteId: tried.successorSiteId, useFrequency: "" };
    fn("readCardFields")(stubCard(asOther, [], "period_of_worship"), tried);
    deepEqual(
        [tried.endDate, tried.startBasis, tried.endBasis, tried.endReason, tried.successorSiteId, tried.useFrequency, tried.coverage, tried.establishedBasis],
        ["1990", "founding_stated", "closure_stated", "relocated", "n77", "regular", "throughout", ["named_as_functioning"]],
        "the period's values return",
    );
    assert.equal(tried.periodStash, undefined);
    assert.equal(tried.worshipStash, undefined);
}

// 5. community-use links: a new period continues its community, links keep
//    one set of attributes, and the link id has the contract's shape
{
    let n = 0;
    const mint = () => `link:${String(++n).padStart(16, "a")}`;
    const segments = [{ linkId: "" }, { linkId: "" }, { linkId: "link:bbbbbbbbbbbbbbbb" }, { linkId: "" }];
    assert.equal(fn("ensureLinkIds")(segments, mint), 3);
    deepEqual(segments.map(s => s.linkId), ["link:aaaaaaaaaaaaaaa1", "link:aaaaaaaaaaaaaaa1", "link:bbbbbbbbbbbbbbbb", "link:bbbbbbbbbbbbbbbb"]);
    deepEqual(fn("linkPlacement")(segments, 3), { ordinal: 2, head: false, headIndex: 2, count: 2 });
    segments[0].communityLabel = "Presbyterian congregation";
    segments[2].communityLabel = "Samoan congregation";
    segments[2].groupingBasis = "same_body";
    segments[3].communityLabel = "typed on a later card";
    fn("propagateLinkFields")(segments);
    assert.equal(segments[1].communityLabel, "Presbyterian congregation");
    assert.equal(segments[3].communityLabel, "Samoan congregation");
    assert.equal(segments[3].groupingBasis, "same_body");
    deepEqual(fn("communityLabelsOf")(segments), ["Presbyterian congregation", "Samoan congregation"]);
    assert.match(fn("mintLinkId")(window.crypto), /^link:[a-z2-7]{16}$/);
    assert.match(fn("mintLinkId")(null), /^link:[a-z2-7]{16}$/, "a browser without crypto randomness still gets an id");
    const second = app.occupancyCardHtml(segments[3], 3, 4, segments);
    assert.match(second, /Period 4 of 4 · community 2/);
    assert.match(second, /Community: Samoan congregation, as on period 3\./);
    assert.doesNotMatch(second, /data-field="communityLabel"/, "only a link's first card holds its inputs");
    const head = app.occupancyCardHtml(segments[2], 2, 4, segments);
    assert.match(head, /The body that organises the worship of these communities <span class="req-chip">required<\/span>/);
}

// 6. the form's checks, including the OpenStreetMap and confidence limits
{
    const problem = fn("definitionCardProblem");
    const base = { cardKind: "period", occurrence: "took_place", startMode: "known", startDate: "1920", startBasis: "founding_stated", endMode: "known", endDate: "1929", endBasis: "closure_stated", linkId: "link:aaaaaaaaaaaaaaaa", confidence: "moderate" };
    assert.match(problem([base]), /Period 1: say whether the source shows worship across all these years/);
    const covered = { ...base, coverage: "throughout" };
    assert.equal(problem([covered]), "");
    assert.equal(problem([{ ...base, endDate: "1920" }]), "", "a one-year period needs no coverage");
    assert.match(problem([{ ...covered, useFrequency: "uncertain" }]), /no longer offered/);
    assert.match(problem([{ ...covered, groupingBasis: "same_body" }]), /name the body that organises the worship of these communities/);
    assert.equal(problem([{ ...covered, groupingBasis: "same_body", organisingBodyLabel: "Parish of St John" }]), "");
    assert.match(problem([{ ...covered, participationMode: "separately" }]), /come separately/);
    assert.equal(problem([{ ...covered, participationMode: "separately", asyncBasis: "staffed" }]), "");
    assert.match(problem([{ ...covered, confidence: "high" }]), /High confidence needs two independent contemporary sources/);
    assert.equal(problem([{ ...covered, confidence: "high", secondSourceReference: "Cyclopedia of New Zealand, 1903" }]), "");
    assert.match(problem([{ ...covered, sourceKind: "osm_record" }]), /OpenStreetMap record on its own supports Low confidence only/);
    assert.equal(problem([{ ...covered, sourceKind: "osm_record", confidence: "low" }]), "");
    assert.match(problem([{ ...covered, confidence: "uncertain" }]), /Uncertain is no longer offered/);
    assert.equal(problem([{ ...base, cardKind: "period", occurrence: "did_not_take_place" }]), "", "a period with no worship asks no coverage");
    assert.equal(fn("sourceKindNote")("street_imagery"), "Imagery shows the building, not worship: add a source that shows worship there.");
}

// 7. confidence offers three levels with their criteria; a community's own
//    account is a source basis; the change class reads as a change in
//    the world or a correction
{
    const html = app.occupancyAssessmentHtml({ confidence: "" }, {}).replace(/&#0?39;/g, "'");
    const levels = [...html.slice(html.indexOf('id="occConfidence"'), html.indexOf("</select>", html.indexOf('id="occConfidence"'))).matchAll(/<option value="(\w*)"/g)].map(match => match[1]);
    deepEqual(levels, ["", "high", "moderate", "low"]);
    assert.ok(html.includes("High: two independent contemporary sources (add the second). Moderate: one contemporary source, or two later ones. Low: inferred from architecture, from tradition, or from an OpenStreetMap volunteer's tagging."));
    assert.ok(html.includes("Second independent source (needed for High)"));
    assert.ok(html.includes("An OpenStreetMap record") && html.includes("Street-level imagery"));
    assert.match(app.occupancyAssessmentHtml({ confidence: "uncertain" }, {}), /<option value="uncertain" selected>Uncertain \(no longer offered\)<\/option>/);
    assert.equal(fn("HISTORICAL_SOURCE_BASIS_LABELS").community_own_account, "The community's own account");
    assert.ok(app.occupancyProvenanceHtml({}, {}).includes('value="community_own_account"'));
    deepEqual(fn("CHANGE_CLASS_OPTIONS").map(([value]) => value), ["genuine_change", "map_correction", "uncertain"]);
    assert.equal(fn("CHANGE_CLASS_OPTIONS")[0][1], "A change in the world: worship began, worship stopped, or another use began");
    assert.doesNotMatch(app.occupancyProvenanceHtml({}, {}, { assessment: false }), /id="occConfidence"/, "the guided form shows the assessment apart");
}

// 8. the one-body gate: yes adds a link organised by one body,
//    not sure adds a link flagged for review, no adds nothing and refers
//    the contributor to a new place sharing the precinct
{
    const gateHtml = app.communityGateHtml("guided", "nz-task-1");
    assert.ok(gateHtml.includes("Does one body schedule the worship and appoint or authorise the leaders for this community and those already here, in the same precinct?"));
    assert.ok(gateHtml.includes("Add a new place here instead"));
    assert.ok(!app.communityGateHtml("guided", "rapid-pin-periods").includes("data-community-referral"), "a new entry has no record to refer from yet");

    const referral = { hidden: true, focus() {} };
    element("guidedCommunityGate", { querySelector: (selector) => (selector === '[data-role="referral"]' ? referral : null), hidden: true });
    const state = { segments: [{ linkId: "link:aaaaaaaaaaaaaaaa", organisingBodyLabel: "Parish of St John" }] };
    let rendered = null;
    const options = {
        taskId: "nz-task-1",
        append: (overrides) => state.segments.push({ linkId: "", ...overrides }),
        rerender: (focusIndex) => { rendered = focusIndex; },
    };
    const click = (attrs) => ({ target: { closest: (selector) => {
        if (selector.startsWith("#")) return attrs.toggle && selector === "#guidedAddCommunityButton" ? { setAttribute() {} } : null;
        if (selector === "[data-community-gate]") return attrs.answer ? { dataset: { communityGate: attrs.answer } } : null;
        if (selector === "[data-community-referral]") return attrs.referral ? {} : null;
        return null;
    } } });

    assert.equal(app.handleCommunityGateClick(click({ answer: "no" }), "guided", state, options), true);
    assert.equal(state.segments.length, 1, "No adds no community to this place");
    assert.equal(referral.hidden, false, "No shows the referral");

    assert.equal(app.handleCommunityGateClick(click({ answer: "yes" }), "guided", state, options), true);
    assert.equal(state.segments.length, 2);
    assert.equal(state.segments[1].groupingBasis, "same_body");
    assert.equal(state.segments[1].organisingBodyLabel, "Parish of St John", "the body carries over to the new link");
    assert.equal(state.segments[0].groupingBasis, "same_body", "the first link says why the two are one place");
    assert.match(state.segments[1].linkId, /^link:[a-z2-7]{16}$/);
    assert.notEqual(state.segments[1].linkId, state.segments[0].linkId);
    assert.equal(rendered, 1);

    assert.equal(app.handleCommunityGateClick(click({ answer: "unsure" }), "guided", state, options), true);
    assert.equal(state.segments[2].groupingBasis, "uncertain");
    assert.match(app.occupancyCardHtml(state.segments[2], 2, 3, state.segments), /Flagged for review/);
    assert.equal(app.handleCommunityGateClick(click({}), "guided", state, options), false, "other clicks pass through");

    // the referral: the note the new place carries to its reviewer
    app.pinSharedPrecinctRef = { task_id: "nz-task-1", name: "St John's" };
    assert.equal(app.sharedPrecinctNote(), 'Entered as its own place: a different body organises its worship than at "St John\'s" (task nz-task-1), at the same point. The reviewer can link the two places as sharing a precinct.');
    assert.equal(app.withSharedPrecinctObservation({ uncertainty_note: "seen from the road" }, true).uncertainty_note, `${app.sharedPrecinctNote()}\nseen from the road`);
    deepEqual(app.withSharedPrecinctObservation({ privacy_flag: "clear" }, false), { privacy_flag: "clear" }, "an observation on an existing task carries no referral");
    app.pinSharedPrecinctRef = null;
    assert.equal(app.sharedPrecinctNote(), "");
}

console.log("definition-card-dom: statuses, period cards, links, the one-body gate and the form checks hold");
