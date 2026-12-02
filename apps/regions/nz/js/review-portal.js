(function () {
    const config = window.POW_CONVEX_CONFIG || {};
    const searchParams = new URLSearchParams(window.location.search);
    const countryLabels = {
        nz: { code: "NZ", label: "New Zealand" },
        vu: { code: "VU", label: "Vanuatu" },
        al: { code: "AL", label: "Albania" },
        au: { code: "AU", label: "Australia" },
        br: { code: "BR", label: "Brazil" },
        bs: { code: "BS", label: "Bahamas" },
        ca: { code: "CA", label: "Canada" },
        cz: { code: "CZ", label: "Czechia" },
        gh: { code: "GH", label: "Ghana" },
        ie: { code: "IE", label: "Ireland" },
        in: { code: "IN", label: "India" },
        ke: { code: "KE", label: "Kenya" },
        kr: { code: "KR", label: "South Korea" },
        mw: { code: "MW", label: "Malawi" },
        mx: { code: "MX", label: "Mexico" },
        pt: { code: "PT", label: "Portugal" },
        ro: { code: "RO", label: "Romania" },
        rw: { code: "RW", label: "Rwanda" },
        sk: { code: "SK", label: "Slovakia" },
        uk: { code: "UK", label: "United Kingdom" },
        us: { code: "US", label: "United States" },
        za: { code: "ZA", label: "South Africa" },
        zm: { code: "ZM", label: "Zambia" },
    };
    // every country has a review lane (jb ruling r-h1, 2026-09-03): a code
    // outside the hand-named table resolves through the world registry
    // (apps/shared/data/country-registry.js, generated)
    const registry = new Map(((window.POW_COUNTRY_REGISTRY || {}).countries || [])
        .map(entry => [String(entry.code || "").toLowerCase(), { code: String(entry.code || "").toUpperCase(), label: entry.name || String(entry.code || "").toUpperCase() }]));
    const countryFor = value => {
        const key = String(value || "").trim().toLowerCase();
        if (key === "zz") return { code: "ZZ", label: "the world", centre: [10, 20], zoom: 2 };
        if (key === "gb") return countryLabels.uk;
        return (Object.hasOwn(countryLabels, key) ? countryLabels[key] : registry.get(key)) || null;
    };
    const requestedCountry = searchParams.get("country");
    const countryFromQuery = countryFor(requestedCountry);
    if (requestedCountry !== null && !countryFromQuery) {
        document.title = "religionmap.org · Review evidence";
        document.getElementById("pageHeading").textContent = "Review";
        document.getElementById("authPanel").hidden = true;
        document.getElementById("queueControls").hidden = true;
        document.getElementById("detailPanel").hidden = true;
        const message = requestedCountry.trim()
            ? `No review country found for "${requestedCountry.trim()}".`
            : "No review country was specified.";
        setStatus(document.getElementById("queueStatusText"), message, "error");
        return;
    }
    const countryFromConfig = countryFor(config.countryCode);
    const country = countryFromQuery || countryFromConfig || countryLabels.nz;
    const countryCode = country.code;
    const countryName = country.label;
    const client = new window.PowConvexTaskClient(config);
    const state = {
        user: null,
        queue: [],
        selected: null,
        drafts: [],
        historicalClaims: [],
        events: [],
        busy: false,
        // explicit reviewer stance on the AI recommendation, set by the
        // Use-recommendation / Decide-differently buttons; null = no
        // explicit choice, agreement derives from the decision itself
        agentAgreementChoice: null,
        // the task and linked places the reviewer chose to keep after the
        // server's unmatched-link warning (jb, 2026-11-03), as a key from
        // linkConfirmationKey; null until the warning shows, and cleared when
        // the linked-place field is edited or the form is drawn again
        linkConfirmation: null,
        // review_v2 (definition 0.1.7): the record's identity passages from
        // reviews:listIdentityPassagesForDraft (null while loading), the
        // reviewer's accounts per passage key, the typed place links, and
        // the ruling ids cited; reset each time the form is drawn
        passages: null,
        passagesError: "",
        findings: {},
        placeLinks: [],
        rulingsCited: new Set(),
        // occupancy lane (jb 2026-09-02): the task's periods and the derived
        // per-year proposals, loaded after the detail renders and refreshed
        // on their own after each per-year decision
        occupancy: null,
        occupancyBusy: false,
        // the snapshot the decision form will submit (pi ruling 2026-09-11):
        // { snapshot_hash, summary, snapshot: { draft, ... } } from
        // reviews:getReviewSnapshot, or null while loading or without a draft
        reviewSnapshot: null,
        // the server's message when that fetch failed, else ""
        reviewSnapshotError: "",
        // what the panels render (review finding 2026-09-12): the task,
        // draft, events, claims, and latest decision taken from the snapshot
        // above, so the reviewer decides on exactly what the hash covers;
        // PowReviewSnapshotContent.contentFromSnapshot, or null while loading
        content: null,
        // recorded agent judgments about the task's place (p4, 2026-10-01),
        // each with its newest dispositions, from
        // the opted-in review snapshot. the error message when loading failed, else ""
        judgments: [],
        judgmentsError: "",
        // incremented by every selectTask; a load compares its own token
        // after each await so a superseded load writes nothing
        selectionToken: 0,
    };

    // the ra portal's map above the review cards (jb 2026-09-04); absent
    // leaflet the page still reviews from the queue alone
    const reviewMap = window.PowReviewMap
        ? window.PowReviewMap.create({
            containerId: "reviewMap",
            countryCode: country.code,
            countryName: country.label,
            centre: country.centre,
            zoom: country.zoom,
            onSelectTask: (taskId) => {
                selectTask(taskId, { fromMap: true });
            },
        })
        : null;

    // the drag bars (jb 2026-09-21): the queue width and the map height
    // are the reviewer's; leaflet re-measures after every change
    window.PowReviewPanes?.setup({ onResize: () => reviewMap?.map?.invalidateSize?.() });

    const els = {
        authPanel: document.getElementById("authPanel"),
        authStatus: document.getElementById("authStatus"),
        detailPanel: document.getElementById("detailPanel"),
        queueGroupBy: document.getElementById("queueGroupBy"),
        queueClaimFilter: document.getElementById("queueClaimFilter"),
        queueList: document.getElementById("queueList"),
        queueStatus: document.getElementById("queueStatus"),
        queueStatusText: document.getElementById("queueStatusText"),
        refreshQueue: document.getElementById("refreshQueue"),
        signInButton: document.getElementById("signInButton"),
        // ui item 6 (2026-11-03): the account in the header, the rollup in
        // the queue's header, the queue controls only once signed in
        headerAccount: document.getElementById("headerAccount"),
        queueRollup: document.getElementById("queueRollup"),
        queueControls: document.getElementById("queueControls"),
    };

    function setupPageLabel() {
        document.title = `religionmap.org · ${countryName} · Review evidence`;
        // the visible header is one line (ui item 6, 2026-11-03): the
        // surface and the country; its one sentence is the page's own
        const heading = document.getElementById("pageHeading") || document.querySelector("header h1");
        if (heading) {
            heading.textContent = `Review · ${countryName}`;
        }
    }

    function escapeHtml(value) {
        return String(value ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;")
            .replaceAll("'", "&#039;");
    }

    // the eight open source links for a task (jb 2026-09-04), as a link
    // grid; osm history links out here because its own card sits below
    function sourceLinksHtml(task) {
        if (!window.PowSourceLinks) return `<p class="muted">Source links are unavailable on this page.</p>`;
        const coords = Array.isArray(task.geometry?.coordinates) ? task.geometry.coordinates : [];
        const items = window.PowSourceLinks.itemsHtml({
            lat: coords[1],
            lng: coords[0],
            osmType: task.osm_object_type,
            osmId: task.matched_osm_id,
            name: task.name,
            locality: task.locality,
            countryName,
        }, {
            className: "",
            primaryClassName: "source-link-primary",
            inlineHistory: false,
            approximate: task.initial_location_assertion?.mode === "approximate_area",
        });
        return items ? `<div class="link-grid">${items}</div>` : `<p class="muted">No coordinates or OSM object on this task.</p>`;
    }

    // great-circle distance in metres between two [lng, lat] pairs
function distanceMetres(a, b) {
    const toRad = value => (Number(value) * Math.PI) / 180;
    const dLat = toRad(b[1] - a[1]);
    const dLng = toRad(b[0] - a[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function human(value) {
        return String(value ?? "")
            .replaceAll("_", " ")
            .replace(/\b\w/g, (letter) => letter.toUpperCase());
    }

    function setStatus(element, message, kind = "") {
        element.className = `status${kind ? ` ${kind}` : ""}`;
        element.textContent = message;
        element.hidden = false;
    }

    function formatDateTime(value) {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleString();
    }

    function userLabel(user) {
        if (!user) return "Not signed in";
        return user.display_name || user.email || user.initials || "Signed in";
    }

    function rolesLabel(user) {
        return Array.isArray(user?.roles) ? user.roles.join(", ") : "";
    }

    function taskSubtitle(task) {
        return [task.locality, task.address].filter(Boolean).join(" | ") || task.task_id;
    }

    // one state per row (jb ruling 2026-09-19): the shared presentation
    // contract turns the task's status and its latest decision into the
    // label, the tone and the precedence a reviewer sees; the raw status
    // string, the draft status and the "unresolved note" pill it used to
    // repeat are gone. type and priority stay as uncoloured meta pills.
    const presentation = window.PowTaskPresentation;

    function presentRow(task, latestReview) {
        if (!presentation) return { label: human(task?.status), tone: "rest", hint: "", priority: 1 };
        return presentation.present(
            { status: task?.status, latest_decision_status: latestReview?.decision_status },
            { viewer: "reviewer" },
        );
    }

    function statePillHtml(row) {
        return `<span class="state-pill tone-${escapeHtml(row.tone)}"${row.hint ? ` title="${escapeHtml(row.hint)}"` : ""}>${escapeHtml(row.label)}</span>`;
    }

    // the marker a task carries after a reopen from a decided status (jb
    // ruling 2026-10-15), until it is next accepted; the reason rides in the
    // title and, in the decision panel, in full
    function reopenFlagOf(task) {
        return presentation && presentation.reopenFlag ? presentation.reopenFlag(task) : null;
    }

    function reopenFlagPillHtml(task) {
        const flag = reopenFlagOf(task);
        if (!flag) return "";
        return `<span class="state-pill tone-act" title="${escapeHtml(`${flag.summary}: ${flag.reason}`)}">${escapeHtml(flag.label)}</span>`;
    }

    function reopenFlagWarningHtml(task) {
        const flag = reopenFlagOf(task);
        if (!flag) return "";
        return `<div class="review-warning">${escapeHtml(flag.summary)}. Reason given: ${escapeHtml(flag.reason)}</div>`;
    }

    // the control that undoes a reopen made from a decided status (JB,
    // 2026-10-15): shown only on a reopened task that carries the flag; the
    // server refuses it once anything has been written since
    function revertReopenHtml(task) {
        if (task?.status !== "reopened" || !reopenFlagOf(task)) return "";
        return `
            <div class="review-claim-bar" id="revertReopenBlock">
                <button type="button" class="secondary" id="revertReopenButton">Revert the reopen</button>
                <div class="muted">Puts the task back to the status it held before the reopen. It works only while nothing has been written to the task since the reopen: no claim, note, evidence or second reopen.</div>
                <div id="revertReopenForm" hidden>
                    <label for="revertReopenReason">Why is the reopen being reverted? Give at least 8 characters.</label>
                    <textarea id="revertReopenReason" rows="2" maxlength="2000"></textarea>
                    <div class="review-actions">
                        <button type="button" class="primary" id="revertReopenConfirm">Revert this reopen</button>
                        <button type="button" class="secondary" id="revertReopenCancel">Cancel</button>
                    </div>
                </div>
                <div id="revertReopenProblem" class="muted" role="status" aria-live="polite"></div>
            </div>
        `;
    }

    // stateLeads: a queue row already leads with its state pill and any
    // reopen marker (ui item 6, 2026-11-03), so the pill row leaves them out
    function taskPills(task, draft, agentReview, latestReview, { stateLeads = false } = {}) {
        const pills = [
            stateLeads ? "" : statePillHtml(presentRow(task, latestReview)),
            stateLeads ? "" : reopenFlagPillHtml(task),
            `<span class="pill">${escapeHtml(human(task.task_type))}</span>`,
            `<span class="pill">${escapeHtml(human(task.priority))} priority</span>`,
        ];
        if (agentReview && window.PowAgentReviewPanel) {
            pills.push(window.PowAgentReviewPanel.queuePillHtml(agentReview));
        }
        if (task.candidate_site_id) {
            pills.push(`<span class="pill">Nominated place</span>`);
        }
        return pills.join("");
    }

    // transport is the other axis: whether this page can talk to the
    // backend, shown as a dot by the account name and never as a task state
    function setTransport(name) {
        const dot = document.getElementById("transportDot");
        if (!dot || !presentation) return;
        const row = presentation.transport(name);
        dot.className = `transport-dot tone-${row.tone}`;
        dot.textContent = row.label;
    }

    function decisionLabel(value) {
        if (value === "accepted_for_export") return "accepted for export";
        if (value === "needs_more_evidence") return "needs more evidence";
        if (value === "duplicate_task") return "duplicate task";
        return human(value || "");
    }

    function decisionHint(value) {
        if (value === "accepted_for_export") {
            return "This marks the evidence as ready for the export bundle. It still does not update the master or public map until pow validation and rebuild.";
        }
        if (value === "needs_more_evidence") {
            return "This returns the case to the RA's My work panel as needing more evidence or correction.";
        }
        if (value === "rejected") {
            return "Use this for system tests, unsupported claims, wrong-site evidence, or cases that should be excluded from export.";
        }
        if (value === "duplicate_task") {
            return "Use this when the task duplicates another task. Add the related id or explanation in the decision note.";
        }
        if (value === "deferred") {
            return "Use this when the evidence may be useful later but should not enter this export round.";
        }
        return "Choose a decision before recording review.";
    }

    // the contributor's probable-same-place links, each way (guy,
    // 2026-09-07): the two records stay separate until a reviewer merges
    function probableSameAsSummary(task) {
        const refs = (task.nearby_site_refs || []).filter((ref) => ref?.relation === "probable_same_place" && ref.task_id);
        if (refs.length === 0) return undefined;
        return refs
            .map((ref) => `${ref.name || "Unnamed record"} (task ${ref.task_id}${Number.isFinite(ref.distance_m) ? `, ${ref.distance_m} m away` : ""})`)
            .join("; ");
    }

    function renderFieldGrid(rows) {
        const visibleRows = rows.filter(([, value]) => value !== undefined && value !== null && value !== "");
        if (visibleRows.length === 0) {
            return `<p class="muted">No values recorded.</p>`;
        }
        return `
            <div class="field-grid">
                ${visibleRows
                    .map(([label, value]) => `
                        <div>${escapeHtml(label)}</div>
                        <div>${formatValue(value)}</div>
                    `)
                    .join("")}
            </div>
        `;
    }

    function formatValue(value) {
        if (value === undefined || value === null || value === "") return "";
        if (typeof value === "object") {
            return `<pre>${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
        }
        const text = String(value);
        if (/^https?:\/\//i.test(text)) {
            return `<a href="${escapeHtml(text)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
        }
        return escapeHtml(text);
    }

    function targetYearTable(statuses, evidence, confidence) {
        const entries = Object.entries(statuses || {});
        if (entries.length === 0) {
            return `<p class="muted">No target-year statuses recorded.</p>`;
        }
        return `
            <div class="field-grid">
                ${entries
                    .map(([year, status]) => `
                        <div>${escapeHtml(year)}</div>
                        <div>
                            <span class="pill ${status === "present" ? "green" : status === "uncertain" ? "indigo" : status === "unknown" ? "unknown" : ""}" title="${escapeHtml(window.PowStatusVocabulary?.gloss("TARGET_YEAR_STATUS", status) || "")}"><span class="status-glyph" aria-hidden="true">${escapeHtml(window.PowStatusVocabulary?.STATUS_GLYPH?.[status] || "")}</span>${escapeHtml(window.PowStatusVocabulary ? window.PowStatusVocabulary.label("TARGET_YEAR_STATUS", status) : status)}</span>
                            ${confidence?.[year] ? `<span class="pill">${escapeHtml(confidence[year])} confidence</span>` : ""}
                            ${evidence?.[year] ? `<p>${escapeHtml(evidence[year])}</p>` : ""}
                        </div>
                    `)
                    .join("")}
            </div>
        `;
    }

    function wideRowDetails(draft) {
        const generated = draft?.generated_wide_row;
        if (!generated?.fields || !generated?.row) {
            return `<p class="muted">No generated wide row is attached to this draft.</p>`;
        }
        const rows = generated.fields.map((field) => [field, generated.row[field]]);
        return renderFieldGrid(rows);
    }

    function targetYearAffectsFromDraft(draft) {
        return Object.entries(draft?.target_year_statuses || {})
            .map(([year, status]) => ({
                target_year: Number(year),
                target_year_status: status,
                basis: "source_observation",
            }))
            .filter((entry) => entry.target_year_status !== "not_assessed")
            .filter((entry) => Number.isFinite(entry.target_year));
    }

    // signed in, the sign-in card gives way: the account, its transport dot
    // and Sign out sit in the header, and the queue is the first panel
    // (ui item 6, 2026-11-03); signed out, the card returns and the queue
    // shows its heading and one line, its controls hidden until they work
    function showSignedIn(signedIn) {
        if (els.authPanel) els.authPanel.hidden = signedIn;
        if (els.queueControls) els.queueControls.hidden = !signedIn;
        if (els.headerAccount) {
            els.headerAccount.hidden = !signedIn;
            if (!signedIn) els.headerAccount.innerHTML = "";
        }
    }

    function renderAuth() {
        if (!client.configured) {
            showSignedIn(false);
            setStatus(els.authStatus, "Convex is not configured on this deployment.", "error");
            return;
        }
        if (!state.user) {
            showSignedIn(false);
            setStatus(els.authStatus, "Sign in to load reviewer-only tasks.");
            client.renderSignInButton(els.signInButton, {
                onSignedIn: async (user) => {
                    state.user = user;
                    renderAuth();
                    await loadQueue();
                },
                onError: (error) => {
                    setStatus(els.authStatus, error.message || "Sign-in failed.", "error");
                },
            }).catch((error) => {
                setStatus(els.authStatus, error.message || "Google sign-in failed.", "error");
            });
            return;
        }

        els.signInButton.innerHTML = "";
        els.authStatus.className = "status";
        els.authStatus.textContent = "";
        showSignedIn(true);
        if (els.headerAccount) {
            els.headerAccount.innerHTML = `
                <span id="transportDot" class="transport-dot tone-done" aria-live="polite">Connected</span>
                <span class="account-name" title="Signed in as ${escapeHtml(userLabel(state.user))}">${escapeHtml(userLabel(state.user))}</span>
                <span class="account-roles">${escapeHtml(rolesLabel(state.user))}</span>
                ${canDownloadRejected(state.user) ? `<button id="downloadRejected" class="tertiary" type="button" title="Download this country's rejected candidate places as JSONL">Rejected candidates</button>` : ""}
                <button id="signOut" class="tertiary" type="button">Sign out</button>
            `;
        }
        document.getElementById("downloadRejected")?.addEventListener("click", () => downloadRejectedCandidates());
        document.getElementById("signOut")?.addEventListener("click", () => {
            client.signOut({ deliberate: true });
            state.user = null;
            state.queue = [];
            state.selected = null;
            reviewMap?.setQueue([], "");
            renderAuth();
            renderQueue();
            renderQueueRollup();
            renderEmptyDetail("Signed out. Sign in again to review submitted evidence.");
            setStatus(els.queueStatusText, "Sign in to load the queue.");
        });
    }

    // definition 0.1.7 (rejected candidates): a curator or admin downloads
    // the country's rejected candidate places as JSONL. every page of
    // exports:listRejectedCandidates is read until it reports is_done; the
    // rows are the query's, with no point where the evidence is not clear
    const REJECTED_MAX_PAGES = 200;
    function canDownloadRejected(user) {
        const roles = Array.isArray(user?.roles) ? user.roles : [];
        return roles.includes("curator") || roles.includes("admin");
    }
    async function rejectedCandidatesJsonl(fetchPage) {
        const rows = [];
        let cursor = null;
        for (let page = 0; page < REJECTED_MAX_PAGES; page += 1) {
            const result = await fetchPage(cursor);
            rows.push(...(Array.isArray(result?.page) ? result.page : []));
            if (!result || result.is_done) return rows.map((row) => JSON.stringify(row) + "\n").join("");
            cursor = result.continue_cursor;
        }
        throw new Error(`The rejected candidates run past ${REJECTED_MAX_PAGES} pages; download them from the command line instead.`);
    }
    async function downloadRejectedCandidates() {
        const button = document.getElementById("downloadRejected");
        if (button) button.disabled = true;
        try {
            const text = await rejectedCandidatesJsonl((cursor) => client.request("query", "exports:listRejectedCandidates", { countryCode, cursor }));
            const blob = new Blob([text], { type: "application/x-ndjson" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `pow-${countryCode.toLowerCase()}-rejected-candidates-${new Date().toISOString().slice(0, 10)}.jsonl`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            setStatus(els.queueStatusText, error.message || "The rejected candidates could not be downloaded.", "error");
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function loadQueue() {
        if (!state.user || state.busy) return;
        state.busy = true;
        els.refreshQueue.disabled = true;
        setStatus(els.queueStatusText, "Loading review queue...");
        clearQueueRollup();
        setTransport("loading");
        try {
            const rows = await client.listReviewQueue({
                countryCode,
                status: els.queueStatus.value,
                limit: 100,
            });
            state.queue = rows || [];
            renderQueue();
            reviewMap?.setQueue(state.queue, state.selected?.task?.task_id);
            renderQueueRollup();
            setTransport("ready");
        } catch (error) {
            state.queue = [];
            renderQueue();
            reviewMap?.setQueue([], "");
            clearQueueRollup();
            setStatus(els.queueStatusText, error.message || "Could not load the review queue.", "error");
            setTransport("error");
        } finally {
            state.busy = false;
            els.refreshQueue.disabled = false;
        }
    }

    // the queue line is a rollup, never a count of everything: the most
    // urgent tone wins and the number counts only the rows in that tone.
    // since 2026-11-03 (ui item 6) it sits in the queue's header beside the
    // heading, and the status line under the controls clears once the
    // queue has loaded; a page without that header keeps it in the line
    function renderQueueRollup() {
        const host = els.queueRollup || els.queueStatusText;
        if (els.queueRollup) {
            els.queueStatusText.className = "status";
            els.queueStatusText.textContent = "";
            els.queueStatusText.hidden = true;
        }
        if (!presentation || state.queue.length === 0) {
            host.className = els.queueRollup ? "state-rollup" : "";
            host.textContent = "";
            return;
        }
        const roll = presentation.rollup(
            state.queue.map((row) => ({ status: row.task.status, latest_decision_status: row.latestReview?.decision_status })),
            { viewer: "reviewer" },
        );
        const countInLabel = Number.parseInt(roll.label, 10);
        host.className = "state-rollup";
        host.innerHTML = `<span class="state-pill tone-${escapeHtml(roll.tone)}">${escapeHtml(roll.label)}</span>${countInLabel === roll.total ? "" : `<span>of ${roll.total} loaded</span>`}`;
    }

    // the rollup is cleared while a load is in hand or after it failed, so
    // it never speaks for a queue the page no longer holds
    function clearQueueRollup() {
        if (!els.queueRollup) return;
        els.queueRollup.textContent = "";
    }

    function renderQueue() {
        if (!state.user) {
            els.queueList.innerHTML = "";
            return;
        }
        // claim filter mirrors the ra sidebar's assigned/unassigned split
        const claimFilter = els.queueClaimFilter?.value || "";
        const visibleQueue = state.queue.filter((row) => {
            if (claimFilter === "mine") return Boolean(row.review_claimed_by_me);
            if (claimFilter === "unclaimed") return !row.review_claimant_label;
            return true;
        });
        if (visibleQueue.length === 0) {
            // one line and one action: the filter case clears the filter,
            // the empty queue refreshes it
            els.queueList.innerHTML = claimFilter
                ? `<div class="state-empty"><strong>No tasks in this queue for this filter.</strong><button type="button" class="primary" id="queueShowAll">Show all tasks</button></div>`
                : `<div class="state-empty"><strong>Nothing in this queue.</strong><button type="button" id="queueRefreshEmpty">Refresh</button></div>`;
            document.getElementById("queueShowAll")?.addEventListener("click", () => {
                if (els.queueClaimFilter) els.queueClaimFilter.value = "";
                renderQueue();
            });
            document.getElementById("queueRefreshEmpty")?.addEventListener("click", () => loadQueue());
            return;
        }
        const taskButton = (row) => {
            const { task, latestDraft, latestReview, latestAgentReview } = row;
            const opinions = Number(task.extra_opinions_required || 0);
            return `
            <button class="task-button ${state.selected?.task?.task_id === task.task_id ? "active" : ""}"
                type="button"
                data-task-id="${escapeHtml(task.task_id)}">
                <span class="task-row-head">${statePillHtml(presentRow(task, latestReview))}${reopenFlagPillHtml(task)}<strong>${escapeHtml(task.name)}</strong></span>
                <span class="muted">${escapeHtml(taskSubtitle(task))}</span>
                <span class="pill-row">${taskPills(task, latestDraft, latestAgentReview, latestReview, { stateLeads: true })}</span>
                ${row.review_claimant_label ? `<span class="muted">Claimed by ${row.review_claimed_by_me ? "you" : escapeHtml(row.review_claimant_label)}</span>` : ""}
                ${row.submitted_by_me ? `<span class="muted">Your submission — another reviewer must decide</span>` : ""}
                ${opinions ? `<span class="muted">Second opinion requested (${opinions})</span>` : ""}
            </button>
        `;
        };
        const groupBy = els.queueGroupBy?.value || "";
        if (!groupBy) {
            els.queueList.innerHTML = visibleQueue.map(taskButton).join("");
        } else {
            // group by the submitting contributor or the last reviewer, with
            // named groups alphabetical and unattributed rows at the end
            const sentinel = groupBy === "contributor" ? "No submission on record" : "Not yet reviewed";
            const labelOf = (row) => (groupBy === "contributor" ? row.contributor_label : row.reviewer_label) || sentinel;
            const groups = new Map();
            visibleQueue.forEach((row) => {
                const label = labelOf(row);
                if (!groups.has(label)) groups.set(label, []);
                groups.get(label).push(row);
            });
            const named = [...groups.keys()].filter((label) => label !== sentinel).sort();
            const rest = groups.has(sentinel) ? [sentinel] : [];
            els.queueList.innerHTML = [...named, ...rest]
                .map((label) => `
                    <div class="queue-group-header">${escapeHtml(label)} <span class="muted">(${groups.get(label).length})</span></div>
                    ${groups.get(label).map(taskButton).join("")}
                `)
                .join("");
        }
        els.queueList.querySelectorAll(".task-button").forEach((button) => {
            button.addEventListener("click", () => selectTask(button.dataset.taskId));
        });
    }

    async function selectTask(taskId, { fromMap = false } = {}) {
        const row = state.queue.find((entry) => entry.task.task_id === taskId);
        if (!row) return;
        state.selected = row;
        const token = ++state.selectionToken;
        const isCurrent = () => state.selectionToken === token && state.selected === row;
        // the map flies to a queue pick; a marker click already sits there
        reviewMap?.select(taskId, { fly: !fromMap });
        if (fromMap) els.detailPanel?.scrollIntoView({ block: "start", behavior: "smooth" });
        state.drafts = [];
        state.historicalClaims = [];
        state.events = [];
        state.attachments = [];
        state.sharedSource = null;
        state.agentAgreementChoice = null;
        state.occupancy = null;
        state.reviewSnapshot = null;
        state.reviewSnapshotError = "";
        state.content = null;
        state.judgments = [];
        state.judgmentsError = "";
        // held in the closure until the load proves current, so a failed
        // read for an abandoned selection never marks the displayed task
        let judgmentsError = "";
        renderQueue();
        renderDetail(true);
        try {
            // the rows, then the snapshot the decision form will submit for
            // the task's current draft; the panels render from that snapshot
            // (review finding 2026-09-12), never from the queue row cached at
            // queue load or from rows that may already differ. every await
            // is guarded: a load the reviewer has moved on from resolves to
            // null and writes nothing (PowReviewSnapshotContent.loadSelection)
            const loaded = await window.PowReviewSnapshotContent.loadSelection({
                taskId,
                queueRow: row,
                isCurrent,
                fetchRows: async (id) => {
                    const [drafts, historicalClaims, events, attachments] = await Promise.all([
                        client.listTaskEvidence({ taskId: id, limit: 20 }),
                        client.listTaskHistoricalClaims({ taskId: id, limit: 100 }),
                        client.getTaskEvents({ taskId: id, limit: 50 }),
                        // deployments without a bucket simply show no files section
                        client.listTaskAttachments({ taskId: id }).catch(() => []),
                    ]);
                    return { drafts, historicalClaims, events, attachments };
                },
                fetchSnapshot: (id, evidenceDraftId) => client.getReviewSnapshot({ taskId: id, evidenceDraftId, includeJudgments: true }),
                // the bound snapshot supplies full rows in the same response;
                // fall back only when that response has no display field.
                fetchJudgments: (id) => client.listJudgmentsForTaskPlace({ taskId: id }).catch((error) => {
                    judgmentsError = (error && error.message) || "unknown error";
                    return [];
                }),
            });
            if (loaded === null) return;
            const content = loaded.content;
            state.reviewSnapshot = loaded.snapshot;
            state.reviewSnapshotError = loaded.snapshotError;
            state.attachments = loaded.attachments;
            state.judgments = loaded.judgments;
            state.judgmentsError = Array.isArray(loaded.snapshot?.displayed_judgments) ? "" : judgmentsError;
            state.content = content;
            state.drafts = content.drafts;
            state.historicalClaims = content.historicalClaims;
            state.events = content.events;
            state.sharedSource = null;
            // a draft citing the shared register shows the register row and
            // how many other entries cite it (visible to all collaborators)
            const draftWithSource = content.draft;
            if (draftWithSource?.source_id) {
                try {
                    const [register, citing] = await Promise.all([
                        client.getSource({ sourceId: draftWithSource.source_id }),
                        client.listDraftsCitingSource({ sourceId: draftWithSource.source_id }),
                    ]);
                    if (!isCurrent()) return;
                    state.sharedSource = register
                        ? { ...register, cited_by: (citing || []).length }
                        : null;
                } catch (error) {
                    if (!isCurrent()) return;
                    state.sharedSource = null;
                }
            }
            renderDetail(false);
        } catch (error) {
            if (!isCurrent()) return;
            renderDetail(false, error.message || "Could not load task details.");
        }
    }

    // the panels' inputs (review finding 2026-09-12): from the snapshot
    // content once loaded; before that, from the queue row, under the
    // loading banner, with acceptance blocked until the snapshot is held
    function currentTask() {
        return state.content?.task || state.selected?.task || null;
    }

    function currentDraft() {
        if (state.content) return state.content.draft;
        return state.selected?.latestDraft || state.drafts[0] || null;
    }

    function currentReview() {
        if (state.content) return state.content.latestReview;
        return state.selected?.latestReview || null;
    }

    function currentAgentReview() {
        if (state.content) return state.content.latestAgentReview;
        return state.selected?.latestAgentReview || null;
    }

    function renderEmptyDetail(message) {
        els.detailPanel.innerHTML = `<div class="panel"><div class="state-empty"><strong>${escapeHtml(message)}</strong></div></div>`;
    }

    // "no building here now" is one action for one fact (a rapid "used to
    // exist here, but no longer does" answer routes to it); when the author
    // recorded periods, say so
    function actionLabel(draft) {
        if (!draft) return "";
        if (draft.action !== "no_building_present") return draft.action;
        const periods = (state.occupancy?.occupancies || []).filter((row) => row.parent_evidence_draft_id === draft.evidence_draft_id && row.claim_status !== "superseded").length;
        return `No building here now${periods ? " — the RA recorded when it stood and was used" : ""}`;
    }

    function renderDetail(loading = false, errorMessage = "") {
        const row = state.selected;
        if (!row) {
            renderEmptyDetail(state.user ? "Select a task from the queue." : "Sign in, then select a task from the queue.");
            return;
        }

        const task = currentTask();
        const draft = currentDraft();
        const review = currentReview();
        const agentReview = currentAgentReview();
        const locationAssertion = task.initial_location_assertion || null;
        // revise-with-evidence lane: the reporter's framing and the record's
        // own point travel on the task, beside the observation they filed
        const issueReport = task.source_context?.issue_report || null;
        const issueCheck = (task.automated_checks || []).find(check => check?.check_id === "ra_issue_report") || null;
        const coordinates = Array.isArray(task.geometry?.coordinates)
            ? `${task.geometry.coordinates[1]}, ${task.geometry.coordinates[0]}`
            : "";

        els.detailPanel.innerHTML = `
            <section class="panel">
                <h2>${escapeHtml(task.name)}</h2>
                <p class="muted">${escapeHtml(task.task_brief || "")}</p>
                <div class="pill-row">${taskPills(task, draft, agentReview, review)}</div>
                ${loading ? `<div class="status">Loading evidence and task history...</div>` : ""}
                ${errorMessage ? `<div class="status error">${escapeHtml(errorMessage)}</div>` : ""}
                ${review ? `
                    <div class="status">
                        Last review decision: <strong>${escapeHtml(decisionLabel(review.decision_status))}</strong>
                        ${review.rejection_kind ? `<br><span class="state-pill tone-broken">${escapeHtml(rejectionPillText(review.rejection_kind, review.criteria_assessment))}</span>${review.rejection_kind === "criteria_not_met" ? `<br><span class="muted">${escapeHtml(CRITERIA_REJECTION_CAVEAT)}</span>` : ""}` : ""}
                        ${review.location_outcome ? `<br>Location ruling: ${escapeHtml(locationOutcomeLabel(review.location_outcome))}` : ""}
                        ${review.identity_decision ? `<br>Identity: ${escapeHtml(identityLabel(review.identity_decision))}` : ""}
                        ${Array.isArray(review.linked_site_ids) && review.linked_site_ids.length > 0 ? `<br>Linked place: ${review.linked_site_ids.map((id) => escapeHtml(id)).join(", ")}` : ""}
                        ${Array.isArray(review.rulings_cited) && review.rulings_cited.length > 0 ? `<br>Rulings cited: ${review.rulings_cited.map((id) => {
                            const ruling = (window.PowRulingRegister?.RULINGS || []).find((entry) => entry.ruling_id === id);
                            return `${escapeHtml(id)}${ruling?.status === "proposed" ? ` <span class="badge-proposed" title="Proposed on ${escapeHtml(ruling.date)}; not yet ruled">Proposed rule</span>` : ""}`;
                        }).join(", ")}` : ""}
                        ${review.decision_note ? `<br>${escapeHtml(review.decision_note)}` : ""}
                    </div>
                ` : ""}
            </section>

            <div class="detail-grid">
                <section class="panel">
                    <h3>Task</h3>
                    ${renderFieldGrid([
                        ["Task id", task.task_id],
                        ["Batch", task.batch_id],
                        ["Task type", task.task_type],
                        ["Matched current site id", task.matched_current_site_id],
                        ["Candidate site id", task.candidate_site_id],
                        ["Matched OSM id", task.matched_osm_id],
                        ["OSM object type", task.osm_object_type],
                        ["Address", task.address],
                        ["Locality", task.locality],
                        [locationAssertion?.mode === "approximate_area" ? "Approximate-area centre" : "Coordinates", coordinates],
                        ["Location contract", locationAssertion?.contract_version],
                        ["Location representation", locationAssertion ? human(locationAssertion.mode) : undefined],
                        ["Location basis", locationAssertion ? human(locationAssertion.basis) : undefined],
                        ["Uncertainty radius", locationAssertion?.uncertainty_radius_m !== undefined ? `${locationAssertion.uncertainty_radius_m} m` : undefined],
                        ["Location grade", locationAssertion && window.PowLocationAssertion
                            ? window.PowLocationAssertion.gradeLabel({ mode: locationAssertion.mode, uncertaintyRadiusM: locationAssertion.uncertainty_radius_m })
                            : undefined],
                        ["Location confidence", locationAssertion?.confidence],
                        ["Contributor confirmed", locationAssertion?.contributor_confirmed ? "yes" : undefined],
                        ["Retained location wording", locationAssertion?.source_wording],
                        ["Probably the same place as", probableSameAsSummary(task)],
                    ])}
                </section>
                <section class="panel">
                    <h3>Open source links</h3>
                    <p class="muted">The same links the contributor had: check the place in Street View, Google Maps and OpenStreetMap. The OSM edit history has its own card below.</p>
                    ${sourceLinksHtml(task)}
                </section>
                ${issueReport ? `
                    <section class="panel">
                        <h3>Issue report</h3>
                        ${renderFieldGrid([
                            ["Issue type", issueCheck ? human(issueCheck.suggested_action) : undefined],
                            ["Reporter's note", issueCheck?.message],
                            ["Evidence lane", issueReport.evidence_lane ? human(issueReport.evidence_lane) : "flag only"],
                            ["Record's original point", Array.isArray(issueReport.original_point)
                                ? `${issueReport.original_point[1]}, ${issueReport.original_point[0]}`
                                : undefined],
                            ["Pin moved from the record", Array.isArray(issueReport.original_point) && Array.isArray(task.geometry?.coordinates)
                                ? (distanceMetres(issueReport.original_point, task.geometry.coordinates) < 1 ? "no" : `yes, about ${Math.round(distanceMetres(issueReport.original_point, task.geometry.coordinates))} m`)
                                : undefined],
                            ["Reported source", issueReport.source_title],
                            ["Reported source URL", issueReport.source_url],
                        ])}
                    </section>
                ` : ""}
                ${task.osm_object_type && task.matched_osm_id ? `
                    <section class="panel">
                        <h3>OSM history</h3>
                        <div id="reviewOsmHistory" class="osm-history-host"></div>
                    </section>
                ` : ""}

                <section class="panel">
                    <h3>Source</h3>
                    ${draft ? renderFieldGrid([
                        ["Source title", draft.source_title],
                        ["Source type", draft.source_type],
                        ["Provider", draft.provider],
                        ["URL or file", draft.source_url_or_file],
                        ["Source date", draft.source_date_or_capture_date],
                        ["Shared source", state.sharedSource
                            ? `${state.sharedSource.title}${state.sharedSource.created_by_initials ? ` — added by ${state.sharedSource.created_by_initials}` : ""}`
                            : undefined],
                        ["Locator in source", draft.source_locator],
                        ["Shared source licence", state.sharedSource?.licence],
                        ["Cited by", state.sharedSource
                            ? `${state.sharedSource.cited_by} entr${state.sharedSource.cited_by === 1 ? "y" : "ies"} across the project`
                            : undefined],
                        ["Address found", draft.address_raw],
                        ["Locality found", draft.locality_raw],
                        ["Address note", draft.address_change_note],
                        ["Licence flag", draft.licence_flag],
                        ["Privacy flag", draft.privacy_flag],
                    ]) : `<p class="muted">No evidence draft is attached.</p>`}
                </section>
            </div>

            <div class="detail-grid">
                <section class="panel">
                    <h3>Evidence summary</h3>
                    ${draft ? renderFieldGrid([
                        ["Action", actionLabel(draft)],
                        ["Starting source wording", task.source_context?.survey?.religion_as_given || task.source_context?.denomination],
                        ["Starting project taxonomy code", task.source_context?.denomination_code || task.source_context?.survey?.denomination_code],
                        ["Exact observed or reported label", draft.denomination_or_tradition_raw],
                        ["Label supplied by", draft.denomination_label_basis],
                        ["Relation to project record", draft.denomination_relation],
                        ["Current observation", draft.current_observation_status],
                        ["Observation basis", draft.current_observation_basis],
                        ["Existence status", draft.existence_status],
                        ["Worship-use status", draft.worship_use_status],
                        ["Assessment confidence", draft.assessment_confidence],
                        ["Match confidence", draft.match_confidence],
                        ["Geocoding confidence", draft.geocoding_confidence],
                        [["guided_observation_v1", "rapid_current_v1"].includes(draft.observation_contract_version) ? "Direct observation" : "Legacy evidence note", draft.evidence_note],
                        ["Interpretation", draft.interpretation_note],
                        ["Uncertainty or follow-up", draft.uncertainty_note],
                        ["Observation contract", draft.observation_contract_version],
                        ["Source notes", draft.source_notes],
                    ]) : `<p class="muted">No evidence draft is attached.</p>`}
                </section>

                <section class="panel">
                    <h3>Lifecycle</h3>
                    <p class="muted">A lifecycle event is a dated moment in the place's life as the contributor recorded it: worship beginning, ending, or moving, or the building changing use or being demolished. These are provisional claims about opening, closure, and change dates; they stay distinct from the target-year statuses below, which state whether worship was present in each census year.</p>
                    ${draft ? renderFieldGrid([
                        ["Lifecycle event", draft.lifecycle_event],
                        ["Lifecycle date", draft.lifecycle_date],
                        ["Date precision", draft.lifecycle_date_precision],
                        ["Lifecycle note", draft.lifecycle_note],
                        ["Related ids or note", draft.related_ids_or_note],
                    ]) : `<p class="muted">No lifecycle fields recorded.</p>`}
                </section>
            </div>

            <section class="panel">
                <h3>Target-year statuses</h3>
                ${draft ? targetYearTable(draft.target_year_statuses, draft.target_year_evidence, draft.target_year_confidence) : `<p class="muted">No target-year statuses recorded.</p>`}
                ${draft?.target_year_entry_reason ? `<p class="muted">Set by hand because: ${escapeHtml(draft.target_year_entry_reason)}</p>` : ""}
            </section>

            <div id="occupancyPanelHost"></div>

            <section class="panel">
                <h3>Known history claims</h3>
                ${state.historicalClaims.length === 0
                    ? `<p class="muted">No separate historical claims recorded.</p>`
                    : state.historicalClaims.map((claim, index) => `
                        <details${index === 0 ? " open" : ""}>
                            <summary>${escapeHtml(human(claim.claim_kind))} — ${escapeHtml(claim.claim_text)}</summary>
                            ${renderFieldGrid([
                                ["Claim status", claim.claim_status],
                                ["Contract", claim.contract_version],
                                ["Temporal form", claim.claim_timing],
                                ["Evidence reference date", claim.reference_date],
                                ["Reference-date basis", claim.reference_date_basis],
                                ["Earliest supported date", claim.earliest_supported_date],
                                ["Latest supported date", claim.latest_supported_date],
                                ["Open through reference date", claim.continues_through_observation ? "yes" : "no"],
                                ["Confidence", claim.confidence],
                                ["Confidence basis", claim.confidence_basis],
                                ["Source or informant basis", claim.source_basis],
                                ["Source title or description", claim.source_title],
                                ["Source reference", claim.source_reference],
                                ["Retained source wording or account", claim.source_account],
                                ["Uncertainty", claim.uncertainty_note],
                                ["Privacy flag", claim.privacy_flag],
                            ])}
                        </details>
                    `).join("")}
                <p class="muted">These provisional claims remain distinct evidence for review. They do not fill target-year states or become accepted events automatically.</p>
            </section>

            <section class="panel">
                <h3>Evidence files</h3>
                ${state.attachments.length === 0
                    ? `<p class="muted">No photos or documents were added for this task.</p>`
                    : state.attachments.map((file) => `
                        <p>
                            ${escapeHtml(file.content_type === "application/pdf" ? "PDF" : "Photo")}
                            · ${Math.max(1, Math.round(file.byte_size / 1024))} KB
                            ${file.caption ? `— ${escapeHtml(file.caption)}` : ""}
                            <button type="button" class="secondary attachment-open" data-attachment-id="${escapeHtml(file.attachment_id)}">Open</button>
                        </p>
                    `).join("")}
            </section>

            ${confidencePanelHtml()}

            ${window.PowAgentReviewPanel ? window.PowAgentReviewPanel.panelHtml(agentReview) : ""}

            <section class="panel decision-panel">
                <h3>Review decision</h3>
                <div id="reviewSnapshotHost"><p class="muted">Loading review snapshot...</p></div>
                ${decisionForm(task, draft)}
            </section>

            <section class="panel">
                <h3>Generated wide row</h3>
                <details>
                    <summary>Show exported evidence fields</summary>
                    ${wideRowDetails(draft)}
                </details>
            </section>

            <section class="panel">
                <h3>Task history</h3>
                ${state.events.length === 0
                    ? `<p class="muted">No task events loaded.</p>`
                    : state.events.map((event) => `
                        <details>
                            <summary>${escapeHtml(formatDateTime(event.occurred_at))} | ${escapeHtml(event.event_type)}</summary>
                            <pre>${escapeHtml(JSON.stringify(event, null, 2))}</pre>
                        </details>
                    `).join("")}
            </section>
        `;
        window.PowSourceLinks?.bind(els.detailPanel);
        // osm edit history for the matched object (jb 2026-09-02): fetched
        // on demand from the public osm api, cached per object per session
        if (task.osm_object_type && task.matched_osm_id && window.PowOsmHistory) {
            window.PowOsmHistory.loadInto(document.getElementById("reviewOsmHistory"), task.osm_object_type, task.matched_osm_id);
        }
        // occupancy periods and derived census years, fetched once the
        // detail is settled; the panel stays empty for tasks without periods
        if (!loading) {
            loadOccupancyPanel(task);
        }
        // the snapshot the decision form will submit (pi ruling 2026-09-11),
        // already fetched by selectTask and the source of the panels above
        renderSnapshotHost(draft, loading);
        const form = document.getElementById("reviewDecisionForm");
        if (form) {
            wireDecisionForm(form);
            form.addEventListener("submit", submitDecision);
            if (!loading) loadIdentityPassages(form, task, draft);
        }
        wireClaimControls(task);
        wireRevertReopen(task);
        wireConfidencePanel(task);
        wireAgentReviewPanel(form, agentReview);
        // evidence files open through a fresh short-lived url per click —
        // nothing in the page holds a durable link to the private bucket
        els.detailPanel.querySelectorAll(".attachment-open").forEach((button) => {
            button.addEventListener("click", async () => {
                button.disabled = true;
                try {
                    const grant = await client.requestAttachmentView({ attachmentId: button.dataset.attachmentId });
                    window.open(grant.view_url, "_blank", "noopener");
                } catch (error) {
                    button.textContent = "Could not open";
                } finally {
                    button.disabled = false;
                }
            });
        });
    }

    // the snapshot the decision form shows and submits (pi ruling
    // 2026-09-11): selectTask fetches it with the task and the panels render
    // from it; the server refuses a stale one, after which the whole task is
    // reloaded (reloadSelectedTask below)
    function renderSnapshotHost(draft, loading) {
        const host = document.getElementById("reviewSnapshotHost");
        if (!host) return;
        if (loading) {
            host.innerHTML = `<p class="muted">Loading review snapshot...</p>`;
            return;
        }
        if (state.reviewSnapshot) {
            renderReviewSnapshot(state.reviewSnapshot);
            return;
        }
        if (!draft) {
            host.innerHTML = `<p class="muted">No evidence draft on this task; a decision here carries no review snapshot.</p>`;
            return;
        }
        // a failure of unknown cause stays open with a retry, never a dead
        // end: the retry re-reads the task in full
        host.innerHTML = `<div class="state-banner tone-broken"><span>Could not load the review snapshot: ${escapeHtml(state.reviewSnapshotError || "unknown error")}. The panels show the evidence as fetched separately; the snapshot is needed before accepting for export.</span><button type="button" class="primary" id="retrySnapshot">Retry</button></div>`;
        document.getElementById("retrySnapshot")?.addEventListener("click", () => {
            const id = state.selected?.task?.task_id;
            if (id) selectTask(id);
        });
    }

    // after a stale-snapshot refusal the selected task is re-read in full
    // (review finding 2026-09-12): refetching the snapshot line alone left
    // the evidence, claims, and review panels showing the content the
    // refused decision was made on, while the next click would have sent
    // the refetched hash. the queue is reloaded first so the row's latest
    // draft and review are current, then the task is selected again, which
    // re-renders every panel and fetches the snapshot; the server's message
    // is repeated on the fresh form
    async function reloadSelectedTask(taskId, notice) {
        await loadQueue();
        if (!state.queue.some((entry) => entry.task.task_id === taskId)) {
            state.selected = null;
            renderEmptyDetail(`${notice} The task is no longer in this queue; change the queue status to find it.`);
            return;
        }
        await selectTask(taskId);
        const statusText = document.getElementById("decisionStatusText");
        if (statusText && state.selected?.task?.task_id === taskId) {
            // the banner carries the reason and one control; the reload has
            // already happened, so the control re-reads once more on demand
            statusText.className = "state-banner tone-act";
            statusText.innerHTML = `<span>Reloaded after a stale snapshot: ${escapeHtml(notice)} Check the evidence again before deciding.</span><button type="button" class="primary" id="reloadTaskAgain">Reload again</button>`;
            document.getElementById("reloadTaskAgain")?.addEventListener("click", () => selectTask(taskId));
        }
    }

    function renderReviewSnapshot(snapshot) {
        const host = document.getElementById("reviewSnapshotHost");
        if (!host || !snapshot) return;
        const hashPrefix = String(snapshot.snapshot_hash || "").slice(0, 12);
        const versionHash = snapshot.snapshot?.draft?.evidence_version_hash;
        const versionText = versionHash
            ? `<span title="${escapeHtml(versionHash)}">${escapeHtml(versionHash.slice(0, 12))}</span>`
            : "no version (pre-contract)";
        const s = snapshot.summary || {};
        host.innerHTML = `
            <p class="muted">
                <strong>Review snapshot</strong>
                <span title="${escapeHtml(snapshot.snapshot_hash || "")}">${escapeHtml(hashPrefix)}</span>
                · draft ${escapeHtml(s.draft_status || "")}
                · evidence version ${versionText}
                · decisions ${s.review_decisions ?? 0}, events ${s.task_events ?? 0}, agent reviews ${s.agent_reviews ?? 0},
                claims ${s.historical_claims ?? 0}, periods ${s.site_occupancies ?? 0},
                derived states ${s.derived_states ?? 0}, locations ${s.derived_locations ?? 0}, functions ${s.derived_functions ?? 0}.
                The task, evidence, events, claims and recorded judgments on this page are rendered from this snapshot.
            </p>
        `;
    }

    // occupancy panel (jb 2026-09-02, docs/development/occupancy-build-brief-2026-09-02.md
    // section 5): the drawn interval per parent draft, the derived year rows
    // with their rules in words, per-year confirm / override / reject, the
    // event trail, and a scatter of the periods' points. loads into its host
    // after the detail renders and re-renders alone after each decision.
    // definition 0.1.7: each parent draft's community-use links with the
    // community each is matched to; a failed read leaves the lanes unnamed
    async function loadCommunityLinks(task, occupancies) {
        const parents = [...new Set(occupancies.filter((row) => row.claim_status === "submitted").map((row) => row.parent_evidence_draft_id))];
        const out = {};
        if (typeof client.request !== "function") return out;
        await Promise.all(parents.map(async (parentId) => {
            try {
                out[parentId] = await client.request("query", "communities:listDraftCommunityLinks", { taskId: task.task_id, parentDraftId: parentId }) || [];
            } catch {
                out[parentId] = [];
            }
        }));
        return out;
    }

    // one lane per community above the census strip (definition 0.1.7)
    function linkLanesHtml(presence, links) {
        const occ = window.PowOccupancyReview;
        if (!occ?.linkLanes) return "";
        const lanes = occ.linkLanes(presence, links);
        if (lanes.length === 0) return "";
        return `
            <div class="link-lanes" role="group" aria-label="Each community's status by census year">
                <strong>Communities by census year</strong>
                <div class="muted status-key">${["present", "absent", "uncertain", "unknown"].map((status) => `<span class="status-key-item"><span aria-hidden="true">${escapeHtml(occ.statusGlyph(status))}</span> ${escapeHtml(occ.statusLabel(status))}</span>`).join(" ")}</div>
                ${lanes.map((lane) => `
                    <div class="link-lane">
                        <span class="link-lane-name">${escapeHtml(lane.label)}</span>
                        <span class="link-lane-years">${lane.years.map((cell) => {
                            const status = cell.status === "in_use" ? "present" : cell.status === "not_in_use" ? "absent" : cell.status;
                            return `<span class="pill ${occ.statusPillClass(status, "")}" title="${escapeHtml(occ.linkStatusLabel(cell.status))}${cell.basis === "bridged" ? ", bridged" : ""}"><span aria-hidden="true">${escapeHtml(occ.statusGlyph(status))}</span> ${cell.year}<span class="visually-hidden"> ${escapeHtml(occ.linkStatusLabel(cell.status))}</span></span>`;
                        }).join("")}</span>
                    </div>
                `).join("")}
            </div>
        `;
    }

    // a claim of ruin, destruction or other use covering a year in use
    function claimInUseWarningHtml(claims, presence) {
        const contract = window.PowHistoricalClaim;
        const occ = window.PowOccupancyReview;
        if (!contract?.claimsConflictingWithInUse || !occ) return "";
        const inUse = presence.filter((row) => occ.effectiveStatus(row) === "present").map((row) => row.target_year);
        const found = contract.claimsConflictingWithInUse(claims, inUse);
        if (found.length === 0) return "";
        return `<div class="review-warning">${escapeHtml(contract.CLAIM_IN_USE_WARNING)} ${found.map(({ claim, years }) => `${escapeHtml(claim.claim_text || claim.value_code || claim.claim_kind)} (${years.join(", ")})`).join("; ")}.</div>`;
    }

    // how a community joins this place: its grouping basis, organising body
    // and space as the contributor recorded them. a basis left not sure
    // waits for the reviewer, and acceptance is refused until it is settled
    function groupingLineHtml(link) {
        const vocab = window.PowStatusVocabulary;
        const parts = [];
        if (link.grouping_basis) parts.push(`Grouping: ${vocab ? vocab.label("GROUPING_BASIS", link.grouping_basis) : link.grouping_basis}`);
        if (link.organising_body_label) parts.push(`organising body: ${link.organising_body_label}`);
        if (link.space_label) parts.push(`space: ${link.space_label}`);
        if (parts.length === 0) return "";
        const unsettled = link.grouping_basis === "uncertain";
        return `<div class="${unsettled ? "review-warning" : "muted"}">${escapeHtml(parts.join(" · "))}${unsettled ? `. ${escapeHtml(UNCERTAIN_GROUPING_REFUSAL)}` : ""}</div>`;
    }

    // one row per community-use link: the matched community, or "Match an
    // existing community" and "Record as a new community"
    function communityRowsHtml(parentId, links, isAuthor) {
        const named = links.filter((link) => link.link_id);
        if (named.length === 0) return "";
        const vocab = window.PowStatusVocabulary;
        const typeOptions = vocab ? vocab.options("COMMUNITY_TYPE") : [["congregation", "Congregation"], ["resident_religious_community", "Resident religious community"], ["kin_group", "Kin group"], ["served_population", "Population on whose behalf worship is conducted"]];
        return `
            <div class="community-links">
                <strong>Communities</strong>
                ${named.map((link) => {
                    const id = `${parentId}-${link.link_id}`.replace(/[^A-Za-z0-9_-]/g, "_");
                    return `
                        <div class="community-link-row" data-parent="${escapeHtml(parentId)}" data-link-id="${escapeHtml(link.link_id)}">
                            <div>${escapeHtml(link.community_label || "Community not named")}${link.community ? ` · matched to <strong>${escapeHtml(link.community.name)}</strong> (${escapeHtml(vocab ? vocab.label("COMMUNITY_TYPE", link.community.community_type) : link.community.community_type)})` : " · not matched"}</div>
                            ${groupingLineHtml(link)}
                            ${isAuthor ? "" : `
                                <details>
                                    <summary>${link.community ? "Change the community" : "Match or record the community"}</summary>
                                    <label for="communitySearch-${id}">Match an existing community</label>
                                    <input id="communitySearch-${id}" type="search" maxlength="200" value="${escapeHtml(link.community_label || "")}" data-community-search>
                                    <button type="button" class="secondary" data-community-action="search">Search names and other names</button>
                                    <div class="community-results" aria-live="polite"></div>
                                    <div class="community-new" role="group" aria-labelledby="communityNew-${id}">
                                        <strong id="communityNew-${id}">Record as a new community</strong>
                                        <label for="communityType-${id}">Type</label>
                                        <select id="communityType-${id}" data-community-type>${typeOptions.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}</select>
                                        <label for="communityName-${id}">Name</label>
                                        <input id="communityName-${id}" type="text" maxlength="200" value="${escapeHtml(link.community_label || "")}" data-community-name>
                                    </div>
                                    <button type="button" class="secondary" data-community-action="record">Record and match</button>
                                    <div class="community-status muted" aria-live="polite"></div>
                                </details>
                            `}
                        </div>
                    `;
                }).join("")}
            </div>
        `;
    }

    async function loadOccupancyPanel(task, message = "", messageKind = "ok") {
        const host = document.getElementById("occupancyPanelHost");
        if (!host || !window.PowOccupancyReview) return;
        try {
            const [occupancies, derived] = await Promise.all([
                client.listTaskOccupancies({ taskId: task.task_id, limit: 200 }),
                client.listDerivedStates({ taskId: task.task_id }),
            ]);
            // the reviewer may have moved on while the fetch was in flight
            if (state.selected?.task?.task_id !== task.task_id) return;
            state.occupancy = {
                occupancies: occupancies || [],
                derived: derived || { presence: [], locations: [], events: [] },
                links: await loadCommunityLinks(task, occupancies || []),
            };
            if (state.selected?.task?.task_id !== task.task_id) return;
        } catch (error) {
            if (state.selected?.task?.task_id !== task.task_id) return;
            state.occupancy = null;
            host.innerHTML = `
                <section class="panel occupancy-panel">
                    <h3>Occupancy and derived years</h3>
                    <div class="status error">${escapeHtml(error.message || "Could not load the occupancy periods.")}</div>
                </section>
            `;
            return;
        }
        renderOccupancyPanel(task, message, messageKind);
    }

    function occupancyTaskPoint(task) {
        const coordinates = task.geometry?.coordinates;
        if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
        return { latitude: Number(coordinates[1]), longitude: Number(coordinates[0]) };
    }

    // the inline svg interval: census bands and ticks along the top, one row
    // per period with a solid core, dashed uncertainty windows, an open fade
    // past a still-active anchor, and the anchor marker
    function occupancyBarSvg(segments, targetYears, key) {
        const occ = window.PowOccupancyReview;
        const g = occ.barGeometry(segments, targetYears, { width: 640, rowHeight: 22, top: 18 });
        const barH = 10;
        const fadeId = `obFade-${key}`;
        const width = (pair) => Math.max(1, pair.x2 - pair.x1);
        const ticks = g.ticks.map((tick) => `
            <rect class="ob-band" x="${tick.x1.toFixed(1)}" y="${g.top - 4}" width="${width(tick).toFixed(1)}" height="${(g.height - g.top).toFixed(1)}"></rect>
            <line class="ob-tick" x1="${tick.x.toFixed(1)}" y1="${g.top - 4}" x2="${tick.x.toFixed(1)}" y2="${g.height - 2}"></line>
            <text class="ob-tick-label" x="${tick.x.toFixed(1)}" y="11" text-anchor="middle">${tick.year}</text>
        `).join("");
        const bars = g.bars.map((bar) => {
            const cy = bar.y + g.rowHeight / 2;
            const y = (cy - barH / 2).toFixed(1);
            const parts = [];
            if (bar.startWindow) {
                parts.push(`<rect class="ob-window" x="${bar.startWindow.x1.toFixed(1)}" y="${y}" width="${width(bar.startWindow).toFixed(1)}" height="${barH}"></rect>`);
            }
            if (bar.core) {
                parts.push(`<rect class="ob-core" x="${bar.core.x1.toFixed(1)}" y="${y}" width="${width(bar.core).toFixed(1)}" height="${barH}"></rect>`);
            }
            if (bar.endWindow) {
                parts.push(`<rect class="ob-window" x="${bar.endWindow.x1.toFixed(1)}" y="${y}" width="${width(bar.endWindow).toFixed(1)}" height="${barH}"></rect>`);
            }
            if (bar.open) {
                const x2 = bar.open.x2;
                parts.push(`<rect class="ob-open" fill="url(#${fadeId})" x="${bar.open.x1.toFixed(1)}" y="${y}" width="${width(bar.open).toFixed(1)}" height="${barH}"></rect>`);
                parts.push(`<polygon class="ob-arrow" points="${(x2 - 6).toFixed(1)},${(cy - 5).toFixed(1)} ${x2.toFixed(1)},${cy.toFixed(1)} ${(x2 - 6).toFixed(1)},${(cy + 5).toFixed(1)}"></polygon>`);
            }
            if (bar.asof !== null) {
                parts.push(`<line class="ob-asof" x1="${bar.asof.toFixed(1)}" y1="${(cy - 8).toFixed(1)}" x2="${bar.asof.toFixed(1)}" y2="${(cy + 8).toFixed(1)}"></line>`);
            }
            parts.push(`<text class="ob-label" x="2" y="${(cy + 3.5).toFixed(1)}">${bar.segment_index + 1}</text>`);
            return parts.join("");
        }).join("");
        return `
            <svg class="occupancy-bar" viewBox="0 0 ${g.width} ${g.height}" width="100%" height="${g.height}" role="img" aria-label="Occupancy periods against the census years">
                <defs>
                    <linearGradient id="${fadeId}" x1="0" x2="1" y1="0" y2="0">
                        <stop offset="0" style="stop-color: var(--not-assessed)" stop-opacity="0.85"></stop>
                        <stop offset="1" style="stop-color: var(--not-assessed)" stop-opacity="0.08"></stop>
                    </linearGradient>
                </defs>
                ${ticks}
                ${bars}
            </svg>
        `;
    }

    // the tiny scatter of the periods' points around the task point, used
    // only when no map library is on the page
    function occupancyScatterHtml(segments, taskPoint) {
        const occ = window.PowOccupancyReview;
        if (!taskPoint) return `<p class="muted">This task has no point, so the periods cannot be placed against it.</p>`;
        const s = occ.scatterGeometry(segments, taskPoint, { size: 120, margin: 14 });
        const points = s.points.map((p) => `
            <circle class="os-point${p.approximate ? " approx" : ""}" cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="${p.r.toFixed(1)}"></circle>
            <text class="os-label" x="${(p.cx + 5).toFixed(1)}" y="${(p.cy - 5).toFixed(1)}">${p.segment_index + 1}</text>
        `).join("");
        const legend = s.points.map((p) => {
            const segment = segments.find((row) => row.segment_index === p.segment_index) || {};
            const radius = segment.location_mode === "approximate_area" && Number.isFinite(segment.uncertainty_radius_m)
                ? ` (${Math.round(segment.uncertainty_radius_m)} m radius)`
                : "";
            return `Period ${p.segment_index + 1}: ${p.distance_m === 0 ? "at the pin" : `${p.distance_m} m from the pin`}${radius}`;
        }).join(" · ");
        return `
            <div class="occupancy-scatter-wrap">
                <svg class="occupancy-scatter" viewBox="0 0 ${s.size} ${s.size}" width="${s.size}" height="${s.size}" role="img" aria-label="Period points relative to the task point">
                    <line class="os-axis" x1="${s.centre}" y1="4" x2="${s.centre}" y2="${s.size - 4}"></line>
                    <line class="os-axis" x1="4" y1="${s.centre}" x2="${s.size - 4}" y2="${s.centre}"></line>
                    ${points}
                    <circle class="os-task" cx="${s.centre}" cy="${s.centre}" r="3"></circle>
                </svg>
                <div class="muted occupancy-scatter-legend">
                    ${escapeHtml(legend)}
                    ${s.extent_m > 0 ? `<br>Box spans about ±${s.extent_m} m; north is up.` : "<br>All periods sit at the pin."}
                </div>
            </div>
        `;
    }

    function derivedLocationLine(location, segments, taskPoint) {
        const occ = window.PowOccupancyReview;
        const segment = segments.find((row) => row.occupancy_id === location.occupancy_id) || null;
        const label = segment ? `period ${segment.segment_index + 1}` : "period";
        const where = segment ? occ.describeLocation(segment, taskPoint) : `${location.latitude}, ${location.longitude}`;
        const status = human(location.location_status).toLowerCase();
        const rule = occ.LOCATION_RULE_TEXT[location.rule_id] || location.rule_id;
        const gap = location.gap_years !== undefined ? `, ${location.gap_years} year${location.gap_years === 1 ? "" : "s"} from the nearest dated bound` : "";
        const overridden = location.override_latitude !== undefined
            ? ` — overridden to ${location.override_latitude}, ${location.override_longitude}${location.override_uncertainty_radius_m !== undefined ? `, ${location.override_uncertainty_radius_m} m radius` : ""}`
            : location.override_uncertainty_radius_m !== undefined
                ? ` — radius overridden to ${location.override_uncertainty_radius_m} m`
                : "";
        return `<div>${escapeHtml(label)}: ${escapeHtml(where)} — <em>${escapeHtml(status)}</em>, ${escapeHtml(rule)}${escapeHtml(gap)}${escapeHtml(overridden)}</div>`;
    }

    // pr-f: the denomination line of a derived year, beside the presence
    // line; its own confirm / override / reject act on the function row
    function derivedFunctionHtml(fn, isAuthor) {
        const occ = window.PowOccupancyReview;
        if (!fn) return `<div class="muted">Denomination: none derived (no function chain recorded).</div>`;
        const label = occ.effectiveLabel(fn);
        const pill = occ.reviewStatePill(fn.review_state);
        const rule = occ.FUNCTION_RULE_TEXT[fn.rule_id] || fn.rule_id;
        const words = fn.derived_status === "stated"
            ? `<strong>${escapeHtml(label || fn.label || "")}</strong>`
            : `uncertain — ${escapeHtml((fn.candidate_labels || []).join(" or "))}`;
        const overriddenFrom = fn.review_state === "reviewer_overridden" && fn.override_label
            ? ` <span class="muted">(derived ${escapeHtml(fn.derived_status === "stated" ? fn.label : (fn.candidate_labels || []).join(" or "))})</span>`
            : "";
        const actions = isAuthor ? "" : `
                <div class="review-actions derived-year-actions derived-function-actions">
                    <button type="button" class="primary" data-fn-action="confirm" ${fn.derived_status !== "stated" ? `disabled title="An uncertain denomination needs an override naming the label, or a rejection."` : ""}>Confirm denomination</button>
                    <button type="button" class="secondary" data-fn-action="override">Override</button>
                    <button type="button" class="danger-outline" data-fn-action="reject">Reject</button>
                </div>
                <div class="derived-function-form-host"></div>`;
        return `
            <div class="derived-year-function" data-fn-year="${fn.target_year}">
                <div>Denomination: ${words} <span class="pill ${pill.cls}">${escapeHtml(pill.label)}</span>${overriddenFrom}</div>
                <div class="muted">${escapeHtml(rule)}.</div>
                ${actions}
            </div>`;
    }

    function functionFormHtml(action, fn) {
        return `
            <form class="derived-year-form decision-form" data-fn-form="${action}">
                ${action === "override" ? `
                <div class="wide">
                    <label>Denomination to write (as the source gives it)</label>
                    <input name="label" type="text" maxlength="256" required value="${escapeHtml(fn.derived_status === "stated" ? fn.label || "" : "")}">
                </div>` : ""}
                <div class="wide">
                    <label>Note (at least 8 characters)</label>
                    <textarea name="note" required minlength="8" placeholder="${action === "override" ? "Why the derived label is wrong and what the source supports." : "Why this derived denomination should not be written."}"></textarea>
                </div>
                <div class="wide review-actions">
                    <button type="submit" class="${action === "override" ? "primary" : "danger"}">${action === "override" ? "Save override" : "Reject this denomination"}</button>
                    <button type="button" class="secondary" data-fn-cancel>Cancel</button>
                    <span class="muted" data-fn-form-status></span>
                </div>
            </form>`;
    }

    // the chain's claims, listed under the periods in chain order
    function chainClaimsHtml(claims) {
        const occ = window.PowOccupancyReview;
        const chain = (claims || [])
            .filter((claim) => claim.chain_id !== undefined && claim.claim_status === "submitted")
            .sort((a, b) => (a.chain_index ?? 0) - (b.chain_index ?? 0));
        if (chain.length === 0) return "";
        return `
            <div class="occupancy-chain">
                <strong>What it was, and how that changed</strong>
                <ol class="occupancy-chain-list">
                    ${chain.map((claim) => `<li>${escapeHtml(claim.claim_text)} <span class="muted">(${escapeHtml(occ.CHAIN_CHANGE_TEXT[claim.chain_change] || claim.chain_change || "")})</span></li>`).join("")}
                </ol>
            </div>`;
    }

    // the gaps a reviewer may bridge in a year: one per link when the
    // derivation reports several, else the one it reports
    function bridgeableGapsOf(presence) {
        if (Array.isArray(presence?.bridgeable_gaps) && presence.bridgeable_gaps.length > 0) return presence.bridgeable_gaps;
        return presence?.bridgeable ? [presence.bridgeable] : [];
    }

    // a community-use link named for a bridge button: the period numbers
    // that carry it
    function linkLabelOf(linkId, segments) {
        const numbers = (segments || []).filter((row) => row.link_id === linkId).map((row) => row.segment_index + 1).sort((a, b) => a - b);
        return numbers.length > 0 ? `periods ${numbers.join(", ")}` : "another community";
    }

    function derivedYearRowHtml(presence, locations, segments, taskPoint, observedStatus, isAuthor, fn) {
        const occ = window.PowOccupancyReview;
        const status = occ.effectiveStatus(presence);
        const reviewPill = occ.reviewStatePill(presence.review_state);
        const statusCls = occ.statusPillClass(status, presence.review_state);
        const overriddenFrom = presence.review_state === "reviewer_overridden" && presence.override_status && presence.override_status !== presence.derived_status
            ? ` <span class="muted">(derived ${escapeHtml(occ.statusLabel ? occ.statusLabel(presence.derived_status) : presence.derived_status)})</span>`
            : "";
        const rule = occ.PRESENCE_RULE_TEXT[presence.rule_id] || presence.rule_id;
        const firings = (presence.segment_rules || []).length > 1
            ? `<div class="muted">${(presence.segment_rules || []).map((f) => {
                const segment = segments.find((row) => row.occupancy_id === f.occupancy_id);
                return `period ${segment ? segment.segment_index + 1 : "?"}: ${escapeHtml(f.status)} — ${escapeHtml(occ.PRESENCE_RULE_TEXT[f.rule_id] || f.rule_id)}`;
            }).join("; ")}</div>`
            : "";
        const yearLocations = locations.filter((row) => row.target_year === presence.target_year);
        const locationHtml = yearLocations.length === 0
            ? `<div class="muted">Location: none proposed.</div>`
            : `<div class="derived-year-locations">Location: ${yearLocations.map((row) => derivedLocationLine(row, segments, taskPoint)).join("")}</div>`;
        const confirmBlocked = occ.confirmBlockedByConflict ? occ.confirmBlockedByConflict(presence) : presence.conflicts_observation;
        const conflict = confirmBlocked
            ? `<div class="review-warning">Conflicts with the observed status for ${presence.target_year}${observedStatus ? ` (observed <strong>${escapeHtml(observedStatus)}</strong>, derived <strong>${escapeHtml(presence.derived_status)}</strong>)` : ""}. Confirm is refused; override with a note or reject.</div>`
            : "";
        const actions = isAuthor
            ? `<div class="muted">You submitted this evidence; another team member must decide its derived years.</div>`
            : `
                <div class="review-actions derived-year-actions">
                    <button type="button" class="primary" data-occ-action="confirm" ${confirmBlocked ? `disabled title="Confirm is refused while the derived state conflicts with an observed status; override with a note or reject."` : ""}>Confirm</button>
                    <button type="button" class="secondary" data-occ-action="override">Override</button>
                    <button type="button" class="danger-outline" data-occ-action="reject">Reject</button>
                </div>
                <div class="derived-year-form-host"></div>
            `;
        return `
            <div class="derived-year-row" data-year="${presence.target_year}">
                <div class="derived-year-head">
                    <strong>${presence.target_year}</strong>
                    <span class="pill ${statusCls}" title="${escapeHtml(occ.statusGloss ? occ.statusGloss(status) : "")}"><span aria-hidden="true">${escapeHtml(occ.statusGlyph ? occ.statusGlyph(status) : "")}</span> ${escapeHtml(occ.statusDetail ? occ.statusDetail(status, presence) : status)}</span>${overriddenFrom}
                    ${status === "present" && !presence.use_level ? `<span class="pill grey">level of use not stated</span>` : ""}
                    ${presence.basis === "bridged" || presence.rule_id === "bridged" ? `<span class="pill grey" title="To undo a bridge, override this year with a note.">bridged${Number.isFinite(presence.gap_years) ? ` across ${presence.gap_years} years` : ""}</span>` : ""}
                    <span class="pill ${reviewPill.cls}">${escapeHtml(reviewPill.label)}</span>
                    ${occ.pendingRederivationText && presence.pending_rederivation ? `<span class="pill amber pending-rederivation" title="Confirm or override to take the newer derivation, or keep this status">${escapeHtml(occ.pendingRederivationText(presence))}</span>` : ""}
                </div>
                ${status === "unknown" || status === "uncertain" ? `<div class="muted status-gloss">${escapeHtml(occ.statusLabel ? occ.statusLabel(status) : status)}: ${escapeHtml(occ.statusGloss ? occ.statusGloss(status) : "")}.</div>` : ""}
                ${!isAuthor && occ.bridgeLabel ? bridgeableGapsOf(presence).map((gap) => `
                    <div class="review-actions derived-year-actions">
                        <button type="button" class="secondary" data-occ-action="bridge" data-link-id="${escapeHtml(gap.link_id)}" data-from-year="${gap.from_year}" data-to-year="${gap.to_year}">${escapeHtml(occ.bridgeLabel(gap))}${bridgeableGapsOf(presence).length > 1 ? ` · ${escapeHtml(linkLabelOf(gap.link_id, segments))}` : ""}</button>
                        <span class="muted">No source covers ${gap.from_year}–${gap.to_year} between two records of one community. Bridge only if you judge worship continued.</span>
                    </div>
                `).join("") : ""}
                <div>Status: ${escapeHtml(rule)}.${status === "present" ? (presence.use_level ? ` Level of use: ${escapeHtml(occ.useLevelLabel ? occ.useLevelLabel(presence.use_level) : presence.use_level)}, confirmed with the status.` : " Level of use not stated: the period carries no frequency, so confirming writes none.") : ""}</div>
                ${firings}
                ${locationHtml}
                ${conflict}
                ${actions}
                ${derivedFunctionHtml(fn, isAuthor)}
            </div>
        `;
    }

    function derivedEventLine(event) {
        const note = event.note ? ` — ${escapeHtml(event.note)}` : "";
        const kind = event.derivation === "function" ? " denomination" : "";
        return `<li><span class="derived-event-time">${escapeHtml(formatDateTime(event.created_at))}</span> ${event.target_year}${kind} ${escapeHtml(event.action)} · ${escapeHtml(event.actor_role || "")}${note}</li>`;
    }

    function renderOccupancyPanel(task, message = "", messageKind = "ok") {
        const host = document.getElementById("occupancyPanelHost");
        const occ = window.PowOccupancyReview;
        if (!host || !occ || !state.occupancy) return;
        const groups = occ.groupByParent(state.occupancy.occupancies);
        if (groups.length === 0) {
            host.innerHTML = "";
            return;
        }
        const derived = state.occupancy.derived;
        const taskPoint = occupancyTaskPoint(task);
        const presenceYears = derived.presence.map((row) => row.target_year);
        const targetYears = Array.isArray(task.target_years) && task.target_years.length > 0
            ? task.target_years
            : [...new Set(presenceYears)];
        const hasLeaflet = typeof window.L !== "undefined" && window.L && typeof window.L.map === "function";

        const groupHtml = groups.map((group, groupIndex) => {
            const parentId = group.parent_evidence_draft_id;
            const parentDraft = state.drafts.find((draft) => draft.evidence_draft_id === parentId) || null;
            const authorId = parentDraft?.created_by || group.created_by;
            const isAuthor = Boolean(state.user?._id) && authorId === state.user._id;
            const presence = derived.presence
                .filter((row) => row.parent_evidence_draft_id === parentId && row.review_state !== "superseded")
                .sort((a, b) => a.target_year - b.target_year);
            const locations = derived.locations
                .filter((row) => row.parent_evidence_draft_id === parentId && row.review_state !== "superseded");
            const functions = (derived.functions || [])
                .filter((row) => row.parent_evidence_draft_id === parentId && row.review_state !== "superseded");
            const parentClaims = (state.historicalClaims || []).filter((claim) => claim.parent_evidence_draft_id === parentId);
            const events = derived.events
                .filter((row) => row.parent_evidence_draft_id === parentId)
                .sort((a, b) => b.created_at - a.created_at);
            const eligible = isAuthor ? [] : occ.confirmAllEligibleYears(presence, locations);
            const eligibleFunctions = isAuthor ? [] : occ.confirmAllEligibleFunctionYears(functions);
            const eligibleWords = [
                eligible.length ? `states ${eligible.join(", ")}` : "",
                eligibleFunctions.length ? `denominations ${eligibleFunctions.join(", ")}` : "",
            ].filter(Boolean).join("; ");
            const observed = parentDraft?.target_year_statuses || {};
            const periodLines = group.segments.map((segment) => `
                <li>
                    <strong>Period ${segment.segment_index + 1}</strong>:
                    ${escapeHtml(occ.describeStart(segment))}; ${escapeHtml(occ.describeEnd(segment))}; ${escapeHtml(occ.describeLocation(segment, taskPoint))}${occ.describeFrequency(segment) ? `; ${escapeHtml(occ.describeFrequency(segment))}` : ""}
                    <span class="muted">(${escapeHtml(segment.confidence)} confidence, ${escapeHtml(human(segment.source_basis).toLowerCase())})</span>
                    ${occ.periodLegalStanding && occ.periodLegalStanding(segment, parentClaims) ? `<span class="muted period-legal-standing">${escapeHtml(occ.periodLegalStanding(segment, parentClaims))}</span>` : ""}
                </li>
            `).join("");
            const groupLinks = state.occupancy.links?.[parentId] || [];
            const lanesHtml = linkLanesHtml(presence, groupLinks);
            const claimWarning = claimInUseWarningHtml(parentClaims, presence);
            const communitiesHtml = communityRowsHtml(parentId, groupLinks, isAuthor);
            const eventList = events.map(derivedEventLine).join("");
            const eventsHtml = events.length === 0
                ? `<p class="muted">No events recorded yet.</p>`
                : events.length > 5
                    ? `<details><summary>${events.length} events</summary><ul class="derived-events">${eventList}</ul></details>`
                    : `<ul class="derived-events">${eventList}</ul>`;
            return `
                <div class="occupancy-parent" data-parent="${escapeHtml(parentId)}">
                    ${groups.length > 1 ? `<h4>${groupIndex === 0 ? "Latest submission" : "Earlier submission"} <span class="muted">${escapeHtml(parentId)}</span></h4>` : ""}
                    ${occupancyBarSvg(group.segments, targetYears, `${groupIndex}`)}
                    <div class="occupancy-key muted">Solid: certain core. Dashed: start or end uncertainty window. Fade with arrow: still active past the marked as-of date. Shaded bands: census years.</div>
                    <ul class="occupancy-periods">${periodLines}</ul>
                    ${claimWarning}
                    ${communitiesHtml}
                    ${chainClaimsHtml(parentClaims)}
                    ${lanesHtml}
                    <div class="derived-year-list">
                        <div class="derived-year-toolbar">
                            <strong>Derived census years</strong>
                            ${eligible.length > 0 || eligibleFunctions.length > 0 ? `<button type="button" class="primary" data-occ-confirm-all ${state.occupancyBusy ? "disabled" : ""}>Confirm all eligible (${eligibleWords})</button>` : ""}
                            ${isAuthor ? `<span class="muted">You submitted this evidence.</span>` : ""}
                        </div>
                        ${presence.length === 0
                            ? `<p class="muted">No census year was derived from these periods.</p>`
                            : presence.map((row) => derivedYearRowHtml(row, locations, group.segments, taskPoint, observed[String(row.target_year)], isAuthor, functions.find((fn) => fn.target_year === row.target_year) || null)).join("")}
                        ${functions.filter((fn) => !presence.some((row) => row.target_year === fn.target_year)).map((fn) => `<div class="derived-year-row" data-year="${fn.target_year}"><div class="derived-year-head"><strong>${fn.target_year}</strong></div>${derivedFunctionHtml(fn, isAuthor)}</div>`).join("")}
                    </div>
                    <div class="derived-trail">
                        <strong>Event trail</strong>
                        ${eventsHtml}
                    </div>
                    ${hasLeaflet ? "" : `<div class="occupancy-map-strip"><strong>Period points</strong>${occupancyScatterHtml(group.segments, taskPoint)}</div>`}
                </div>
            `;
        }).join("");

        host.innerHTML = `
            <section class="panel occupancy-panel">
                <h3>Occupancy and derived years</h3>
                <p class="muted">Derived states are proposals from the recorded periods. Only a confirmation or override writes a census-year status onto the evidence record.</p>
                ${message ? `<div class="status ${escapeHtml(messageKind)}" id="occupancyStatus" aria-live="polite">${escapeHtml(message)}</div>` : `<div id="occupancyStatus" aria-live="polite"></div>`}
                ${groupHtml}
            </section>
        `;
        wireOccupancyPanel(task);
    }

    // the statuses and levels an override may write, in the label table's
    // words; the server accepts each (convex/model.ts)
    const OVERRIDE_STATUS_OPTIONS = window.PowStatusVocabulary ? window.PowStatusVocabulary.options("TARGET_YEAR_STATUS", ["not_assessed"]) : [["present", "In use"], ["absent", "Not in use"], ["uncertain", "Uncertain"], ["unknown", "Unknown"]];
    const OVERRIDE_LEVEL_OPTIONS = window.PowStatusVocabulary ? window.PowStatusVocabulary.options("USE_LEVEL") : [["regular", "regular"], ["intermittent", "intermittent"], ["on_occasion_of_need", "on occasion of need"], ["not_stated", "frequency not stated"]];

    function occupancyFormHtml(action, presence, button) {
        const occ = window.PowOccupancyReview;
        const id = (name) => `occ-${action}-${presence.target_year}-${name}`;
        const placeholder = action === "override"
            ? "Why the derived value is wrong and what the source supports."
            : action === "bridge"
                ? "Why worship continued between the two records."
                : "Why this derived year should not be written.";
        const chosen = button?.dataset?.linkId
            ? bridgeableGapsOf(presence).find((gap) => gap.link_id === button.dataset.linkId && String(gap.from_year) === button.dataset.fromYear)
            : undefined;
        const bridge = action === "bridge" ? chosen || presence.bridgeable : null;
        const noteField = `
            <div class="wide">
                ${bridge ? `<p class="muted">Bridging ${bridge.from_year}–${bridge.to_year} marks those years in use between two records of one community, from different sources, that no source covers. Bridge only if you judge worship continued.</p>` : ""}
                <label for="${id("note")}">Note (at least 8 characters)</label>
                <textarea id="${id("note")}" name="note" required minlength="8" placeholder="${placeholder}"></textarea>
            </div>
        `;
        const statusText = (status) => (occ?.statusLabel ? occ.statusLabel(status) : status);
        const overrideFields = action === "override" ? `
            <div>
                <label for="${id("status")}">Status</label>
                <select id="${id("status")}" name="status">
                    <option value="">Keep derived (${escapeHtml(statusText(presence.pending_rederivation?.derived_status || presence.derived_status))})</option>
                    ${OVERRIDE_STATUS_OPTIONS.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                </select>
            </div>
            <div>
                <label for="${id("level")}">Level of use (when in use)</label>
                <select id="${id("level")}" name="use_level">
                    <option value="">Keep derived (${escapeHtml(occ?.useLevelLabel ? occ.useLevelLabel(presence.use_level || "not_stated") : presence.use_level || "not stated")})</option>
                    ${OVERRIDE_LEVEL_OPTIONS.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                </select>
            </div>
            <div>
                <label for="${id("radius")}">Uncertainty radius (m, optional)</label>
                <input id="${id("radius")}" name="radius" type="number" min="0" step="1" placeholder="leave blank to keep">
            </div>
            <div>
                <label for="${id("lat")}">Latitude (optional)</label>
                <input id="${id("lat")}" name="latitude" type="number" step="any" placeholder="leave blank to keep">
            </div>
            <div>
                <label for="${id("lng")}">Longitude (optional)</label>
                <input id="${id("lng")}" name="longitude" type="number" step="any" placeholder="leave blank to keep">
            </div>
        ` : "";
        const submitLabel = action === "override" ? "Save override" : action === "bridge" ? "Record bridge" : "Reject this year";
        return `
            <form class="derived-year-form decision-form" data-occ-form="${action}">
                ${overrideFields}
                ${noteField}
                <div class="wide review-actions">
                    <button type="submit" class="${action === "reject" ? "danger" : "primary"}">${submitLabel}</button>
                    <button type="button" class="secondary" data-occ-cancel>Cancel</button>
                    <span class="muted" data-occ-form-status></span>
                </div>
            </form>
        `;
    }

    // one per-year decision against the server; the panel alone re-renders
    // the year as the reviewer sees it, sent with a presence decision so the
    // server refuses one that changed after the view loaded
    function expectedOfPresence(presence) {
        if (!presence) return undefined;
        const pending = presence.pending_rederivation?.derived_status;
        return { derived_status: presence.derived_status, rule_id: presence.rule_id, ...(pending ? { pending_status: pending } : {}) };
    }

    async function decideOccupancyYear(task, parentId, year, action, note, override, derivation, expected) {
        if (state.occupancyBusy) return;
        state.occupancyBusy = true;
        try {
            const result = await client.decideDerivedYear({
                taskId: task.task_id,
                parentEvidenceDraftId: parentId,
                targetYear: year,
                action,
                ...(derivation ? { derivation } : {}),
                ...(note ? { note } : {}),
                ...(override ? { override } : {}),
                ...(expected ? { expected } : {}),
            });
            const stateWords = String(result.review_state || "").replaceAll("_", " ");
            const written = result.written_status
                ? ` ${result.written_status} written to the evidence record.`
                : " Nothing written to the evidence record.";
            state.occupancyBusy = false;
            await loadOccupancyPanel(task, `${result.target_year}: ${stateWords}.${written}`, "ok");
        } catch (error) {
            state.occupancyBusy = false;
            await loadOccupancyPanel(task, error.message || "The decision failed.", "error");
        }
    }

    // "Bridge (N years)": the reviewer judges that one community's worship
    // continued across years no source covers (occupancies:recordBridge).
    // the note comes from the row's inline form, as an override's does
    async function bridgeGap(task, parentId, button, note) {
        const fromYear = Number(button.dataset.fromYear);
        const toYear = Number(button.dataset.toYear);
        if (String(note || "").trim().length < 8) return;
        button.disabled = true;
        try {
            await client.request("mutation", "occupancies:recordBridge", { parentDraftId: parentId, linkId: button.dataset.linkId, fromYear, toYear, note: note.trim() });
            await loadOccupancyPanel(task, `Bridged ${fromYear}–${toYear}.`, "ok");
        } catch (error) {
            await loadOccupancyPanel(task, error.message || "The bridge was not recorded.", "error");
        }
    }

    // match a link to a registered community, or record a new one and match
    // it; the match patches the link alone (occupancies:assignLinkCommunity)
    function wireCommunityRow(task, parentId, rowEl) {
        const linkId = rowEl.dataset.linkId;
        const status = rowEl.querySelector(".community-status");
        const results = rowEl.querySelector(".community-results");
        const assign = async (communityId) => {
            try {
                await client.request("mutation", "occupancies:assignLinkCommunity", { parentDraftId: parentId, linkId, communityId });
                await loadOccupancyPanel(task, "Community matched.", "ok");
            } catch (error) {
                if (status) status.textContent = error.message || "The community was not matched.";
            }
        };
        rowEl.querySelector('[data-community-action="search"]')?.addEventListener("click", async () => {
            const search = rowEl.querySelector("[data-community-search]")?.value || "";
            if (!results) return;
            try {
                const rows = await client.request("query", "communities:searchCommunities", { search });
                results.innerHTML = rows.length === 0
                    ? `<p class="muted">No registered community matches. Record it as a new community below.</p>`
                    : rows.map((row) => `<div><button type="button" class="secondary" data-community-id="${escapeHtml(row.community_id)}">Match</button> ${escapeHtml(row.name)}${row.aliases.length ? ` <span class="muted">(also ${escapeHtml(row.aliases.join(", "))})</span>` : ""}</div>`).join("");
                results.querySelectorAll("[data-community-id]").forEach((button) => button.addEventListener("click", () => assign(button.dataset.communityId)));
            } catch (error) {
                results.textContent = error.message || "The search failed.";
            }
        });
        rowEl.querySelector('[data-community-action="record"]')?.addEventListener("click", async () => {
            const name = rowEl.querySelector("[data-community-name]")?.value || "";
            const communityType = rowEl.querySelector("[data-community-type]")?.value || "";
            try {
                const recorded = await client.request("mutation", "communities:recordCommunity", { taskId: task.task_id, communityType, name });
                await assign(recorded.community_id);
            } catch (error) {
                if (status) status.textContent = error.message || "The community was not recorded.";
            }
        });
    }

    function wireOccupancyPanel(task) {
        const host = document.getElementById("occupancyPanelHost");
        if (!host) return;
        host.querySelectorAll(".occupancy-parent").forEach((parentEl) => {
            const parentId = parentEl.dataset.parent;
            parentEl.querySelectorAll(".community-link-row").forEach((rowEl) => wireCommunityRow(task, parentId, rowEl));
            parentEl.querySelector("[data-occ-confirm-all]")?.addEventListener("click", async (event) => {
                if (state.occupancyBusy) return;
                event.currentTarget.disabled = true;
                state.occupancyBusy = true;
                try {
                    const result = await client.confirmAllDerived({ taskId: task.task_id, parentEvidenceDraftId: parentId });
                    state.occupancyBusy = false;
                    await loadOccupancyPanel(task, window.PowOccupancyReview.confirmAllSummary(result), result.confirmed.length > 0 ? "ok" : "");
                } catch (error) {
                    state.occupancyBusy = false;
                    await loadOccupancyPanel(task, error.message || "Confirm all failed.", "error");
                }
            });
            parentEl.querySelectorAll(".derived-year-function").forEach((fnEl) => {
                const year = Number(fnEl.dataset.fnYear);
                const fn = (state.occupancy?.derived?.functions || []).find(
                    (row) => row.parent_evidence_draft_id === parentId && row.target_year === year && row.review_state !== "superseded",
                );
                const formHost = fnEl.querySelector(".derived-function-form-host");
                fnEl.querySelectorAll("[data-fn-action]").forEach((button) => {
                    button.addEventListener("click", () => {
                        const action = button.dataset.fnAction;
                        if (action === "confirm") {
                            fnEl.querySelectorAll("[data-fn-action]").forEach((b) => { b.disabled = true; });
                            decideOccupancyYear(task, parentId, year, "confirm", undefined, undefined, "function");
                            return;
                        }
                        if (!formHost || !fn) return;
                        if (formHost.dataset.open === action) {
                            formHost.innerHTML = "";
                            delete formHost.dataset.open;
                            return;
                        }
                        formHost.dataset.open = action;
                        formHost.innerHTML = functionFormHtml(action, fn);
                        const form = formHost.querySelector("form");
                        form.querySelector("[data-fn-cancel]").addEventListener("click", () => {
                            formHost.innerHTML = "";
                            delete formHost.dataset.open;
                        });
                        form.addEventListener("submit", (event) => {
                            event.preventDefault();
                            const statusEl = form.querySelector("[data-fn-form-status]");
                            const note = form.note.value.trim();
                            if (note.length < 8) {
                                statusEl.textContent = "Add a note of at least 8 characters.";
                                return;
                            }
                            let override;
                            if (action === "override") {
                                const label = form.label.value.trim();
                                if (label.length < 2) {
                                    statusEl.textContent = "Name the denomination to write.";
                                    return;
                                }
                                override = { label };
                            }
                            decideOccupancyYear(task, parentId, year, action, note, override, "function");
                        });
                    });
                });
            });
            parentEl.querySelectorAll(".derived-year-row").forEach((rowEl) => {
                const year = Number(rowEl.dataset.year);
                const presence = (state.occupancy?.derived?.presence || []).find(
                    (row) => row.parent_evidence_draft_id === parentId && row.target_year === year && row.review_state !== "superseded",
                );
                const formHost = rowEl.querySelector(".derived-year-form-host");
                rowEl.querySelectorAll("[data-occ-action]").forEach((button) => {
                    button.addEventListener("click", () => {
                        const action = button.dataset.occAction;
                        if (action === "confirm") {
                            rowEl.querySelectorAll("[data-occ-action]").forEach((b) => { b.disabled = true; });
                            decideOccupancyYear(task, parentId, year, "confirm", undefined, undefined, undefined, expectedOfPresence(presence));
                            return;
                        }
                        if (!formHost || !presence) return;
                        // one open form per row; clicking the same action again closes it
                        const openKey = action === "bridge" ? `bridge:${button.dataset.linkId}:${button.dataset.fromYear}` : action;
                        if (formHost.dataset.open === openKey) {
                            formHost.innerHTML = "";
                            delete formHost.dataset.open;
                            return;
                        }
                        formHost.dataset.open = openKey;
                        formHost.innerHTML = occupancyFormHtml(action, presence, button);
                        const form = formHost.querySelector("form");
                        form.querySelector("[data-occ-cancel]").addEventListener("click", () => {
                            formHost.innerHTML = "";
                            delete formHost.dataset.open;
                        });
                        form.note?.focus?.();
                        form.addEventListener("submit", (event) => {
                            event.preventDefault();
                            const statusEl = form.querySelector("[data-occ-form-status]");
                            const note = form.note.value.trim();
                            if (note.length < 8) {
                                statusEl.textContent = "Add a note of at least 8 characters.";
                                return;
                            }
                            if (action === "bridge") {
                                bridgeGap(task, parentId, button, note);
                                return;
                            }
                            let override;
                            if (action === "override") {
                                const status = form.status.value || undefined;
                                const useLevel = form.use_level?.value || undefined;
                                const lat = form.latitude.value.trim();
                                const lng = form.longitude.value.trim();
                                const radius = form.radius.value.trim();
                                if ((lat === "") !== (lng === "")) {
                                    statusEl.textContent = "An overriding point needs both latitude and longitude.";
                                    return;
                                }
                                override = {
                                    ...(status ? { status } : {}),
                                    ...(useLevel ? { use_level: useLevel } : {}),
                                    ...(lat !== "" ? { latitude: Number(lat), longitude: Number(lng) } : {}),
                                    ...(radius !== "" ? { uncertainty_radius_m: Number(radius) } : {}),
                                };
                                if (Object.keys(override).length === 0) {
                                    statusEl.textContent = "An override needs a status, a level of use, a point, or a radius.";
                                    return;
                                }
                                if ([override.latitude, override.longitude, override.uncertainty_radius_m].some((v) => v !== undefined && !Number.isFinite(v))) {
                                    statusEl.textContent = "Latitude, longitude, and radius must be numbers.";
                                    return;
                                }
                            }
                            form.querySelector('button[type="submit"]').disabled = true;
                            statusEl.textContent = "Recording...";
                            decideOccupancyYear(task, parentId, year, action, note, override, undefined, expectedOfPresence(presence));
                        });
                        form.note.focus();
                    });
                });
            });
        });
    }

    // claim-pool controls (jb 2026-09-01): claiming is coordination, the
    // recorded decision stays the act; only the submission's author is
    // excluded from judging it
    function wireClaimControls(task) {
        const statusLine = () => document.getElementById("claimStatusText");
        const run = async (button, action, doneMessage) => {
            button.disabled = true;
            try {
                await action();
                await loadQueue();
                const refreshed = state.queue.find((entry) => entry.task.task_id === task.task_id);
                if (refreshed) {
                    await selectTask(task.task_id);
                } else {
                    renderDetail(false);
                }
                if (statusLine()) statusLine().textContent = doneMessage;
            } catch (error) {
                button.disabled = false;
                if (statusLine()) statusLine().textContent = error.message || "The action failed.";
            }
        };
        document.getElementById("claimReviewButton")?.addEventListener("click", (event) => {
            run(event.currentTarget, () => client.claimReviewTask({ taskId: task.task_id }), "Claimed for review.");
        });
        document.getElementById("releaseReviewButton")?.addEventListener("click", (event) => {
            run(event.currentTarget, () => client.releaseReviewTask({ taskId: task.task_id }), "Review claim released.");
        });
        document.getElementById("requestOpinionButton")?.addEventListener("click", (event) => {
            const note = window.prompt("Why is another opinion needed? (at least 8 characters)") || "";
            if (!note.trim()) return;
            run(
                event.currentTarget,
                () => client.requestAdditionalOpinion({ taskId: task.task_id, note: note.trim() }),
                "Another opinion requested before acceptance.",
            );
        });
        // return-for-comment: hold the decision and ask the contributor to
        // answer — e.g. respond to an AI recommendation to reject
        document.getElementById("requestCommentButton")?.addEventListener("click", (event) => {
            const comment = window.prompt("Question or comment for the contributor (at least 8 characters):") || "";
            if (!comment.trim()) return;
            run(
                event.currentTarget,
                () => client.requestContributorComment({ taskId: task.task_id, comment: comment.trim() }),
                "Returned to the contributor for comment; the task comes back to the queue when they answer.",
            );
        });
    }

    function wireRevertReopen(task) {
        const button = document.getElementById("revertReopenButton");
        if (!button) return;
        const form = document.getElementById("revertReopenForm");
        const input = document.getElementById("revertReopenReason");
        const problem = document.getElementById("revertReopenProblem");
        const confirm = document.getElementById("revertReopenConfirm");
        button.addEventListener("click", () => {
            button.hidden = true;
            if (form) form.hidden = false;
            input?.focus?.();
        });
        document.getElementById("revertReopenCancel")?.addEventListener("click", () => {
            if (form) form.hidden = true;
            button.hidden = false;
            if (problem) problem.textContent = "";
        });
        confirm?.addEventListener("click", async () => {
            const reason = String(input?.value ?? "").trim();
            if (reason.length < 8) {
                if (problem) problem.textContent = "Give a reason of at least 8 characters.";
                input?.focus?.();
                return;
            }
            confirm.disabled = true;
            try {
                const result = await client.revertReopen({ taskId: task.task_id, reason });
                // the task has left the reopened list and is a different
                // task now: drop the stale selection, reload the queue, and
                // say what happened in place of the old detail
                state.selected = null;
                await loadQueue();
                renderDetail(false);
                const restored = { reviewed: "reviewed", pi_accepted: "accepted", exported: "exported" }[result && result.status] || "its earlier status";
                els.detailPanel.innerHTML = `<div class="state-empty"><strong>The reopen was reverted.</strong> ${escapeHtml(task.name || task.task_id)} is back to ${escapeHtml(restored)}. Choose another task from the queue, or change the queue status to find it.</div>`;
            } catch (error) {
                confirm.disabled = false;
                if (problem) problem.textContent = error.message || "The reopen could not be reverted.";
            }
        });
    }

    // the recorded-confidence panel (p4, 2026-10-01): the agent judgments
    // about the task's place, rendered above the AI recommendation. a tier
    // orders review and decides nothing; the decision form below stays the
    // only path to a review decision
    function confidencePanelHtml() {
        if (!window.PowConfidencePanel) return "";
        return window.PowConfidencePanel.panelHtml(state.judgments, {
            viewerId: state.user?._id,
            error: state.judgmentsError,
        });
    }

    // a disposition press appends one row and changes nothing else. the
    // selection token guards both awaits: a response for a task the
    // reviewer has left writes nothing and re-renders nothing
    function wireConfidencePanel(task) {
        const panel = document.getElementById("confidencePanel");
        if (!panel || !window.PowConfidencePanel || !task) return;
        panel.addEventListener("click", async (event) => {
            const button = event.target.closest("button[data-disposition]");
            if (!button || !panel.contains(button)) return;
            const block = button.closest("[data-judgment-id]");
            const judgmentId = block?.dataset.judgmentId;
            if (!judgmentId) return;
            const disposition = button.dataset.disposition;
            const noteField = block.querySelector(".judgment-note");
            const note = noteField ? noteField.value.trim() : "";
            const status = block.querySelector(".judgment-status");
            const say = (text, tone) => {
                if (!status) return;
                status.textContent = text;
                status.className = tone ? `judgment-status state-banner tone-${tone}` : "judgment-status muted";
            };
            // the server's rule, applied before the round trip
            if (window.PowConfidencePanel.needsNote(disposition) && note.length < 8) {
                say("Add a note of at least eight characters to disagree or correct.", "broken");
                noteField?.focus();
                return;
            }
            const token = state.selectionToken;
            const isCurrent = () => state.selectionToken === token && state.selected?.task?.task_id === task.task_id;
            const label = window.PowConfidencePanel.dispositionLabel(disposition).toLowerCase();
            // one write at a time: every disposition control in the panel,
            // and the note being sent, stay off until the round trip ends,
            // so no second press and no rebuild can overlap a write
            const locked = Array.from(panel.querySelectorAll("button[data-disposition]"));
            const lock = (on) => {
                locked.forEach((entry) => { entry.disabled = on; });
                if (noteField) noteField.disabled = on;
            };
            lock(true);
            say("Recording...");
            setTransport("saving");
            // the write and the re-read are reported apart: a write that
            // stood is never shown as a failure, so no retry appends a
            // second row
            let recorded = false;
            try {
                await client.recordJudgmentDisposition({ judgmentId, disposition, note: note || undefined });
                recorded = true;
                if (!isCurrent()) return;
                const before = state.judgments;
                const bound = Array.isArray(state.reviewSnapshot?.snapshot?.recorded_judgments);
                const refreshed = bound ? await client.getReviewSnapshot({ taskId: task.task_id, evidenceDraftId: currentDraft().evidence_draft_id, includeJudgments: true }) : null;
                if (!isCurrent()) return;
                if (bound && !window.PowReviewSnapshotContent.canRefreshJudgments(state.reviewSnapshot, refreshed)) {
                    setTransport("ready");
                    say(`Recorded: ${label}. The evidence also changed; select the task again to review it before deciding.`, "done");
                    return;
                }
                const rows = bound ? refreshed.displayed_judgments : await client.listJudgmentsForTaskPlace({ taskId: task.task_id });
                if (!isCurrent()) return;
                if (bound) {
                    state.reviewSnapshot = refreshed;
                    renderReviewSnapshot(refreshed);
                }
                state.judgments = Array.isArray(rows) ? rows : [];
                state.judgmentsError = "";
                setTransport("ready");
                const message = `Recorded: ${label}.`;
                // a disposition changes no judgment row, so the list holds
                // the same rows under the same lead and the disposed block
                // is replaced alone, the other rows' controls coming back
                // on; a different set (a scorer run ingested meanwhile, a
                // row pushed past the read's cap) rebuilds the whole panel
                // so its header never shows a lead the list has left behind
                if (sameJudgmentSet(before, state.judgments, judgmentId)) {
                    rerenderJudgmentBlock(judgmentId, message);
                    lock(false);
                } else {
                    rerenderConfidencePanel(task, judgmentId, message);
                }
            } catch (error) {
                if (!isCurrent()) return;
                setTransport("ready");
                if (recorded) {
                    // the write stood and the row cannot be refreshed: the
                    // controls stay off until the task is selected again,
                    // so a second press cannot append a second row
                    say(`Recorded: ${label}. The list could not be refreshed (${error.message || "unknown error"}); select the task again to see it.`, "done");
                } else {
                    lock(false);
                    say(error.message || "Could not record the disposition.", "broken");
                }
            }
        });
    }

    function sameJudgmentSet(before, after, disposedId) {
        const ids = (rows) => rows.map((row) => row?.judgment_id).sort().join("\n");
        const leadOf = (rows) => window.PowConfidencePanel.leadJudgment(rows)?.judgment_id;
        // dispositions embedded in the rows count too: another reviewer may
        // have disposed of a different row meanwhile, and only the row just
        // disposed of is replaced alone
        const marks = (rows) => rows.map((row) => `${row?.judgment_id}:${(Array.isArray(row?.dispositions) ? row.dispositions : []).map((entry) => String(entry?.disposition_id)).sort().join(",")}`).sort().join("\n");
        const unchangedElsewhere = (judgmentId) => {
            const rest = (rows) => marks(rows.filter((row) => row?.judgment_id !== judgmentId));
            return rest(before) === rest(after);
        };
        return ids(before) === ids(after) && leadOf(before) === leadOf(after) && unchangedElsewhere(disposedId);
    }

    function showJudgmentStatus(panel, judgmentId, message) {
        const escaped = window.CSS?.escape ? window.CSS.escape(judgmentId) : judgmentId;
        const status = panel.querySelector(`[data-judgment-id="${escaped}"] .judgment-status`);
        if (status && message) {
            status.textContent = message;
            status.className = "judgment-status state-banner tone-done";
        }
    }

    // replaces the disposed row's block alone: the listener sits on the
    // panel, so nothing is rewired; a note typed under another row, every
    // open disclosure (this row's included) and the decision form below
    // all stay as they were
    function rerenderJudgmentBlock(judgmentId, message) {
        const panel = document.getElementById("confidencePanel");
        const escaped = window.CSS?.escape ? window.CSS.escape(judgmentId) : judgmentId;
        const old = panel?.querySelector(`[data-judgment-id="${escaped}"]`);
        const row = state.judgments.find((entry) => entry?.judgment_id === judgmentId);
        if (!panel || !old || !row) return;
        const template = document.createElement("template");
        template.innerHTML = window.PowConfidencePanel.judgmentBlockHtml(
            row,
            window.PowConfidencePanel.leadJudgment(state.judgments),
            state.user?._id,
        ).trim();
        const fresh = template.content.firstElementChild;
        if (!fresh) return;
        if (old.querySelector("details")?.open) fresh.querySelector("details")?.setAttribute("open", "");
        old.replaceWith(fresh);
        showJudgmentStatus(panel, judgmentId, message);
    }

    // rebuilds the whole panel from the refreshed list, carrying over every
    // note typed under another row and every open disclosure, then rewires
    // it; the decision form below is untouched
    function rerenderConfidencePanel(task, judgmentId, message) {
        const old = document.getElementById("confidencePanel");
        if (!old) return;
        const notes = new Map();
        const open = new Set();
        old.querySelectorAll("[data-judgment-id]").forEach((block) => {
            const id = block.dataset.judgmentId;
            const note = block.querySelector(".judgment-note");
            if (note && note.value && id !== judgmentId) notes.set(id, note.value);
            if (block.querySelector("details")?.open) open.add(id);
        });
        const signalsOpen = Boolean(old.querySelector("details.confidence-signals")?.open);
        const html = confidencePanelHtml();
        if (!html) {
            old.remove();
            return;
        }
        const template = document.createElement("template");
        template.innerHTML = html.trim();
        const fresh = template.content.firstElementChild;
        if (!fresh) return;
        old.replaceWith(fresh);
        wireConfidencePanel(task);
        if (signalsOpen) fresh.querySelector("details.confidence-signals")?.setAttribute("open", "");
        fresh.querySelectorAll("[data-judgment-id]").forEach((block) => {
            const id = block.dataset.judgmentId;
            const note = block.querySelector(".judgment-note");
            if (note && notes.has(id)) note.value = notes.get(id);
            if (open.has(id)) block.querySelector("details")?.setAttribute("open", "");
        });
        showJudgmentStatus(fresh, judgmentId, message);
    }

    // the explicit affordances on the AI recommendation: prefill-and-agree
    // or record disagreement. Neither submits; the decision note and the
    // Record button remain the human act.
    function wireAgentReviewPanel(form, agentReview) {
        if (!form || !agentReview || !window.PowAgentReviewPanel) return;
        const statusLine = document.getElementById("agentAgreementStatus");
        document.getElementById("useAgentRecommendation")?.addEventListener("click", () => {
            const mapped = window.PowAgentReviewPanel.decisionForRecommendation(agentReview.recommendation);
            if (mapped) {
                setDecisionFormValues(form, { decisionStatus: mapped });
            }
            state.agentAgreementChoice = "followed";
            if (statusLine) {
                statusLine.textContent = "Decision prefilled from the recommendation. Add your decision note, then record.";
            }
            form.decisionNote.focus();
        });
        document.getElementById("disagreeAgentRecommendation")?.addEventListener("click", () => {
            state.agentAgreementChoice = "disagreed";
            if (statusLine) {
                statusLine.textContent = "Your disagreement will be recorded with the decision. Choose your own decision below.";
            }
            form.querySelector("[data-decision]")?.focus();
        });
    }

    const LINK_REQUIRED_BASES = ["successor_at_new_site", "end_and_new_foundation", "split", "merge"];
    const LINK_OPTIONAL_BASES = ["duplicate", "uncertain"];

    const IDENTITY_LABELS = {
        same_site: "same place",
        conversion: "conversion",
        successor_at_new_site: "successor at a new site",
        end_and_new_foundation: "end and new foundation",
        new_candidate: "new place, no predecessor",
        relocation: "relocation (before definition 0.1.6)",
    };

    function identityLabel(value) {
        return IDENTITY_LABELS[value] || human(value);
    }

    // input parsing: empty entries left by a stray comma are dropped here, so
    // the form never sends the blank identifier the server refuses
    function parseLinkedSiteIds(text) {
        return String(text || "").split(/[,\n]/).map((id) => id.trim()).filter((id) => id.length > 0);
    }

    function ownTaskIdentifiers(task) {
        const osmRef = task?.osm_object_type && task?.matched_osm_id
            ? `osm:${task.osm_object_type}/${task.matched_osm_id}`
            : undefined;
        const ids = [task?.task_id, task?.matched_current_site_id, task?.candidate_site_id, task?.source_record_id, osmRef]
            .filter((id) => typeof id === "string")
            .map((id) => id.trim())
            .filter((id) => id.length > 0);
        // the other spelling of each osm object: n123 and osm:node/123 name
        // one place, as ownIdentifiers in convex/lib/identityLinks.ts maps it
        const spellings = new Set(ids);
        for (const id of ids) {
            const site = /^([nwr])([1-9][0-9]*)$/.exec(id);
            const ref = /^osm:(node|way|relation)\/([1-9][0-9]*)$/.exec(id);
            const type = site ? { n: "node", w: "way", r: "relation" }[site[1]] : ref?.[1];
            const number = site ? site[2] : ref?.[2];
            if (!type) continue;
            spellings.add(`osm:${type}/${number}`);
            spellings.add(`${type[0]}${number}`);
        }
        return [...spellings];
    }

    // mirrors convex/lib/identityLinks.ts so the reviewer hears before sending
    function linkedSiteIdsProblem(basis, ids, task) {
        if (ids.length > 10) return "Link at most 10 places.";
        if (ids.some((id) => id.length > 200)) return "Each linked place identifier must be 200 characters or fewer.";
        if (ids.some((id) => /[\u0000-\u001f\u007f]/.test(id))) return "A linked place identifier cannot contain control characters.";
        const own = ownTaskIdentifiers(task);
        if (ids.some((id) => own.includes(id))) return "A linked place must be another place, not this task's own record.";
        if (new Set(ids).size !== ids.length) return "Name each linked place once.";
        if (LINK_REQUIRED_BASES.includes(basis) && ids.length === 0) {
            return "This identity basis relates the place to another: give the linked place's identifier, or choose uncertain if it is not known.";
        }
        if (!LINK_REQUIRED_BASES.includes(basis) && !LINK_OPTIONAL_BASES.includes(basis) && ids.length > 0) {
            return "A linked place applies only to a successor at a new site, an end and new foundation, a split, a merge, a duplicate, or an uncertain decision.";
        }
        return "";
    }

    // unmatched links (jb, 2026-11-03): the server refuses a well-formed
    // linked place that no task carries once, with a message that starts
    // with this prefix (UNMATCHED_LINK_PREFIX in convex/lib/identityLinks.ts);
    // the portal shows it as a warning, and the next submit of the same
    // links sends confirm_unmatched_links to keep them
    const UNMATCHED_LINK_PREFIX = "Unmatched linked place";

    // the warning's own line, cut from the error text convex wraps around it
    function unmatchedLinkWarning(message) {
        const text = String(message || "");
        const at = text.indexOf(UNMATCHED_LINK_PREFIX);
        return at < 0 ? "" : text.slice(at).split("\n")[0].trim();
    }

    function linkConfirmationKey(taskId, ids) {
        return JSON.stringify([taskId, ...ids]);
    }

    function showLinkConfirmation(form, warning) {
        const box = document.getElementById("linkedSiteWarning");
        if (box) {
            box.textContent = warning;
            box.hidden = false;
        }
        const button = form.querySelector('button[type="submit"]');
        if (button) button.textContent = "Record anyway";
    }

    function clearLinkConfirmation(form) {
        state.linkConfirmation = null;
        const box = document.getElementById("linkedSiteWarning");
        if (box) {
            box.textContent = "";
            box.hidden = true;
        }
        const button = form.querySelector('button[type="submit"]');
        if (button) button.textContent = "Record decision";
    }

    // the published nz sites (data/nz_places.json), fetched once and only
    // when an nz decision carries a link; a link to one of them is a real
    // place, so it goes with the confirmation and skips the warning. a
    // failed fetch reads as no published sites and is tried again next time
    let publishedNzSites = null;
    function publishedNzSiteIds() {
        if (publishedNzSites === null) {
            publishedNzSites = Promise.resolve()
                .then(() => window.fetch("data/nz_places.json"))
                .then((response) => (response.ok ? response.json() : Promise.reject(new Error("unavailable"))))
                .then((rows) => new Set((Array.isArray(rows) ? rows : []).map((row) => row?.id).filter((id) => typeof id === "string")))
                .catch(() => {
                    publishedNzSites = null;
                    return new Set();
                });
        }
        return publishedNzSites;
    }

    // true when every link is a published nz site, by its map id (n123) or
    // its osm reference (osm:node/123)
    async function linksArePublishedNzSites(ids) {
        if (countryCode !== "NZ" || ids.length === 0) return false;
        const published = await publishedNzSiteIds();
        return ids.every((id) => {
            const ref = /^osm:(node|way|relation)\/([1-9][0-9]*)$/.exec(id);
            return published.has(ref ? `${ref[1][0]}${ref[2]}` : id);
        });
    }

    function setDecisionFormValues(form, values) {
        if (values.decisionStatus !== undefined) form.decisionStatus.value = values.decisionStatus;
        if (values.identityDecision !== undefined) form.identityDecision.value = values.identityDecision;
        if (values.linkedSiteIds !== undefined && form.linkedSiteIds) form.linkedSiteIds.value = values.linkedSiteIds;
        if (values.locationOutcome !== undefined && form.locationOutcome) form.locationOutcome.value = values.locationOutcome;
        if (values.acceptedAction !== undefined) form.acceptedAction.value = values.acceptedAction;
        if (values.requiredFollowUp !== undefined) form.requiredFollowUp.value = values.requiredFollowUp;
        if (values.decisionNote !== undefined) form.decisionNote.value = values.decisionNote;
        if (values.rejectionKind !== undefined && form.rejectionKind) form.rejectionKind.value = values.rejectionKind;
        updateDecisionHelp(form);
    }

    function updateDecisionHelp(form) {
        const help = document.getElementById("decisionHelp");
        if (help) help.textContent = decisionHint(form.decisionStatus.value);
        reflectDecisionChoice(form);
        reflectV2Choices(form);
    }

    // the chosen outcome shows on the pressed button, on a pill beside the
    // chooser and on the record button's label, so the reviewer never has
    // to reopen the menu to see what will be recorded
    const DECISION_TONES = {
        accepted_for_export: "done",
        needs_more_evidence: "act",
        rejected: "broken",
        duplicate_task: "rest",
        deferred: "rest",
    };

    function reflectDecisionChoice(form) {
        const value = form.decisionStatus.value;
        form.querySelectorAll("[data-decision]").forEach((button) => {
            if (button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", String(Boolean(value) && button.dataset.decision === value));
        });
        const chosen = document.getElementById("decisionChosen");
        if (chosen) {
            const inPrimary = value === "accepted_for_export" || value === "needs_more_evidence";
            chosen.hidden = !value || inPrimary;
            chosen.className = `state-pill tone-${DECISION_TONES[value] || "rest"}`;
            chosen.textContent = value ? human(decisionLabel(value)) : "";
        }
        const record = document.getElementById("recordDecisionButton");
        if (record) record.textContent = value ? `Record: ${human(decisionLabel(value))}` : "Record decision";
        const more = document.getElementById("decisionMore");
        if (more) more.open = false;
    }

    function wireDecisionForm(form) {
        wireReviewV2(form);
        form.decisionStatus?.addEventListener("change", () => updateDecisionHelp(form));
        // a fresh form holds no confirmation, and editing the links ends one
        state.linkConfirmation = null;
        form.linkedSiteIds?.addEventListener("input", () => {
            if (state.linkConfirmation !== null) clearLinkConfirmation(form);
        });
        form.querySelectorAll("[data-decision]").forEach((button) => {
            if (button.id === "markSystemTest" || button.id === "requestMoreEvidence") return;
            button.addEventListener("click", () => {
                setDecisionFormValues(form, { decisionStatus: button.dataset.decision });
                form.decisionNote?.focus();
            });
        });
        // cmd/ctrl+enter from anywhere in the decision form records the
        // decision without a mouse trip, matching the ra portal's scope;
        // submitDecision keeps the busy guard and validation messages
        form.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                form.requestSubmit();
            }
        });
        document.getElementById("markSystemTest")?.addEventListener("click", () => {
            setDecisionFormValues(form, {
                decisionStatus: "rejected",
                identityDecision: "",
                rejectionKind: "system_test",
                acceptedAction: "",
                requiredFollowUp: "",
                decisionNote: "JB system test; exclude from export.",
            });
        });
        document.getElementById("requestMoreEvidence")?.addEventListener("click", () => {
            setDecisionFormValues(form, {
                decisionStatus: "needs_more_evidence",
                requiredFollowUp: "Clarify the source, date, site identity, or target-year status.",
            });
            form.decisionNote.focus();
        });
    }

    // the record's original point and the contributor's point, for the
    // location ruling (jb 2026-09-07); a revision only
    function originalPointOf(task) {
        const point = task?.source_context?.issue_report?.original_point;
        if (!Array.isArray(point) || point.length < 2) return null;
        const lng = Number(point[0]);
        const lat = Number(point[1]);
        return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
    }

    function pinMovedOn(task) {
        const original = originalPointOf(task);
        const current = task?.geometry?.coordinates;
        if (!original || !Array.isArray(current) || current.length < 2) return false;
        return distanceMetres(original, current) >= 1;
    }

    function locationOutcomeLabel(value) {
        if (value === "accept_moved_point") return "accept the moved point";
        if (value === "keep_original_point") return "keep the record's original point";
        if (value === "uncertain") return "location uncertain";
        return "";
    }


    // review_v2 (definition 0.1.7): identity findings per passage, typed
    // place links, criteria 1 to 3, the kind of a rejection and the rulings
    // cited. the server (convex/reviews.ts, convex/lib/identityFindings.ts,
    // convex/lib/identityLinks.ts, convex/lib/reviewDecisionV2.ts) holds
    // every rule; the form checks the same ones first so the reviewer hears
    // before sending
    const REVIEW_CONTRACT_VERSION = "review_v2";
    const IDENTITY_CODING_RULE_NOTE = "This is a coding rule; it does not rule on any community's claim to the place.";
    const CRITERIA_REJECTION_CAVEAT = "This records that the evidence does not meet the project's criteria. It does not judge whether the site is sacred, or a place of worship to its community.";
    const RESUMPTION_REFUSAL = "This resumed worship needs its own identifier. Ask the contributor to move these periods to a new place at this point ('Add a new place here instead'), then accept each.";
    const CONTINUING_WORSHIP_REFUSAL = "Worship continues at this place. Date the end of one community's period and the start of the next.";
    const MIN_REJECTED_READING = 8;
    const UNCERTAIN_GROUPING_REFUSAL = "The contributor could not say whether one body organises this community's worship with the others here, so this may be two places. Before accepting, confirm with the contributor that one body (or one shared room) holds them together, or request changes so that the community is entered as its own place and linked as sharing a precinct.";
    // labels come from status-vocabulary.js, the portal's one label table;
    // the lists below stand in only if that script failed to load
    const VOCAB = window.PowStatusVocabulary || null;
    const vocabOptions = (name, fallback) => (VOCAB ? VOCAB.options(name) : fallback);
    const RELATION_OPTIONS_FALLBACK = [
        ["continues", "Continues: the same community, or its successor by organisation or descent"],
        ["succeeds", "Succeeds: the place passed to this community"],
        ["neither", "Neither: a new place of worship"],
        ["uncertain", "Uncertain: the evidence cannot settle it"],
    ];
    const RELATION_OPTIONS = vocabOptions("IDENTITY_RELATION", RELATION_OPTIONS_FALLBACK);
    const MANNER_OPTIONS_FALLBACK = [
        ["gift", "gift"], ["sale", "sale"], ["lease", "lease"], ["bequest", "bequest"], ["merger", "merger"],
        ["conquest", "conquest"], ["seizure", "seizure"], ["exclusion", "exclusion"], ["legal_award", "legal award"],
        ["other", "other"], ["unknown", "unknown"],
    ];
    const MANNER_OPTIONS = vocabOptions("MANNER_OF_PASSAGE", MANNER_OPTIONS_FALLBACK);
    const NEITHER_OPTIONS_FALLBACK = [
        ["ground_or_building_holder_only", "Acquired from a holder of the ground or building alone"],
        ["inactive_site_taken_without_consent", "Occupied an inactive site without the holding body's consent"],
        ["new_foundation_on_ground", "Founded a new place on the ground of an earlier one"],
    ];
    const NEITHER_OPTIONS = vocabOptions("NEITHER_REASON", NEITHER_OPTIONS_FALLBACK);
    const PLACE_LINK_TYPES_FALLBACK = [
        ["predecessor", "Predecessor (the other place came before this one)"],
        ["by_location", "Linked by location"],
        ["possible_continuation", "Possible continuation (this place may continue the other)"],
        ["moved_from", "Moved from (this place's community came from the other)"],
        ["merged_into", "Merged into"],
        ["split_from", "Split from"],
        ["shares_precinct", "Shares a precinct with"],
        ["reuses_building", "Reuses the building of"],
        ["component_of", "Part of"],
    ];
    const PLACE_LINK_TYPES = vocabOptions("PLACE_LINK_TYPE", PLACE_LINK_TYPES_FALLBACK);
    const ANY_BASIS_PLACE_LINKS = ["shares_precinct", "reuses_building", "component_of"];
    // PLACE_LINK_RULES in convex/lib/identityLinks.ts
    const PLACE_LINK_RULES = {
        same_site: { required: [], allowed: ["moved_from"] },
        conversion: { required: [], allowed: [] },
        successor_at_new_site: { required: ["predecessor"], allowed: [] },
        end_and_new_foundation: { required: ["by_location"], allowed: ["predecessor"] },
        new_candidate: { required: [], allowed: [] },
        duplicate: { required: [], allowed: [] },
        split: { required: ["split_from"], allowed: [] },
        merge: { required: ["merged_into"], allowed: [] },
        uncertain: { required: ["possible_continuation"], allowed: ["by_location"] },
    };
    // CRITERION_REASONS in convex/model.ts; other is offered under each
    const reasonLabel = (value, fallback) => (VOCAB ? VOCAB.label("CRITERION_REASON", value) : fallback);
    const CRITERIA = [
        ["c1", "Criterion 1: a site that can be located", [["not_locatable", reasonLabel("not_locatable", "cannot be located")]]],
        ["c2", "Criterion 2: recurring religious worship", [["held_once_only", reasonLabel("held_once_only", "held once only")], ["not_worship_addressee", reasonLabel("not_worship_addressee", "not addressed to beings beyond ordinary human agency")], ["burial_and_commemoration_only", reasonLabel("burial_and_commemoration_only", "burial and commemoration only")]]],
        ["c3", "Criterion 3: worship by or for a community", [["single_household", reasonLabel("single_household", "one household only")], ["no_named_community", reasonLabel("no_named_community", "no named community")], ["worship_for_one_person", reasonLabel("worship_for_one_person", "worship for one person")]]],
    ];
    const OTHER_REASON_LABEL = reasonLabel("other", "other");
    const REJECTION_KINDS_FALLBACK = [
        ["criteria_not_met", "Does not meet the project's criteria"],
        ["civic_observance", "Civic observance"],
        ["component_of_other_place", "Part of another place of worship"],
        ["data_problem", "Data problem (wrong site, unsupported claim)"],
        ["system_test", "System test"],
    ];
    const REJECTION_KINDS = vocabOptions("REJECTION_KIND", REJECTION_KINDS_FALLBACK);

    function optionLabel(options, value) {
        const found = options.find(([key]) => key === value);
        return found ? found[1] : human(value || "");
    }

    function placeLinkTypeLabel(type) {
        return optionLabel(PLACE_LINK_TYPES, type).replace(/ \(.*\)$/, "").toLowerCase();
    }

    function chainDateText(date) {
        if (!date) return "";
        if (date.mode === "known") return String(date.date || "");
        if (date.mode === "between") return `${date.not_earlier_than || ""}–${date.not_later_than || ""}`;
        if (date.mode === "by") return `by ${date.not_later_than || ""}`;
        return "";
    }

    // a year or partial date typed in a from or to box, as a chain date
    function chainDateFromText(text) {
        const value = String(text || "").trim();
        return value ? { mode: "known", date: value } : undefined;
    }

    // movedFromPassageKey in convex/lib/identityFindings.ts
    function movedFromPassageKey(ref) {
        return ["move", "moved_from", String(ref || "").trim()].join("|");
    }

    // the passages the form answers: the server's, and a move for each
    // moved_from link the reviewer has added
    function currentPassages() {
        const passages = [...(state.passages || [])];
        for (const link of state.placeLinks || []) {
            const ref = String(link.other_place_ref || "").trim();
            if (link.link_type !== "moved_from" || !ref) continue;
            const key = movedFromPassageKey(ref);
            if (passages.some((passage) => passage.passage_key === key)) continue;
            const date = link.start || link.end || passages[0]?.passage_date || { mode: "known", date: "" };
            passages.push({ passage_key: key, kind: "move", passage_date: date, label: `Moved, ${chainDateText(date) || "date not given"}`, link_ids: [], occupancy_ids: [] });
        }
        return passages;
    }

    function blankAccount() {
        return { relation: "", manner_of_passage: "", neither_reason: "", rejected_reading: "", account_source: "", evidence_to_settle: "", move_distance_m: "", precinct_not_shown: false };
    }

    function accountsFor(key) {
        if (!state.findings) state.findings = {};
        if (!state.findings[key]) state.findings[key] = [blankAccount()];
        return state.findings[key];
    }

    // the findings to send: every account with a relation, competing when a
    // passage holds more than one
    function findingsPayload() {
        const out = [];
        for (const passage of currentPassages()) {
            const accounts = (state.findings?.[passage.passage_key] || []).filter((account) => account.relation);
            for (const account of accounts) {
                const finding = {
                    passage_key: passage.passage_key,
                    passage_date: passage.passage_date,
                    relation: account.relation,
                    rejected_reading: String(account.rejected_reading || "").trim(),
                    account_source: String(account.account_source || "").trim(),
                    competing: accounts.length > 1,
                };
                if (account.relation === "succeeds" && account.manner_of_passage) finding.manner_of_passage = account.manner_of_passage;
                if (account.relation === "neither" && account.neither_reason) finding.neither_reason = account.neither_reason;
                if (String(account.evidence_to_settle || "").trim()) finding.evidence_to_settle = String(account.evidence_to_settle).trim();
                const distance = Number(account.move_distance_m);
                if (passage.kind === "move" && String(account.move_distance_m ?? "").trim() !== "" && Number.isFinite(distance)) finding.move_distance_m = distance;
                if (passage.kind === "move" && account.precinct_not_shown) finding.precinct_shown = false;
                out.push(finding);
            }
        }
        return out;
    }

    function placeLinksPayload() {
        return (state.placeLinks || [])
            .filter((link) => String(link.other_place_ref || "").trim() || link.link_type)
            .map((link) => {
                const out = { link_type: link.link_type, other_place_ref: String(link.other_place_ref || "").trim() };
                if (link.start) out.start = link.start;
                if (link.end) out.end = link.end;
                if (String(link.note || "").trim()) out.note = String(link.note).trim();
                return out;
            });
    }

    // assertPlaceLinks in convex/lib/identityLinks.ts, with the own-place
    // check the server's resolver makes
    function placeLinksProblem(basis, links, task) {
        if (basis === "relocation") return "Relocation is no longer an identity basis.";
        if (links.length > 10) return "Link at most 10 places.";
        const rule = PLACE_LINK_RULES[basis] || { required: [], allowed: [] };
        const allowed = new Set([...rule.required, ...rule.allowed, ...ANY_BASIS_PLACE_LINKS]);
        const own = ownTaskIdentifiers(task);
        const seen = new Set();
        for (const link of links) {
            if (!link.link_type) return "Choose the type of each linked place.";
            if (!link.other_place_ref) return `Name the other place for the "${placeLinkTypeLabel(link.link_type)}" link.`;
            if (link.other_place_ref.length > 200) return "Each linked place identifier must be 200 characters or fewer.";
            if (/\p{Cc}/u.test(link.other_place_ref)) return "A linked place identifier cannot contain control characters.";
            if (own.includes(link.other_place_ref)) return "A linked place must be another place, not this task's own record.";
            const key = `${link.link_type}|${link.other_place_ref}`;
            if (seen.has(key)) return `The "${placeLinkTypeLabel(link.link_type)}" link to ${link.other_place_ref} is given twice.`;
            seen.add(key);
            if (!allowed.has(link.link_type)) {
                return `A "${placeLinkTypeLabel(link.link_type)}" link does not fit ${basis ? identityLabel(basis) : "a decision without an identity basis"}. Choose the identity basis that relates the two places, or remove the link.`;
            }
        }
        for (const type of rule.required) {
            if (!links.some((link) => link.link_type === type)) return `This identity basis needs a "${placeLinkTypeLabel(type)}" link naming the other place.`;
        }
        return "";
    }

    // assertIdentityFindings in convex/lib/identityFindings.ts
    function findingsProblem(passages, findings, accepting, basis, links) {
        const byKey = new Map();
        for (const finding of findings) {
            const passage = passages.find((row) => row.passage_key === finding.passage_key);
            const label = passage?.label || "a passage";
            if (finding.rejected_reading.length < MIN_REJECTED_READING) return `"${label}": record the reading you set aside.`;
            if (finding.account_source.length < 3) return `"${label}": name the source of this account.`;
            if (finding.relation === "succeeds" && !finding.manner_of_passage) return `"${label}": say how the place passed.`;
            if (finding.relation === "neither" && !finding.neither_reason) return `"${label}": say why the community neither continues nor succeeds to the earlier use.`;
            if (finding.relation === "uncertain" && String(finding.evidence_to_settle || "").length < 8) return `"${label}": state what evidence would settle it.`;
            if (finding.relation === "uncertain" && !links.some((link) => link.link_type === "possible_continuation")) {
                return `"${label}" is uncertain: link the earlier place as a possible continuation (identity decision uncertain).`;
            }
            byKey.set(finding.passage_key, [...(byKey.get(finding.passage_key) || []), finding]);
        }
        for (const group of byKey.values()) {
            const sources = group.map((finding) => finding.account_source.toLowerCase());
            if (new Set(sources).size !== sources.length) return "Each competing account names its own source.";
        }
        if ((basis === "new_candidate" || basis === "end_and_new_foundation") && passages.some((passage) => passage.kind === "community_change")) return CONTINUING_WORSHIP_REFUSAL;
        if (!accepting) return "";
        const missing = passages.filter((passage) => !byKey.has(passage.passage_key));
        if (missing.length > 0) return `Record an identity finding for each passage before accepting: ${missing.map((passage) => `"${passage.label}"`).join(", ")}.`;
        for (const passage of passages) {
            if (passage.kind === "resumption" && (byKey.get(passage.passage_key) || []).some((finding) => finding.relation === "neither" || finding.relation === "uncertain")) return RESUMPTION_REFUSAL;
        }
        return "";
    }

    // criteria 1 to 3 from the form: undefined while none is answered; a
    // problem when some are and not all, or a criterion not met has no reason
    function criteriaFromForm(form) {
        const entries = CRITERIA.map(([key]) => [key, form[`criterion_${key}`]?.value || "", form[`criterion_${key}_reason`]?.value || "", String(form[`criterion_${key}_note`]?.value || "").trim()]);
        if (entries.every(([, finding]) => !finding)) return { assessment: undefined, problem: "" };
        if (entries.some(([, finding]) => !finding)) return { assessment: undefined, problem: "Assess all three criteria (met, not met or uncertain)." };
        const assessment = {};
        for (const [key, finding, reason, note] of entries) {
            if (finding === "not_met" && !reason) return { assessment: undefined, problem: `Criterion ${key.slice(1)} is not met: choose the reason.` };
            if (reason === "other" && note.length < 8) return { assessment: undefined, problem: `Criterion ${key.slice(1)}: describe the other reason.` };
            assessment[key] = { finding };
            if (finding === "not_met") assessment[key].reason = reason;
            if (note) assessment[key].reason_note = note;
        }
        return { assessment, problem: "" };
    }

    // the pill a criteria rejection reads as (rejectionPillText in
    // convex/lib/reviewDecisionV2.ts)
    function rejectionPillText(kind, assessment) {
        if (!kind) return "Rejected";
        if (kind !== "criteria_not_met") return optionLabel(REJECTION_KINDS, kind);
        const parts = CRITERIA.filter(([key]) => assessment?.[key]?.finding === "not_met").map(([key, , reasons]) => {
            const reason = assessment[key].reason;
            const text = reason === "other" ? OTHER_REASON_LABEL : optionLabel(reasons, reason);
            return `criterion ${key.slice(1)}${reason ? `: ${text}` : ""}`;
        });
        return parts.length === 0 ? optionLabel(REJECTION_KINDS, kind) : `${optionLabel(REJECTION_KINDS, kind)} (${parts.join("; ")})`;
    }

    function capitalise(text) {
        const value = String(text || "");
        return value ? value[0].toUpperCase() + value.slice(1) : value;
    }

    function optionsHtml(options, selected, placeholder) {
        return `${placeholder === undefined ? "" : `<option value="">${escapeHtml(placeholder)}</option>`}${options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}`;
    }

    // one fieldset per passage, one account block per account
    function passageFindingsHtml(disabled) {
        if (state.passagesError) return `<p class="review-warning">${escapeHtml(state.passagesError)}</p>`;
        if (state.passages === null) return `<p class="muted">Loading the record's passages...</p>`;
        const passages = currentPassages();
        if (passages.length === 0) {
            return `<p class="muted">The record shows no resumption, move or change of community, so no finding is needed.</p>`;
        }
        const off = disabled ? "disabled" : "";
        return passages.map((passage) => {
            const accounts = accountsFor(passage.passage_key);
            return `
                <fieldset class="chain-change passage-finding" data-passage-key="${escapeHtml(passage.passage_key)}">
                    <legend>${escapeHtml(passage.label)}</legend>
                    ${accounts.map((account, index) => {
                        const field = (name) => `data-finding-key="${escapeHtml(passage.passage_key)}" data-finding-index="${index}" data-finding-field="${name}"`;
                        const id = (name) => `finding-${escapeHtml(passage.passage_key).replace(/[^A-Za-z0-9_-]/g, "_")}-${index}-${name}`;
                        return `
                            <div class="finding-account">
                                ${accounts.length > 1 ? `<p class="muted">Account ${index + 1}</p>` : ""}
                                <label for="${id("relation")}">Relation</label>
                                <select id="${id("relation")}" ${field("relation")} ${off}>${optionsHtml(RELATION_OPTIONS, account.relation, "Choose one...")}</select>
                                ${account.relation && VOCAB?.gloss("IDENTITY_RELATION", account.relation) ? `<small class="muted">${escapeHtml(capitalise(VOCAB.gloss("IDENTITY_RELATION", account.relation)))}.</small>` : ""}
                                ${account.relation === "uncertain" ? `
                                    <div class="review-warning">An uncertain finding needs the identity decision uncertain and a Possible continuation link naming the earlier place. Resumed worship found uncertain cannot be accepted on this record.
                                        <button type="button" class="secondary" data-action="add-possible-continuation" ${off}>Add a Possible continuation link</button>
                                    </div>
                                ` : ""}
                                <div ${account.relation === "succeeds" ? "" : "hidden"}>
                                    <label for="${id("manner")}">How the place passed</label>
                                    <select id="${id("manner")}" ${field("manner_of_passage")} ${off}>${optionsHtml(MANNER_OPTIONS, account.manner_of_passage, "Choose one...")}</select>
                                </div>
                                <div ${account.relation === "neither" ? "" : "hidden"}>
                                    <label for="${id("neither")}">Why neither</label>
                                    <select id="${id("neither")}" ${field("neither_reason")} ${off}>${optionsHtml(NEITHER_OPTIONS, account.neither_reason, "Choose one...")}</select>
                                </div>
                                <label for="${id("rejected")}">The reading you set aside (required)</label>
                                <input id="${id("rejected")}" type="text" maxlength="2048" aria-describedby="${id("rejected")}-help" value="${escapeHtml(account.rejected_reading)}" ${field("rejected_reading")} ${off}>
                                <small class="muted" id="${id("rejected")}-help">The other way the record could be read, and why you did not take it.</small>
                                <label for="${id("source")}">Source of this account (required)</label>
                                <input id="${id("source")}" type="text" maxlength="2048" aria-describedby="${id("source")}-help" value="${escapeHtml(account.account_source)}" ${field("account_source")} ${off}>
                                <small class="muted" id="${id("source")}-help">Where this account comes from: a document, a body, a person.</small>
                                <div ${account.relation === "uncertain" ? "" : "hidden"}>
                                    <label for="${id("settle")}">Evidence that would settle it</label>
                                    <input id="${id("settle")}" type="text" maxlength="8000" value="${escapeHtml(account.evidence_to_settle)}" ${field("evidence_to_settle")} ${off}>
                                </div>
                                ${passage.kind === "move" ? `
                                    <label for="${id("distance")}">Distance moved (metres)</label>
                                    <input id="${id("distance")}" type="number" min="0" step="1" value="${escapeHtml(account.move_distance_m)}" ${field("move_distance_m")} ${off}>
                                    <label class="inline-check"><input type="checkbox" ${account.precinct_not_shown ? "checked" : ""} ${field("precinct_not_shown")} ${off}> The sources do not show the precinct</label>
                                ` : ""}
                                ${accounts.length > 1 ? `<button type="button" class="secondary" data-action="remove-account" data-finding-key="${escapeHtml(passage.passage_key)}" data-finding-index="${index}" ${off}>Remove this account</button>` : ""}
                            </div>
                        `;
                    }).join("")}
                    <button type="button" class="secondary" data-action="add-account" data-finding-key="${escapeHtml(passage.passage_key)}" ${off}>Add a competing account</button>
                </fieldset>
            `;
        }).join("");
    }

    function placeLinkRowsHtml(disabled) {
        const off = disabled ? "disabled" : "";
        const rows = state.placeLinks || [];
        if (rows.length === 0) return `<p class="muted">No linked place.</p>`;
        return rows.map((link, index) => {
            const field = (name) => `data-link-index="${index}" data-link-field="${name}"`;
            const dated = link.link_type === "shares_precinct";
            // the direction each type reads in, under the row
            const gloss = link.link_type && VOCAB ? VOCAB.gloss("PLACE_LINK_TYPE", link.link_type) : "";
            return `
                <div class="place-link-row">
                    <div class="place-link-cell">
                        <label for="placeLinkType-${index}">Link type</label>
                        <select id="placeLinkType-${index}" ${field("link_type")} ${off}>${optionsHtml(PLACE_LINK_TYPES, link.link_type, "Choose one...")}</select>
                    </div>
                    <div class="place-link-cell">
                        <label for="placeLinkRef-${index}">Other place</label>
                        <input id="placeLinkRef-${index}" type="text" maxlength="200" autocomplete="off" value="${escapeHtml(link.other_place_ref || "")}" ${field("other_place_ref")} ${off}>
                    </div>
                    <div class="place-link-cell" ${dated ? "" : "hidden"}>
                        <label for="placeLinkFrom-${index}">From</label>
                        <input id="placeLinkFrom-${index}" type="text" inputmode="numeric" placeholder="YYYY" value="${escapeHtml(link.start?.date || "")}" ${field("start")} ${off}>
                    </div>
                    <div class="place-link-cell" ${dated ? "" : "hidden"}>
                        <label for="placeLinkTo-${index}">To</label>
                        <input id="placeLinkTo-${index}" type="text" inputmode="numeric" placeholder="YYYY, or blank if continuing" value="${escapeHtml(link.end?.date || "")}" ${field("end")} ${off}>
                    </div>
                    <div class="place-link-cell place-link-remove">
                        <button type="button" class="secondary" data-action="remove-link" data-link-index="${index}" ${off}>Remove</button>
                    </div>
                    ${gloss ? `<small class="muted place-link-gloss">This link reads: ${escapeHtml(gloss)}.</small>` : ""}
                </div>
            `;
        }).join("");
    }

    function rulingsPickerHtml(disabled) {
        const register = window.PowRulingRegister?.RULINGS || [];
        if (register.length === 0) return "";
        const chosen = state.rulingsCited || new Set();
        return `
            <details id="rulingsCitedPicker" class="wide">
                <summary>Rulings cited (<span id="rulingsCitedCount">${chosen.size}</span>)</summary>
                <small class="muted">The rulings of the operational definition this decision rests on. A proposed rule is not yet ruled.</small>
                <label for="rulingsFilter">Filter the rulings</label>
                <input id="rulingsFilter" type="search" autocomplete="off" placeholder="An id or words from the ruling">
                <div class="rulings-list">
                    ${[...new Set(register.map((ruling) => ruling.section))].map((section) => `
                        <div class="rulings-group" role="group" aria-label="${escapeHtml(section)}">
                            <div class="rulings-section">${escapeHtml(section)}</div>
                            ${register.filter((ruling) => ruling.section === section).map((ruling) => `
                                <label class="inline-check" data-ruling-text="${escapeHtml(`${ruling.ruling_id} ${ruling.section} ${ruling.first_words}`.toLowerCase())}">
                                    <input type="checkbox" data-ruling-id="${escapeHtml(ruling.ruling_id)}" ${chosen.has(ruling.ruling_id) ? "checked" : ""} ${disabled ? "disabled" : ""}>
                                    <span>${escapeHtml(ruling.ruling_id)}</span>
                                    ${ruling.status === "proposed" ? `<span class="badge-proposed" title="Proposed on ${escapeHtml(ruling.date)}; not yet ruled">Proposed rule</span>` : ""}
                                    <span class="muted">${escapeHtml(ruling.first_words)}...</span>
                                </label>
                            `).join("")}
                        </div>
                    `).join("")}
                </div>
            </details>
        `;
    }

    function criteriaHtml(disabled) {
        const off = disabled ? "disabled" : "";
        return `
            <fieldset class="wide criteria-assessment">
                <legend>Criteria</legend>
                <small class="muted">Needed to accept, or to reject on the criteria. A criterion not met refuses acceptance; uncertain criteria are exported so a study can filter on them.</small>
                ${CRITERIA.map(([key, label, reasons]) => `
                    <div class="criterion-row">
                        <label for="criterion_${key}">${escapeHtml(label)}</label>
                        <select id="criterion_${key}" name="criterion_${key}" data-criterion="${key}" ${off}>
                            ${optionsHtml(vocabOptions("CRITERION_FINDING", [["met", "Met"], ["not_met", "Not met"], ["uncertain", "Uncertain"]]), "", "Choose one...")}
                        </select>
                        <div id="criterion_${key}_reason_field" hidden>
                            <label for="criterion_${key}_reason">Reason not met</label>
                            <select id="criterion_${key}_reason" name="criterion_${key}_reason" data-criterion-reason="${key}" ${off}>
                                ${optionsHtml([...reasons, ["other", OTHER_REASON_LABEL]], "", "Choose one...")}
                            </select>
                            <input id="criterion_${key}_note" name="criterion_${key}_note" type="text" maxlength="2048" placeholder="Describe the reason" aria-label="Criterion ${key.slice(1)} note" ${off}>
                        </div>
                    </div>
                `).join("")}
            </fieldset>
        `;
    }

    function renderPassageFindings(form) {
        const host = document.getElementById("passageFindings");
        if (host) host.innerHTML = passageFindingsHtml(Boolean(form?.identityDecision?.disabled));
    }

    function renderPlaceLinkRows(form) {
        const host = document.getElementById("placeLinkRows");
        if (host) host.innerHTML = placeLinkRowsHtml(Boolean(form?.identityDecision?.disabled));
    }

    // the passages of the draft under review, fetched once the form is drawn
    async function loadIdentityPassages(form, task, draft) {
        state.passages = null;
        state.passagesError = "";
        if (!draft) {
            state.passages = [];
            renderPassageFindings(form);
            return;
        }
        const token = state.selectionToken;
        try {
            const rows = typeof client.request === "function"
                ? await client.request("query", "reviews:listIdentityPassagesForDraft", { taskId: task.task_id, evidenceDraftId: draft.evidence_draft_id })
                : [];
            if (token !== state.selectionToken) return;
            state.passages = Array.isArray(rows) ? rows : [];
        } catch (error) {
            if (token !== state.selectionToken) return;
            state.passages = [];
            state.passagesError = `The record's passages could not be loaded (${error.message || "unknown error"}). Acceptance needs a finding for each; reload the task.`;
        }
        renderPassageFindings(form);
        // a record with passages needs a finding for each: the section opens
        // and its summary says so
        const details = document.getElementById("identityAccounts");
        const summary = document.getElementById("identityAccountsSummary");
        const count = (state.passages || []).length;
        if (summary) summary.textContent = count > 0 ? `Basis and accounts: ${count} passage${count === 1 ? " needs" : "s need"} a finding` : "Basis and accounts";
        if (details && (count > 0 || state.passagesError)) details.open = true;
    }

    // the link an identity basis requires, said only when that basis is chosen
    const BASIS_LINK_NEEDED = {
        successor_at_new_site: "A successor at a new site needs a Predecessor link.",
        end_and_new_foundation: "An end and new foundation needs the earlier place, Linked by location.",
        merge: "A merge needs a Merged into link.",
        split: "A split needs a Split from link.",
        uncertain: "An uncertain decision needs a Possible continuation link.",
    };

    function reflectV2Choices(form) {
        const basis = form.identityDecision?.value || "";
        const needed = document.getElementById("placeLinksNeeded");
        if (needed) {
            needed.textContent = BASIS_LINK_NEEDED[basis] || "";
            needed.hidden = !BASIS_LINK_NEEDED[basis];
        }
        const legacy = document.getElementById("legacyLinkField");
        if (legacy) legacy.hidden = basis !== "duplicate";
        const rejecting = form.decisionStatus?.value === "rejected";
        const rejectField = document.getElementById("rejectionKindField");
        if (rejectField) rejectField.hidden = !rejecting;
        for (const [key] of CRITERIA) {
            const reasonField = document.getElementById(`criterion_${key}_reason_field`);
            if (reasonField) reasonField.hidden = form[`criterion_${key}`]?.value !== "not_met";
        }
        const pill = document.getElementById("rejectionPill");
        if (pill) {
            const kind = form.rejectionKind?.value || "";
            const { assessment } = criteriaFromForm(form);
            pill.hidden = !rejecting || !kind;
            pill.textContent = rejectionPillText(kind, assessment);
        }
        const caveat = document.getElementById("criteriaCaveat");
        if (caveat) caveat.hidden = !(rejecting && form.rejectionKind?.value === "criteria_not_met");
    }

    function wireReviewV2(form) {
        state.placeLinks = [];
        state.findings = {};
        state.rulingsCited = new Set();
        const onChange = (event) => {
            const target = event.target;
            if (!target || !target.dataset) return;
            const data = target.dataset;
            if (data.linkIndex !== undefined && data.linkField) {
                const link = state.placeLinks[Number(data.linkIndex)];
                if (!link) return;
                if (data.linkField === "start" || data.linkField === "end") link[data.linkField] = chainDateFromText(target.value);
                else link[data.linkField] = String(target.value || "").trim();
                if (state.linkConfirmation !== null) clearLinkConfirmation(form);
                if (event.type === "change") {
                    renderPlaceLinkRows(form);
                    renderPassageFindings(form);
                }
                return;
            }
            if (data.findingKey !== undefined && data.findingField) {
                const account = accountsFor(data.findingKey)[Number(data.findingIndex)];
                if (!account) return;
                account[data.findingField] = data.findingField === "precinct_not_shown" ? Boolean(target.checked) : target.value;
                if (event.type === "change" && data.findingField === "relation") renderPassageFindings(form);
                return;
            }
            if (data.rulingId) {
                if (target.checked) state.rulingsCited.add(data.rulingId);
                else state.rulingsCited.delete(data.rulingId);
                const count = document.getElementById("rulingsCitedCount");
                if (count) count.textContent = String(state.rulingsCited.size);
                return;
            }
            reflectV2Choices(form);
        };
        form.addEventListener("input", onChange);
        form.addEventListener("change", onChange);
        form.addEventListener("click", (event) => {
            const button = event.target?.closest ? event.target.closest("[data-action]") : null;
            if (!button) return;
            const action = button.dataset.action;
            if (action === "add-link") {
                state.placeLinks.push({ link_type: "", other_place_ref: "" });
                renderPlaceLinkRows(form);
            } else if (action === "remove-link") {
                state.placeLinks.splice(Number(button.dataset.linkIndex), 1);
                if (state.linkConfirmation !== null) clearLinkConfirmation(form);
                renderPlaceLinkRows(form);
                renderPassageFindings(form);
            } else if (action === "add-account") {
                accountsFor(button.dataset.findingKey).push(blankAccount());
                renderPassageFindings(form);
            } else if (action === "remove-account") {
                accountsFor(button.dataset.findingKey).splice(Number(button.dataset.findingIndex), 1);
                renderPassageFindings(form);
            } else if (action === "add-possible-continuation") {
                // the uncertain finding's link, ready for the earlier place
                if (!state.placeLinks.some((link) => link.link_type === "possible_continuation")) {
                    state.placeLinks.push({ link_type: "possible_continuation", other_place_ref: "" });
                }
                if (form.identityDecision && !form.identityDecision.disabled) form.identityDecision.value = "uncertain";
                renderPlaceLinkRows(form);
                reflectV2Choices(form);
                document.querySelector?.("#placeLinkRows input")?.focus?.();
            }
        });
        // the rulings list narrows as the reviewer types an id or words
        const filter = document.getElementById("rulingsFilter");
        filter?.addEventListener?.("input", () => {
            const words = String(filter.value || "").trim().toLowerCase();
            document.querySelectorAll?.("#rulingsCitedPicker [data-ruling-text]").forEach((row) => {
                row.hidden = Boolean(words) && !row.dataset.rulingText.includes(words);
            });
            document.querySelectorAll?.("#rulingsCitedPicker .rulings-group").forEach((group) => {
                group.hidden = ![...group.querySelectorAll("[data-ruling-text]")].some((row) => !row.hidden);
            });
        });
        reflectV2Choices(form);
    }

    // true when a community an active period of the draft under review names
    // has its grouping left not sure (assertGroupingSettled on the server)
    function groupingUnsettled() {
        const draftId = currentDraft()?.evidence_draft_id;
        if (!draftId || !state.occupancy) return false;
        const active = new Set((state.occupancy.occupancies || [])
            .filter((row) => row.parent_evidence_draft_id === draftId && row.claim_status === "submitted")
            .map((row) => row.link_id)
            .filter(Boolean));
        return (state.occupancy.links?.[draftId] || []).some((link) => active.has(link.link_id) && link.grouping_basis === "uncertain");
    }

    // opens the section that holds a refused field and puts focus on it
    function focusProblem(form, focus) {
        if (focus === "findings") {
            const details = document.getElementById("identityAccounts");
            if (details) details.open = true;
            const unanswered = [...(document.querySelectorAll?.("[data-finding-field]") || [])].find((field) => !field.disabled && !String(field.value || "").trim());
            unanswered?.focus?.();
        } else if (focus === "placeLinks") {
            document.querySelector?.("#placeLinkRows select, #placeLinkRows input")?.focus?.();
        } else if (focus === "criteria") {
            const empty = CRITERIA.map(([key]) => form[`criterion_${key}`]).find((field) => field && !field.value);
            (empty || form[`criterion_${CRITERIA[0][0]}`])?.focus?.();
        } else if (focus === "communities") {
            document.querySelector?.(".community-links")?.scrollIntoView?.({ block: "center" });
        }
    }

    // the review_v2 parts of the payload, or the first problem with them
    function reviewV2Parts(form, decisionStatus, identityBasis, task) {
        const accepting = decisionStatus === "accepted_for_export";
        if (accepting && !identityBasis) return { problem: "Choose the identity decision before accepting (new place, no predecessor, is a valid answer)." };
        const placeLinks = placeLinksPayload();
        const linkProblem = placeLinksProblem(identityBasis, placeLinks, task);
        if (linkProblem) return { problem: linkProblem, focus: "placeLinks" };
        const { assessment, problem: criteriaProblem } = criteriaFromForm(form);
        if (criteriaProblem) return { problem: criteriaProblem, focus: "criteria" };
        if (accepting && !assessment) return { problem: "Assess criteria 1 to 3 (met, not met or uncertain) before accepting.", focus: "criteria" };
        if (accepting && CRITERIA.some(([key]) => assessment[key].finding === "not_met")) {
            return { problem: "A place that does not meet a criterion cannot be accepted. Reject it as not meeting the project's criteria, or revise the assessment." };
        }
        const rejectionKind = decisionStatus === "rejected" ? (form.rejectionKind?.value || "") : "";
        if (decisionStatus === "rejected" && !rejectionKind) return { problem: "Choose why the record is rejected." };
        if (rejectionKind === "criteria_not_met" && !CRITERIA.some(([key]) => assessment?.[key]?.finding === "not_met")) {
            return { problem: "A rejection on the criteria needs at least one criterion marked not met, with its reason." };
        }
        if (rejectionKind === "component_of_other_place" && !placeLinks.some((link) => link.link_type === "component_of")) {
            return { problem: "Name the place this one is part of, with a \"part of\" link." };
        }
        if (accepting && groupingUnsettled()) return { problem: UNCERTAIN_GROUPING_REFUSAL, focus: "communities" };
        const passages = currentPassages();
        if (accepting && state.passages === null) return { problem: "The record's passages are still loading. Wait for them before accepting." };
        const findings = findingsPayload();
        const findingsIssue = findingsProblem(passages, findings, accepting, identityBasis, placeLinks);
        if (findingsIssue) return { problem: findingsIssue, focus: "findings" };
        const rulings = [...(state.rulingsCited || [])].sort();
        return {
            problem: "",
            parts: {
                review_contract_version: REVIEW_CONTRACT_VERSION,
                place_links: placeLinks.length > 0 ? placeLinks : undefined,
                identity_findings: findings.length > 0 ? findings : undefined,
                criteria_assessment: assessment,
                rejection_kind: rejectionKind || undefined,
                rulings_cited: rulings.length > 0 ? rulings : undefined,
            },
        };
    }

    function decisionForm(task, draft) {
        const defaultAction = draft?.action || "";
        const hasOriginalPoint = Boolean(originalPointOf(task));
        const moved = pinMovedOn(task);
        const canDecide = task.status === "needs_review"
            || task.status === "unresolved_note"
            || task.status === "changes_requested"
            || task.status === "provisionally_closed";
        const row = state.selected || {};
        const mine = Boolean(row.review_claimed_by_me);
        const claimedByOther = Boolean(row.review_claimant_label) && !mine;
        const ownSubmission = Boolean(row.submitted_by_me);
        const opinions = Number(task.extra_opinions_required || 0);
        const claimBar = canDecide ? `
            <div class="review-claim-bar">
                ${ownSubmission ? `<div class="review-warning">You submitted this evidence; another team member must record the decision (only the author is excluded).</div>` : ""}
                ${claimedByOther ? `<div class="review-warning">Claimed for review by ${escapeHtml(row.review_claimant_label)}. Coordinate before deciding, or ask a curator to release the claim.</div>` : ""}
                ${opinions ? `<div class="review-warning">Second opinion requested (${opinions}): acceptance for export needs ${opinions} other reviewer decision${opinions === 1 ? "" : "s"} on record first.</div>` : ""}
                ${task.pending_reviewer_comment ? `<div class="review-warning">Awaiting the contributor's answer: "${escapeHtml(task.pending_reviewer_comment)}"</div>` : ""}
                <div class="review-actions">
                    ${ownSubmission || claimedByOther ? "" : mine
                        ? `<button type="button" class="secondary" id="releaseReviewButton">Release review claim</button>`
                        : `<button type="button" class="secondary" id="claimReviewButton">Claim for review</button>`}
                    ${opinions >= 2 ? "" : `<button type="button" class="secondary" id="requestOpinionButton">Call for another opinion</button>`}
                    ${task.pending_reviewer_comment ? "" : `<button type="button" class="secondary" id="requestCommentButton">Return for comment</button>`}
                </div>
                <div id="claimStatusText" class="muted" aria-live="polite"></div>
            </div>
        ` : "";
        return `
            ${reopenFlagWarningHtml(task)}
            ${revertReopenHtml(task)}
            ${claimBar}
            <form id="reviewDecisionForm" class="decision-form">
                <div class="wide">
                    <label id="decisionChoiceLabel">Decision</label>
                    <select id="decisionStatus" name="decisionStatus" required hidden tabindex="-1" aria-hidden="true" ${canDecide ? "" : "disabled"}>
                        <option value="">choose decision...</option>
                        <option value="accepted_for_export">accepted for export</option>
                        <option value="needs_more_evidence">needs more evidence</option>
                        <option value="rejected">rejected</option>
                        <option value="duplicate_task">duplicate task</option>
                        <option value="deferred">deferred</option>
                    </select>
                    <div class="decision-choice" role="group" aria-labelledby="decisionChoiceLabel">
                        <button type="button" class="primary" data-decision="accepted_for_export" aria-pressed="false" ${canDecide ? "" : "disabled"}>Accept for export</button>
                        <button type="button" class="secondary" id="requestMoreEvidence" data-decision="needs_more_evidence" aria-pressed="false" ${canDecide ? "" : "disabled"}>Request changes</button>
                        ${canDecide ? `
                            <details id="decisionMore">
                                <summary>More outcomes</summary>
                                <div class="decision-more">
                                    <button type="button" data-decision="duplicate_task">Duplicate task</button>
                                    <button type="button" data-decision="deferred">Defer</button>
                                    <button type="button" class="is-danger" data-decision="rejected">Reject</button>
                                    <button type="button" class="is-danger" id="markSystemTest" data-decision="rejected">Exclude as system test</button>
                                </div>
                            </details>
                        ` : ""}
                        <span id="decisionChosen" class="state-pill tone-rest" hidden></span>
                    </div>
                </div>
                <div>
                    <label for="identityDecision">Identity decision</label>
                    <select id="identityDecision" name="identityDecision" ${canDecide ? "" : "disabled"}>
                        <option value="">not specified</option>
                        <option value="same_site">same place</option>
                        <option value="conversion">conversion</option>
                        <option value="successor_at_new_site">successor at a new site</option>
                        <option value="end_and_new_foundation">end and new foundation</option>
                        <option value="new_candidate">new place, no predecessor</option>
                        <option value="duplicate">duplicate</option>
                        <option value="split">split</option>
                        <option value="merge">merge</option>
                        <option value="uncertain">uncertain</option>
                    </select>
                    <small class="muted identity-coding-rule">${escapeHtml(IDENTITY_CODING_RULE_NOTE)}</small>
                </div>
                <details id="identityAccounts" class="wide identity-accounts">
                    <summary id="identityAccountsSummary">Basis and accounts</summary>
                    <small class="muted">One finding for each resumption, move or change of community the record shows. Sources that disagree about one passage each get their own account.</small>
                    <div id="passageFindings">${passageFindingsHtml(!canDecide)}</div>
                </details>
                <div class="wide">
                    <label id="placeLinksLabel">Linked places</label>
                    <div id="placeLinkRows" role="group" aria-labelledby="placeLinksLabel">${placeLinkRowsHtml(!canDecide)}</div>
                    <button type="button" class="secondary" data-action="add-link" ${canDecide ? "" : "disabled"}>Add a linked place</button>
                    <small class="muted">Other place: its site identifier (n123, w456, or pow:… where one map point holds two places), an OpenStreetMap reference (osm:node/123), a candidate identifier, or the task identifier of a place in the portal.</small>
                    <small class="muted" id="placeLinksNeeded" hidden></small>
                </div>
                <div id="legacyLinkField" hidden>
                    <label for="linkedSiteIds">Linked place</label>
                    <input id="linkedSiteIds" name="linkedSiteIds" type="text" maxlength="2200" autocomplete="off" ${canDecide ? "" : "disabled"}>
                    <small class="muted">For a duplicate: the record it repeats, by site identifier, OpenStreetMap reference, candidate identifier, task identifier or source record; separate several with commas.</small>
                </div>
                <div id="linkedSiteWarning" class="review-warning wide" role="status" aria-live="polite" hidden></div>
                ${criteriaHtml(!canDecide)}
                <div id="rejectionKindField" class="wide" hidden>
                    <label for="rejectionKind">Reject as</label>
                    <select id="rejectionKind" name="rejectionKind" ${canDecide ? "" : "disabled"}>
                        ${optionsHtml(REJECTION_KINDS, "", "Choose one...")}
                    </select>
                    <span id="rejectionPill" class="state-pill tone-broken" hidden></span>
                    <small id="criteriaCaveat" class="muted" hidden>${escapeHtml(CRITERIA_REJECTION_CAVEAT)}</small>
                </div>
                ${rulingsPickerHtml(!canDecide)}
                ${hasOriginalPoint ? `
                    <div>
                        <label for="locationOutcome">Location ruling</label>
                        <select id="locationOutcome" name="locationOutcome" ${canDecide ? "" : "disabled"}>
                            <option value="">${moved ? "choose which point stands..." : "not needed (pin not moved)"}</option>
                            <option value="accept_moved_point">accept the moved point</option>
                            <option value="keep_original_point">keep the record's original point</option>
                            <option value="uncertain">location uncertain</option>
                        </select>
                        <small class="muted">${moved
                            ? "The contributor moved the pin. Accepting for export needs this ruling; the export carries the point that stands."
                            : "The contributor confirmed the record's point without moving it."}</small>
                    </div>
                ` : ""}
                <div>
                    <label for="acceptedAction">Accepted action</label>
                    <input id="acceptedAction" name="acceptedAction" value="${escapeHtml(defaultAction)}" placeholder="Usually copied from the draft action" ${canDecide ? "" : "disabled"}>
                </div>
                <div>
                    <label for="requiredFollowUp">Required follow-up</label>
                    <input id="requiredFollowUp" name="requiredFollowUp" placeholder="Only needed for more evidence" ${canDecide ? "" : "disabled"}>
                </div>
                <div class="wide">
                    <label for="decisionNote">Decision note</label>
                    <textarea id="decisionNote" name="decisionNote" placeholder="Record why this decision is appropriate. Mention source gaps, identity uncertainty, or any changes needed." ${canDecide ? "" : "disabled"}></textarea>
                </div>
                <div class="wide">
                    <div id="decisionHelp" class="review-warning">${escapeHtml(canDecide ? decisionHint("") : task.status === "reopened" ? "This task was reopened and is with the contributor. It comes back to the queue when they submit new evidence; no decision can be recorded on it now." : "This task is already reviewed or exported. Change the queue status to inspect other work, or reopen it with a reason from the contributor portal if new evidence requires action.")}</div>
                    <button type="submit" class="primary" id="recordDecisionButton" ${state.busy || !canDecide || ownSubmission ? "disabled" : ""}>Record decision</button>
                    <span id="decisionStatusText" class="muted" role="alert">${draft ? `Draft: ${escapeHtml(draft.evidence_draft_id)}` : "Accepted-for-export requires an evidence draft."}</span>
                </div>
                <input type="hidden" name="taskId" value="${escapeHtml(task.task_id)}">
            </form>
        `;
    }

    // next task id after the decided row, walking the pre-reload queue order
    // and keeping only rows still present after the reload; wraps to the top
    function nextQueueTaskId(previousIds, decidedTaskId) {
        if (state.queue.length === 0) return null;
        const remaining = new Set(state.queue.map((entry) => entry.task.task_id));
        const start = previousIds.indexOf(decidedTaskId);
        for (let offset = 1; offset <= previousIds.length; offset += 1) {
            const candidate = previousIds[(start + offset) % previousIds.length];
            if (candidate !== decidedTaskId && remaining.has(candidate)) return candidate;
        }
        return state.queue[0].task.task_id;
    }

    // post-decision pane mirroring the RA portal's "Open next task" idiom:
    // advancing stays the reviewer's click, never an auto-select
    function renderDecisionRecorded(taskStatus, previousIds, decidedTaskId) {
        const queueEmpty = state.queue.length === 0;
        els.detailPanel.innerHTML = `
            <div class="panel">
                <h2>Decision recorded</h2>
                <div class="state-banner tone-done"><span>Task is now ${escapeHtml(presentRow({ status: taskStatus }).label.toLowerCase())}.</span></div>
                <div class="review-actions">
                    <button id="openNextInQueue" class="primary" type="button" ${queueEmpty ? "disabled" : ""}>Open next in queue</button>
                </div>
                <div id="nextInQueueStatus" class="muted" aria-live="polite">
                    ${queueEmpty
                        ? "The queue for this status is empty. Change the queue status or refresh to load more work."
                        : "Or select another submitted task from the list."}
                </div>
            </div>
        `;
        document.getElementById("openNextInQueue")?.addEventListener("click", () => {
            const nextId = nextQueueTaskId(previousIds, decidedTaskId);
            if (!nextId) {
                document.getElementById("nextInQueueStatus").textContent =
                    "The queue for this status is empty. Change the queue status or refresh to load more work.";
                return;
            }
            selectTask(nextId);
        });
    }

    async function submitDecision(event) {
        event.preventDefault();
        if (!state.selected || state.busy) return;
        const draft = currentDraft();
        const form = event.currentTarget;
        const statusText = document.getElementById("decisionStatusText");
        const decisionStatus = form.decisionStatus.value;
        if (!decisionStatus) {
            statusText.textContent = "Choose a review decision.";
            statusText.className = "state-banner tone-broken";
            return;
        }
        if (form.decisionNote.value.trim().length < 8) {
            statusText.textContent = "Add a short decision note.";
            statusText.className = "state-banner tone-broken";
            return;
        }
        if (decisionStatus === "accepted_for_export" && !draft) {
            statusText.textContent = "Accepted-for-export decisions require an evidence draft.";
            statusText.className = "state-banner tone-broken";
            return;
        }
        // pi ruling 2026-09-11: acceptance for export must carry the
        // snapshot the reviewer inspected; without it the server refuses
        if (decisionStatus === "accepted_for_export" && !state.reviewSnapshot) {
            statusText.textContent = "The review snapshot has not finished loading. Wait for it, or reload the task, before accepting for export.";
            statusText.className = "state-banner tone-broken";
            return;
        }
        const locationOutcome = form.locationOutcome?.value || undefined;
        if (decisionStatus === "accepted_for_export" && pinMovedOn(currentTask()) && !locationOutcome) {
            statusText.textContent = "The contributor moved the pin: choose the location ruling before accepting.";
            statusText.className = "state-banner tone-broken";
            form.locationOutcome?.focus();
            return;
        }

        // review_v2 (definition 0.1.7): typed place links name the other
        // places; the untyped list stays for a duplicate's record alone
        const identityBasis = form.identityDecision.value || undefined;
        const linkedSiteIds = identityBasis === "duplicate" ? parseLinkedSiteIds(form.linkedSiteIds?.value) : [];
        const legacyProblem = identityBasis === "duplicate" ? linkedSiteIdsProblem(identityBasis, linkedSiteIds, currentTask()) : "";
        const v2 = legacyProblem ? { problem: legacyProblem } : reviewV2Parts(form, decisionStatus, identityBasis, currentTask());
        if (v2.problem) {
            statusText.textContent = v2.problem;
            statusText.className = "state-banner tone-broken";
            if (legacyProblem) form.linkedSiteIds?.focus();
            else focusProblem(form, v2.focus);
            return;
        }
        // every reference the server resolves, for the unmatched-link
        // warning and the published-site lookup
        const allLinkRefs = [...new Set([...linkedSiteIds, ...(v2.parts.place_links || []).map((link) => link.other_place_ref)])];

        const decision = {
            evidence_draft_id: draft?.evidence_draft_id,
            decision_status: decisionStatus,
            decision_note: form.decisionNote.value.trim() || undefined,
            accepted_action: form.acceptedAction.value.trim() || undefined,
            identity_decision: identityBasis,
            linked_site_ids: linkedSiteIds.length > 0 ? linkedSiteIds : undefined,
            location_outcome: locationOutcome,
            target_year_affects: decisionStatus === "accepted_for_export"
                ? targetYearAffectsFromDraft(draft)
                : undefined,
            required_follow_up: form.requiredFollowUp.value.trim() || undefined,
            ...v2.parts,
        };
        // the reviewer pressed Record anyway on these links for this task
        const linkKey = linkConfirmationKey(state.selected.task.task_id, allLinkRefs);
        if (allLinkRefs.length > 0 && state.linkConfirmation === linkKey) {
            decision.confirm_unmatched_links = true;
        }
        // provenance: which AI recommendation was on screen and whether the
        // human followed it — explicit button choice wins, otherwise derived
        // from the decision so the record never overstates agreement
        const agentReview = currentAgentReview();
        if (agentReview && window.PowAgentReviewPanel) {
            decision.agent_review_id = agentReview.agent_review_id;
            decision.agent_review_agreement = window.PowAgentReviewPanel.deriveAgreement(
                agentReview,
                decisionStatus,
                state.agentAgreementChoice || undefined,
            );
        }

        state.busy = true;
        const submitButton = form.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;
        statusText.textContent = "Recording review decision...";
        statusText.className = "muted";
        setTransport("saving");
        const selectedTask = state.selected.task;
        // read before the published-site wait, during which the reviewer may
        // open another task and replace the snapshot (greptile, pr #216)
        const heldSnapshot = state.reviewSnapshot;
        const snapshotHash = heldSnapshot ? heldSnapshot.snapshot_hash : undefined;
        const includeJudgments = Array.isArray(heldSnapshot?.snapshot?.recorded_judgments) ? true : undefined;
        try {
            if (!decision.confirm_unmatched_links && await linksArePublishedNzSites(allLinkRefs)) {
                decision.confirm_unmatched_links = true;
            }
            const result = await client.recordReviewDecision({
                taskId: selectedTask.task_id,
                decision,
                // sent whenever a snapshot is held, whatever the decision
                // status; the server requires it only for accepted_for_export
                snapshotHash,
                includeJudgments,
            });
            statusText.textContent = `Recorded. Task is now ${presentRow({ status: result.task_status }).label.toLowerCase()}.`;
            statusText.className = "state-banner tone-done";
            setTransport("ready");
            // keep the pre-reload order so "next" follows the reviewed row
            const decidedTaskId = selectedTask.task_id;
            const previousIds = state.queue.map((entry) => entry.task.task_id);
            state.selected = null;
            await loadQueue();
            renderDecisionRecorded(result.task_status, previousIds, decidedTaskId);
        } catch (error) {
            const message = error.message || "Could not record the review decision.";
            // a warning, not an error: the links may be right, and pressing
            // Record anyway sends the same links with the confirmation
            const warning = decision.confirm_unmatched_links ? "" : unmatchedLinkWarning(message);
            // the reviewer moved to another task while this one was in
            // flight: its form is gone, so the warning has nowhere to go
            if (warning && state.selected?.task?.task_id !== selectedTask.task_id) {
                setTransport("ready");
                return;
            }
            if (warning) {
                state.linkConfirmation = linkKey;
                showLinkConfirmation(form, warning);
                statusText.textContent = "Check the linked place. Record anyway keeps it as entered.";
                statusText.className = "state-banner tone-act";
                setTransport("ready");
                return;
            }
            // the server answered, so transport is fine; the refusal stays
            // on screen and the record button is the retry
            statusText.textContent = /stale/i.test(message) ? message : `${message} Check the form and record again.`;
            statusText.className = "state-banner tone-broken";
            setTransport("ready");
            // pi ruling 2026-09-11: a stale snapshot means the task is
            // re-read in full so the reviewer sees the current state before
            // deciding again; the failed decision is never auto-resubmitted
            if (/stale/i.test(message)) {
                state.busy = false;
                await reloadSelectedTask(selectedTask.task_id, message);
            }
        } finally {
            state.busy = false;
            if (submitButton) submitButton.disabled = false;
        }
    }

    // r-d3 (jb 2026-09-04): the standing review boundary is open on a
    // reviewer's first visit and closed on later ones; without storage it
    // stays open every time
    function setupBoundary() {
        const boundary = document.getElementById("reviewBoundary");
        if (!boundary) return;
        const key = "pow-review-boundary-seen";
        try {
            const seen = window.localStorage.getItem(key) === "1";
            boundary.open = !seen;
            if (!seen) window.localStorage.setItem(key, "1");
        } catch (_error) {
            boundary.open = true;
        }
    }

    async function init() {
        setupPageLabel();
        setupBoundary();
        // a sign-in kept on the device from before a reload (jb 2026-09-05)
        if (client.authToken) {
            state.user = await client.restoreSession().catch(() => null);
        }
        els.refreshQueue.addEventListener("click", loadQueue);
        els.queueStatus.addEventListener("change", () => {
            state.selected = null;
            renderEmptyDetail("Select a submitted task after the queue loads.");
            loadQueue();
        });
        els.queueGroupBy?.addEventListener("change", () => renderQueue());
        els.queueClaimFilter?.addEventListener("change", () => renderQueue());
        renderAuth();
        renderQueue();
        if (state.user) await loadQueue();
    }

    // the dom tests load this file with the flag set and drive the pure-ish
    // renderers directly; the page itself boots as before
    if (window.__POW_TEST_NO_BOOTSTRAP__) {
        window.__PowReviewPortalTest = { state, els, renderQueue, renderQueueRollup, renderDetail, renderEmptyDetail, decisionForm, wireRevertReopen, wireDecisionForm, submitDecision, setDecisionFormValues, setTransport, renderAuth, setupBoundary, setupPageLabel, parseLinkedSiteIds, linkedSiteIdsProblem, canDownloadRejected, rejectedCandidatesJsonl, identityLabel, placeLinksProblem, findingsProblem, criteriaFromForm, rejectionPillText, currentPassages, passageFindingsHtml, reviewV2Parts };
    } else {
        init();
    }
})();
