(function () {
    // the live backend answers the production site only (religionmap.org, the
    // CNAME). on any other origin, such as a branch preview, the portals do
    // not use it, so a session saved there never reaches the live backend.
    // the portal kit serves a copy whose address names its loopback backend,
    // which this rule leaves alone
    var url = "https://pastel-goshawk-398.convex.cloud";
    var production = location.hostname === "religionmap.org" || location.hostname === "www.religionmap.org";
    var hosted = /^https:\/\/[a-z0-9-]+\.convex\.cloud$/.test(url);
    var allowed = production || !hosted;
    window.POW_CONVEX_CONFIG = {
        enabled: allowed,
        url: allowed ? url : "",
        googleClientId: "365609603908-modldahk3205acfdf1pshhckufho13v0.apps.googleusercontent.com",
        countryCode: "NZ",
    };
    // the early connection to the backend, on the production site only
    if (allowed && hosted && document.head) {
        var hint = document.createElement("link");
        hint.rel = "preconnect";
        hint.href = url;
        hint.crossOrigin = "";
        document.head.appendChild(hint);
    }
})();
