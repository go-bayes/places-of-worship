// one label table for the statuses and vocabularies of definition 0.1.7:
// yearly and link statuses, use levels, frequencies, bases, end reasons,
// card kinds, coverage, communities, criteria, rejection kinds, identity
// findings and place links. stored values never change; only these labels
// do. every portal screen takes its labels from here.
// convex/lib/statusVocabulary.node-test.mjs holds each table's values equal
// to the validator in convex/model.ts.
(function () {
    function table(rows) {
        return Object.freeze(rows.map(([value, label, gloss]) => Object.freeze(gloss === undefined ? { value, label } : { value, label, gloss })));
    }

    // stored present and absent read as in use and not in use
    // (schemas/README.md publishes the mapping)
    const TARGET_YEAR_STATUS = table([
        ["present", "In use"],
        ["absent", "Not in use"],
        ["uncertain", "Uncertain", "the evidence leaves open whether worship took place"],
        ["unknown", "Unknown", "no source covers this year"],
        ["not_assessed", "Not assessed", "not yet reviewed"],
    ]);
    // the non-colour cue of each yearly status, the same on every screen: the
    // hollow ring is not assessed, as the map's hollow marker is
    const STATUS_GLYPH = Object.freeze({ present: "●", absent: "✕", uncertain: "◐", unknown: "?", not_assessed: "○" });
    // the existence-status select records whether the place physically
    // exists, not its worship use, so it keeps existence words
    // (docs/ui-style-guide.md: "No building present" stores absent)
    const EXISTENCE_STATUS = table([
        ["present", "Exists"],
        ["absent", "No longer exists"],
        ["uncertain", "Uncertain"],
    ]);
    // a link that is not in use does not make the place not in use
    const LINK_YEAR_STATUS = table([
        ["in_use", "In use"],
        ["not_in_use", "Not in use"],
        ["uncertain", "Uncertain", "the evidence leaves open whether this community worshipped here"],
        ["unknown", "Unknown", "no source covers this community this year"],
    ]);
    const USE_LEVEL = table([
        ["regular", "regular"],
        ["intermittent", "intermittent"],
        ["on_occasion_of_need", "on occasion of need"],
        ["not_stated", "frequency not stated"],
    ]);
    const USE_FREQUENCY = table([
        ["regular", "Weekly or more often"],
        ["monthly", "Monthly"],
        ["several_times_a_year", "Several times a year"],
        ["annual", "Annual"],
        ["occasional", "Occasional (more than once)"],
        ["on_occasion_of_need", "On occasion of need"],
        ["not_stated", "Not stated"],
        ["uncertain", "Uncertain (no longer offered: choose a frequency or Not stated)"],
    ]);
    const START_BASIS = table([
        ["founding_stated", "The source states that the place was founded"],
        ["reopening_stated", "The source states that worship here resumed"],
        ["arrival_stated", "This community began worshipping here; the source says nothing about earlier worship"],
        ["organisation_founded", "Organisation or congregation founded"],
        ["building_dedication", "Building dedicated"],
        ["first_seen_only", "First seen in a record only"],
        ["unknown", "Unknown"],
    ]);
    const END_BASIS = table([
        ["closure_stated", "The source states that all worship here stopped"],
        ["departure_stated", "The community left; the source says nothing about other worship here"],
        ["last_seen_only", "Last seen in a record only"],
        ["unknown", "Unknown"],
    ]);
    const END_REASON = table([
        ["closed", "Worship stopped"],
        ["moved_within_site", "Building moved within its site", "The building moved inside the area the place used before (its precinct, compound or customary holding), whoever owns the ground."],
        ["relocated", "Moved to a different property", "The destination may already be a place of worship; name it if so."],
        ["demolished", "Demolished"],
        ["use_changed", "Use changed"],
        ["desacralised", "Desacralised (deconsecrated)"],
        ["unknown", "Unknown"],
    ]);
    const TARGET_YEAR_BASIS = table([
        ["source_observation", "Source observation"],
        ["reviewer_confirmed_derivation", "Confirmed from the periods"],
        ["reviewer_override", "Reviewer override"],
        ["bridged", "Bridged", "a reviewer judged that worship continued across years no source covers"],
    ]);
    const CARD_KIND = table([
        ["period", "A period"],
        ["attestation", "One dated record"],
    ]);
    const OCCURRENCE = table([
        ["took_place", "Worship took place"],
        ["did_not_take_place", "The site was used only for other purposes"],
        ["not_stated", "The source says nothing either way about worship"],
    ]);
    // "What is this card?": each choice sets the card kind and the occurrence
    const CARD_CHOICE = Object.freeze([
        Object.freeze({ value: "period_of_worship", label: "A period of worship", card_kind: "period", occurrence: "took_place" }),
        Object.freeze({ value: "record_of_worship", label: "One dated record of worship", card_kind: "attestation", occurrence: "took_place" }),
        Object.freeze({ value: "other_purposes_only", label: "The site was used only for other purposes", card_kind: "period", occurrence: "did_not_take_place" }),
        Object.freeze({ value: "worship_not_stated", label: "The source says nothing either way about worship", card_kind: "period", occurrence: "not_stated" }),
    ]);
    const ESTABLISHED_BASIS = table([
        ["named_as_functioning", "Names it as a functioning place of worship"],
        ["officiant_named", "Names its minister, priest or other officiant"],
        ["endowment_recorded", "Records an endowment for its worship"],
        ["repeated_worship_recorded", "Records worship there more than once"],
    ]);
    const ESTABLISHED_BASIS_NONE_HELP = "Without one of these, the source shows worship took place but not that it was established.";
    const COVERAGE = table([
        ["throughout", "Across all these years"],
        ["somewhere_within", "At some time within them"],
    ]);
    const SOURCE_KIND = table([
        ["osm_record", "An OpenStreetMap record"],
        ["street_imagery", "Street-level imagery", "Imagery shows the building, not worship"],
        ["other", "Another source"],
    ]);
    const SOURCE_BASIS = table([
        ["inscription_or_document_observed", "Inscription or document observed"],
        ["local_investigator_account", "Local investigator's account"],
        ["named_public_source", "Named public source"],
        ["community_own_account", "The community's own account"],
        ["other", "Other"],
    ]);
    const CONFIDENCE = table([
        ["high", "High", "two independent contemporary sources (add the second)"],
        ["moderate", "Moderate", "one contemporary source, or two later ones"],
        ["low", "Low", "inferred from architecture, from tradition, or from an OpenStreetMap volunteer's tagging"],
        ["uncertain", "Uncertain (no longer offered)"],
    ]);
    const CHANGE_CLASS = table([
        ["genuine_change", "A change in the world: worship began, worship stopped, or another use began"],
        ["map_correction", "A correction to the map record"],
        ["uncertain", "Not sure"],
    ]);
    const COMMUNITY_ROLE = table([
        ["conducts", "Conducts the worship"],
        ["takes_part", "Takes part in the worship"],
        ["on_whose_behalf", "Worship is conducted on its behalf"],
    ]);
    const PARTICIPATION_MODE = table([
        ["assemble", "Participants assemble together"],
        ["separately", "Participants come separately, at different times"],
        ["both", "Both"],
        ["not_stated", "Not stated"],
    ]);
    // "Why this counts" when participants come separately
    const ASYNC_BASIS = table([
        ["consecrated", "The place is consecrated or dedicated for worship"],
        ["staffed", "Religious specialists staff the place"],
        ["custodian_or_religious_body", "A custodian or religious body keeps the place"],
        ["named_shrine_or_pilgrimage", "A named shrine or place of pilgrimage"],
    ]);
    const GROUPING_BASIS = table([
        ["same_body", "One body organises the worship of both communities"],
        ["same_room", "The communities share one room"],
        ["uncertain", "Not sure"],
    ]);
    const COMMUNITY_TYPE = table([
        ["congregation", "Congregation"],
        ["resident_religious_community", "Resident religious community"],
        ["kin_group", "Kin group"],
        ["served_population", "Population on whose behalf worship is conducted"],
    ]);
    const CRITERION_FINDING = table([
        ["met", "Met"],
        ["not_met", "Not met"],
        ["uncertain", "Uncertain"],
    ]);
    const CRITERION_REASON = table([
        ["not_locatable", "cannot be located"],
        ["held_once_only", "held once only"],
        ["not_worship_addressee", "not addressed to beings beyond ordinary human agency"],
        ["burial_and_commemoration_only", "burial and commemoration only"],
        ["single_household", "one household only"],
        ["no_named_community", "no named community"],
        ["worship_for_one_person", "worship for one person"],
        ["other", "other"],
    ]);
    const REJECTION_KIND = table([
        ["criteria_not_met", "Does not meet the project's criteria", "This records that the evidence does not meet the project's criteria. It does not judge whether the site is sacred, or a place of worship to its community."],
        ["civic_observance", "Civic observance"],
        ["component_of_other_place", "Part of another place of worship"],
        ["data_problem", "Data problem (wrong site, unsupported claim)"],
        ["system_test", "System test"],
    ]);
    const IDENTITY_RELATION = table([
        ["continues", "Continues the earlier worship use", "the same community, or its successor by organisation or descent"],
        ["succeeds", "Succeeds to the earlier worship use", "the place passed to this community"],
        ["neither", "Neither continues nor succeeds", "a new place of worship"],
        ["uncertain", "Uncertain", "the evidence cannot settle it"],
    ]);
    const MANNER_OF_PASSAGE = table([
        ["gift", "Gift"],
        ["sale", "Sale"],
        ["lease", "Lease"],
        ["bequest", "Bequest"],
        ["merger", "Merger"],
        ["conquest", "Conquest"],
        ["seizure", "Seizure"],
        ["exclusion", "Exclusion"],
        ["legal_award", "Legal award"],
        ["other", "Other"],
        ["unknown", "Unknown"],
    ]);
    const NEITHER_REASON = table([
        ["ground_or_building_holder_only", "Acquired from a holder of the ground or building alone"],
        ["inactive_site_taken_without_consent", "Took an inactive site without the holder's consent"],
        ["new_foundation_on_ground", "A new foundation on the same ground"],
    ]);
    // every link reads from this place to the other place
    const PLACE_LINK_TYPE = table([
        ["moved_from", "Moved from", "this place's community came from the other place"],
        ["by_location", "Linked by location", "the two places share a location"],
        ["possible_continuation", "Possible continuation", "this place may continue the other"],
        ["reuses_building", "Reuses the building of", "this place reuses the other's building"],
        ["shares_precinct", "Shares a precinct with", "the two places share a precinct (symmetric)"],
        ["component_of", "Part of", "this place is a part of the other"],
        ["predecessor", "Predecessor", "the other place came before this one"],
        ["merged_into", "Merged into", "this place was merged into the other"],
        ["split_from", "Split from", "this place was split from the other"],
    ]);
    const LEGAL_STANDING = table([
        ["not_stated", "Not stated"],
        ["established", "Established"],
        ["tolerated", "Tolerated"],
        ["unregistered", "Unregistered"],
        ["prohibited", "Prohibited"],
        ["concealed", "Concealed"],
    ]);
    const SITE_STATE = table([
        ["standing", "Standing"],
        ["derelict", "Derelict"],
        ["ruined", "Ruined"],
        ["destroyed", "Destroyed"],
        ["abandoned", "Abandoned"],
        ["restored", "Restored"],
    ]);
    const RULING_STATUS = table([
        ["ruled", "Ruled"],
        ["proposed", "Proposed rule"],
    ]);

    const TABLES = Object.freeze({
        TARGET_YEAR_STATUS, LINK_YEAR_STATUS, USE_LEVEL, USE_FREQUENCY, START_BASIS, END_BASIS, END_REASON,
        TARGET_YEAR_BASIS, CARD_KIND, OCCURRENCE, ESTABLISHED_BASIS, COVERAGE, SOURCE_KIND, SOURCE_BASIS,
        CONFIDENCE, CHANGE_CLASS, COMMUNITY_ROLE, PARTICIPATION_MODE, ASYNC_BASIS, GROUPING_BASIS,
        COMMUNITY_TYPE, CRITERION_FINDING, CRITERION_REASON, REJECTION_KIND, IDENTITY_RELATION,
        MANNER_OF_PASSAGE, NEITHER_REASON, PLACE_LINK_TYPE, LEGAL_STANDING, SITE_STATE, RULING_STATUS,
        EXISTENCE_STATUS,
    });

    // the label of a stored value, or the value itself when the table has
    // no row for it
    function label(tableName, value) {
        const row = (TABLES[tableName] || []).find((r) => r.value === value);
        return row ? row.label : String(value);
    }

    function gloss(tableName, value) {
        const row = (TABLES[tableName] || []).find((r) => r.value === value);
        return row && row.gloss ? row.gloss : "";
    }

    // [value, label] pairs for a select, leaving out values no longer offered
    function options(tableName, omit) {
        const skip = new Set(omit || []);
        return (TABLES[tableName] || []).filter((r) => !skip.has(r.value)).map((r) => [r.value, r.label]);
    }

    window.PowStatusVocabulary = Object.freeze({
        ...TABLES,
        CARD_CHOICE,
        ESTABLISHED_BASIS_NONE_HELP,
        STATUS_GLYPH,
        TABLES,
        gloss,
        label,
        options,
    });
})();
