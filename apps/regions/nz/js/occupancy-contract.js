// occupancy_v1 client mirror of convex/lib/occupancies.ts (assertOccupancySegment
// and assertOccupancySet): one period of a place of worship's history at one
// location, with uncertainty at both ends. the server remains the authority;
// this mirror lets the entry pane refuse a bad card before the round trip.
// contract per docs/development/occupancy-build-brief-2026-09-02.md.
(function () {
    const CONTRACT_VERSION = "occupancy_v1";
    // definition 0.1.7: a card carrying contractVersion "occupancy_v2" sends
    // the v2 fields (community link, card kind, what the source shows,
    // coverage, source kind, second source) and follows the v2 rules
    const CONTRACT_VERSION_V2 = "occupancy_v2";
    // F1: the floor is per country (date-floor.js); 1600 when the page sets none
    function floorYear() {
        const value = Number(window.POW_DATE_FLOOR_YEAR);
        return Number.isInteger(value) && value > 0 ? value : 1600;
    }
    const MAX_TEXT = 2000;
    const MAX_SEGMENTS = 20;
    const MIN_UNCERTAINTY_NOTE = 12;
    const MIN_SOURCE_ACCOUNT = 12;

    const START_MODES = new Set(["known", "between", "by", "unknown"]);
    const END_MODES = new Set(["still_active", "known", "between", "after", "unknown"]);
    const START_BASES = new Set(["founding_stated", "reopening_stated", "organisation_founded", "building_dedication", "first_seen_only", "unknown"]);
    const END_BASES = new Set(["closure_stated", "last_seen_only", "unknown"]);
    // occupancy_v2 adds a community's arrival and departure
    const START_BASES_V2 = new Set([...START_BASES, "arrival_stated"]);
    const END_BASES_V2 = new Set([...END_BASES, "departure_stated"]);
    // definition 0.1.6: relocated is a move to a distinct property (a new place,
    // linked by the successor identifier); moved_within_site keeps the place
    const END_REASONS = new Set(["closed", "relocated", "moved_within_site", "demolished", "use_changed", "desacralised", "unknown"]);
    const MAX_SUCCESSOR_ID = 200;
    // pr-f (ruling r-f1): regular, monthly, and several times a year count
    // as in use for the census derivation; the rest derive uncertain
    const USE_FREQUENCIES = new Set(["regular", "monthly", "several_times_a_year", "annual", "occasional", "uncertain"]);
    // occupancy_v2: uncertain is no longer offered
    const USE_FREQUENCIES_V2 = new Set(["regular", "monthly", "several_times_a_year", "annual", "occasional", "on_occasion_of_need", "not_stated"]);
    const IN_USE_FREQUENCIES = new Set(["regular", "monthly", "several_times_a_year"]);
    // r-f1': annual or occasional use is present at the intermittent level;
    // only an uncertain frequency leaves the year uncertain
    const INTERMITTENT_FREQUENCIES = new Set(["annual", "occasional"]);
    function useLevelFor(frequency) {
        if (!frequency) return undefined;
        if (IN_USE_FREQUENCIES.has(frequency)) return "regular";
        if (INTERMITTENT_FREQUENCIES.has(frequency)) return "intermittent";
        return undefined;
    }
    const USE_LEVEL_WORDS = { annual: "annual use", occasional: "occasional use" };
    const CONFIDENCE = new Set(["high", "moderate", "low", "uncertain"]);
    const CONFIDENCE_V2 = new Set(["high", "moderate", "low"]);
    const SOURCE_BASES = new Set(["inscription_or_document_observed", "local_investigator_account", "named_public_source", "other", "community_own_account"]);
    const CARD_KINDS = new Set(["period", "attestation"]);
    const OCCURRENCES = new Set(["took_place", "did_not_take_place", "not_stated"]);
    const ESTABLISHED_BASES = new Set(["named_as_functioning", "officiant_named", "endowment_recorded", "repeated_worship_recorded"]);
    const COVERAGES = new Set(["throughout", "somewhere_within"]);
    const SOURCE_KINDS = new Set(["osm_record", "street_imagery", "other"]);
    // the same pattern as LINK_ID_PATTERN in convex/model.ts
    const LINK_ID_PATTERN = /^link:[a-z2-7]{16}$/;
    const MAX_LINK_LABEL = 200;
    const MIN_GROUPING_NOTE = 8;
    const GROUPING_DISTANCE_M = 50;
    const PRIVACY_FLAGS = new Set(["clear", "needs_review", "restricted"]);

    const START_BASIS_WORDS = {
        founding_stated: "founding stated",
        reopening_stated: "reopening stated",
        arrival_stated: "the community began worshipping here",
        organisation_founded: "organisation founded",
        building_dedication: "building dedicated",
        first_seen_only: "first seen only",
    };
    const END_BASIS_WORDS = {
        closure_stated: "closure stated",
        last_seen_only: "last seen only",
        departure_stated: "the community left",
    };
    const END_REASON_WORDS = {
        closed: "closed",
        relocated: "moved to a different property",
        moved_within_site: "moved within its site",
        demolished: "demolished",
        use_changed: "use changed",
        desacralised: "desacralised",
        unknown: "reason unknown",
    };
    const USE_FREQUENCY_WORDS = {
        regular: "regular use",
        monthly: "monthly use",
        several_times_a_year: "used several times a year",
        annual: "annual use",
        occasional: "occasional use",
        uncertain: "frequency uncertain",
        on_occasion_of_need: "used on occasion of need",
        not_stated: "frequency not stated",
    };

    function isValidPartialDate(value) {
        if (!value) return false;
        const floor = floorYear();
        if (/^\d{4}$/.test(value)) return Number(value) >= floor;
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return Number(value.slice(0, 4)) >= floor;
        const match = value.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
        if (!match || Number(match[1]) < floor) return false;
        const parsed = new Date(`${value}T00:00:00Z`);
        return parsed.getUTCFullYear() === Number(match[1])
            && parsed.getUTCMonth() + 1 === Number(match[2])
            && parsed.getUTCDate() === Number(match[3]);
    }

    function partialDateLower(value) {
        if (/^\d{4}$/.test(value)) return `${value}-01-01`;
        if (/^\d{4}-\d{2}$/.test(value)) return `${value}-01`;
        return value;
    }

    function partialDateUpper(value) {
        if (/^\d{4}$/.test(value)) return `${value}-12-31`;
        if (/^\d{4}-\d{2}$/.test(value)) {
            const [year, month] = value.split("-").map(Number);
            const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
            return `${value}-${String(day).padStart(2, "0")}`;
        }
        return value;
    }

    const text = value => String(value === undefined || value === null ? "" : value).trim();

    // the "around Y" affordance: a year with one year's slack either side
    function expandAround(year) {
        const y = Number(year);
        return { not_earlier_than: String(y - 1), not_later_than: String(y + 1) };
    }

    // one canonical, trimmed view of a card. "around" on a known four-digit
    // year compiles to a between with the expanded bounds; the original year
    // is kept for describeBounds only
    function normalise(values) {
        const v = values || {};
        const out = {
            segmentIndex: Number.isInteger(v.segmentIndex) ? v.segmentIndex : 0,
            startMode: text(v.startMode),
            startDate: text(v.startDate),
            startNotEarlierThan: text(v.startNotEarlierThan),
            startNotLaterThan: text(v.startNotLaterThan),
            startBasis: text(v.startBasis),
            startAroundYear: "",
            endMode: text(v.endMode),
            endDate: text(v.endDate),
            endNotEarlierThan: text(v.endNotEarlierThan),
            endNotLaterThan: text(v.endNotLaterThan),
            endBasis: text(v.endBasis),
            endReason: text(v.endReason),
            endAroundYear: "",
            stillActiveAsof: text(v.stillActiveAsof),
            successorSiteId: text(v.successorSiteId),
            useFrequency: text(v.useFrequency),
            sameAsPin: v.sameAsPin !== false,
            location: v.location && typeof v.location === "object" ? v.location : null,
            confidence: text(v.confidence),
            confidenceBasis: text(v.confidenceBasis),
            sourceBasis: text(v.sourceBasis),
            sourceTitle: text(v.sourceTitle),
            sourceReference: text(v.sourceReference),
            sourceAccount: text(v.sourceAccount),
            uncertaintyNote: text(v.uncertaintyNote),
            privacyFlag: text(v.privacyFlag),
            // occupancy_v2 fields; blank on a v1 card
            contractVersion: v.contractVersion === CONTRACT_VERSION_V2 ? CONTRACT_VERSION_V2 : CONTRACT_VERSION,
            linkId: text(v.linkId),
            cardKind: text(v.cardKind),
            occurrence: text(v.occurrence),
            establishedBasis: Array.isArray(v.establishedBasis) ? v.establishedBasis.map(text).filter(Boolean) : [],
            coverage: text(v.coverage),
            sourceKind: text(v.sourceKind),
            secondSourceReference: text(v.secondSourceReference),
        };
        if (out.startMode === "known" && v.startAround === true && /^\d{4}$/.test(out.startDate)) {
            const bounds = expandAround(out.startDate);
            out.startAroundYear = out.startDate;
            out.startMode = "between";
            out.startDate = "";
            out.startNotEarlierThan = bounds.not_earlier_than;
            out.startNotLaterThan = bounds.not_later_than;
        }
        if (out.endMode === "known" && v.endAround === true && /^\d{4}$/.test(out.endDate)) {
            const bounds = expandAround(out.endDate);
            out.endAroundYear = out.endDate;
            out.endMode = "between";
            out.endDate = "";
            out.endNotEarlierThan = bounds.not_earlier_than;
            out.endNotLaterThan = bounds.not_later_than;
        }
        // one dated record (occupancy_v2): its single date is both start and
        // end, ended as last seen unless the card says otherwise, with no
        // coverage
        if (out.contractVersion === CONTRACT_VERSION_V2 && out.cardKind === "attestation" && out.startMode === "known" && out.startDate) {
            out.endMode = "known";
            out.endDate = out.startDate;
            out.endAroundYear = "";
            if (!out.endBasis || out.endBasis === "unknown") out.endBasis = "last_seen_only";
            if (!out.endReason) out.endReason = "unknown";
            out.coverage = "";
        }
        if (out.occurrence !== "took_place") out.establishedBasis = [];
        // the start's date fields that the mode does not use are dropped, so
        // a stale value from an earlier mode never reaches the server
        if (out.startMode !== "known") out.startDate = "";
        if (out.startMode !== "between") out.startNotEarlierThan = "";
        if (out.startMode !== "between" && out.startMode !== "by") out.startNotLaterThan = "";
        if (out.startMode === "unknown") out.startBasis = "unknown";
        if (out.endMode !== "known") out.endDate = "";
        if (out.endMode !== "between" && out.endMode !== "after") out.endNotEarlierThan = "";
        if (out.endMode !== "between") out.endNotLaterThan = "";
        if (out.endMode !== "still_active") out.stillActiveAsof = "";
        if (out.endMode === "still_active" || out.endMode === "unknown") {
            out.endBasis = "unknown";
        }
        if (out.endMode === "still_active") out.endReason = "";
        // the card shows the reason only for a dated end. a hidden move reason
        // would impose set rules the contributor cannot see, and the successor
        // field shows only for a dated move to a different property, so a value
        // left behind under another mode or reason is dropped
        const endDated = out.endMode === "known" || out.endMode === "between" || out.endMode === "after";
        if (!endDated && (out.endReason === "relocated" || out.endReason === "moved_within_site")) out.endReason = "";
        if (!endDated || out.endReason !== "relocated") out.successorSiteId = "";
        return out;
    }

    // iso day bounds exactly as the server's segmentBounds
    function segmentBounds(values) {
        const s = normalise(values);
        const bounds = { open: false };
        if (s.startMode === "known" && s.startDate) {
            bounds.startLower = partialDateLower(s.startDate);
            bounds.startUpper = partialDateUpper(s.startDate);
        } else if (s.startMode === "between") {
            if (s.startNotEarlierThan) bounds.startLower = partialDateLower(s.startNotEarlierThan);
            if (s.startNotLaterThan) bounds.startUpper = partialDateUpper(s.startNotLaterThan);
        } else if (s.startMode === "by" && s.startNotLaterThan) {
            bounds.startUpper = partialDateUpper(s.startNotLaterThan);
        }
        if (s.endMode === "still_active" && s.stillActiveAsof) {
            bounds.open = true;
            bounds.asof = partialDateUpper(s.stillActiveAsof);
            bounds.endLower = bounds.asof;
        } else if (s.endMode === "known" && s.endDate) {
            bounds.endLower = partialDateLower(s.endDate);
            bounds.endUpper = partialDateUpper(s.endDate);
        } else if (s.endMode === "between") {
            if (s.endNotEarlierThan) bounds.endLower = partialDateLower(s.endNotEarlierThan);
            if (s.endNotLaterThan) bounds.endUpper = partialDateUpper(s.endNotLaterThan);
        } else if (s.endMode === "after" && s.endNotEarlierThan) {
            bounds.endLower = partialDateLower(s.endNotEarlierThan);
        }
        return bounds;
    }

    function dateError(label, value, referenceDate) {
        if (!isValidPartialDate(value)) {
            return `${label}: use YYYY, YYYY-MM, or YYYY-MM-DD from ${floorYear()} onward.`;
        }
        if (referenceDate && partialDateLower(value) > partialDateUpper(referenceDate)) {
            return `${label} cannot be later than ${referenceDate}.`;
        }
        return "";
    }

    function validateSegment(values, referenceDate) {
        const s = normalise(values);
        const v2 = s.contractVersion === CONTRACT_VERSION_V2;
        const startBases = v2 ? START_BASES_V2 : START_BASES;
        const endBases = v2 ? END_BASES_V2 : END_BASES;
        const reference = text(referenceDate);
        let error = "";
        // start
        if (!START_MODES.has(s.startMode)) return "Choose how the start is known.";
        if (s.startMode === "known") {
            error = dateError("The start date", s.startDate, reference);
            if (error) return error;
        } else if (s.startMode === "between") {
            error = dateError("The earliest possible start", s.startNotEarlierThan, reference)
                || dateError("The latest possible start", s.startNotLaterThan, reference);
            if (error) return error;
            if (partialDateLower(s.startNotEarlierThan) > partialDateUpper(s.startNotLaterThan)) {
                return "The earliest possible start must not be after the latest possible start.";
            }
        } else if (s.startMode === "by") {
            error = dateError("The latest possible start", s.startNotLaterThan, reference);
            if (error) return error;
        }
        if (s.startMode !== "unknown" && (!startBases.has(s.startBasis) || s.startBasis === "unknown")) {
            return v2
                ? "Say how the start is known: founding stated, reopening stated, the community began worshipping here, organisation founded, building dedicated, or first seen only."
                : "Say how the start is known: founding stated, reopening stated, organisation founded, building dedicated, or first seen only.";
        }
        // end
        if (!END_MODES.has(s.endMode)) return "Choose how the end is known.";
        if (s.endMode === "still_active") {
            error = dateError("The still-in-use date", s.stillActiveAsof, reference);
            if (error) return error;
        } else if (s.endMode === "known") {
            error = dateError("The end date", s.endDate, reference);
            if (error) return error;
        } else if (s.endMode === "between") {
            error = dateError("The earliest possible end", s.endNotEarlierThan, reference)
                || dateError("The latest possible end", s.endNotLaterThan, reference);
            if (error) return error;
            if (partialDateLower(s.endNotEarlierThan) > partialDateUpper(s.endNotLaterThan)) {
                return "The earliest possible end must not be after the latest possible end.";
            }
        } else if (s.endMode === "after") {
            error = dateError("The earliest possible end", s.endNotEarlierThan, reference);
            if (error) return error;
        }
        const endDated = s.endMode === "known" || s.endMode === "between" || s.endMode === "after";
        if (endDated && (!endBases.has(s.endBasis) || s.endBasis === "unknown")) {
            return v2
                ? "Say how the end is known: closure stated, the community left, or last seen only."
                : "Say how the end is known: closure stated or last seen only.";
        }
        if (endDated && !END_REASONS.has(s.endReason)) {
            return "Say why the period ended: closed, moved to a different property, moved within its site, demolished, use changed, desacralised, or unknown.";
        }
        if (s.useFrequency && !(v2 ? USE_FREQUENCIES_V2 : USE_FREQUENCIES).has(s.useFrequency)) {
            return v2
                ? "Choose how often the place was used: weekly or more often, monthly, several times a year, annual, occasional, on occasion of need, or not stated."
                : "Choose how often the place was used: regular, monthly, several times a year, annual, occasional, or uncertain.";
        }
        if (s.endMode === "unknown" && s.endReason && !END_REASONS.has(s.endReason)) {
            return "Choose a listed end reason.";
        }
        if (s.successorSiteId.length > MAX_SUCCESSOR_ID) {
            return `The successor identifier must be ${MAX_SUCCESSOR_ID} characters or fewer.`;
        }
        if (s.successorSiteId && s.endReason === "moved_within_site") {
            return "A building moved within its site stays the same place of worship; a successor identifier is only for a move to a different property.";
        }
        // ordering within the period
        const b = segmentBounds(s);
        if (b.startLower !== undefined && b.endUpper !== undefined && b.startLower > b.endUpper) {
            return "The period cannot end before it begins.";
        }
        if (b.startUpper !== undefined && b.endLower !== undefined && b.startUpper > b.endLower && s.endMode !== "still_active"
            && b.startLower !== undefined && b.startLower > b.endLower) {
            return "The period cannot end before it begins.";
        }
        if (s.startMode === "unknown" && s.endMode === "unknown" && s.uncertaintyNote.length < MIN_UNCERTAINTY_NOTE) {
            return `A period with no dated start or end needs an uncertainty note of at least ${MIN_UNCERTAINTY_NOTE} characters.`;
        }
        // location
        if (!s.sameAsPin) {
            if (!s.location || !Number.isFinite(Number(s.location.latitude)) || !Number.isFinite(Number(s.location.longitude))) {
                return "Place this period on the map.";
            }
        }
        // provenance
        if (!(v2 ? CONFIDENCE_V2 : CONFIDENCE).has(s.confidence)) return v2 ? "Choose high, moderate or low confidence." : "Choose a confidence.";
        if (!s.confidenceBasis) return "Say what the confidence rests on.";
        if (!SOURCE_BASES.has(s.sourceBasis)) return "Choose the source basis.";
        if (!s.sourceTitle) return "Name the source.";
        if (s.sourceBasis === "named_public_source" && !s.sourceReference) {
            return "Add the public source URL, archive reference, or agreed file reference.";
        }
        if (s.sourceAccount.length < MIN_SOURCE_ACCOUNT) {
            return `Record what the source says about this period (at least ${MIN_SOURCE_ACCOUNT} characters).`;
        }
        if (!PRIVACY_FLAGS.has(s.privacyFlag)) return "Choose the sensitivity and privacy setting.";
        const longField = [
            ["source title", s.sourceTitle],
            ["source reference", s.sourceReference],
            ["source account", s.sourceAccount],
            ["confidence basis", s.confidenceBasis],
            ["uncertainty note", s.uncertaintyNote],
            ["second source reference", s.secondSourceReference],
        ].find(([, value]) => value.length > MAX_TEXT);
        if (longField) return `The ${longField[0]} must be ${MAX_TEXT} characters or fewer.`;
        return v2 ? validateV2Fields(s) : "";
    }

    // whether a period's bounds can span more than one calendar year, as
    // the server's spansMultipleYears
    function spansMultipleYears(values) {
        const b = segmentBounds(values);
        const lower = b.startLower !== undefined ? b.startLower : b.startUpper;
        const upper = b.endUpper !== undefined ? b.endUpper : b.endLower;
        if (lower === undefined || upper === undefined) return true;
        return lower.slice(0, 4) !== upper.slice(0, 4);
    }

    // the occupancy_v2 fields of one card, as the server's assertV2Fields;
    // decisionDefaults reads the street-imagery rule
    function decisionDefaults() {
        return (window.PowDefinitionRules && window.PowDefinitionRules.DECISION_DEFAULTS) || { street_imagery_only: "advisory", unbounded_years_status: "uncertain", boundary_year_attested_in_use: true };
    }

    function validateV2Fields(s) {
        if (!LINK_ID_PATTERN.test(s.linkId)) return "Each period needs the id of its community link (link: and 16 letters or digits).";
        if (!CARD_KINDS.has(s.cardKind)) return "Say what the card is: a period of worship or one dated record.";
        if (!OCCURRENCES.has(s.occurrence)) return "Say what the source shows: worship took place, the site was used only for other purposes, or the source says nothing either way.";
        if (s.establishedBasis.some(b => !ESTABLISHED_BASES.has(b))) return "Choose what the source shows from the list.";
        if (new Set(s.establishedBasis).size !== s.establishedBasis.length) return "List each sign of established worship once.";
        if (s.coverage && !COVERAGES.has(s.coverage)) return "Say whether the source shows worship across all these years or at some time within them.";
        if (s.sourceKind && !SOURCE_KINDS.has(s.sourceKind)) return "Choose the kind of source from the list.";
        if (s.cardKind === "attestation") {
            if (s.startMode !== "known" || s.endMode !== "known" || s.startDate !== s.endDate) {
                return "One dated record has a single known date: give it as both the start and the end.";
            }
            if (s.coverage) return "One dated record covers its date only; it has no coverage.";
        } else if (s.occurrence === "took_place" && !s.coverage && spansMultipleYears(s)) {
            return "Say whether the source shows worship across all these years or at some time within them.";
        }
        // a named public source gives its reference, and a second source is a
        // different record from the first (the server refuses both alike)
        if (s.sourceBasis === "named_public_source" && !s.sourceReference) {
            return "Add the public source URL, archive reference, or agreed file reference.";
        }
        if (s.secondSourceReference && normalisedReference(s.secondSourceReference) === normalisedReference(s.sourceReference)) {
            return "The second source repeats the first: give the reference of a different, independent record.";
        }
        if (s.confidence === "high" && !s.secondSourceReference) return "High confidence needs a second, independent source; add its reference.";
        const capped = s.sourceKind === "osm_record" || (s.sourceKind === "street_imagery" && decisionDefaults().street_imagery_only === "cap_low");
        if (capped && !s.secondSourceReference && s.confidence !== "low") {
            return s.sourceKind === "osm_record"
                ? "An OpenStreetMap record alone supports low confidence only. Add another source or choose low."
                : "Street imagery alone supports low confidence only. Add another source or choose low.";
        }
        return "";
    }

    // advisories a set raises without being refused, as occupancyAdvisories
    function advisories(segments) {
        const out = [];
        const cards = (segments || []).map(normalise);
        if (decisionDefaults().street_imagery_only === "advisory"
            && cards.some(s => s.contractVersion === CONTRACT_VERSION_V2 && s.sourceKind === "street_imagery" && !s.secondSourceReference)) {
            out.push("Imagery shows the building, not worship.");
        }
        return out;
    }

    // the point a card resolves to; null when it sits on a task point the
    // client does not know, in which case the server settles the comparison
    function resolvePoint(values, taskPoint) {
        const s = normalise(values);
        if (!s.sameAsPin && s.location) {
            return { latitude: Number(s.location.latitude), longitude: Number(s.location.longitude) };
        }
        if (taskPoint && Number.isFinite(Number(taskPoint.latitude)) && Number.isFinite(Number(taskPoint.longitude))) {
            return { latitude: Number(taskPoint.latitude), longitude: Number(taskPoint.longitude) };
        }
        return null;
    }

    function samePoint(a, b) {
        if (a === null && b === null) return true;
        if (a === null || b === null) return false;
        return Math.abs(a.latitude - b.latitude) < 1e-7 && Math.abs(a.longitude - b.longitude) < 1e-7;
    }

    // the one-place-at-a-time and move rules over consecutive cards; on v2
    // they run per community-use link. numbers are card positions
    function consecutiveProblem(ordered, taskPoint, perLink) {
        for (let i = 0; i < ordered.length - 1; i += 1) {
            const here = segmentBounds(ordered[i]);
            const next = segmentBounds(ordered[i + 1]);
            const a = ordered[i].segmentIndex + 1;
            const b = ordered[i + 1].segmentIndex + 1;
            if (ordered[i].endMode === "still_active") {
                return perLink
                    ? `Period ${a}: a still-active period must be the last period for its community.`
                    : `Period ${a}: a still-in-use period must be the last period.`;
            }
            if (here.endLower !== undefined && next.startUpper !== undefined && here.endLower > next.startUpper) {
                return perLink
                    ? `Periods ${a} and ${b}: two periods for the same community overlap.`
                    : `Periods ${a} and ${b} overlap: a place of worship occupies one place at a time.`;
            }
            const moved = !samePoint(resolvePoint(ordered[i], taskPoint), resolvePoint(ordered[i + 1], taskPoint));
            if (ordered[i].endReason === "moved_within_site" && !moved) {
                return `Period ${b}: a building moved within its site must be followed by a period at its new position.`;
            }
            // the place at the new property is its own place of worship
            if (ordered[i].endReason === "relocated" && moved) {
                return `Period ${b}: a move to a different property ends this period: the identifier stays with this site, and a later period in this record stays at this site. Record worship at the destination on that place's own record. The destination may already be a place of worship; name it as the linked place on period ${a} if so. Choose "Building moved within its site" for a move inside the area the place used before.`;
            }
        }
        const last = ordered[ordered.length - 1];
        if (last.endReason === "moved_within_site") {
            return `Period ${last.segmentIndex + 1}: a building moved within its site needs the following period at its new position.`;
        }
        return "";
    }

    // metres between two points, as the server's distanceMetres
    function distanceMetres(a, b) {
        const rad = Math.PI / 180;
        const dLat = (b.latitude - a.latitude) * rad;
        const dLon = (b.longitude - a.longitude) * rad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
        return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    // two periods certainly share time, as the server's periodsOverlap
    function periodsOverlap(a, b) {
        return a.endLower !== undefined && b.startUpper !== undefined && a.endLower > b.startUpper
            && b.endLower !== undefined && a.startUpper !== undefined && b.endLower > a.startUpper;
    }

    // a community-use link in one canonical shape; accepts the payload's
    // snake_case or the form's camelCase
    function normaliseLink(values) {
        const v = values || {};
        const pick = (snake, camel) => text(v[snake] !== undefined ? v[snake] : v[camel]);
        return {
            link_id: pick("link_id", "linkId"),
            community_label: pick("community_label", "communityLabel"),
            community_role: pick("community_role", "communityRole"),
            participation_mode: pick("participation_mode", "participationMode"),
            async_basis: pick("async_basis", "asyncBasis"),
            space_label: pick("space_label", "spaceLabel"),
            organising_body_label: pick("organising_body_label", "organisingBodyLabel"),
            worship_form_label: pick("worship_form_label", "worshipFormLabel"),
            tradition_label: pick("tradition_label", "traditionLabel"),
            grouping_basis: pick("grouping_basis", "groupingBasis"),
            grouping_note: pick("grouping_note", "groupingNote"),
        };
    }

    // exactly one occupancyLinkInput; blanks omitted
    function linkPayload(values) {
        const l = normaliseLink(values);
        const out = {};
        for (const [key, value] of Object.entries(l)) if (value) out[key] = value;
        return out;
    }

    // a new link id: "link:" and 16 base32 characters from the crypto source
    function mintLinkId() {
        const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
        const bytes = new Uint8Array(16);
        (window.crypto || globalThis.crypto).getRandomValues(bytes);
        return "link:" + Array.from(bytes, byte => alphabet[byte & 31]).join("");
    }

    const LINK_LABEL_FIELDS = ["community_label", "space_label", "organising_body_label", "worship_form_label", "tradition_label"];

    // the attributes of each link of a v2 set, as assertOccupancyLinks
    function linksProblem(links, ordered) {
        const used = new Map();
        for (const s of ordered) used.set(s.linkId, Math.min(used.has(s.linkId) ? used.get(s.linkId) : Infinity, s.segmentIndex));
        const seen = new Set();
        const list = (links || []).map(normaliseLink);
        for (const link of list) {
            if (!LINK_ID_PATTERN.test(link.link_id)) return "Each community link needs its id (link: and 16 letters or digits).";
            if (seen.has(link.link_id)) return "Each community link appears once.";
            seen.add(link.link_id);
            if (!used.has(link.link_id)) return "A community link must belong to at least one period.";
            for (const field of LINK_LABEL_FIELDS) {
                if (link[field].length > MAX_LINK_LABEL) return `The ${field.replaceAll("_", " ")} must be ${MAX_LINK_LABEL} characters or fewer.`;
            }
            if (link.grouping_note.length > MAX_TEXT) return `The grouping note must be ${MAX_TEXT} characters or fewer.`;
            if (link.participation_mode === "separately" && !link.async_basis) {
                return "When people came separately, say why it still counts: a consecrated place, a staffed place, a custodian or religious body, or a named shrine or pilgrimage.";
            }
            if (link.async_basis && link.participation_mode !== "separately" && link.participation_mode !== "both") {
                return "Give why it counts only when people came separately.";
            }
            if (link.grouping_basis === "same_body" && !link.organising_body_label) {
                return "Name the body that schedules the worship and appoints the leaders for both communities.";
            }
        }
        if (used.size >= 2) {
            const first = [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
            const byId = new Map(list.map(l => [l.link_id, l]));
            for (const id of used.keys()) {
                if (id === first) continue;
                if (!byId.has(id) || !byId.get(id).grouping_basis) {
                    return "Say why each further community belongs to this place: one body organises the worship, they share one room, or not sure.";
                }
            }
        }
        return "";
    }

    // whole-submission rules: contiguous indices in card order, still active
    // only last, one place at a time, and the two kinds of move under
    // definition 0.1.6. on occupancy_v2 (definition 0.1.7) the one-place
    // rules run per community-use link, overlap across links far apart needs
    // a grouping note, and a stated closure cannot stand while another
    // community's period continues. links: the set's community-use links
    function validateSet(segments, referenceDate, taskPoint, links) {
        if (!Array.isArray(segments) || segments.length === 0) return "Record at least one period.";
        if (segments.length > MAX_SEGMENTS) return `A submission carries at most ${MAX_SEGMENTS} periods.`;
        const ordered = segments.map((values, index) => ({ ...normalise(values), segmentIndex: index }));
        for (let i = 0; i < ordered.length; i += 1) {
            const error = validateSegment(ordered[i], referenceDate);
            if (error) return `Period ${i + 1}: ${error}`;
        }
        if (new Set(ordered.map(s => s.contractVersion)).size > 1) return "All periods in one submission use the same contract version.";
        if (ordered[0].contractVersion !== CONTRACT_VERSION_V2) {
            if (Array.isArray(links) && links.length > 0) return "Community links need occupancy_v2 periods.";
            return consecutiveProblem(ordered, taskPoint, false);
        }
        const byLink = new Map();
        for (const s of ordered) {
            if (!byLink.has(s.linkId)) byLink.set(s.linkId, []);
            byLink.get(s.linkId).push(s);
        }
        for (const list of byLink.values()) {
            const problem = consecutiveProblem(list, taskPoint, true);
            if (problem) return problem;
        }
        const linkProblem = linksProblem(links, ordered);
        if (linkProblem) return linkProblem;
        const linkOf = new Map((links || []).map(normaliseLink).map(l => [l.link_id, l]));
        const firstIndex = new Map([...byLink].map(([id, list]) => [id, list[0].segmentIndex]));
        for (let i = 0; i < ordered.length; i += 1) {
            for (let j = i + 1; j < ordered.length; j += 1) {
                const a = ordered[i];
                const b = ordered[j];
                if (a.linkId === b.linkId) continue;
                if (!periodsOverlap(segmentBounds(a), segmentBounds(b))) continue;
                const pa = resolvePoint(a, taskPoint);
                const pb = resolvePoint(b, taskPoint);
                // a point the client cannot resolve is settled by the server
                if (pa === null || pb === null) continue;
                const radius = (s) => (!s.sameAsPin && s.location && Number.isFinite(Number(s.location.uncertainty_radius_m)) ? Number(s.location.uncertainty_radius_m) : 0);
                const limit = Math.max(radius(a), radius(b), GROUPING_DISTANCE_M);
                if (distanceMetres(pa, pb) <= limit) continue;
                const laterLink = firstIndex.get(a.linkId) > firstIndex.get(b.linkId) ? a.linkId : b.linkId;
                const note = linkOf.has(laterLink) ? linkOf.get(laterLink).grouping_note : "";
                if (note.length < MIN_GROUPING_NOTE) return "Two communities' periods overlap at points over 50 m apart. Say why they belong to one place.";
            }
        }
        for (const closed of ordered) {
            if (closed.endBasis !== "closure_stated") continue;
            const end = segmentBounds(closed).endUpper;
            if (end === undefined) continue;
            for (const other of ordered) {
                if (other.linkId === closed.linkId || other.occurrence !== "took_place") continue;
                const b = segmentBounds(other);
                const starts = b.startLower !== undefined ? b.startLower : b.startUpper;
                const continues = b.endLower;
                if ((starts === undefined || starts <= end) && continues !== undefined && continues > end) {
                    return "The source says worship here stopped, but another community's period continues. Use 'The community left' for this one.";
                }
            }
        }
        return "";
    }

    // exactly one occupancySegmentInput; blanks omitted, text trimmed
    function payload(values) {
        const s = normalise(values);
        const endDated = s.endMode === "known" || s.endMode === "between" || s.endMode === "after";
        const out = {
            contract_version: CONTRACT_VERSION,
            segment_index: s.segmentIndex,
            start_mode: s.startMode,
            ...(s.startDate ? { start_date: s.startDate } : {}),
            ...(s.startNotEarlierThan ? { start_not_earlier_than: s.startNotEarlierThan } : {}),
            ...(s.startNotLaterThan ? { start_not_later_than: s.startNotLaterThan } : {}),
            start_basis: s.startMode === "unknown" ? "unknown" : s.startBasis,
            end_mode: s.endMode,
            ...(s.endDate ? { end_date: s.endDate } : {}),
            ...(s.endNotEarlierThan ? { end_not_earlier_than: s.endNotEarlierThan } : {}),
            ...(s.endNotLaterThan ? { end_not_later_than: s.endNotLaterThan } : {}),
            end_basis: endDated ? s.endBasis : "unknown",
            ...(s.endMode !== "still_active" && s.endReason ? { end_reason: s.endReason } : {}),
            ...(s.endMode === "still_active" && s.stillActiveAsof ? { still_active_asof: s.stillActiveAsof } : {}),
            ...(s.successorSiteId ? { successor_site_id: s.successorSiteId } : {}),
            ...(s.useFrequency ? { use_frequency: s.useFrequency } : {}),
            location_relation: s.sameAsPin ? "same_as_task_point" : "distinct",
            ...(!s.sameAsPin && s.location ? { location: s.location } : {}),
            confidence: s.confidence,
            confidence_basis: s.confidenceBasis,
            source_basis: s.sourceBasis,
            source_title: s.sourceTitle,
            ...(s.sourceReference ? { source_reference: s.sourceReference } : {}),
            source_account: s.sourceAccount,
            ...(s.uncertaintyNote ? { uncertainty_note: s.uncertaintyNote } : {}),
            privacy_flag: s.privacyFlag,
        };
        if (s.contractVersion === CONTRACT_VERSION_V2) {
            out.contract_version = CONTRACT_VERSION_V2;
            if (s.linkId) out.link_id = s.linkId;
            if (s.cardKind) out.card_kind = s.cardKind;
            if (s.occurrence) out.occurrence = s.occurrence;
            if (s.occurrence === "took_place") out.established_basis = [...s.establishedBasis];
            // coverage describes worship that took place; the server refuses
            // it on any other card
            if (s.coverage && s.cardKind !== "attestation" && s.occurrence === "took_place") out.coverage = s.coverage;
            if (s.sourceKind) out.source_kind = s.sourceKind;
            if (s.secondSourceReference) out.second_source_reference = s.secondSourceReference;
        }
        return out;
    }

    // a short sentence of what the card will record, e.g. "Began 1953–1955
    // (around 1954, founding stated); still in use as of 2010-06-01."
    function describeBounds(values) {
        const s = normalise(values);
        const startWords = START_BASIS_WORDS[s.startBasis];
        let start;
        if (s.startMode === "known" && s.startDate) {
            start = `Began ${s.startDate}`;
        } else if (s.startMode === "between" && (s.startNotEarlierThan || s.startNotLaterThan)) {
            start = `Began ${s.startNotEarlierThan || "?"}–${s.startNotLaterThan || "?"}`;
        } else if (s.startMode === "by" && s.startNotLaterThan) {
            start = `Began by ${s.startNotLaterThan}`;
        } else if (s.startMode === "unknown") {
            start = "Start unknown";
        } else {
            start = "Start not yet entered";
        }
        const startNotes = [];
        if (s.startAroundYear) startNotes.push(`around ${s.startAroundYear}`);
        if (s.startMode !== "unknown" && startWords) startNotes.push(startWords);
        if (startNotes.length) start += ` (${startNotes.join(", ")})`;

        const endWords = END_BASIS_WORDS[s.endBasis];
        let end;
        if (s.endMode === "still_active") {
            end = s.stillActiveAsof ? `still in use as of ${s.stillActiveAsof}` : "still in use (date not yet entered)";
        } else if (s.endMode === "known" && s.endDate) {
            end = `ended ${s.endDate}`;
        } else if (s.endMode === "between" && (s.endNotEarlierThan || s.endNotLaterThan)) {
            end = `ended ${s.endNotEarlierThan || "?"}–${s.endNotLaterThan || "?"}`;
        } else if (s.endMode === "after" && s.endNotEarlierThan) {
            end = `ended after ${s.endNotEarlierThan}`;
        } else if (s.endMode === "unknown") {
            end = "end unknown";
        } else {
            end = "end not yet entered";
        }
        const endNotes = [];
        if (s.endAroundYear) endNotes.push(`around ${s.endAroundYear}`);
        if (s.endMode !== "still_active" && s.endMode !== "unknown" && endWords) endNotes.push(endWords);
        if (s.endMode !== "still_active" && END_REASON_WORDS[s.endReason]) endNotes.push(END_REASON_WORDS[s.endReason]);
        if (s.endMode !== "still_active" && s.successorSiteId) endNotes.push(`new place ${s.successorSiteId}`);
        if (endNotes.length) end += ` (${endNotes.join(", ")})`;

        const where = s.sameAsPin ? "" : "; at a different place";
        const how = s.useFrequency && s.useFrequency !== "regular" ? `; ${USE_FREQUENCY_WORDS[s.useFrequency] || s.useFrequency}` : "";
        // occupancy_v2: what the source shows
        let shows = "";
        if (s.contractVersion === CONTRACT_VERSION_V2) {
            if (s.occurrence === "did_not_take_place") shows = "; the site was used only for other purposes";
            else if (s.occurrence === "not_stated") shows = "; the source says nothing either way about worship";
            else if (s.occurrence === "took_place" && s.establishedBasis.length === 0) shows = "; worship took place, not shown established";
            else if (s.coverage === "somewhere_within") shows = "; worship at some time within these years";
        }
        return `${start}; ${end}${where}${how}${shows}.`;
    }

    // derivation v4 (definition 0.1.7), ported line for line from
    // convex/lib/occupancies.ts (segmentClass, temporalRelation,
    // inSegmentFiring, the link and nearest-evidence rules, the site
    // evidence and the roll-up) so the entry form can preview what the
    // server will propose for each census year. the server remains the
    // authority; occupancyDerivationMirror.node-test holds the two equal.
    // card values are accepted directly; firings name the card by its
    // segment_index where the server names the stored occupancy id
    const PRESENCE_RULE_WORDS = {
        inside_interval: "inside the period",
        boundary_year_attested: "in the dated start or end year of established worship",
        before_stated_founding: "before the stated founding",
        before_stated_reopening: "before the stated reopening",
        before_stated_arrival: "before this community began worshipping here",
        before_first_record: "before the first record; no source covers the year",
        after_stated_closure: "after the stated closure",
        after_stated_departure: "after this community left; no source covers other worship",
        after_last_record: "after the last record; no source covers the year",
        within_start_window: "inside the start window",
        within_end_window: "inside the end window",
        beyond_active_anchor: "after the still-in-use date",
        start_unknown: "start unknown",
        end_unknown: "end unknown",
        somewhere_within: "worship at some time within the period, not in every year",
        occurrence_without_establishment: "worship took place, not shown established",
        worship_not_stated: "the source says nothing about worship",
        legacy_uncertain_frequency: "inside a period whose frequency was recorded as uncertain",
        other_purposes_only: "the site was used only for other purposes",
        between_attestations: "between two records of the community; a reviewer may bridge it",
        bridged: "bridged by a reviewer between two records",
    };
    const LEGACY_LINK_KEY = "v1";
    // the preview's words for a status: the label table's, lower-cased in
    // running text (in use, not in use); the rule in brackets says why
    const STATUS_WORDS_FALLBACK = { present: "in use", absent: "not in use", uncertain: "uncertain", unknown: "unknown", not_assessed: "not assessed" };
    function statusWord(status) {
        const vocab = window.PowStatusVocabulary;
        const label = vocab ? vocab.label("TARGET_YEAR_STATUS", status) : STATUS_WORDS_FALLBACK[status];
        return label && label !== String(status) ? label.toLowerCase() : (STATUS_WORDS_FALLBACK[status] || String(status || ""));
    }
    const USE_LEVEL_ORDER = ["regular", "intermittent", "on_occasion_of_need", "not_stated"];
    const STATUS_RANK = { in_use: 3, uncertain: 2, not_in_use: 1, unknown: 0 };
    const NOT_IN_USE_END_BASES = new Set(["closure_stated", "departure_stated"]);
    const NOT_IN_USE_START_BASES = new Set(["founding_stated", "reopening_stated", "arrival_stated"]);
    const SITE_CLAIM_RULE = {
        other_purposes_only: "other_purposes_only",
        closed: "after_stated_closure",
        founded: "before_stated_founding",
        reopened: "before_stated_reopening",
        gap: "after_stated_closure",
    };
    const year4 = iso => Number(iso.slice(0, 4));

    function proposedRules() {
        return (window.PowDefinitionRules && window.PowDefinitionRules.PROPOSED_RULES) || { link_rollup_not_in_use_before_uncertain: false };
    }

    function linkKeyOf(s) {
        return s.contractVersion === CONTRACT_VERSION_V2 && s.linkId ? s.linkId : LEGACY_LINK_KEY;
    }

    // s: a normalised card (the export below normalises a raw one)
    function segmentClass(s) {
        if (s.contractVersion !== CONTRACT_VERSION_V2) return "EST";
        switch (s.occurrence) {
            case "took_place":
                return s.establishedBasis.length > 0 ? "EST" : "OCC";
            case "did_not_take_place":
                return "OTHER";
            default:
                return "SILENT";
        }
    }

    function isWorship(s) {
        const cls = segmentClass(s);
        return cls === "EST" || cls === "OCC";
    }

    function segmentCoverage(s) {
        if (s.contractVersion !== CONTRACT_VERSION_V2 || s.cardKind === "attestation") return "throughout";
        return s.coverage || "throughout";
    }

    // the first and last day of a year as stored dates write them, with the
    // year in four digits, so a year before 1000 compares in order as text
    function yearText(year) {
        return String(year).padStart(4, "0");
    }

    function yearSide(s, year) {
        const yStart = `${yearText(year)}-01-01`;
        const yEnd = `${yearText(year)}-12-31`;
        const b = segmentBounds(s);
        if (b.startLower !== undefined && yEnd < b.startLower) return "before";
        if (b.endUpper !== undefined && yStart > b.endUpper) return "after";
        if (b.open && b.asof !== undefined && yStart > b.asof) return "beyond_anchor";
        return null;
    }

    function temporalRelation(s, year) {
        if (yearSide(s, year) !== null) return null;
        const yStart = `${yearText(year)}-01-01`;
        const yEnd = `${yearText(year)}-12-31`;
        const b = segmentBounds(s);
        const endLower = b.open && b.asof !== undefined ? `${b.asof.slice(0, 4)}-12-31` : b.endLower;
        const y = yearText(year);
        if (s.startMode === "known" && s.startDate.slice(0, 4) === y) return "START_YEAR";
        if (s.endMode === "known" && s.endDate.slice(0, 4) === y) return "END_YEAR";
        if (b.startUpper !== undefined && yStart < b.startUpper && (b.startLower === undefined || yEnd >= b.startLower)) return "START_WINDOW";
        if (!b.open && b.endLower !== undefined && yEnd > b.endLower && (b.endUpper === undefined || yStart <= b.endUpper)) return "END_WINDOW";
        if (b.startUpper === undefined && b.startLower === undefined && (endLower === undefined || yEnd <= endLower)) return "START_UNBOUNDED";
        if (b.startUpper !== undefined && b.startUpper <= yStart && b.endLower === undefined && !b.open) return "END_UNBOUNDED";
        if (b.startUpper !== undefined && b.startUpper <= yStart && endLower !== undefined && yEnd <= endLower) return "CORE";
        return null;
    }

    function useLevelV4(frequency) {
        switch (frequency) {
            case "regular":
            case "monthly":
            case "several_times_a_year":
                return "regular";
            case "annual":
            case "occasional":
                return "intermittent";
            case "on_occasion_of_need":
                return "on_occasion_of_need";
            default:
                return "not_stated";
        }
    }
    function bestLevel(levels) {
        const present = levels.filter(l => l !== undefined);
        if (present.length === 0) return undefined;
        return USE_LEVEL_ORDER.find(level => present.includes(level));
    }
    function lowerLevel(a, b) {
        return USE_LEVEL_ORDER.indexOf(a) >= USE_LEVEL_ORDER.indexOf(b) ? a : b;
    }

    function inSegmentFiring(s, relation) {
        const cls = segmentClass(s);
        const isYear = relation === "START_YEAR" || relation === "END_YEAR";
        const isWindow = relation === "START_WINDOW" || relation === "END_WINDOW";
        const isUnbounded = relation === "START_UNBOUNDED" || relation === "END_UNBOUNDED";
        if (cls === "OTHER") {
            return isYear || relation === "CORE" ? { status: null, rule_id: "other_purposes_only", site_other: true } : null;
        }
        if (cls === "SILENT") return { status: "unknown", rule_id: "worship_not_stated" };
        if (s.useFrequency === "uncertain") return { status: "uncertain", rule_id: "legacy_uncertain_frequency" };
        const coverage = segmentCoverage(s);
        const defaults = decisionDefaults();
        if (isUnbounded) {
            const status = defaults.unbounded_years_status;
            if (cls === "OCC") return { status, rule_id: "occurrence_without_establishment" };
            if (coverage === "somewhere_within") return { status, rule_id: "somewhere_within" };
            return { status, rule_id: relation === "START_UNBOUNDED" ? "start_unknown" : "end_unknown" };
        }
        if (cls === "OCC") return { status: "uncertain", rule_id: "occurrence_without_establishment" };
        if (coverage === "somewhere_within") return { status: "uncertain", rule_id: "somewhere_within" };
        if (isYear) {
            if (defaults.boundary_year_attested_in_use) {
                return { status: "in_use", rule_id: "boundary_year_attested", use_level: useLevelV4(s.useFrequency) };
            }
            return { status: "uncertain", rule_id: relation === "START_YEAR" ? "within_start_window" : "within_end_window" };
        }
        if (isWindow) return { status: "uncertain", rule_id: relation === "START_WINDOW" ? "within_start_window" : "within_end_window" };
        return { status: "in_use", rule_id: "inside_interval", use_level: useLevelV4(s.useFrequency) };
    }

    // a source reference compared for sameness (normalisedReference in
    // convex/lib/occupancies.ts)
    function normalisedReference(reference) {
        return String(reference || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
    }

    function sourceKey(s) {
        const reference = normalisedReference(s.sourceReference);
        if (reference !== "") return `ref:${reference}`;
        return `title:${s.sourceTitle.toLowerCase()}`;
    }

    function segmentReachUpper(s) {
        const b = segmentBounds(s);
        return b.open ? b.asof : b.endUpper;
    }

    function bridgeableGapBetween(linkId, earlier, later, all) {
        if (!isWorship(earlier) || !isWorship(later)) return null;
        if (sourceKey(earlier) === sourceKey(later)) return null;
        if (NOT_IN_USE_END_BASES.has(earlier.endBasis) || NOT_IN_USE_START_BASES.has(later.startBasis)) return null;
        const endUpper = segmentBounds(earlier).endUpper;
        const startLower = segmentBounds(later).startLower;
        if (endUpper === undefined || startLower === undefined) return null;
        const from = year4(endUpper) + 1;
        const to = year4(startLower) - 1;
        if (from > to) return null;
        const gapLower = `${yearText(from)}-01-01`;
        const gapUpper = `${yearText(to)}-12-31`;
        for (const other of all) {
            if (segmentClass(other) !== "OTHER") continue;
            const lower = segmentBounds(other).startLower;
            const upper = segmentReachUpper(other);
            if ((lower === undefined || lower <= gapUpper) && (upper === undefined || upper >= gapLower)) return null;
        }
        for (let year = from; year <= to; year += 1) {
            if (siteNotInUseEvidence(all, year) !== null) return null;
        }
        return { link_id: linkId, from_year: from, to_year: to, gap_years: to - from + 1 };
    }

    function startOrderKey(s) {
        const b = segmentBounds(s);
        return `${b.startLower ?? b.startUpper ?? "0000-00-00"}|${String(s.segmentIndex).padStart(6, "0")}`;
    }

    function linkOrder(list) {
        return list.filter(s => segmentClass(s) !== "OTHER").sort((a, b) => {
            const ka = startOrderKey(a);
            const kb = startOrderKey(b);
            return ka < kb ? -1 : ka > kb ? 1 : 0;
        });
    }

    function groupByLink(cards) {
        const sorted = [...cards].sort((a, b) => a.segmentIndex - b.segmentIndex);
        const grouped = new Map();
        for (const s of sorted) {
            const key = linkKeyOf(s);
            if (!grouped.has(key)) grouped.set(key, []);
            grouped.get(key).push(s);
        }
        return new Map([...grouped].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
    }

    // the cards in one canonical shape, numbered by position as payload
    // numbers them
    function indexedCards(segments) {
        return (segments || []).map((values, index) => ({ ...normalise(values), segmentIndex: index }));
    }

    function bridgeableGaps(segments) {
        const cards = indexedCards(segments);
        const out = [];
        for (const [linkId, list] of groupByLink(cards)) {
            const ordered = linkOrder(list);
            for (let i = 0; i < ordered.length - 1; i += 1) {
                const gap = bridgeableGapBetween(linkId, ordered[i], ordered[i + 1], cards);
                if (gap !== null) out.push(gap);
            }
        }
        return out;
    }

    function linkToPresence(status) {
        if (status === "in_use") return "present";
        if (status === "not_in_use") return "absent";
        return status;
    }

    function linkYearDetail(linkId, linkCards, allCards, year, bridges) {
        const ordered = linkOrder(linkCards);
        const outcome = (link_status, rule_id, governing, extra) => {
            const more = extra || {};
            return {
                result: { link_id: linkId, link_status, rule_id, occupancy_ids: governing.map(s => s.segmentIndex), ...more },
                firings: governing.map(s => ({
                    segment_index: s.segmentIndex,
                    rule_id,
                    status: linkToPresence(link_status),
                    ...(more.use_level !== undefined ? { use_level: more.use_level } : {}),
                })),
            };
        };
        if (ordered.length === 0) return outcome("unknown", "worship_not_stated", []);
        const inside = [];
        for (const s of ordered) {
            const relation = temporalRelation(s, year);
            if (relation === null) continue;
            const firing = inSegmentFiring(s, relation);
            if (firing !== null && firing.status !== null) inside.push({ s, firing });
        }
        if (inside.length > 0) {
            const bestRank = Math.max(...inside.map(f => STATUS_RANK[f.firing.status]));
            const best = inside.filter(f => STATUS_RANK[f.firing.status] === bestRank);
            const status = best[0].firing.status;
            const level = status === "in_use" ? bestLevel(best.map(f => f.firing.use_level)) : undefined;
            return {
                result: {
                    link_id: linkId,
                    link_status: status,
                    rule_id: best[0].firing.rule_id,
                    ...(level !== undefined ? { use_level: level } : {}),
                    occupancy_ids: inside.map(f => f.s.segmentIndex),
                },
                firings: inside.map(f => ({
                    segment_index: f.s.segmentIndex,
                    rule_id: f.firing.rule_id,
                    status: linkToPresence(f.firing.status),
                    ...(f.firing.use_level !== undefined ? { use_level: f.firing.use_level } : {}),
                    ...(f.s.useFrequency ? { use_frequency: f.s.useFrequency } : {}),
                })),
            };
        }
        const sides = ordered.map(s => yearSide(s, year));
        if (sides.some(side => side === null)) return outcome("unknown", "between_attestations", []);
        const nextIndex = sides.findIndex(side => side === "before");
        if (nextIndex === 0) {
            const first = ordered[0];
            switch (first.startBasis) {
                case "founding_stated":
                    return outcome("not_in_use", "before_stated_founding", [first], { site_claim: "founded" });
                case "reopening_stated":
                    return outcome("not_in_use", "before_stated_reopening", [first], { site_claim: "reopened" });
                case "arrival_stated":
                    return outcome("not_in_use", "before_stated_arrival", [first]);
                default:
                    return outcome("unknown", "before_first_record", [first]);
            }
        }
        if (nextIndex === -1) {
            const last = ordered[ordered.length - 1];
            if (sides[sides.length - 1] === "beyond_anchor") return outcome("unknown", "beyond_active_anchor", [last]);
            switch (last.endBasis) {
                case "closure_stated":
                    return outcome("not_in_use", "after_stated_closure", [last], { site_claim: "closed" });
                case "departure_stated":
                    return outcome("not_in_use", "after_stated_departure", [last]);
                default:
                    return outcome("unknown", "after_last_record", [last]);
            }
        }
        const earlier = ordered[nextIndex - 1];
        const later = ordered[nextIndex];
        if (earlier.endBasis === "closure_stated") return outcome("not_in_use", "after_stated_closure", [earlier, later], { site_claim: "gap" });
        if (later.startBasis === "reopening_stated") return outcome("not_in_use", "before_stated_reopening", [earlier, later], { site_claim: "gap" });
        if (earlier.endBasis === "departure_stated") return outcome("not_in_use", "after_stated_departure", [earlier, later]);
        if (later.startBasis === "arrival_stated") return outcome("not_in_use", "before_stated_arrival", [earlier, later]);
        const gap = bridgeableGapBetween(linkId, earlier, later, allCards);
        if (gap !== null) {
            const bridge = (bridges || []).find(b => b.status === "active" && b.link_id === gap.link_id && b.from_year === gap.from_year && b.to_year === gap.to_year);
            if (bridge !== undefined) {
                const level = lowerLevel(useLevelV4(earlier.useFrequency), useLevelV4(later.useFrequency));
                return outcome("in_use", "bridged", [earlier, later], { use_level: level, basis: "bridged", gap_years: gap.gap_years, bridgeable: gap });
            }
            return outcome("unknown", "between_attestations", [earlier, later], { bridgeable: gap });
        }
        return outcome("unknown", "between_attestations", [earlier, later]);
    }

    function siteNotInUseEvidence(cards, year) {
        for (const s of cards) {
            if (segmentClass(s) !== "OTHER") continue;
            const relation = temporalRelation(s, year);
            if (relation === "START_YEAR" || relation === "END_YEAR" || relation === "CORE") return "other_purposes_only";
        }
        const worship = cards.filter(isWorship);
        if (worship.some(s => temporalRelation(s, year) !== null)) return null;
        const earlier = worship.filter(s => {
            const side = yearSide(s, year);
            return side === "after" || side === "beyond_anchor";
        });
        if (earlier.length > 0) {
            const latest = earlier.reduce((a, b) => {
                const ra = segmentReachUpper(a);
                const rb = segmentReachUpper(b);
                return rb > ra || (rb === ra && b.segmentIndex > a.segmentIndex) ? b : a;
            });
            if (yearSide(latest, year) === "after" && latest.endBasis === "closure_stated") return "closed";
        }
        const later = worship.filter(s => yearSide(s, year) === "before");
        if (later.length > 0) {
            const earliest = later.reduce((a, b) => {
                const sa = segmentBounds(a).startLower;
                const sb = segmentBounds(b).startLower;
                return sb < sa || (sb === sa && b.segmentIndex < a.segmentIndex) ? b : a;
            });
            if (earliest.startBasis === "founding_stated") return "founded";
            if (earliest.startBasis === "reopening_stated") return "reopened";
        }
        return null;
    }

    function rollUpPlaceYear(year, links, siteNotInUse, namedLinks, rules) {
        const inUse = links.filter(l => l.link_status === "in_use");
        const uncertain = links.filter(l => l.link_status === "uncertain");
        const communities_in_use = inUse.every(l => namedLinks.has(l.link_id)) ? inUse.length : null;
        // the gap a bridge applies to when a bridged link is in use, else the
        // first eligible gap; every eligible gap when there are several
        const gaps = links.filter(l => l.bridgeable !== undefined).map(l => l.bridgeable);
        const applied = inUse.find(l => l.basis === "bridged" && l.bridgeable !== undefined);
        const bridgeable = applied ? applied.bridgeable : gaps[0];
        const base = { target_year: year, link_statuses: [...links], communities_in_use, ...(bridgeable !== undefined ? { bridgeable } : {}), ...(gaps.length > 1 ? { bridgeable_gaps: gaps } : {}) };
        if (inUse.length > 0) {
            const use_level = bestLevel(inUse.map(l => l.use_level));
            const direct = inUse.find(l => l.basis !== "bridged");
            if (direct !== undefined) {
                return { ...base, derived_status: "present", rule_id: direct.rule_id, ...(use_level !== undefined ? { use_level } : {}) };
            }
            const bridged = inUse[0];
            return {
                ...base,
                derived_status: "present",
                rule_id: "bridged",
                ...(use_level !== undefined ? { use_level } : {}),
                basis: "bridged",
                ...(bridged.gap_years !== undefined ? { gap_years: bridged.gap_years } : {}),
            };
        }
        const absent = siteNotInUse !== null ? { ...base, derived_status: "absent", rule_id: SITE_CLAIM_RULE[siteNotInUse] } : null;
        const unsure = uncertain.length > 0 ? { ...base, derived_status: "uncertain", rule_id: uncertain[0].rule_id } : null;
        const order = (rules || proposedRules()).link_rollup_not_in_use_before_uncertain === true ? [absent, unsure] : [unsure, absent];
        for (const candidate of order) if (candidate !== null) return candidate;
        const unknownLink = links.find(l => l.link_status === "unknown") || links[0];
        return { ...base, derived_status: "unknown", rule_id: unknownLink ? unknownLink.rule_id : "worship_not_stated" };
    }

    // links with a community label or a community_id are named
    function namedLinkIds(links) {
        const field = (l, snake, camel) => text(l[snake] !== undefined ? l[snake] : l[camel]);
        return new Set((links || [])
            .filter(l => l && (field(l, "community_label", "communityLabel") || field(l, "community_id", "communityId")))
            .map(l => field(l, "link_id", "linkId")));
    }

    // derivation v4 for every target year. options: { bridges, rules, links }
    function derivePresence(segments, targetYears, options) {
        const opts = options || {};
        const out = [];
        const cards = indexedCards(segments);
        if (cards.length === 0) return out;
        const named = namedLinkIds(opts.links);
        const links = [...groupByLink(cards)].filter(([, list]) => list.some(s => segmentClass(s) !== "OTHER"));
        for (const rawYear of targetYears || []) {
            const year = Number(rawYear);
            const details = links.map(([linkId, list]) => linkYearDetail(linkId, list, cards, year, opts.bridges || []));
            const rolled = rollUpPlaceYear(year, details.map(d => d.result), siteNotInUseEvidence(cards, year), named, opts.rules);
            const firings = details.flatMap(d => d.firings);
            for (const s of cards) {
                if (segmentClass(s) !== "OTHER") continue;
                const relation = temporalRelation(s, year);
                if (relation === "START_YEAR" || relation === "END_YEAR" || relation === "CORE") {
                    firings.push({ segment_index: s.segmentIndex, rule_id: "other_purposes_only", status: "absent" });
                }
            }
            const link_statuses = rolled.link_statuses
                .filter(l => l.link_id !== LEGACY_LINK_KEY)
                .map(l => ({
                    link_id: l.link_id,
                    link_status: l.link_status,
                    ...(l.use_level !== undefined ? { use_level: l.use_level } : {}),
                    rule_id: l.rule_id,
                    ...(l.basis !== undefined ? { basis: l.basis } : {}),
                }));
            out.push({
                target_year: year,
                derived_status: rolled.derived_status,
                rule_id: rolled.rule_id,
                segment_rules: firings,
                ...(rolled.use_level !== undefined ? { use_level: rolled.use_level } : {}),
                link_statuses,
                communities_in_use: rolled.communities_in_use,
                ...(rolled.bridgeable !== undefined ? { bridgeable: rolled.bridgeable } : {}),
                ...(rolled.bridgeable_gaps !== undefined ? { bridgeable_gaps: rolled.bridgeable_gaps } : {}),
                ...(rolled.basis !== undefined ? { basis: rolled.basis } : {}),
                ...(rolled.gap_years !== undefined ? { gap_years: rolled.gap_years } : {}),
            });
        }
        return out;
    }

    // one card's firing for one year, kept for callers of the v3 api: the
    // in-period firing, or null outside the card's bounds
    function presenceForSegment(values, year) {
        const s = { ...normalise(values), segmentIndex: Number.isInteger(values && values.segmentIndex) ? values.segmentIndex : 0 };
        const relation = temporalRelation(s, Number(year));
        if (relation === null) return null;
        const firing = inSegmentFiring(s, relation);
        if (firing === null || firing.status === null) return null;
        return { segment_index: s.segmentIndex, rule_id: firing.rule_id, status: linkToPresence(firing.status), ...(firing.use_level !== undefined ? { use_level: firing.use_level } : {}) };
    }

    // statuses that differ without a conflict, as the server's presenceConflicts
    function presenceConflicts(observed, derived) {
        if (!observed || observed === "not_assessed" || observed === derived) return false;
        const soft = new Set(["uncertain", "unknown"]);
        return !(soft.has(observed) && soft.has(derived));
    }

    // the preview strip's sentence: "From your periods: 2013 in use (inside
    // the period); 2018 not in use (after the stated closure)." years no rule
    // reaches are named as not assessed; observed statuses that differ are
    // returned as conflicts so the form can show them before submission
    function describePresence(derived, targetYears, observed) {
        const byYear = new Map((derived || []).map(d => [String(d.target_year), d]));
        const parts = [];
        const conflicts = [];
        for (const year of targetYears || []) {
            const d = byYear.get(String(year));
            if (!d) {
                parts.push(`${year} not assessed`);
                continue;
            }
            // r-f1': "2018 present, intermittent (inside the period, annual use)";
            // definition 0.1.7 adds "on occasion of need"
            const intermittent = d.use_level === "intermittent"
                ? (d.segment_rules || []).find(f => f.status === "present" && f.use_level === "intermittent")
                : null;
            const level = intermittent ? ", intermittent" : d.use_level === "on_occasion_of_need" ? ", on occasion of need" : "";
            const why = intermittent && USE_LEVEL_WORDS[intermittent.use_frequency] ? `, ${USE_LEVEL_WORDS[intermittent.use_frequency]}` : "";
            const status = statusWord(d.derived_status);
            parts.push(`${year} ${status}${level} (${PRESENCE_RULE_WORDS[d.rule_id] || d.rule_id}${why})`);
            const seen = observed ? observed[String(year)] : undefined;
            if (presenceConflicts(seen, d.derived_status)) {
                conflicts.push(`${year}: your status, ${statusWord(seen)}, differs from the periods (${statusWord(d.derived_status)})`);
            }
        }
        return { sentence: parts.length ? `From your periods: ${parts.join("; ")}.` : "", conflicts };
    }

    // the gap prompt's "not sure" branch (ruling r-e4): the doubt about a
    // spell out of use goes into the bounds of the two periods, never into
    // an invented date. stop: {date} | {earliest, latest} | {} ; again:
    // {date} | {by} | {}. returns the two card patches to apply
    function gapBounds(stop, again) {
        const st = stop || {};
        const ag = again || {};
        const first = {};
        if (text(st.date)) {
            first.endMode = "known";
            first.endDate = text(st.date);
        } else if (text(st.earliest) || text(st.latest)) {
            if (text(st.earliest) && text(st.latest)) {
                first.endMode = "between";
                first.endNotEarlierThan = text(st.earliest);
                first.endNotLaterThan = text(st.latest);
            } else if (text(st.earliest)) {
                first.endMode = "after";
                first.endNotEarlierThan = text(st.earliest);
            } else {
                // a latest-only end has no supported mode (there is no "by"
                // for ends), so the prompt asks for both bounds or the date
                return { problem: "Give both the earliest and latest dates it could have stopped, or the date itself; a latest date alone cannot be recorded." };
            }
        } else {
            first.endMode = "unknown";
        }
        first.stillActiveAsof = "";
        first.endAround = false;
        if (first.endMode !== "unknown") {
            first.endBasis = "last_seen_only";
            first.endReason = "unknown";
        } else {
            first.endBasis = "";
            first.endReason = "";
        }
        const second = {};
        if (text(ag.date)) {
            second.startMode = "known";
            second.startDate = text(ag.date);
        } else if (text(ag.by)) {
            second.startMode = "by";
            second.startNotLaterThan = text(ag.by);
        } else {
            second.startMode = "unknown";
        }
        second.startAround = false;
        second.startBasis = second.startMode === "unknown" ? "" : "first_seen_only";
        return { first, second };
    }

    // the guided form's assessment confidence is numeric (0.9 / 0.7 / 0.5);
    // the occupancy vocabulary is high / moderate / low / uncertain. a blank
    // assessment cannot stand in for the periods' confidence (ruling r-e4:
    // the reviewer's confirmation is the confidence of record, but the ra
    // still states one)
    const PARENT_CONFIDENCE = { "0.9": "high", "0.7": "moderate", "0.5": "low", high: "high", medium: "moderate", moderate: "moderate", low: "low" };

    function provenanceFromParent(values, gapNote) {
        const v = values || {};
        const confidence = PARENT_CONFIDENCE[text(v.assessmentConfidence)] || "";
        if (!confidence) {
            return { provenance: null, problem: "Choose an assessment confidence for this evidence, or untick \"same source\" and give the periods their own confidence." };
        }
        const account = text(v.note);
        if (account.length < MIN_SOURCE_ACCOUNT) {
            return { provenance: null, problem: `Record what the source says about these periods (at least ${MIN_SOURCE_ACCOUNT} characters). The portal will not invent or pad a source account.` };
        }
        const uncertainty = [text(v.uncertaintyNote), text(gapNote)].filter(Boolean).join(" ");
        return {
            provenance: {
                confidence,
                confidenceBasis: "Same source and assessment as the evidence record submitted with these periods.",
                sourceBasis: text(v.sourceType) === "field_observation" ? "local_investigator_account" : "named_public_source",
                sourceTitle: text(v.sourceTitle) || text(v.sourceProvider),
                sourceReference: text(v.sourceUrl),
                sourceAccount: account,
                uncertaintyNote: uncertainty,
                privacyFlag: text(v.privacyFlag) || "clear",
            },
            problem: "",
        };
    }

    // whether a card has been touched beyond the blank the form opens with
    function cardsTouched(segments) {
        return (segments || []).some(seg => text(seg.startDate) || text(seg.startNotEarlierThan) || text(seg.startNotLaterThan) || text(seg.startBasis)
            || text(seg.endDate) || text(seg.endNotEarlierThan) || text(seg.endNotLaterThan) || text(seg.endBasis) || text(seg.endReason) || seg.location
            || seg.startMode === "unknown" || seg.endMode === "unknown" || seg.startMode === "between" || seg.startMode === "by");
    }

    function guidedPeriodsStoragePrefix(countryCode, userId) {
        const country = text(countryCode);
        const user = text(userId);
        return country && user ? `powGuidedPeriods:${country}:${user}:` : "";
    }

    // ruling r-e1: on an ordinary guided submission the periods are the
    // temporal record. a place can go without them only when the hand grid
    // carries a status with its reason, or when the record is a duplicate
    // of another place, whose history lives there
    function periodsRequirement({ action, touched, gridAssessed, reason }) {
        if (touched) return "";
        if (action === "possible_duplicate") return "";
        if (gridAssessed) {
            return text(reason) ? "" : "Give the reason the periods cannot express this case, or record at least one period.";
        }
        return "Record at least one period for this place: when it was in use for worship. If you cannot, set the census-year statuses by hand with a reason, or submit an unresolved note.";
    }

    // a still-in-use card is anchored to the evidence date, not to the day
    // the page was opened: when the source date changes, cards that still
    // carry the old anchor (or none) follow it
    function syncStillActive(segments, previousReference, nextReference) {
        const prev = text(previousReference);
        const next = text(nextReference);
        let changed = 0;
        for (const seg of segments || []) {
            if (seg.endMode !== "still_active") continue;
            const asof = text(seg.stillActiveAsof);
            if (asof === "" || asof === prev) {
                seg.stillActiveAsof = next;
                changed += 1;
            }
        }
        return changed;
    }

    // the inverse of payload for a stored row: a card the entry pane can show
    // again. a between whose bounds are Y-1 and Y+1 collapses back to
    // "around Y" (the compile is idempotent, so the round trip is exact)
    function collapseAround(lower, upper) {
        if (!/^\d{4}$/.test(lower || "") || !/^\d{4}$/.test(upper || "")) return "";
        const lo = Number(lower);
        const hi = Number(upper);
        return hi - lo === 2 ? String(lo + 1) : "";
    }

    function segmentFromRow(row) {
        const r = row || {};
        const distinct = r.location_relation === "distinct";
        const segment = {
            startMode: text(r.start_mode) || "known",
            startDate: text(r.start_date),
            startNotEarlierThan: text(r.start_not_earlier_than),
            startNotLaterThan: text(r.start_not_later_than),
            startAround: false,
            startBasis: r.start_basis === "unknown" ? "" : text(r.start_basis),
            endMode: text(r.end_mode) || "known",
            endDate: text(r.end_date),
            endNotEarlierThan: text(r.end_not_earlier_than),
            endNotLaterThan: text(r.end_not_later_than),
            endAround: false,
            endBasis: r.end_basis === "unknown" ? "" : text(r.end_basis),
            endReason: text(r.end_reason),
            stillActiveAsof: text(r.still_active_asof),
            successorSiteId: text(r.successor_site_id),
            useFrequency: text(r.use_frequency),
            sameAsPin: !distinct,
            location: distinct ? {
                contract_version: "location_assertion_v1",
                mode: text(r.location_mode) || "building_identified",
                basis: text(r.location_basis) || "map_placement",
                latitude: Number(r.latitude),
                longitude: Number(r.longitude),
                ...(r.uncertainty_radius_m !== undefined && r.uncertainty_radius_m !== null ? { uncertainty_radius_m: Number(r.uncertainty_radius_m) } : {}),
                ...(text(r.location_wording) ? { source_wording: text(r.location_wording) } : {}),
                confidence: text(r.location_confidence) || "high",
                contributor_confirmed: true,
            } : null,
            locationSummary: "",
            // occupancy_v2 fields, blank on a v1 row
            contractVersion: r.contract_version === CONTRACT_VERSION_V2 ? CONTRACT_VERSION_V2 : CONTRACT_VERSION,
            linkId: text(r.link_id),
            cardKind: text(r.card_kind),
            occurrence: text(r.occurrence),
            establishedBasis: Array.isArray(r.established_basis) ? r.established_basis.map(text) : [],
            coverage: text(r.coverage),
            sourceKind: text(r.source_kind),
            secondSourceReference: text(r.second_source_reference),
        };
        const startAround = segment.startMode === "between" ? collapseAround(segment.startNotEarlierThan, segment.startNotLaterThan) : "";
        if (startAround) {
            segment.startMode = "known";
            segment.startDate = startAround;
            segment.startAround = true;
            segment.startNotEarlierThan = "";
            segment.startNotLaterThan = "";
        }
        const endAround = segment.endMode === "between" ? collapseAround(segment.endNotEarlierThan, segment.endNotLaterThan) : "";
        if (endAround) {
            segment.endMode = "known";
            segment.endDate = endAround;
            segment.endAround = true;
            segment.endNotEarlierThan = "";
            segment.endNotLaterThan = "";
        }
        return segment;
    }

    // the shared provenance block of a submission, read from any of its rows
    function provenanceFromRow(row) {
        const r = row || {};
        return {
            confidence: text(r.confidence),
            confidenceBasis: text(r.confidence_basis),
            sourceBasis: text(r.source_basis),
            sourceTitle: text(r.source_title),
            sourceReference: text(r.source_reference),
            sourceAccount: text(r.source_account),
            uncertaintyNote: text(r.uncertainty_note),
            privacyFlag: text(r.privacy_flag) || "needs_review",
        };
    }

    window.PowOccupancy = Object.freeze({
        CONTRACT_VERSION,
        CONTRACT_VERSION_V2,
        LINK_ID_PATTERN,
        PRESENCE_RULE_WORDS,
        USE_FREQUENCY_WORDS,
        advisories,
        bridgeableGaps,
        cardsTouched,
        derivePresence,
        describeBounds,
        describePresence,
        gapBounds,
        guidedPeriodsStoragePrefix,
        presenceConflicts,
        presenceForSegment,
        expandAround,
        isValidPartialDate,
        linkPayload,
        mintLinkId,
        normalise,
        normaliseLink,
        partialDateLower,
        partialDateUpper,
        payload,
        periodsRequirement,
        provenanceFromParent,
        provenanceFromRow,
        segmentBounds,
        segmentClass: values => segmentClass(normalise(values)),
        segmentFromRow,
        spansMultipleYears,
        syncStillActive,
        temporalRelation: (values, year) => temporalRelation(normalise(values), Number(year)),
        validateSegment,
        validateSet,
    });
})();
