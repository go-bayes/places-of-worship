// portal mirror of convex/lib/definitionRules.ts: the switch for proposed
// rules of the operational definition (off until ruled), the defaults for
// decisions still open, and the check on cited rulings. the portal loads
// it through a plain <script> tag after ruling-register.generated.js;
// convex/lib/definitionRules.node-test.mjs holds the two files equal.
(function () {
    const PROPOSED_RULES = Object.freeze({
        // definition line 33 (proposed as R-2026-12-02-07 and -08, ruled as
        // R-2026-12-02-57 and -58); on since occupancy_derivation_v5
        link_rollup_not_in_use_before_uncertain: true,
    });
    const PROPOSED_RULE_SOURCES = Object.freeze({
        link_rollup_not_in_use_before_uncertain: Object.freeze(["R-2026-12-02-07", "R-2026-12-02-08"]),
    });
    const PROPOSED_RULE_RULINGS = Object.freeze({
        link_rollup_not_in_use_before_uncertain: Object.freeze(["R-2026-12-02-57", "R-2026-12-02-58"]),
    });
    const DECISION_DEFAULTS = Object.freeze({
        boundary_year_attested_in_use: true,
        unbounded_years_status: "uncertain",
        keep_probability_column: true,
        nominal_building_radius_m: null,
        grandfather_map_refs_as_site_id: true,
        street_imagery_only: "advisory",
        refuse_v1_writes_from: null,
    });
    const MAX_RULINGS_CITED = 20;

    function enabledProposedRules(rules) {
        const set = rules || PROPOSED_RULES;
        return Object.keys(set).filter((id) => set[id] === true).sort();
    }

    function isProposedRuleEnabled(id, rules) {
        return (rules || PROPOSED_RULES)[id] === true;
    }

    function register() {
        return window.PowRulingRegister || { DEFINITION_STAMP: null, RULINGS: [] };
    }

    function rulingEntry(id) {
        return register().RULINGS.find((r) => r.ruling_id === id);
    }

    // the message the server would give, or "" when the cited ids pass
    function rulingsCitedProblem(ids) {
        const unique = [...new Set((ids || []).map((id) => String(id).trim()))].sort();
        if (unique.length > MAX_RULINGS_CITED) return `Cite at most ${MAX_RULINGS_CITED} rulings.`;
        const known = new Set(register().RULINGS.map((r) => r.ruling_id));
        const unknown = unique.filter((id) => !known.has(id));
        if (unknown.length > 0) return `Unknown ruling ${unknown.join(", ")}: cite an id from the ruling register.`;
        return "";
    }

    window.PowDefinitionRules = Object.freeze({
        DECISION_DEFAULTS,
        MAX_RULINGS_CITED,
        PROPOSED_RULES,
        PROPOSED_RULE_RULINGS,
        PROPOSED_RULE_SOURCES,
        enabledProposedRules,
        isProposedRuleEnabled,
        rulingEntry,
        rulingsCitedProblem,
    });
})();
