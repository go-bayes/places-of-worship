(function () {
    // F1: the floor is per country (date-floor.js); 1600 when the page sets none
    function floorYear() {
        const value = Number(window.POW_DATE_FLOOR_YEAR);
        return Number.isInteger(value) && value > 0 ? value : 1600;
    }
    function isValidPartialDate(value) {
        if (!value) return true;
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

    // definition 0.1.7 dated-attribute kinds (assertClaimValueCode in
    // convex/lib/historicalClaims.ts): the same codes and the same refusals
    const LEGAL_STANDING_CODES = ["established", "tolerated", "unregistered", "prohibited", "concealed"];
    const SITE_STATE_CODES = ["standing", "derelict", "ruined", "destroyed", "abandoned", "restored"];
    const CODED_CLAIM_KINDS = ["legal_standing", "site_state", "other_use", "classification_local", "classification_legal", "polity"];
    const MAX_VALUE_LABEL = 120;
    const LEGAL_STANDING_NOT_STATED = "not_stated";

    function claimValueCodeProblem(kind, valueCode, issuingAuthority) {
        const code = String(valueCode || "").trim();
        const authority = String(issuingAuthority || "").trim();
        if (!CODED_CLAIM_KINDS.includes(kind)) {
            if (code) return "A coded value applies only to legal standing, site state, other use, a classification or a polity.";
            if (authority) return "An issuing authority applies only to a legal classification.";
            return "";
        }
        if (kind === "legal_standing") {
            if (!LEGAL_STANDING_CODES.includes(code)) return "Choose the legal standing: established, tolerated, unregistered, prohibited or concealed. Leave legal standing out when the source does not state it.";
        } else if (kind === "site_state") {
            if (!SITE_STATE_CODES.includes(code)) return "Choose the state of the site: standing, derelict, ruined, destroyed, abandoned or restored.";
        } else {
            if (code.length < 2) {
                return kind === "other_use" ? "Name the other use, such as museum, café or dwelling." : kind === "polity" ? "Name the polity." : "Name the classification.";
            }
            if (code.length > MAX_VALUE_LABEL) return `The value must be ${MAX_VALUE_LABEL} characters or fewer.`;
        }
        if (kind === "classification_legal" && authority.length < 3) return "A legal classification names the authority that issued it.";
        if (authority && kind !== "classification_legal" && kind !== "classification_local") return "An issuing authority applies only to a classification.";
        return "";
    }

    // a state open through the evidence reference date runs to that date
    // and no further, as on the server
    function claimSpan(claim) {
        const earliest = String(claim.earliest_supported_date || "").trim();
        const latest = String(claim.latest_supported_date || "").trim();
        if (!earliest && !latest) return null;
        const reference = String(claim.reference_date || "").trim();
        return {
            lower: partialDateLower(earliest || latest),
            upper: !claim.continues_through_observation
                ? partialDateUpper(latest || earliest)
                : reference
                    ? partialDateUpper(reference.slice(0, 10))
                    : "9999-12-31",
        };
    }

    function claimCoversYear(claim, year) {
        const span = claimSpan(claim);
        // a target year before 1000 is written with four digits, as stored dates are
        const text = String(year).padStart(4, "0");
        return Boolean(span) && span.lower <= `${text}-12-31` && span.upper >= `${text}-01-01`;
    }

    function activeClaim(claim) {
        return claim.claim_status === undefined || claim.claim_status === "submitted";
    }

    // the legal standing in force in a year; not_stated when no claim
    // covers it, and the later-starting claim where two do
    function legalStandingForYear(claims, year) {
        const covering = (claims || [])
            .filter((claim) => activeClaim(claim) && claim.claim_kind === "legal_standing" && claimCoversYear(claim, year))
            .sort((a, b) => (claimSpan(a).lower < claimSpan(b).lower ? -1 : 1));
        const last = covering[covering.length - 1];
        return (last && last.value_code) || LEGAL_STANDING_NOT_STATED;
    }

    const CLAIM_IN_USE_WARNING = "A claim says the site was ruined, destroyed or in other use in a year marked in use.";

    function claimsConflictingWithInUse(claims, inUseYears) {
        const out = [];
        for (const claim of claims || []) {
            if (!activeClaim(claim)) continue;
            const conflicting = (claim.claim_kind === "site_state" && (claim.value_code === "destroyed" || claim.value_code === "ruined"))
                || claim.claim_kind === "other_use";
            if (!conflicting) continue;
            const years = (inUseYears || []).filter((year) => claimCoversYear(claim, year));
            if (years.length > 0) out.push({ claim, years });
        }
        return out;
    }

    function validateHistoricalClaim(values, referenceDate) {
        const earliest = values.earliestSupportedDate?.trim() || "";
        const latest = values.latestSupportedDate?.trim() || "";
        if (!values.claimKind) return "Choose what the historical claim concerns.";
        if (!values.claimTiming) return "Choose whether this is an event or a state.";
        if ((values.claimText?.trim().length || 0) < 3) return "Describe the historical event or state.";
        if (!earliest && !latest && (values.uncertaintyNote?.trim().length || 0) < 12) {
            return "Add supported date bounds or explain why the dates remain unresolved.";
        }
        if (earliest && !isValidPartialDate(earliest)) return `Use YYYY, YYYY-MM, or YYYY-MM-DD from ${floorYear()} onward for the earliest supported date.`;
        if (latest && !isValidPartialDate(latest)) return `Use YYYY, YYYY-MM, or YYYY-MM-DD from ${floorYear()} onward for the latest supported date.`;
        if (earliest && partialDateLower(earliest) > partialDateUpper(referenceDate)) return "The earliest supported date cannot be after the evidence reference date.";
        if (latest && partialDateLower(latest) > partialDateUpper(referenceDate)) return "The latest supported date cannot be after the evidence reference date.";
        if (earliest && latest && partialDateLower(earliest) > partialDateUpper(latest)) return "The earliest supported date cannot be after the latest supported date.";
        if (values.continuesThroughObservation && values.claimTiming !== "state") return "Only a historical state can remain open through the evidence reference date.";
        if (values.continuesThroughObservation && latest) return "Leave the latest supported date blank when the state remains open through the evidence reference date.";
        if (!values.confidence) return "Choose a confidence category.";
        if ((values.confidenceBasis?.trim().length || 0) < 5) return "Briefly explain the confidence category.";
        if (!values.sourceBasis) return "Choose the source or informant basis.";
        if ((values.sourceTitle?.trim().length || 0) < 3) return "Name or briefly describe the source or informant basis.";
        if (values.sourceBasis === "named_public_source" && !values.sourceReference?.trim()) return "Add the public source URL, archive reference, or agreed file reference.";
        if ((values.sourceAccount?.trim().length || 0) < 5) return "Retain the source wording or a short dictated account.";
        if (!values.privacyFlag) return "Choose the sensitivity and privacy setting.";
        return claimValueCodeProblem(values.claimKind, values.valueCode, values.issuingAuthority);
    }

    function historicalClaimPayload(values) {
        return {
            claim_kind: values.claimKind,
            value_code: String(values.valueCode || "").trim() || undefined,
            issuing_authority: String(values.issuingAuthority || "").trim() || undefined,
            claim_timing: values.claimTiming,
            claim_text: values.claimText.trim(),
            earliest_supported_date: values.earliestSupportedDate?.trim() || undefined,
            latest_supported_date: values.latestSupportedDate?.trim() || undefined,
            continues_through_observation: Boolean(values.continuesThroughObservation),
            confidence: values.confidence,
            confidence_basis: values.confidenceBasis.trim(),
            source_basis: values.sourceBasis,
            source_title: values.sourceTitle.trim(),
            source_reference: values.sourceReference?.trim() || undefined,
            source_account: values.sourceAccount.trim(),
            uncertainty_note: values.uncertaintyNote?.trim() || undefined,
            privacy_flag: values.privacyFlag,
        };
    }

    window.PowHistoricalClaim = {
        CLAIM_IN_USE_WARNING,
        LEGAL_STANDING_CODES,
        SITE_STATE_CODES,
        claimValueCodeProblem,
        claimsConflictingWithInUse,
        historicalClaimPayload,
        isValidPartialDate,
        legalStandingForYear,
        validateHistoricalClaim,
    };
})();
