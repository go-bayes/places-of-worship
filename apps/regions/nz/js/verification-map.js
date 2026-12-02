const SEARCH_PARAMS = new URLSearchParams(window.location.search);
// the public product name (jb ruling 2026-11-03): one name on every tab and
// header, the country after it, and the surface as a muted sub-line; the
// batch never names the page (jb 2026-09-20)
const PRODUCT_NAME = "religionmap.org";
const DEMO_MODE = SEARCH_PARAMS.get("demo") !== "0";
const INTAKE_ENABLED = DEMO_MODE;
const PATH_COUNTRY_PARAM = window.location.pathname.match(/\/regions\/([a-z]{2})\//)?.[1] || "";
const CONFIG_COUNTRY_PARAM = String(window.POW_CONVEX_CONFIG?.countryCode || "").toLowerCase();
const REQUESTED_COUNTRY_PARAM = String(SEARCH_PARAMS.get("country") || "").toLowerCase();
const COUNTRY_CONFIGS = {
    nz: {
        countryCode: "NZ",
        countryName: "New Zealand",
        targetYears: ["2013", "2018", "2023"],
        defaultTargetYear: "2023",
        dataPath: "apps/regions/nz/data/",
        mapCentre: [-41.235726, 172.5118422],
        mapZoom: 6,
        collectionBatch: "nz-map-workbench-demo",
        sourceDatasetId: "nz_static_verification_map",
        mapSource: "nz_verification_static_map_workbench",
        nominationSource: "nz_verification_static_map_nomination",
        defaultAssignmentBatchId: "nz-temporal-ra-workpack-001",
        datedPlaces: "../nz/data/dated_places.geojson",
        // the pin panel's search and coordinate placeholders
        pinExample: { place: "St Paul's, Wellington", lat: -41.2865, lng: 174.7762 },
        // pure entry only: nz assigned tasks keep the guided form
        rapidNominationEntry: true,
        temporalLossAction: {
            value: "present_2013_absent_2018",
            label: "Present in 2013, absent in 2018",
            statuses: {
                "2013": "present",
                "2018": "absent",
                "2023": "not_assessed",
            },
            note: "Evidence appears to support worship use in 2013 and absence by 2018; reviewer to confirm dates and status.",
        },
    },
    vu: {
        countryCode: "VU",
        pinExample: { place: "Mele, Efate", lat: -17.74043, lng: 168.321 },
        countryName: "Vanuatu",
        targetYears: ["1989", "1999", "2009", "2020"],
        defaultTargetYear: "2020",
        dataPath: "",
        mapCentre: [-16.2902, 167.7019],
        mapZoom: 7,
        collectionBatch: "vu-map-workbench-demo",
        sourceDatasetId: "vu_static_verification_map",
        mapSource: "vu_verification_static_map_workbench",
        nominationSource: "vu_verification_static_map_nomination",
        defaultAssignmentBatchId: "vu-source-first-test-001",
        rapidCurrentEntry: true,
        rapidNominationEntry: true,
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "1989": "present",
                "2020": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    // target years are the census waves each country's data map ships;
    // backend-only queues until task batches are seeded.
    al: {
        countryCode: "AL",
        countryName: "Albania",
        targetYears: ["2011", "2023"],
        defaultTargetYear: "2023",
        dataPath: "",
        mapCentre: [41.15, 20.05],
        mapZoom: 7,
        collectionBatch: "al-map-workbench-demo",
        sourceDatasetId: "al_static_verification_map",
        mapSource: "al_verification_static_map_workbench",
        nominationSource: "al_verification_static_map_nomination",
        defaultAssignmentBatchId: "al-source-first-test-001",
        datedPlaces: "../al/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2011": "present",
                "2023": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    au: {
        countryCode: "AU",
        countryName: "Australia",
        targetYears: ["2016", "2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [-25.5, 134.5],
        mapZoom: 3.2,
        collectionBatch: "au-map-workbench-demo",
        sourceDatasetId: "au_static_verification_map",
        mapSource: "au_verification_static_map_workbench",
        nominationSource: "au_verification_static_map_nomination",
        defaultAssignmentBatchId: "au-source-first-test-001",
        datedPlaces: "../au/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2016": "present",
                "2021": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    br: {
        countryCode: "BR",
        countryName: "Brazil",
        targetYears: ["2000", "2010", "2022"],
        defaultTargetYear: "2022",
        dataPath: "",
        mapCentre: [-14.2, -53.2],
        mapZoom: 4,
        collectionBatch: "br-map-workbench-demo",
        sourceDatasetId: "br_static_verification_map",
        mapSource: "br_verification_static_map_workbench",
        nominationSource: "br_verification_static_map_nomination",
        defaultAssignmentBatchId: "br-source-first-test-001",
        datedPlaces: "../br/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2000": "present",
                "2022": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    bs: {
        countryCode: "BS",
        countryName: "Bahamas",
        targetYears: ["2010"],
        defaultTargetYear: "2010",
        dataPath: "",
        mapCentre: [24.7, -77.4],
        mapZoom: 6,
        collectionBatch: "bs-map-workbench-demo",
        sourceDatasetId: "bs_static_verification_map",
        mapSource: "bs_verification_static_map_workbench",
        nominationSource: "bs_verification_static_map_nomination",
        defaultAssignmentBatchId: "bs-source-first-test-001",
        datedPlaces: "../bs/data/dated_places.geojson",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2010": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    ca: {
        countryCode: "CA",
        countryName: "Canada",
        targetYears: ["2001", "2011", "2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [56.1, -96.8],
        mapZoom: 3,
        collectionBatch: "ca-map-workbench-demo",
        sourceDatasetId: "ca_static_verification_map",
        mapSource: "ca_verification_static_map_workbench",
        nominationSource: "ca_verification_static_map_nomination",
        defaultAssignmentBatchId: "ca-source-first-test-001",
        datedPlaces: "../ca/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2001": "present",
                "2021": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    cz: {
        countryCode: "CZ",
        countryName: "Czechia",
        targetYears: ["2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [49.82, 15.47],
        mapZoom: 7,
        collectionBatch: "cz-map-workbench-demo",
        sourceDatasetId: "cz_static_verification_map",
        mapSource: "cz_verification_static_map_workbench",
        nominationSource: "cz_verification_static_map_nomination",
        defaultAssignmentBatchId: "cz-source-first-test-001",
        datedPlaces: "../cz/data/dated_places.geojson",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2021": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    gh: {
        countryCode: "GH",
        countryName: "Ghana",
        targetYears: ["2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [7.9, -1.2],
        mapZoom: 6,
        collectionBatch: "gh-map-workbench-demo",
        sourceDatasetId: "gh_static_verification_map",
        mapSource: "gh_verification_static_map_workbench",
        nominationSource: "gh_verification_static_map_nomination",
        defaultAssignmentBatchId: "gh-source-first-test-001",
        datedPlaces: "../gh/data/dated_places.geojson",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2021": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    ie: {
        countryCode: "IE",
        countryName: "Ireland",
        targetYears: ["2011", "2016", "2022"],
        defaultTargetYear: "2022",
        dataPath: "",
        mapCentre: [53.35, -8.1],
        mapZoom: 6,
        collectionBatch: "ie-map-workbench-demo",
        sourceDatasetId: "ie_static_verification_map",
        mapSource: "ie_verification_static_map_workbench",
        nominationSource: "ie_verification_static_map_nomination",
        defaultAssignmentBatchId: "ie-source-first-test-001",
        datedPlaces: "../ie/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2011": "present",
                "2022": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    in: {
        countryCode: "IN",
        countryName: "India",
        targetYears: ["2001", "2011"],
        defaultTargetYear: "2011",
        dataPath: "",
        mapCentre: [22.5, 79.0],
        mapZoom: 5,
        collectionBatch: "in-map-workbench-demo",
        sourceDatasetId: "in_static_verification_map",
        mapSource: "in_verification_static_map_workbench",
        nominationSource: "in_verification_static_map_nomination",
        defaultAssignmentBatchId: "in-source-first-test-001",
        datedPlaces: "../in/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2001": "present",
                "2011": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    ke: {
        countryCode: "KE",
        countryName: "Kenya",
        targetYears: ["2019"],
        defaultTargetYear: "2019",
        dataPath: "",
        mapCentre: [0.2, 37.9],
        mapZoom: 6,
        collectionBatch: "ke-map-workbench-demo",
        sourceDatasetId: "ke_static_verification_map",
        mapSource: "ke_verification_static_map_workbench",
        nominationSource: "ke_verification_static_map_nomination",
        defaultAssignmentBatchId: "ke-source-first-test-001",
        datedPlaces: "../ke/data/dated_places.geojson",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2019": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    kr: {
        countryCode: "KR",
        countryName: "South Korea",
        targetYears: ["2005", "2015"],
        defaultTargetYear: "2015",
        dataPath: "",
        mapCentre: [36.3, 127.8],
        mapZoom: 7,
        collectionBatch: "kr-map-workbench-demo",
        sourceDatasetId: "kr_static_verification_map",
        mapSource: "kr_verification_static_map_workbench",
        nominationSource: "kr_verification_static_map_nomination",
        defaultAssignmentBatchId: "kr-source-first-test-001",
        datedPlaces: "../kr/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2005": "present",
                "2015": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    mw: {
        countryCode: "MW",
        countryName: "Malawi",
        targetYears: ["2018"],
        defaultTargetYear: "2018",
        dataPath: "",
        mapCentre: [-13.4, 34.3],
        mapZoom: 6,
        collectionBatch: "mw-map-workbench-demo",
        sourceDatasetId: "mw_static_verification_map",
        mapSource: "mw_verification_static_map_workbench",
        nominationSource: "mw_verification_static_map_nomination",
        defaultAssignmentBatchId: "mw-source-first-test-001",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2018": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    mx: {
        countryCode: "MX",
        countryName: "Mexico",
        targetYears: ["2000", "2010", "2020"],
        defaultTargetYear: "2020",
        dataPath: "",
        mapCentre: [23.6, -102.5],
        mapZoom: 4,
        collectionBatch: "mx-map-workbench-demo",
        sourceDatasetId: "mx_static_verification_map",
        mapSource: "mx_verification_static_map_workbench",
        nominationSource: "mx_verification_static_map_nomination",
        defaultAssignmentBatchId: "mx-source-first-test-001",
        datedPlaces: "../mx/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2000": "present",
                "2020": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    pt: {
        countryCode: "PT",
        countryName: "Portugal",
        targetYears: ["2011", "2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [39.6, -8.0],
        mapZoom: 6,
        collectionBatch: "pt-map-workbench-demo",
        sourceDatasetId: "pt_static_verification_map",
        mapSource: "pt_verification_static_map_workbench",
        nominationSource: "pt_verification_static_map_nomination",
        defaultAssignmentBatchId: "pt-source-first-test-001",
        datedPlaces: "../pt/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2011": "present",
                "2021": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    ro: {
        countryCode: "RO",
        countryName: "Romania",
        targetYears: ["2011", "2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [45.85, 24.97],
        mapZoom: 7,
        collectionBatch: "ro-map-workbench-demo",
        sourceDatasetId: "ro_static_verification_map",
        mapSource: "ro_verification_static_map_workbench",
        nominationSource: "ro_verification_static_map_nomination",
        defaultAssignmentBatchId: "ro-source-first-test-001",
        datedPlaces: "../ro/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2011": "present",
                "2021": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    rw: {
        countryCode: "RW",
        countryName: "Rwanda",
        targetYears: ["2012", "2022"],
        defaultTargetYear: "2022",
        dataPath: "",
        mapCentre: [-1.94, 29.9],
        mapZoom: 8,
        collectionBatch: "rw-map-workbench-demo",
        sourceDatasetId: "rw_static_verification_map",
        mapSource: "rw_verification_static_map_workbench",
        nominationSource: "rw_verification_static_map_nomination",
        defaultAssignmentBatchId: "rw-source-first-test-001",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2012": "present",
                "2022": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    sk: {
        countryCode: "SK",
        countryName: "Slovakia",
        targetYears: ["2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [48.7, 19.7],
        mapZoom: 7,
        collectionBatch: "sk-map-workbench-demo",
        sourceDatasetId: "sk_static_verification_map",
        mapSource: "sk_verification_static_map_workbench",
        nominationSource: "sk_verification_static_map_nomination",
        defaultAssignmentBatchId: "sk-source-first-test-001",
        datedPlaces: "../sk/data/dated_places.geojson",
        // single shipped wave: the loss action reads as closed/changed
        // use by the target year rather than a two-year contrast
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Closed or changed use by the target year",
            statuses: {
                "2021": "absent",
            },
            note: "Evidence appears to support closure or changed use by the target year; reviewer to confirm dates and status.",
        },
    },
    uk: {
        countryCode: "UK",
        countryName: "United Kingdom",
        targetYears: ["2001", "2011", "2021"],
        defaultTargetYear: "2021",
        dataPath: "",
        mapCentre: [54.7, -3.4],
        mapZoom: 5,
        collectionBatch: "uk-map-workbench-demo",
        sourceDatasetId: "uk_static_verification_map",
        mapSource: "uk_verification_static_map_workbench",
        nominationSource: "uk_verification_static_map_nomination",
        defaultAssignmentBatchId: "uk-source-first-test-001",
        datedPlaces: "../uk/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2001": "present",
                "2021": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    us: {
        countryCode: "US",
        countryName: "United States",
        targetYears: ["2000", "2010", "2020"],
        defaultTargetYear: "2020",
        dataPath: "",
        mapCentre: [39.8, -98.6],
        mapZoom: 4,
        collectionBatch: "us-map-workbench-demo",
        sourceDatasetId: "us_static_verification_map",
        mapSource: "us_verification_static_map_workbench",
        nominationSource: "us_verification_static_map_nomination",
        defaultAssignmentBatchId: "us-source-first-test-001",
        datedPlaces: "../us/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2000": "present",
                "2020": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    za: {
        countryCode: "ZA",
        countryName: "South Africa",
        targetYears: ["1996", "2001", "2022"],
        defaultTargetYear: "2022",
        dataPath: "",
        mapCentre: [-29.0, 24.7],
        mapZoom: 5,
        collectionBatch: "za-map-workbench-demo",
        sourceDatasetId: "za_static_verification_map",
        mapSource: "za_verification_static_map_workbench",
        nominationSource: "za_verification_static_map_nomination",
        defaultAssignmentBatchId: "za-source-first-test-001",
        datedPlaces: "../za/data/dated_places.geojson",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "1996": "present",
                "2022": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
    zm: {
        countryCode: "ZM",
        countryName: "Zambia",
        targetYears: ["2010", "2022"],
        defaultTargetYear: "2022",
        dataPath: "",
        mapCentre: [-13.5, 27.8],
        mapZoom: 6,
        collectionBatch: "zm-map-workbench-demo",
        sourceDatasetId: "zm_static_verification_map",
        mapSource: "zm_verification_static_map_workbench",
        nominationSource: "zm_verification_static_map_nomination",
        defaultAssignmentBatchId: "zm-source-first-test-001",
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {
                "2010": "present",
                "2022": "absent",
            },
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    },
};
// every country opens the portal (jb ruling r-h1, 2026-09-03): a code
// outside the hand-tuned configs above resolves through the world registry
// (apps/shared/data/country-registry.js, generated) into a config with no
// census years and no assigned work. the periods and the chain record as
// usual; the census-year derivations start the day the registry names a
// year. the nomination batch stands in as the assignment batch so the
// sidebar keeps its sign-in gate and the rapid entry lanes
const COUNTRY_REGISTRY = (() => {
    const doc = window.POW_COUNTRY_REGISTRY;
    const list = doc && Array.isArray(doc.countries) ? doc.countries : [];
    return new Map(list.map(entry => [String(entry.code || "").toLowerCase(), entry]));
})();
// the tiles name a place's country by iso code (GB where the project says uk)
const COUNTRY_REGISTRY_BY_ISO = new Map([...COUNTRY_REGISTRY.values()].map(entry => [String(entry.iso2 || entry.code || "").toUpperCase(), entry]));
function registryCountryConfig(entry) {
    const code = String(entry.code || "").toLowerCase();
    const name = entry.name || code.toUpperCase();
    return {
        countryCode: code.toUpperCase(),
        countryName: name,
        targetYears: [],
        defaultTargetYear: "",
        dataPath: "",
        mapCentre: Array.isArray(entry.centre) ? entry.centre : [0, 0],
        mapZoom: Number.isFinite(entry.zoom) ? entry.zoom : 2,
        collectionBatch: `${code}-map-workbench-demo`,
        sourceDatasetId: `${code}_static_verification_map`,
        mapSource: `${code}_verification_static_map_workbench`,
        nominationSource: `${code}_verification_static_map_nomination`,
        defaultAssignmentBatchId: `manual-${code}`,
        assignmentsOffered: false,
        rapidCurrentEntry: true,
        rapidNominationEntry: true,
        fromRegistry: true,
        temporalLossAction: {
            value: "target_year_loss_or_changed_use",
            label: "Present in one target year, absent in a later target year",
            statuses: {},
            note: "Evidence appears to support worship use in one target year and absence or changed use in a later target year; reviewer to confirm dates and status.",
        },
    };
}
function countryConfigKey(value) {
    const raw = String(value || "").toLowerCase();
    // the tiles and the public map may hand over an iso code (gb) where the
    // project keeps its own (uk); either spelling opens the same country
    const byIso = COUNTRY_REGISTRY_BY_ISO.get(raw.toUpperCase());
    const key = byIso ? String(byIso.code).toLowerCase() : raw;
    if (Object.prototype.hasOwnProperty.call(COUNTRY_CONFIGS, key)) return key;
    const entry = COUNTRY_REGISTRY.get(key);
    if (!entry) return "";
    COUNTRY_CONFIGS[key] = registryCountryConfig(entry);
    return key;
}

const PATH_COUNTRY_KEY = countryConfigKey(PATH_COUNTRY_PARAM);
const CONFIG_COUNTRY_KEY = countryConfigKey(CONFIG_COUNTRY_PARAM);
const REQUESTED_COUNTRY_KEY = countryConfigKey(REQUESTED_COUNTRY_PARAM);
// an explicit code nobody knows opens a neutral world view rather than
// new zealand (iso 3166 reserves zz for "unknown"; the server refuses its
// intake, so nothing can be filed against it); the path and config keys
// keep their new zealand default
if (REQUESTED_COUNTRY_PARAM && !REQUESTED_COUNTRY_KEY) {
    COUNTRY_CONFIGS.zz = registryCountryConfig({ code: "zz", name: "the world", centre: [10, 20], zoom: 2 });
}
const COUNTRY_KEY = REQUESTED_COUNTRY_KEY || (REQUESTED_COUNTRY_PARAM ? "zz" : "") || PATH_COUNTRY_KEY || CONFIG_COUNTRY_KEY || "nz";
const COUNTRY_CONFIG = COUNTRY_CONFIGS[COUNTRY_KEY];
// entry follows the pin (jb ruling 2026-09-23: "sign in at a country, but
// allow entry to move effortlessly between them; a PoW is a place on a
// map in time, and countries can be recovered from places and time"). the
// page is where the contributor lands; the entry's country is derived
// from the pin, or the quick photo's fix, through the shared resolver:
// the page manifest's exact outlines, then the world outlines, then the
// registry's boxes until either manifest arrives. a moved entry carries a
// warning, never a block; the derived country is the present-day index
// the review queue and the master data use, not a historical claim
const ENTRY_COUNTRY_PAGE_MANIFEST = "../_shared/data/region-bboxes.json";
const ENTRY_COUNTRY_WORLD_MANIFEST = "../../shared/data/world-outlines.json";
const REGISTRY_REGIONS = [...COUNTRY_REGISTRY.values()]
    .filter(entry => Array.isArray(entry.bbox) && entry.bbox.length === 4)
    .map(entry => ({ code: String(entry.code || "").toLowerCase(), name: entry.name || "", boxes: [entry.bbox] }));
// F1: the contracts validate dates against a country's floor (date-floor.js).
// this is the page's floor, in force until the portal binds the live one
// (bindDateFloor), which follows the country the open form records
window.POW_DATE_FLOOR_YEAR = window.PowDateFloor ? window.PowDateFloor.yearFor(COUNTRY_CONFIG.countryCode) : 1600;
const TARGET_YEARS = COUNTRY_CONFIG.targetYears;
const DEFAULT_TARGET_YEAR = COUNTRY_CONFIG.defaultTargetYear || TARGET_YEARS[TARGET_YEARS.length - 1] || "";
const BACKEND_CONFIG = window.POW_CONVEX_CONFIG || {};
const BACKEND_CONFIGURED = Boolean(BACKEND_CONFIG.enabled && BACKEND_CONFIG.url && BACKEND_CONFIG.googleClientId);
const FULL_MAP_MODE = SEARCH_PARAMS.get("full") === "1" || SEARCH_PARAMS.get("batch") === "all";
const REQUESTED_ASSIGNMENT_BATCH_ID = (SEARCH_PARAMS.get("batch") || "").trim();
const DEFAULT_ASSIGNMENT_BATCH_ID = COUNTRY_CONFIG.defaultAssignmentBatchId || "";
const ASSIGNMENT_BATCH_ID = FULL_MAP_MODE
    ? ""
    : (REQUESTED_ASSIGNMENT_BATCH_ID || (BACKEND_CONFIGURED ? DEFAULT_ASSIGNMENT_BATCH_ID : ""));
const ASSIGNMENT_MODE = ASSIGNMENT_BATCH_ID.length > 0;
// two gates where one used to conflate assigned work with pure entry
// (jb 2026-08-31): rapidCurrentEntry keeps a country's ASSIGNED batch on
// the rapid form (vu's source-first design); rapidNominationEntry puts
// PURE ENTRY (add places) on the same rapid form wherever the server's
// country intake registry has bounds (vu and nz today)
const RAPID_ASSIGNED_ENTRY = Boolean(
    COUNTRY_CONFIG.rapidCurrentEntry
    && ASSIGNMENT_MODE
    && SEARCH_PARAMS.get("detailed") !== "1"
);
const RAPID_NOMINATION_ENTRY = Boolean(
    COUNTRY_CONFIG.rapidNominationEntry
    && ASSIGNMENT_MODE
    && SEARCH_PARAMS.get("detailed") !== "1"
);
const RAPID_ANY_ENTRY = RAPID_ASSIGNED_ENTRY || RAPID_NOMINATION_ENTRY;
const HISTORICAL_CLAIM_ENTRY = ASSIGNMENT_MODE;
// optional personalised hint: invitation links may include ?email=ra@example.com
// so the sign-in card can name the specific invited account
const INVITED_EMAIL_HINT = (SEARCH_PARAMS.get("email") || "").trim();

// strict coordinate parse for the nominate hand-off: the value must be
// present and, once trimmed, a plain signed decimal (no exponent, hex, plus
// prefix or trailing characters). returns NaN otherwise
function strictCoordinate(raw) {
    if (typeof raw !== "string") return Number.NaN;
    const trimmed = raw.trim();
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return Number.NaN;
    return Number(trimmed);
}

// what the map-pin notice says keeps a nominate link waiting, by reason
const MAP_PIN_WAIT_REASONS = {
    entry: "Another entry is open; finish it or cancel it first.",
    revision: "A revision is open; finish it or cancel it first.",
    photo: "A quick photo is being taken, is open or is being sent; finish or cancel it first.",
    submission: "The portal is saving or loading; wait for it to finish.",
    attachments: "Files for your last entry are still to be added or are uploading; add them or leave that entry first.",
    location: "The portal is still finding your position; wait for it to finish.",
    unsaved: "You have unsaved changes; save or cancel them first.",
    saved: "Work you started is saved on this device; finish it from the place where you started it.",
    task: "A task, form or finished entry is open in the work pane; close it first.",
    unavailable: "The nomination could not open here yet.",
};

// public-map hand-off (jb 2026-09-03): ?revise=1 opens the revise flow for
// the linked place; ?report_issue=1 keeps the standalone issue form;
// ?nominate=1 (map pin) carries only a strictly parsed pin position. pure
// so the parse is testable; the caller decides what to open and when
function deepLinkContextFromParams(params) {
    const mode = params.get("revise") === "1"
        ? "revise"
        : params.get("report_issue") === "1"
            ? "report_issue"
            : params.get("nominate") === "1" ? "nominate" : null;
    if (!mode) return null;
    if (mode === "nominate") {
        const latitude = strictCoordinate(params.get("lat"));
        const longitude = strictCoordinate(params.get("lng"));
        return {
            mode,
            latitude,
            longitude,
            hasCoords: Number.isFinite(latitude) && Number.isFinite(longitude)
                && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180,
        };
    }
    const latitude = Number.parseFloat(params.get("lat") || "");
    const longitude = Number.parseFloat(params.get("lng") || "");
    const osmId = (params.get("osm_id") || "").trim();
    const osmTypeRaw = (params.get("osm_type") || "").trim().toLowerCase();
    const type = osmTypeRaw || "node";
    const osmType = osmId && ["node", "way", "relation"].includes(type) ? type : undefined;
    return {
        mode,
        name: (params.get("name") || "").trim(),
        latitude,
        longitude,
        hasCoords: Number.isFinite(latitude) && Number.isFinite(longitude)
            && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180,
        siteId: (params.get("site_id") || "").trim() || undefined,
        osmId: osmId || undefined,
        osmType,
        hasTypedOsmKey: Boolean(osmId && osmTypeRaw),
    };
}
const ASSIGNMENT_SESSION_SEGMENT = ASSIGNMENT_BATCH_ID
    ? `:${ASSIGNMENT_BATCH_ID.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 64)}`
    : "";
const LEGACY_SESSION_LOG_KEY = "pow_ra_session_v1";
const LEGACY_RA_INITIALS_KEY = "pow_ra_initials";
const COUNTRY_SESSION_LOG_KEY = `pow_ra_session_v1:${COUNTRY_CONFIG.countryCode.toLowerCase()}`;
const SESSION_LOG_KEY_PREFIX = `${COUNTRY_SESSION_LOG_KEY}${ASSIGNMENT_SESSION_SEGMENT}:`;
const RA_INITIALS_KEY = `pow_ra_initials:${COUNTRY_CONFIG.countryCode.toLowerCase()}`;
const SESSION_RECENT_LIMIT = 25;
const ACTIVE_ASSIGNMENT_STATUSES = new Set(["open", "in_progress", "draft_saved", "changes_requested", "reopened"]);
const MY_WORK_STATUSES = [
    "in_progress",
    "draft_saved",
    "needs_review",
    "unresolved_note",
    "changes_requested",
    "skipped",
    "reviewed",
    "exported",
];
// statuses whose tasks may start a revision; must match the server's
// revisionTransitions table in convex/evidence.ts
const REVISION_ELIGIBLE_STATUSES = new Set(["needs_review", "unresolved_note", "changes_requested"]);
// statuses where a loaded editable draft can be re-attached as the active
// revision without a server call: the task keeps its queue status while the
// revision rides alongside. changes_requested is deliberately absent — its
// revision must start through the server so the transition to in_progress
// and the task event are recorded (reviews:feedbackLoopMetrics keys on them)
const REVISION_AUTO_ATTACH_STATUSES = new Set(["needs_review", "unresolved_note"]);
// human labels for the rapid current-observation vocabulary; the values
// are the server contract in convex/model.ts
// jb 2026-09-03: the period cards and the chain sit inside the rapid form
// (nominations and revisions) so dates are entered before submission; the
// cards persist under this key until they are recorded or discarded
const RAPID_PIN_PERIODS_KEY = "rapid-pin-periods";
const RAPID_STATUS_LABELS = {
    currently_used_for_worship: "Used for worship",
    place_exists_worship_uncertain: "Exists; worship use uncertain",
    place_exists_not_used_for_worship: "Exists; not used for worship",
    place_no_longer_exists: "Used to exist here; gone now",
    could_not_determine: "Could not determine",
};
const RAPID_BASIS_LABELS = {
    direct_field_observation: "I observed it in person",
    local_investigator_account: "I know it through local fieldwork",
    named_public_source: "I checked a named public source",
    other: "Other evidence",
};
const HISTORICAL_CLAIM_KIND_LABELS = {
    structure: "Structure or building",
    worship_function: "Worship function",
    denomination_or_affiliation: "Denomination or affiliation",
    leadership: "Leadership",
    shared_use: "Shared or concurrent worship use",
    // definition 0.1.7: dated attributes with a coded value
    // (assertClaimValueCode in convex/lib/historicalClaims.ts)
    legal_standing: "Legal standing",
    site_state: "State of the site",
    other_use: "Other use of the site",
    classification_local: "Local classification",
    classification_legal: "Legal classification",
    polity: "Polity",
    other: "Other history",
};
// the coded values a claim kind takes, as a list to choose from or as text
const HISTORICAL_CLAIM_VALUE_PROMPTS = {
    legal_standing: "Legal standing the source states",
    site_state: "State of the site",
    other_use: "The other use (such as museum, café or dwelling)",
    classification_local: "The classification",
    classification_legal: "The classification",
    polity: "The polity",
};
const HISTORICAL_CLAIM_CODE_LISTS = () => ({
    legal_standing: window.PowHistoricalClaim?.LEGAL_STANDING_CODES || [],
    site_state: window.PowHistoricalClaim?.SITE_STATE_CODES || [],
});
const HISTORICAL_CLAIM_AUTHORITY_KINDS = ["classification_local", "classification_legal"];
const HISTORICAL_CLAIM_TIMING_LABELS = {
    event: "Event",
    state: "State over an interval",
};
// definition 0.1.7: every status and vocabulary label comes from the shared
// table in js/status-vocabulary.js, which a parity test holds equal to the
// validators in convex/model.ts; stored values never change
const VOCAB = window.PowStatusVocabulary;
// three levels on new writes; a stored "uncertain" still shows as
// itself on a card that carries it, labelled as no longer offered
const HISTORICAL_CONFIDENCE_LABELS = {
    high: "High",
    moderate: "Moderate",
    low: "Low",
};
const CONFIDENCE_HELP = "High: two independent contemporary sources (add the second). Moderate: one contemporary source, or two later ones. Low: inferred from architecture, from tradition, or from an OpenStreetMap volunteer's tagging.";
const HISTORICAL_SOURCE_BASIS_LABELS = {
    inscription_or_document_observed: "Inscription or document I observed",
    local_investigator_account: "Local investigator account",
    named_public_source: "Named public source",
    // definition 0.1.7: a community's own account of its history
    community_own_account: "The community's own account",
    other: "Other source or informant basis",
};
// occupancy_v1 vocab (docs/development/occupancy-build-brief-2026-09-02.md);
// the client mirror in occupancy-contract.js validates against the same sets
const OCCUPANCY_START_MODE_OPTIONS = [
    ["known", "Known date"],
    ["between", "Between two dates"],
    ["by", "By a date (no earlier bound)"],
    ["unknown", "Unknown"],
];
// definition 0.1.7: arrival_stated and departure_stated say this community
// came or left and nothing about other worship at the place; "unknown" is
// set by the start or end mode, never chosen here
const OCCUPANCY_START_BASIS_OPTIONS = VOCAB.options("START_BASIS", ["unknown"]);
const OCCUPANCY_END_MODE_OPTIONS = [
    ["still_active", "Still in use"],
    ["known", "Known date"],
    ["between", "Between two dates"],
    ["after", "After a date (no later bound)"],
    ["unknown", "Unknown"],
];
const OCCUPANCY_END_BASIS_OPTIONS = VOCAB.options("END_BASIS", ["unknown"]);
// definition 0.1.7: a building moved inside the area the place used before
// stays the same place; a move to a different property names the
// destination, which may already be a place of worship
const OCCUPANCY_END_REASON_OPTIONS = VOCAB.options("END_REASON");
// definition 0.1.7: how often worship recurred in the period. a stored
// "uncertain" is no longer offered; a card that carries it shows it, so the
// contributor can choose a frequency or Not stated
const OCCUPANCY_USE_FREQUENCY_OPTIONS = VOCAB.options("USE_FREQUENCY", ["uncertain"]);
const LEGACY_USE_FREQUENCY_OPTION = ["uncertain", VOCAB.label("USE_FREQUENCY", "uncertain")];
// "What is this card?": each choice sets the card kind and the occurrence
const CARD_CHOICES = VOCAB.CARD_CHOICE;
const DEFAULT_CARD_CHOICE = CARD_CHOICES[0];
const ESTABLISHED_BASIS_OPTIONS = VOCAB.options("ESTABLISHED_BASIS");
const COVERAGE_OPTIONS = VOCAB.options("COVERAGE");
const SOURCE_KIND_OPTIONS = VOCAB.options("SOURCE_KIND");
const COMMUNITY_ROLE_OPTIONS = VOCAB.options("COMMUNITY_ROLE");
const PARTICIPATION_MODE_OPTIONS = VOCAB.options("PARTICIPATION_MODE");
const ASYNC_BASIS_OPTIONS = VOCAB.options("ASYNC_BASIS");
// the link attributes a card carries for its community (convex/model.ts
// pendingOccupancyCards); the first card of each link holds the inputs and
// every card of that link takes the same values
const LINK_FIELDS = [
    "communityLabel", "communityRole", "participationMode", "asyncBasis", "spaceLabel",
    "organisingBodyLabel", "worshipFormLabel", "traditionLabel", "groupingBasis", "groupingNote",
];
// the link attributes as occupancy_links rows spell them
const LINK_ROW_FIELDS = {
    communityLabel: "community_label", communityRole: "community_role", participationMode: "participation_mode",
    asyncBasis: "async_basis", spaceLabel: "space_label", organisingBodyLabel: "organising_body_label",
    worshipFormLabel: "worship_form_label", traditionLabel: "tradition_label", groupingBasis: "grouping_basis",
    groupingNote: "grouping_note",
};
// the source fields typed once for a set of periods and written to every
// card (the server checks them per segment)
const SHARED_SOURCE_FIELDS = ["sourceKind", "secondSourceReference"];

// a card's own source, when it rests on a different record from the
// periods' source (a later directory entry, say): it replaces the shared
// title and reference on that card only, so two cards can cite different
// sources and a reviewer can bridge the years between them
function cardOwnSource(segment) {
    const title = String(segment?.cardSourceTitle || "").trim();
    const reference = String(segment?.cardSourceReference || "").trim();
    return { ...(title ? { sourceTitle: title } : {}), ...(reference ? { sourceReference: reference } : {}) };
}

// the provenance typed once for a set of periods, other than its source
// title and reference. a set recorded elsewhere (an import, say) can carry
// different values on different cards: on reload a card whose stored values
// differ from the first card's keeps them as its own, so saving the set
// again does not copy the first card's clearance, basis, account or
// confidence onto it. a card whose stored clearance differs also keeps the
// shared clearance it was loaded under, so saving tells a shared control
// the contributor left alone from one they changed
const CARD_PROVENANCE_FIELDS = ["confidence", "confidenceBasis", "sourceBasis", "sourceAccount", "uncertaintyNote", "privacyFlag"];
const PRIVACY_FLAG_RANK = { clear: 0, needs_review: 1, restricted: 2 };
const privacyRank = (flag) => PRIVACY_FLAG_RANK[flag] ?? PRIVACY_FLAG_RANK.restricted;

function restoreCardProvenance(segments, rows) {
    const first = window.PowOccupancy.provenanceFromRow(rows[0]);
    segments.forEach((segment, index) => {
        const own = window.PowOccupancy.provenanceFromRow(rows[index]);
        const differs = {};
        for (const field of CARD_PROVENANCE_FIELDS) {
            if (own[field] !== first[field]) differs[field] = own[field];
        }
        if (Object.hasOwn(differs, "privacyFlag")) differs.loadedSharedPrivacyFlag = first.privacyFlag;
        if (Object.keys(differs).length > 0) segment.cardProvenance = differs;
        else delete segment.cardProvenance;
    });
    return segments;
}

// a card's own stored provenance, laid over the set's shared values when the
// set is saved. a card keeps its stored clearance while the shared control
// still holds the value it was loaded with; once the contributor changes
// that control, a card never stays less restricted than the new choice: a
// contributor who restricts the set restricts every card
function cardOwnProvenance(segment, shared) {
    const own = segment?.cardProvenance;
    if (!own || typeof own !== "object") return {};
    const out = {};
    for (const field of CARD_PROVENANCE_FIELDS) {
        if (Object.hasOwn(own, field)) out[field] = own[field];
    }
    const sharedUnchanged = Object.hasOwn(own, "loadedSharedPrivacyFlag") && shared?.privacyFlag === own.loadedSharedPrivacyFlag;
    if (out.privacyFlag !== undefined && !sharedUnchanged && privacyRank(shared?.privacyFlag) > privacyRank(out.privacyFlag)) {
        out.privacyFlag = shared.privacyFlag;
    }
    return out;
}

// on reload, a card whose stored source differs from the set's first card
// gets it back as its own source
function restoreCardSources(segments, rows) {
    const first = rows[0] || {};
    const text = (value) => String(value || "").trim();
    segments.forEach((segment, index) => {
        const row = rows[index] || {};
        if (text(row.source_title) !== text(first.source_title) || text(row.source_reference) !== text(first.source_reference)) {
            segment.cardSourceTitle = text(row.source_title);
            segment.cardSourceReference = text(row.source_reference);
        }
    });
    return segments;
}
// a community-use link id: "link:" and 16 base32 characters (convex/model.ts
// LINK_ID_PATTERN), minted by the client
const LINK_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
// the one-body, one-precinct gate on "Add another community here"
// (definition 0.1.7)
const COMMUNITY_GATE_QUESTION = "Does one body schedule the worship and appoint or authorise the leaders for this community and those already here, in the same precinct?";
const SHARED_PRECINCT_REFERRAL = "Instead, record the other community's worship as a new place here. A reviewer can link the two places as sharing a precinct.";
// pr-f (ruling r-f3): the seven changes of the function chain
const FUNCTION_CHAIN_CHANGE_OPTIONS = [
    ["denomination_changed", "Denomination changed"],
    ["shared_use_began", "Shared use began"],
    ["shared_use_ended", "Shared use ended"],
    ["building_rebuilt", "Building rebuilt"],
    ["use_became_intermittent", "Use became intermittent"],
    ["desacralised", "Desacralised"],
    ["worship_resumed", "Worship resumed"],
    ["other", "Other change"],
];
const FUNCTION_CHAIN_DATE_MODE_OPTIONS = [
    ["known", "Known date"],
    ["between", "Between two dates"],
    ["by", "By a date"],
];
const READ_ONLY_ASSIGNMENT_STATUSES = new Set([
    "needs_review",
    "unresolved_note",
    "changes_requested",
    "skipped",
    "reviewed",
    "pi_accepted",
    "exported",
]);
// statuses where a matched context-dot task can be reopened for another
// pass: under review, closed pending review, or decided (never already
// open/active). a decided task (reviewed, pi_accepted, exported) reopens
// only with a typed reason (jb ruling 2026-10-15)
const REOPEN_ELIGIBLE_STATUSES = new Set([
    "needs_review",
    "unresolved_note",
    "provisionally_closed",
    "reviewed",
    "pi_accepted",
    "exported",
]);
const DECIDED_STATUSES = new Set(["reviewed", "pi_accepted", "exported"]);
const DECIDED_STATUS_WORDS = { reviewed: "reviewed", pi_accepted: "accepted", exported: "exported" };
const REOPEN_REASON_MIN = 8;
// the export column list comes from the shared mirror
// (js/wide-evidence-fields.js of convex/lib/wideEvidenceFields.ts); the
// server refuses a draft whose list disagrees with its own (pr-b0)
const WIDE_EVIDENCE_FIELDS = window.PowWideEvidenceFields
    ? window.PowWideEvidenceFields.fields(TARGET_YEARS.map(Number))
    : [];
// the evidence draft's existence status keeps its three stored values and
// records whether the place physically exists, so it reads in existence
// words (Exists, No longer exists, Uncertain), never in the yearly status
// words: a standing church used as a cafe exists and is not in use. one
// constant in status-vocabulary.js, so a ruling changes one table
const EXISTENCE_STATUS_OPTIONS = VOCAB.EXISTENCE_STATUS
    ? VOCAB.options("EXISTENCE_STATUS")
    : [["present", "Exists"], ["absent", "No longer exists"], ["uncertain", "Uncertain"]];
// the yearly statuses in the order the legend, filters and grid show them
const TARGET_YEAR_STATUS_ORDER = ["present", "absent", "uncertain", "unknown", "not_assessed"];
// a non-colour cue for each yearly status, so a pill or legend row reads
// without its colour; aria-hidden, since the label carries the meaning
// (status-vocabulary.js holds one table for both portals)
const STATUS_GLYPHS = VOCAB.STATUS_GLYPH || {
    present: "●",
    absent: "✕",
    uncertain: "◐",
    unknown: "?",
    not_assessed: "○",
};
const WORSHIP_USE_STATUS_OPTIONS = [
    ["confirmed_worship", "Confirmed worship"],
    ["probable_worship", "Probable worship"],
    ["organisation_only", "Organisation only"],
    ["building_only", "Building only"],
    ["no_building_present", "No building here now"],
    ["not_worship", "Not worship"],
    ["uncertain", "Uncertain"],
];
const CONFIDENCE_OPTIONS = [
    ["high", "High"],
    ["medium", "Medium"],
    ["low", "Low"],
    ["none", "None"],
];
const ASSESSMENT_CONFIDENCE_OPTIONS = [
    ["", "Not assessed"],
    ["0.9", "High (0.90)"],
    ["0.7", "Medium (0.70)"],
    ["0.5", "Low (0.50)"],
];
const SOURCE_TYPE_OPTIONS = [
    ["osm_history", "OSM history"],
    ["osm_date_tags", "OSM date tags"],
    ["street_imagery", "Street imagery / Street View"],
    ["aerial_imagery", "Aerial imagery"],
    ["field_observation", "Field observation"],
    ["denominational_directory", "Denominational directory"],
    ["charities_register", "Charities register"],
    ["incorporated_societies", "Incorporated societies"],
    ...(COUNTRY_CONFIG.countryCode === "NZ" ? [
        ["linz_building_outlines", "LINZ building outlines"],
        ["linz_property", "LINZ property/address"],
    ] : []),
    ["archived_website", "Archived website"],
    ["local_council", "Local council"],
    ["heritage_list", "Heritage list"],
    ["other", "Other"],
];
// issue reports: portal labels for tasks:createIssueTask issue types
const ISSUE_TYPE_OPTIONS = [
    ["possible_duplicate", "Possible duplicate"],
    ["geometry_check", "Wrong location"],
    ["verify_existing_site", "Not / no longer a place of worship"],
    ["submitted_in_error", "Submitted in error — this entry should not be on the record"],
    ["osm_identity_link", "OSM link wrong"],
    ["other", "Other"],
];
// the revise-with-evidence lane: same server vocabulary, worded for an ra
// who is adding evidence rather than only flagging; the withdrawal stays
// on the flag-only path
const REVISE_ISSUE_OPTIONS = [
    ["verify_existing_site", "Confirming or updating this record"],
    ["geometry_check", "Wrong location — I moved the pin"],
    ["possible_duplicate", "Possible duplicate of another record"],
    ["osm_identity_link", "OSM link wrong"],
    ["other", "Other"],
];
// quick skip reasons; the duplicate and data-error chips also point the ra
// at the issue pipeline so real data problems stay visible for review
const SKIP_REASON_CHIPS = [
    { reason: "Can't find a source" },
    { reason: "Ambiguous identity" },
    { reason: "Needs local knowledge" },
    { reason: "Looks like a duplicate", issueHint: true },
    { reason: "Data error on the map", issueHint: true },
];
// pin-drop nominations: rapid-current Vanuatu entry remains building-level;
// ordinary nominations may instead preserve an explicitly approximate area
const PIN_MIN_PLACEMENT_ZOOM = 15;
const PIN_MIN_APPROXIMATE_ZOOM = 8;
// stacked panes (jb 2026-09-05 phones; jb 2026-09-19 any portrait screen):
// the entry pane's share of the screen snaps to one of three detents, and
// neither pane ever leaves the screen. the query must match the stacked
// block in verification.html
const PANE_DETENTS = [15, 50, 85];
const PANE_SPLIT_KEY = "pow-pane-split";
const PANE_PHONE_QUERY = "(max-width: 900px), (orientation: portrait)";
// which pane is on top in the stacked layout, when the user has chosen
const PANE_STACK_KEY = "pow-pane-stack";
// side by side (jb 2026-09-19, the map's size should be adjustable): the
// sidebar width in px, dragged on the same divider and remembered apart
// from the stacked split
const PANE_COLS_KEY = "pow-pane-split-cols";
// whether the map data panel is folded to its bar (per device)
const MAP_DATA_FOLD_KEY = "pow-map-data-folded";
// a phone width, where the panel opens folded until the contributor chooses
const MAP_DATA_PHONE_QUERY = "(max-width: 700px)";
const SIDEBAR_W_DEFAULT = 420;
const SIDEBAR_W_MIN = 320;
const SIDEBAR_W_MAX_SHARE = 0.6;
const SIDEBAR_W_STEP = 40;
// the contributor's own position (jb 2026-09-05): one fix per request,
// high accuracy, at most half a minute old, and the zoom it lands at
const GEOLOCATION_OPTIONS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 };
const POSITION_ZOOM = 17;
const PIN_PROXIMITY_METRES = 150;
// a mouse held still on the pin opens its menu after this long, as a
// held touch does on a phone (jb 2026-09-23)
const PIN_HOLD_MS = 600;
// the release click follows its mouseup in the same turn; the catch for it
// ends this long after the mouseup whether it came or not
const HOLD_RELEASE_CLICK_MS = 100;
// quick photo (jb 2026-09-22): the photo types attachment storage takes,
// its 10 MB cap, and the location contract's radius bounds
const QUICK_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const QUICK_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const QUICK_PHOTO_MIN_RADIUS_M = 25;
const QUICK_PHOTO_MAX_RADIUS_M = 100000;
// nearby tasks one entry may link as probably the same place (backend
// PROBABLE_SAME_AS_MAX)
const PIN_LINK_MAX = 5;
// satellite basemap: maptiler's paid plan (ruled 2026-08-29) so contributors
// can steer the pin onto the actual building; absent key hides the option
const MAPTILER_API_KEY = String(window.MAPTILER_API_KEY || "").trim();
const SATELLITE_TILE_URL = MAPTILER_API_KEY
    ? `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${encodeURIComponent(MAPTILER_API_KEY)}`
    : "";
// hybrid = the same imagery with street and place labels drawn over it, so
// the contributor keeps orientation while steering the pin (JB 2026-08-31)
const HYBRID_TILE_URL = MAPTILER_API_KEY
    ? `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.webp?key=${encodeURIComponent(MAPTILER_API_KEY)}`
    : "";
// r-u3 (confirmed 2026-09-19): in dark mode the streets basemap is
// maptiler's dark streets raster where a key ships; without one the
// openstreetmap tiles take a css filter. imagery is never darkened
const STREETS_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const STREETS_DARK_TILE_URL = MAPTILER_API_KEY
    ? `https://api.maptiler.com/maps/streets-v2-dark/{z}/{x}/{y}.webp?key=${encodeURIComponent(MAPTILER_API_KEY)}`
    : "";
// the map lands on hybrid (jb 2026-09-19): imagery for the buildings with
// street and place labels for orientation; streets is the fallback when no
// key ships or the key is refused. satellite stays on offer for a bare look
const DEFAULT_BASEMAP = HYBRID_TILE_URL ? "hybrid" : "streets";
// maptiler's raster styles come as 512 px tiles. below 1.5 device pixels per
// css pixel a 512 px tile is drawn in a 512 css px slot one zoom lower
// (tileSize 512, zoomOffset -1): a quarter of the tiles, and labels at full
// size. from 1.5 up the default mapping already serves them as @2x. leaflet's
// detectRetina stays off because it lowers maxZoom by one and would lose
// z20; no maxNativeZoom is set, so z19 tiles serve map zoom 20
const IMAGERY_RETINA_THRESHOLD = 1.5;
function imageryTileOptions(minZoom) {
    const ratio = Number(window.devicePixelRatio) || 1;
    if (ratio >= IMAGERY_RETINA_THRESHOLD) return { tileSize: 256, zoomOffset: 0, minZoom };
    // tile zoom is map zoom - 1, so the layer must not draw below map zoom 1
    return { tileSize: 512, zoomOffset: -1, minZoom: Math.max(1, minZoom) };
}
// change a layer's tile mapping and url in place. leaflet works out the valid
// tile range and the wrap from the tile size only when the grid is reset, and
// setUrl()'s own redraw() ignores options.minZoom, so a layer on the map is
// not redrawn: the url is set without a redraw, the tiles are dropped, and
// _setView() (leaflet 1.9.4, vendored) resets the grid and draws only if the
// map zoom is within the layer's limits. a layer off the map is reset when it
// is next added
function retileLayer(layer, tiles, url) {
    Object.assign(layer.options, tiles);
    const onMap = Boolean(layer._map);
    const canReset = onMap && typeof layer._setView === "function" && typeof layer._removeAllTiles === "function";
    if (url !== undefined) layer.setUrl?.(url, canReset);
    if (canReset) {
        layer._removeAllTiles();
        layer._setView(layer._map.getCenter(), layer._map.getZoom());
    }
}
// key probe: the style's tiles.json (about 0.5 KB, refused with the same 403
// as a tile), fetched once the first imagery tile has painted
const IMAGERY_PROBE_URL = MAPTILER_API_KEY
    ? `https://api.maptiler.com/maps/hybrid/tiles.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
    : "";
const IMAGERY_PROBE_FALLBACK_MS = 8000;
// search box: wait for a pause in typing before filtering
const SEARCH_DEBOUNCE_MS = 150;
// signed-in portal activity, kept per country and batch for the tab's life
const PORTAL_MODES = new Set(["assigned", "add"]);
const PORTAL_MODE_KEY = `pow_portal_mode_v1:${COUNTRY_CONFIG.countryCode.toLowerCase()}${ASSIGNMENT_SESSION_SEGMENT}`;
// place-name search: one nominatim request per submit, spaced out, so the
// portal stays well inside the osmf usage policy
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_MIN_INTERVAL_MS = 1500;
// both location modes are offered in every country and every flow (jb
// ruling r1, 2026-09-02; the server mirrors it in
// convex/lib/locationAssertions.ts). approximate area: use when the place
// is known only to a vicinity, as historical places often are; the radius
// states the uncertainty and the master-data grade derives from it
const LOCATION_MODE_OPTIONS = [
    ["building_identified", "I can pinpoint the building"],
    ["approximate_area", "I can only place an area"],
];
const LOCATION_RADIUS_OPTIONS = [
    ["50", "Within about 50 m"],
    ["100", "Within about 100 m"],
    ["250", "Within about 250 m"],
    ["500", "Within about 500 m"],
    ["1000", "Within about 1 km"],
    ["2000", "Within about 2 km"],
    ["5000", "Within about 5 km"],
    ["10000", "Within about 10 km"],
    ["25000", "Within about 25 km"],
    ["50000", "Within about 50 km"],
    ["100000", "Within about 100 km"],
    ["custom", "Other radius (metres)"],
];
const LOCATION_BASIS_OPTIONS = [
    ["map_placement", "I identified it on the map"],
    ["address_or_locality", "Address or named locality"],
    ["named_source_description", "Named source description"],
    ["local_investigator_account", "Local investigator account"],
    ["other", "Other location evidence"],
];
const LOCATION_CONFIDENCE_OPTIONS = [
    ["high", "High"],
    ["moderate", "Moderate"],
    ["low", "Low"],
    ["uncertain", "Uncertain"],
];
// six-state validation ring for task markers and list rows, per
// docs/portal-ra-issues-and-pin-drops.md. Status rides as a RING around the
// religion-coloured (or context-grey) fill, so it never competes with the
// religion encoding. Every state is derived at render time from data the
// portal already holds — the backend task status plus the target-year
// existence the review recorded — with no stored state and a 1:1 map onto
// task statuses already in Convex:
//   unvalidated       no human decision yet: open / in_progress / draft_saved
//                     / skipped, or no backend task. The default; never verified.
//   in_review         submitted, awaiting a first reviewer decision
//                     (needs_review / unresolved_note).
//   validated_present reviewer-accepted and existing at the target year
//                     (reviewed / exported, target-year status not absent).
//   validated_absent  reviewer-accepted evidence the site does NOT exist —
//                     closed, demolished, never existed (reviewed / exported,
//                     target-year status absent). A validation success.
//   disputed          a decided or reviewed point now carrying an open concern
//                     (changes_requested / reopened); trust drops to an
//                     intermediate ring until re-reviewed.
//   stale_validation  validated in a prior wave but not re-confirmed in the
//                     current September census wave. UNDERIVABLE today — see
//                     the guarded branch below — so this state never renders yet.
function validationState(backendStatus, temporalStatus) {
    // pi_accepted (jb 2026-09-04) counts as validated; pr-p2 moves the
    // ring reading so that reviewed alone reads as in review (r-p3)
    if (backendStatus === "reviewed" || backendStatus === "pi_accepted" || backendStatus === "exported") {
        // stale_validation is UNREACHABLE today: distinguishing a
        // current-wave confirmation from a prior-wave one needs per-wave
        // re-confirmation data (which September census wave last confirmed
        // this point) that no task field carries yet. When a
        // last_confirmed_wave field lands, add the prior-wave test here and
        // return "stale_validation" before the present/absent split.
        return temporalStatus === "absent" ? "validated_absent" : "validated_present";
    }
    if (backendStatus === "changes_requested" || backendStatus === "reopened") return "disputed";
    if (backendStatus === "needs_review" || backendStatus === "unresolved_note") return "in_review";
    return "unvalidated";
}
// human labels for task-event provenance in the history timeline
const EVENT_TYPE_LABELS = {
    imported: "Imported",
    opened: "Opened",
    claimed: "Claimed",
    unclaimed: "Unclaimed",
    draft_saved: "Draft saved",
    row_copied: "Row copied",
    skipped: "Skipped",
    submitted_for_review: "Submitted for review",
    submitted_unresolved_note: "Unresolved note submitted",
    provisionally_closed: "Provisionally closed",
    review_started: "Review started",
    review_decided: "Review decided",
    changes_requested: "Changes requested",
    reopened: "Reopened",
    exported: "Exported",
    note_added: "Note added",
};
// coarse relative date for zero-fetch hover provenance
function relativeTimeText(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const diff = Date.now() - ms;
    if (diff < 60000) return "just now";
    const minutes = Math.floor(diff / 60000);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
    const years = Math.floor(months / 12);
    return `${years} year${years === 1 ? "" : "s"} ago`;
}
const DATE_PRECISION_OPTIONS = [
    ["day", "Day"],
    ["month", "Month"],
    ["year", "Year"],
    ["bounded", "Bounded / inferred"],
    ["unknown", "Unknown"],
];
// incidence vs ascertainment: the annual census counts genuine change and
// rewrites history for map corrections, so every claim is classed; the
// uncertain default means the select is always answered
// definition 0.1.7: a change in the world (worship began, worship
// stopped, or another use began) or a correction to the map record; the
// stored values are unchanged
const CHANGE_CLASS_OPTIONS = VOCAB.options("CHANGE_CLASS");
const DENOMINATION_LABEL_BASIS_OPTIONS = [
    ["unknown", "Unknown or unclear"],
    ["named_documentary_source", "Named documentary or web source"],
    ["displayed_sign_or_notice", "Displayed sign or public notice"],
    ["current_self_description", "Named public community self-description"],
    ["local_investigator_account", "Local investigator account"],
];
const DENOMINATION_RELATION_OPTIONS = [
    ["uncertain", "Uncertain — the relation to the project record is not yet clear"],
    ["label_only", "Record the label only; no correction or change claim"],
    ["record_correction", "Correction to the project record"],
    ["historical_change", "Possible historical change; further event evidence required"],
    ["shared_or_concurrent_use", "Possible shared or concurrent use; record each group separately later"],
];
const PRIVACY_FLAG_OPTIONS = [
    ["clear", "Clear — no sensitive or private details known"],
    ["needs_review", "Needs sensitivity or privacy review"],
    ["restricted", "Restricted — authorised reviewers only"],
];
const LIFECYCLE_EVENT_OPTIONS = [
    ["", "No extra opening/closure/change date"],
    ["organisation_founded", "Organisation/congregation founded"],
    ["site_opened", "Worship began at this site"],
    ["building_opened_or_dedicated", "Building opened or dedicated"],
    ["origin_not_earlier_than", "Origin not earlier than"],
    ["origin_not_later_than", "Origin not later than"],
    ["first_seen", "First seen in source"],
    ["last_seen", "Last seen in source"],
    ["site_closed", "Worship ended at this site"],
    ["closure_not_earlier_than", "Closure not earlier than"],
    ["closure_not_later_than", "Closure not later than"],
    ["building_demolished", "Building demolished"],
    ["use_changed", "Use changed / shared use began"],
    ["relocated", "Organisation relocated"],
];
const LIFECYCLE_FIELD_BY_EVENT = {
    organisation_founded: ["organisation_founded_date", "organisation_founded_date_precision"],
    site_opened: ["site_opened_date", "site_opened_date_precision"],
    building_opened_or_dedicated: [
        "building_opened_or_dedicated_date",
        "building_opened_or_dedicated_date_precision",
    ],
    origin_not_earlier_than: ["origin_not_earlier_than_date", "origin_not_earlier_than_date_precision"],
    origin_not_later_than: ["origin_not_later_than_date", "origin_not_later_than_date_precision"],
    first_seen: ["first_seen_date", "first_seen_date_precision"],
    last_seen: ["last_seen_date", "last_seen_date_precision"],
    site_closed: ["site_closed_date", "site_closed_date_precision"],
    closure_not_earlier_than: ["closure_not_earlier_than_date", "closure_not_earlier_than_date_precision"],
    closure_not_later_than: ["closure_not_later_than_date", "closure_not_later_than_date_precision"],
    building_demolished: ["building_demolished_date", "building_demolished_date_precision"],
    use_changed: ["use_changed_date", "use_changed_date_precision"],
    relocated: ["relocated_date", "relocated_date_precision"],
};

function dataUrl(path) {
    if (!COUNTRY_CONFIG.dataPath) {
        throw new Error(`${COUNTRY_CONFIG.countryName} task data are not configured yet.`);
    }
    const prefix = window.location.pathname.includes("/places-of-worship/") ? "/places-of-worship/" : "/";
    return new URL(`${prefix}${COUNTRY_CONFIG.dataPath}${path}`, window.location.origin).toString();
}

function demoUrl() {
    return window.location.pathname;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

// an href only when the value parses as an http or https url; else ""
function safeHttpUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
        const url = new URL(value.trim());
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (error) {
        return "";
    }
}

function cap(value) {
    return String(value || "")
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());
}

function targetYearListText(years = TARGET_YEARS) {
    if (years.length <= 1) return years[0] || "";
    return `${years.slice(0, -1).join(", ")} or ${years[years.length - 1]}`;
}

function targetYearAndListText(years = TARGET_YEARS) {
    if (years.length <= 1) return years[0] || "";
    if (years.length === 2) return `${years[0]} and ${years[1]}`;
    return `${years.slice(0, -1).join(", ")}, and ${years[years.length - 1]}`;
}

function slug(value, maxLength = 44) {
    return String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, maxLength);
}

function todayIsoDate() {
    return new Date().toISOString().slice(0, 10);
}

function nowIso() {
    return new Date().toISOString();
}

function cleanCell(value) {
    return String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
}

function tsvRowFromObject(row) {
    return WIDE_EVIDENCE_FIELDS.map(field => cleanCell(row[field])).join("\t");
}

// the observation-date check lives in partial-date.js (PowPartialDate), where
// the shared date test reaches it; a blank date is left to the caller
function isValidPartialDateText(value) {
    const text = String(value || "").trim();
    if (!text) return true;
    return window.PowPartialDate.isObservationDate(text);
}

function precisionForPartialDate(value) {
    const text = String(value || "").trim();
    if (/^\d{4}$/.test(text)) return "year";
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return "month";
    if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(text)) return "day";
    return "unknown";
}

function selectOptionsHtml(options, selectedValue) {
    return options.map(([value, label]) => `
        <option value="${escapeHtml(value)}"${value === selectedValue ? " selected" : ""}>${escapeHtml(label)}</option>
    `).join("");
}

function optionLabel(options, selectedValue) {
    return options.find(([value]) => value === selectedValue)?.[1] || selectedValue;
}

// the hand grid: not assessed first (the untouched value), then the four
// statuses of definition 0.1.7
function statusOptionsHtml() {
    return ["not_assessed", "present", "absent", "uncertain", "unknown"]
        .map(value => `<option value="${value}">${escapeHtml(VOCAB.label("TARGET_YEAR_STATUS", value))}</option>`)
        .join("");
}

// one year per row with the selects in aligned columns, so the eye can
// run down the years and compare states and confidence at a glance
function targetYearStatusControlsHtml() {
    if (!TARGET_YEARS.length) {
        return `<p class="no-target-years" role="note">No census years are set for ${escapeHtml(COUNTRY_CONFIG.countryName)} yet, so there is no per-year status to record; the dates you enter carry the history.</p>`;
    }
    return `
        <div class="year-status-grid" role="group" aria-label="Status and confidence for each target year">
            <div class="year-status-row year-status-head" aria-hidden="true">
                <span class="year-status-year"></span>
                <span>Status</span>
                <span>Confidence</span>
            </div>
            ${TARGET_YEARS.map(year => `
                <div class="year-status-row">
                    <label class="year-status-year" for="status${escapeHtml(year)}">${escapeHtml(year)}</label>
                    <select id="status${escapeHtml(year)}" aria-label="${escapeHtml(year)} status">
                        ${statusOptionsHtml()}
                    </select>
                    <select id="confidence${escapeHtml(year)}" aria-label="${escapeHtml(year)} confidence">
                        <option value="">Confidence…</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                    </select>
                </div>
            `).join("")}
        </div>
    `;
}

function nominationTypeOptionsHtml() {
    return [
        `<option value="current_place_missing_from_project_map">Current place missing from project map</option>`,
        ...TARGET_YEARS.map(year => `<option value="lost_${escapeHtml(year)}_place_of_worship">Lost ${escapeHtml(year)} place of worship</option>`),
        `<option value="denomination_switch_or_reuse">Denomination switch or reuse</option>`,
        `<option value="shared_building_multiple_congregations">Shared building with multiple congregations</option>`,
        `<option value="split_or_merged_site_records">Split or merged site records</option>`,
        `<option value="charity_record_for_site_matching">Charity record for site matching</option>`,
    ].join("");
}

// stored present and absent read as in use and not in use (schemas/README.md);
// any value the table does not know reads as not assessed
function statusLabel(status) {
    const known = TARGET_YEAR_STATUS_ORDER.includes(status) ? status : "not_assessed";
    return VOCAB.label("TARGET_YEAR_STATUS", known);
}

// a year's status as a pill: the glyph is the non-colour cue, the label the
// meaning, and the gloss of uncertain, unknown and not assessed its title
function statusPillHtml(status, prefix = "") {
    const known = TARGET_YEAR_STATUS_ORDER.includes(status) ? status : "not_assessed";
    const gloss = VOCAB.gloss("TARGET_YEAR_STATUS", known);
    return `<span class="status-pill ${statusClass(known)}"${gloss ? ` title="${escapeHtml(gloss)}"` : ""}><span class="status-glyph" aria-hidden="true">${STATUS_GLYPHS[known]}</span>${escapeHtml(prefix)}${escapeHtml(statusLabel(known))}</span>`;
}

// ---- definition 0.1.7 period cards ----

// the "What is this card?" choice a card carries; a card saved before
// 0.1.7 has no card kind and reads as a period of worship
function cardChoiceOf(segment) {
    const s = segment || {};
    return CARD_CHOICES.find(option => option.card_kind === s.cardKind && option.occurrence === s.occurrence)
        || DEFAULT_CARD_CHOICE;
}

function cardShowsWorship(segment) {
    return cardChoiceOf(segment).occurrence === "took_place";
}

// a fresh community-use link id: "link:" and 16 base32 characters. it only
// tells one record's links apart, so a browser without crypto randomness
// still gets one
function mintLinkId(cryptoApi = window.crypto) {
    const bytes = new Uint8Array(16);
    if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
    else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
    return `link:${[...bytes].map(value => LINK_ID_ALPHABET[value % 32]).join("")}`;
}

// every card belongs to one community-use link. a card with none takes the
// link of the card before it ("Add another period" continues the same
// community); the first card mints one. returns the number of cards changed
function ensureLinkIds(segments, mint = mintLinkId) {
    let changed = 0;
    let previous = "";
    (segments || []).forEach(segment => {
        if (!segment.linkId) {
            segment.linkId = previous || mint();
            changed += 1;
        }
        previous = segment.linkId;
    });
    return changed;
}

// where card index sits among the links: the link's ordinal (1 for the
// first community), whether this card is the link's first card, and how
// many links the record has
function linkPlacement(segments, index) {
    const order = [];
    const heads = new Map();
    (segments || []).forEach((segment, i) => {
        const key = segment?.linkId || "";
        if (!heads.has(key)) {
            heads.set(key, i);
            order.push(key);
        }
    });
    const key = segments?.[index]?.linkId || "";
    const headIndex = heads.has(key) ? heads.get(key) : index;
    return {
        ordinal: Math.max(1, order.indexOf(key) + 1),
        head: headIndex === index,
        headIndex,
        count: Math.max(1, order.length),
    };
}

// every link takes the attributes typed on its first card
function propagateLinkFields(segments) {
    const heads = new Map();
    (segments || []).forEach(segment => {
        const key = segment.linkId || "";
        const head = heads.get(key);
        if (!head) {
            heads.set(key, segment);
            return;
        }
        LINK_FIELDS.forEach(field => {
            if (head[field] === undefined) delete segment[field];
            else segment[field] = head[field];
        });
    });
}

// definition 0.1.7: the form asks the occupancy_v2 questions, so every set
// it sends is occupancy_v2. a card loaded from a v1 row goes as v2 too: a
// period of worship unless the contributor chose another kind
function v2Segments(segments) {
    return (segments || []).map(segment => {
        const choice = cardChoiceOf(segment);
        return { ...segment, contractVersion: "occupancy_v2", cardKind: choice.card_kind, occurrence: choice.occurrence };
    });
}

// one community-use link per link id, in card order, carrying the
// attributes typed on the link's first card
function occupancyLinksOf(segments) {
    const seen = new Set();
    const links = [];
    (segments || []).forEach(segment => {
        if (!segment.linkId || seen.has(segment.linkId)) return;
        seen.add(segment.linkId);
        const values = { linkId: segment.linkId };
        LINK_FIELDS.forEach(field => {
            if (segment[field] !== undefined) values[field] = segment[field];
        });
        links.push(window.PowOccupancy.linkPayload(values));
    });
    return links;
}

// what the function chain's check needs of the periods beside it, as
// functionChainContextFor in convex/lib/occupancies.ts
function chainContextOf(segments, links) {
    const used = new Set((segments || []).map(segment => segment.linkId).filter(Boolean));
    const named = (links || []).filter(link => used.has(link.link_id) && String(link.community_label || link.community_id || "").trim());
    return { occupancyContract: "occupancy_v2", namedLinkCount: named.length };
}

// restores each link's stored attributes onto its first card, and from
// there to the link's other cards
function applyLinkRows(segments, rows) {
    const byId = new Map((rows || []).map(row => [row.link_id, row]));
    const done = new Set();
    (segments || []).forEach(segment => {
        if (!segment.linkId || done.has(segment.linkId) || !byId.has(segment.linkId)) return;
        done.add(segment.linkId);
        const row = byId.get(segment.linkId);
        LINK_FIELDS.forEach(field => {
            const value = row[LINK_ROW_FIELDS[field]];
            if (value !== undefined && value !== null && value !== "") segment[field] = value;
        });
    });
    propagateLinkFields(segments);
    return segments;
}

// the community names already on this record, for the card's datalist
function communityLabelsOf(segments) {
    return [...new Set((segments || []).map(segment => String(segment.communityLabel || "").trim()).filter(Boolean))].sort();
}

function communityDatalistHtml(segments) {
    return `<datalist id="occupancyCommunityLabels">${communityLabelsOf(segments).map(label => `<option value="${escapeHtml(label)}"></option>`).join("")}</datalist>`;
}

// true when the card's dates span more than one calendar year, false when
// they fall in one year, null when the bounds cannot tell yet
function cardIsMultiYear(segment) {
    const occ = window.PowOccupancy;
    if (!occ?.segmentBounds) return null;
    const b = occ.segmentBounds(segment);
    const startYear = (b.startLower || b.startUpper || "").slice(0, 4);
    const endYear = (b.endUpper || b.asof || b.endLower || "").slice(0, 4);
    if (!startYear || !endYear) return null;
    return startYear !== endYear;
}

// the show tokens of a card's definition fields ([data-kind] elements)
function cardShowTokens(segment) {
    const choice = cardChoiceOf(segment);
    const worship = choice.occurrence === "took_place";
    const tokens = new Set([`kind:${choice.card_kind}`]);
    if (worship) tokens.add("worship");
    if (worship && choice.card_kind === "period") tokens.add("worship-period");
    if (worship && choice.card_kind === "period" && cardIsMultiYear(segment) !== false) tokens.add("coverage");
    if (worship && !(Array.isArray(segment?.establishedBasis) && segment.establishedBasis.length)) tokens.add("established-none");
    if (segment?.participationMode === "separately") tokens.add("mode:separately");
    return tokens;
}

// copies one card's inputs into its segment: plain fields, radios (the
// checked one only), the established-basis checkboxes as an array, and the
// card choice as its kind and occurrence. fields that do not apply to the
// card are cleared, so a hidden value never reaches the server
function readCardFields(card, segment) {
    card.querySelectorAll("[data-field]").forEach(field => {
        if (field.type === "radio") {
            if (field.checked) segment[field.dataset.field] = field.value;
            return;
        }
        segment[field.dataset.field] = field.type === "checkbox" ? field.checked : field.value;
    });
    const multi = new Map();
    card.querySelectorAll("[data-multi]").forEach(field => {
        const list = multi.get(field.dataset.multi) || [];
        if (field.checked) list.push(field.value);
        multi.set(field.dataset.multi, list);
    });
    multi.forEach((values, key) => { segment[key] = values; });
    // the community fold stays as the contributor left it across re-renders
    const more = card.querySelector(".occupancy-link-more");
    if (more) segment.moreOpen = Boolean(more.open);
    const choiceSelect = card.querySelector("[data-card-choice]");
    if (choiceSelect) {
        const choice = CARD_CHOICES.find(option => option.value === choiceSelect.value) || DEFAULT_CARD_CHOICE;
        segment.cardKind = choice.card_kind;
        segment.occurrence = choice.occurrence;
    }
    normaliseDefinitionCard(segment);
}

// the fields a kind overwrites, kept aside on the segment so that trying
// another kind and coming back restores what the contributor typed. the
// stashes are not sent: the payload reads named fields only
const PERIOD_STASH_FIELDS = ["startMode", "coverage", "endMode", "endDate", "endAround", "endNotEarlierThan", "endNotLaterThan", "startBasis", "endBasis", "endReason", "stillActiveAsof", "successorSiteId"];
const WORSHIP_STASH_FIELDS = ["establishedBasis", "useFrequency", "coverage", "startBasis", "endBasis", "endReason"];
function stashFields(segment, key, fields) {
    if (segment[key]) return;
    segment[key] = Object.fromEntries(fields.map(field => [field, Array.isArray(segment[field]) ? [...segment[field]] : segment[field]]));
}
function restoreFields(segment, key) {
    const kept = segment[key];
    if (!kept) return;
    Object.entries(kept).forEach(([field, value]) => { segment[field] = value; });
    delete segment[key];
}

// keeps a card consistent with its kind. an attestation is one dated record:
// its end repeats its date, and its bases say the record shows worship at
// that date and nothing before or after. a period keeps its own values
// while another kind is tried
function normaliseDefinitionCard(segment) {
    const choice = cardChoiceOf(segment);
    if (choice.card_kind !== "attestation") restoreFields(segment, "periodStash");
    if (choice.occurrence === "took_place") restoreFields(segment, "worshipStash");
    if (choice.occurrence !== "took_place") {
        stashFields(segment, "worshipStash", WORSHIP_STASH_FIELDS);
        segment.establishedBasis = [];
        segment.useFrequency = "";
        // no statement about worship: the dates are known only from the
        // record, and the end has no worship reason
        segment.startBasis = "first_seen_only";
        segment.endBasis = "last_seen_only";
        segment.endReason = "unknown";
    }
    if (choice.card_kind === "attestation") {
        stashFields(segment, "periodStash", PERIOD_STASH_FIELDS);
        if (segment.startMode !== "known" && segment.startMode !== "between") segment.startMode = "known";
        segment.endMode = segment.startMode;
        segment.endDate = segment.startDate || "";
        segment.endAround = Boolean(segment.startAround);
        segment.endNotEarlierThan = segment.startNotEarlierThan || "";
        segment.endNotLaterThan = segment.startNotLaterThan || "";
        segment.startBasis = "first_seen_only";
        segment.endBasis = "last_seen_only";
        segment.endReason = "";
        segment.stillActiveAsof = "";
        segment.successorSiteId = "";
    }
    if (!cardShowTokens(segment).has("coverage")) segment.coverage = "";
    return segment;
}

// the checks the form makes before sending, in the definition's terms. they
// mirror the server's occupancy_v2 rules in convex/lib/occupancies.ts and the
// one-body gate; "" when the cards can go
function definitionCardProblem(segments) {
    const list = segments || [];
    for (let i = 0; i < list.length; i += 1) {
        const s = list[i];
        const n = i + 1;
        const choice = cardChoiceOf(s);
        if (choice.occurrence === "took_place" && choice.card_kind === "period" && cardIsMultiYear(s) === true && !s.coverage) {
            return `Period ${n}: say whether the source shows worship across all these years, or at some time within them.`;
        }
        if (s.useFrequency === "uncertain") {
            return `Period ${n}: "Uncertain" is no longer offered for how often. Choose a frequency, or Not stated.`;
        }
        const link = linkPlacement(list, i);
        if (!link.head) continue;
        if (s.groupingBasis === "same_body" && !String(s.organisingBodyLabel || "").trim()) {
            return `Period ${n}: name the body that organises the worship of these communities.`;
        }
        if (s.participationMode === "separately" && !s.asyncBasis) {
            return `Period ${n}: say why worship by people who come separately counts here.`;
        }
    }
    const first = list[0] || {};
    const confidence = String(first.confidence || "");
    const second = String(first.secondSourceReference || "").trim();
    if (confidence === "uncertain") {
        return "Choose High, Moderate or Low confidence for these periods: Uncertain is no longer offered.";
    }
    if (confidence === "high" && !second) {
        return "High confidence needs two independent contemporary sources: add the second source, or choose Moderate.";
    }
    if (first.sourceKind === "osm_record" && !second && confidence && confidence !== "low") {
        return "An OpenStreetMap record on its own supports Low confidence only. Choose Low, or add a further source.";
    }
    return "";
}

// the advisory under the source kind:
// imagery shows the building, not worship; an OpenStreetMap record alone
// supports Low confidence only (definition line 213)
function sourceKindNote(kind) {
    if (kind === "street_imagery") return `${VOCAB.gloss("SOURCE_KIND", "street_imagery")}: add a source that shows worship there.`;
    if (kind === "osm_record") return "An OpenStreetMap record on its own supports Low confidence only.";
    return "";
}

// the one-body gate's answer for a new community on this record: the
// attributes its first card starts with, or null when the answer sends the
// contributor to a new place instead
function communityGateOutcome(answer) {
    if (answer === "yes") return { groupingBasis: "same_body" };
    if (answer === "unsure") return { groupingBasis: "uncertain" };
    return null;
}

// the theme control's phone copy, first in the map data panel so it shows
// when the panel opens on a short map (proposed 2026-11-20): the header
// carries it on a wider screen. theme.js marks the pressed choice when it
// binds the panel
function themeChoiceHtml(id) {
    return `<div class="map-data-theme">
                    <span class="map-data-theme-label" id="${id}Label">Theme</span>
                    <div class="theme-control" role="group" aria-labelledby="${id}Label">
                        <button type="button" data-theme-choice="dark" aria-pressed="false">Dark</button>
                        <button type="button" data-theme-choice="light" aria-pressed="false">Light</button>
                        <button type="button" data-theme-choice="auto" aria-pressed="false">Auto</button>
                    </div>
                </div>`;
}

// marker fill = target-year status, in the page's own tokens; not assessed
// is hollow (createIcon), so it has no fill here. uncertain has its own
// indigo mark (jb 2026-11-03, ui item 8), not the caution amber of the
// uncertain pill, so it never sits amber on the open-case amber
// unknown (no source covers the year) is hatched by its own class, so it
// never reads as not assessed (hollow) or not in use (grey)
function statusColor(status) {
    if (status === "present") return "var(--present)";
    if (status === "absent") return "var(--absent)";
    if (status === "uncertain") return "var(--marker-uncertain)";
    if (status === "unknown") return "var(--unknown)";
    return "";
}

function statusClass(status) {
    if (status === "present") return "status-present";
    if (status === "absent") return "status-absent";
    if (status === "uncertain") return "status-uncertain";
    if (status === "unknown") return "status-unknown";
    return "status-not-assessed";
}

function parseLifecycleDate(value) {
    const text = String(value || "").trim();
    if (!text) return null;

    const century = text.match(/\b[Cc](\d{1,2})\b/);
    if (century) {
        const centuryNumber = Number(century[1]);
        if (Number.isFinite(centuryNumber) && centuryNumber > 0) {
            return {
                year: (centuryNumber - 1) * 100,
                month: null,
                day: null,
                precision: "century",
                raw: text,
            };
        }
    }

    const fullDate = text.match(/\b(1[0-9]{3}|20[0-9]{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (fullDate) {
        return {
            year: Number(fullDate[1]),
            month: Number(fullDate[2]),
            day: Number(fullDate[3]),
            precision: "day",
            raw: text,
        };
    }

    const dayFirstDate = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](1[0-9]{3}|20[0-9]{2})\b/);
    if (dayFirstDate) {
        return {
            year: Number(dayFirstDate[3]),
            month: Number(dayFirstDate[2]),
            day: Number(dayFirstDate[1]),
            precision: "day",
            raw: text,
        };
    }

    const monthDate = text.match(/\b(1[0-9]{3}|20[0-9]{2})[-/.](\d{1,2})\b/);
    if (monthDate) {
        return {
            year: Number(monthDate[1]),
            month: Number(monthDate[2]),
            day: null,
            precision: "month",
            raw: text,
        };
    }

    const year = text.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
    if (year) {
        return {
            year: Number(year[1]),
            month: null,
            day: null,
            precision: "year",
            raw: text,
        };
    }

    return null;
}

function compareLifecycleDateToTarget(parsed, targetYear) {
    const target = { year: Number(targetYear), month: 9, day: 1 };
    if (!parsed || !Number.isFinite(target.year)) return null;
    if (parsed.year < target.year) return -1;
    if (parsed.year > target.year) return 1;

    if (parsed.precision === "day") {
        if (parsed.month < target.month) return -1;
        if (parsed.month > target.month) return 1;
        if (parsed.day < target.day) return -1;
        if (parsed.day > target.day) return 1;
        return -1;
    }

    if (parsed.precision === "month") {
        if (parsed.month < target.month) return -1;
        if (parsed.month > target.month) return 1;
    }

    return 0;
}

function lifecycleDateSummary(props) {
    const start = props.osm_start_date || "";
    const oldStart = props.osm_old_start_date || "";
    const end = props.osm_end_date || "";
    return [
        start ? `start_date=${start}` : "",
        oldStart ? `old_start_date=${oldStart}` : "",
        end ? `end_date=${end}` : "",
    ].filter(Boolean).join("; ");
}

function isPlaceholderText(value) {
    return /^(?:na|n\/a|not applicable)$/i.test(String(value || "").trim());
}

function normaliseSiteType(value) {
    const text = String(value || "").toLowerCase();
    if (text.includes("chapel")) return "chapel";
    if (text.includes("mosque")) return "mosque";
    if (text.includes("synagogue")) return "synagogue";
    if (text.includes("temple")) return "temple";
    if (text.includes("marae")) return "marae_church";
    if (text.includes("church") || text.includes("cathedral")) return "church";
    if (text.includes("multi")) return "multi_use";
    return "place_of_worship";
}

function statusDefaultsForAction(action, targetYear, props) {
    const statuses = Object.fromEntries(TARGET_YEARS.map(year => [year, "not_assessed"]));
    const latestYear = TARGET_YEARS[TARGET_YEARS.length - 1];
    const lossAction = COUNTRY_CONFIG.temporalLossAction;
    // no census years for this country yet (registry countries): nothing
    // to default; the periods carry the dates
    if (!TARGET_YEARS.length) return statuses;

    if (action === "confirm_current_record") {
        statuses[targetYear] = "present";
    } else if (action === "denomination_or_shared_use") {
        // raw-label evidence does not set a worship-state target year
    } else if (action === "missing_current_site") {
        statuses[latestYear] = "present";
    } else if (action === lossAction.value) {
        Object.entries(lossAction.statuses || {}).forEach(([year, status]) => {
            if (year in statuses) statuses[year] = status;
        });
    } else if (action === "closed_or_changed_use" || action === "no_building_present") {
        statuses[targetYear] = "absent";
    } else if (action === "needs_review" || action === "possible_duplicate") {
        statuses[targetYear] = "uncertain";
    } else {
        statuses[targetYear] = deriveTargetYearStatus(props, targetYear).status;
    }

    return statuses;
}

function assessmentDefaultsForAction(action, statuses = {}) {
    const statusValues = TARGET_YEARS.map(year => statuses[year]);
    // with no census years there is no per-year status to read "present"
    // from; confirming the current record still means present and in use
    const anyPresent = statusValues.includes("present") || (!TARGET_YEARS.length && action === "confirm_current_record");
    const anyAbsent = statusValues.includes("absent");
    const isMissing = action === "missing_current_site";
    const isDuplicate = action === "possible_duplicate";
    const isNoBuilding = action === "no_building_present";
    const isClosed = action === "closed_or_changed_use" || action === COUNTRY_CONFIG.temporalLossAction.value;
    const needsReview = action === "needs_review";

    let worshipUseStatus = "uncertain";
    if (isNoBuilding) {
        worshipUseStatus = "no_building_present";
    } else if (isClosed) {
        worshipUseStatus = "not_worship";
    } else if (action === "missing_current_site") {
        worshipUseStatus = "probable_worship";
    } else if (anyPresent) {
        worshipUseStatus = "confirmed_worship";
    }

    return {
        existenceStatus: isNoBuilding ? "absent" : anyPresent || isMissing ? "present" : "uncertain",
        worshipUseStatus,
        assessmentConfidence: needsReview ? "0.5" : isDuplicate || isMissing || isClosed || isNoBuilding ? "0.7" : "0.9",
        matchConfidence: isMissing ? "none" : isDuplicate || isNoBuilding ? "medium" : needsReview ? "low" : "high",
        geocodingConfidence: isMissing || isDuplicate || isNoBuilding ? "medium" : needsReview ? "low" : "high",
    };
}

function actionLabelForRa(action) {
    if (action === "confirm_current_record") return "Confirm current site";
    if (action === "missing_current_site") return "Missing from project map";
    if (action === "possible_duplicate") return "Possible duplicate";
    if (action === COUNTRY_CONFIG.temporalLossAction.value) return COUNTRY_CONFIG.temporalLossAction.label;
    if (action === "closed_or_changed_use") return "Closed or changed use";
    if (action === "no_building_present") return "No building here now";
    if (action === "denomination_or_shared_use") return "Denomination/shared use";
    return "Needs review";
}

function reviewNoteForAction(action) {
    if (action === "confirm_current_record") return "RA source check supports current worship-site record.";
    if (action === "missing_current_site") return "Possible current PoW missing from the project map; OSM may already have a candidate object. Reviewer to decide whether to create or link a site.";
    if (action === "possible_duplicate") return "Possible duplicate or merge candidate; reviewer to compare linked ids and site identity.";
    if (action === COUNTRY_CONFIG.temporalLossAction.value) return COUNTRY_CONFIG.temporalLossAction.note;
    if (action === "closed_or_changed_use") return "Evidence suggests worship use closed or changed; reviewer to distinguish building existence from worship function.";
    if (action === "no_building_present") return "Evidence suggests no building is present at the mapped location; reviewer to distinguish demolition, relocation, bad geometry, and worship-use closure.";
    if (action === "denomination_or_shared_use") return "Evidence concerns a denomination or shared-use question. Treat the exact label and relation as provisional evidence for reviewer follow-up.";
    return "Needs reviewer decision.";
}

function taskFocusForAction(action, priority) {
    if (action === "needs_human_review") {
        return {
            label: priority === "high" ? "High-priority review" : "Human review",
            text: "Resolve whether this record is a source-backed place of worship at this location and whether its target-year status can be assessed.",
        };
    }
    if (action === "review_when_sampling") {
        return {
            label: "Spot-check sample",
            text: "Check the record against independent source evidence and capture any opening/closure/change, address, denomination, duplicate, or uncertainty finding.",
        };
    }
    if (action === "candidate_no_action") {
        return {
            label: "Control check",
            text: "Confirm the record looks plausible. Record a row only if you find a correction, date evidence, duplicate, changed use, or uncertainty worth review.",
        };
    }
    return {
        label: "Review task",
        text: "Check the record against source evidence and record the strongest finding supported by that evidence.",
    };
}

function checklistItemForCheck(check) {
    const id = check?.check_id || "";
    if (id === "missing_osm_lifecycle_date") {
        return `Look for opening, first-seen, closure, or changed-use evidence that helps assess ${TARGET_YEARS.length ? `${targetYearListText()} ` : ""}worship use.`;
    }
    if (id === "missing_address") {
        return "Find a source-backed street address or locality, and note if the location remains approximate.";
    }
    if (id === "missing_denomination") {
        return "Find the denomination, tradition, or religion-specific affiliation if a reliable source states it.";
    }
    if (id === "generic_name") {
        return "Find the real site name or evidence that the generic name is all the source supports.";
    }
    if (id === "weak_worship_tags") {
        return "Check that this is active worship use, not only a building, office, school, hall, or organisation record.";
    }
    if (id === "low_confidence") {
        return "Confirm the map point, name, and source record refer to the same site; mark uncertainty if the match is weak.";
    }
    if (id === "near_duplicate_name" || id === "same_coordinate_cluster") {
        return "Compare nearby or similarly named records and record related ids if this may be a duplicate, shared building, or separate congregation.";
    }
    if (id === "coordinate_outside_nz_bounds" || id === "coordinate_outside_country_bounds") {
        return `Check the coordinates and record a location problem if the point is outside ${COUNTRY_CONFIG.countryName} or clearly misplaced.`;
    }
    return check?.message || "Review the automated flag and record source-backed evidence if it changes the site assessment.";
}

function uniqueItems(items) {
    const seen = new Set();
    return items.filter(item => {
        const key = String(item || "").trim();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function hasMissingLifecycleCheck(props) {
    return (props.automated_checks || []).some(check => check.check_id === "missing_osm_lifecycle_date");
}

function deriveTargetYearStatus(props, targetYear) {
    const explicitStatus = props[`target_year_${targetYear}_status`];
    if (explicitStatus && explicitStatus !== "not_assessed") {
        return {
            status: explicitStatus,
            basis: "review target-year field",
            note: props[`target_year_${targetYear}_evidence`] || "Target-year status has been recorded in the task data.",
        };
    }

    const startCandidates = [
        parseLifecycleDate(props.osm_start_date),
        parseLifecycleDate(props.osm_old_start_date),
    ].filter(Boolean).sort((left, right) => left.year - right.year);
    const start = startCandidates[0] || null;
    const end = parseLifecycleDate(props.osm_end_date);
    const lifecycleSummary = lifecycleDateSummary(props);

    if (!start && !end) {
        return {
            status: "not_assessed",
            basis: "missing opening/closure/change-date evidence",
            note: "No OSM start_date, old_start_date, or end_date is recorded. Seek source-backed opening, closure, or changed-use evidence.",
        };
    }

    if (end) {
        const endCompare = compareLifecycleDateToTarget(end, targetYear);
        if (endCompare < 0) {
            return {
                status: "absent",
                basis: "OSM date tag",
                note: `${lifecycleSummary}. OSM end_date falls before ${targetYear}-09-01.`,
            };
        }
        if (endCompare === 0) {
            return {
                status: "uncertain",
                basis: "OSM date tag",
                note: `${lifecycleSummary}. OSM end_date is not precise enough to settle status on ${targetYear}-09-01.`,
            };
        }
    }

    if (start) {
        const startCompare = compareLifecycleDateToTarget(start, targetYear);
        if (startCompare < 0) {
            return {
                status: "present",
                basis: "OSM date tag",
                note: `${lifecycleSummary}. OSM start evidence falls before ${targetYear}-09-01.`,
            };
        }
        if (startCompare > 0) {
            return {
                status: "absent",
                basis: "OSM date tag",
                note: `${lifecycleSummary}. OSM start evidence falls after ${targetYear}-09-01.`,
            };
        }
        return {
            status: "uncertain",
            basis: "OSM date tag",
            note: `${lifecycleSummary}. OSM start evidence falls in ${targetYear} but is not precise enough to settle status on ${targetYear}-09-01.`,
        };
    }

    return {
        status: "uncertain",
        basis: "OSM date tag",
        note: `${lifecycleSummary}. OSM end evidence exists but no start evidence is recorded.`,
    };
}

// r-d1' (jb 2026-09-04, afternoon, overriding the morning's slate r-d1):
// every place of worship that no reviewer has confirmed is an open case
// and wears amber: a small amber disc with a white halo, the halo doing
// the work on streets and on imagery alike. the colours and both tile
// tiers live in js/unvalidated-places.js so the review portal draws the
// same map; the fallbacks here keep the dated dots drawn if that script
// is missing. mirrors --marker-unvalidated and .legend-dot.context-dot-swatch
const UNVALIDATED_PLACES = window.PowUnvalidatedPlaces || null;
const CONTEXT_DOT_COLOUR = UNVALIDATED_PLACES ? UNVALIDATED_PLACES.COLOUR : "#f59e0b";
const CONTEXT_DOT_HALO = UNVALIDATED_PLACES ? UNVALIDATED_PLACES.HALO : "#ffffff";
// unvalidated places for a country without a dated product (jb 2026-09-03,
// "all points"): the shop front's places tiles, drawn by leaflet.vectorgrid,
// with the country's own ra-dots archive below zoom 8 (the slim overview
// sample where it has none) so the whole country's places show on arrival (jb 2026-09-04: australia showed only a subset)

function osmObjectUrl(osmType, osmId) {
    if (!osmType || !osmId) return "";
    return `https://www.openstreetmap.org/${encodeURIComponent(osmType)}/${encodeURIComponent(osmId)}`;
}

function backendTaskAction(task, context) {
    if (context.case_type === "control_confirmation") return "review_when_sampling";
    if (task.task_type === "possible_duplicate") return "possible_duplicate";
    if (task.task_type === "missing_from_project_map") return "missing_current_site";
    return "needs_human_review";
}

function backendTargetYearFields(context) {
    const statuses = context.target_year_statuses || {};
    return Object.fromEntries(TARGET_YEARS.flatMap(year => {
        const entry = statuses[year] || {};
        return [
            [`target_year_${year}_status`, entry.status || "not_assessed"],
            [`target_year_${year}_basis`, entry.basis || ""],
            [`target_year_${year}_evidence`, entry.evidence || ""],
        ];
    }));
}

function searchUrlForTask(name, locality) {
    const query = [name, locality, COUNTRY_CONFIG.countryName, "place of worship"].filter(Boolean).join(" ");
    return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

function mapUrlForCoordinates(coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) return "";
    const [lng, lat] = coordinates;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

function streetViewUrlForCoordinates(coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) return "";
    const [lng, lat] = coordinates;
    return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(`${lat},${lng}`)}`;
}

// osm "show this point" deep link, matching the public map's popup action
// row (region-map.js:916): lat/lng to 5 dp
function osmPointUrl(lat, lng) {
    const latFixed = Number(lat).toFixed(5);
    const lngFixed = Number(lng).toFixed(5);
    return `https://www.openstreetmap.org/?mlat=${latFixed}&mlon=${lngFixed}#map=18/${latFixed}/${lngFixed}`;
}

// a nomination lives in the country's manual batch: it is the ra's own
// pure-entry work, ruled separate from the assignment sheet (jb 2026-08-31)
// the ra's own entries: nominations in the manual batch and, since the
// revise-with-evidence lane (jb 2026-09-02), revisions in the issue batch
function isNominationProps(props) {
    const batchId = props?.batch_id || "";
    return batchId.startsWith("manual-") || batchId.startsWith("ra-issues-");
}

// the shared task presentation (js/task-presentation.js, jb ruling
// 2026-09-19): this page is always the ra viewer
// read defensively like the other shared mirrors: a page without the
// script still renders, with a plain humanised status and no rollup
function presentTask(input) {
    if (!window.PowTaskPresentation) {
        const status = input?.status || "";
        return { status, label: status.replaceAll("_", " ").replace(/^\w/, c => c.toUpperCase()), tone: "rest", priority: 1, action: null, secondary: [], hint: "" };
    }
    return window.PowTaskPresentation.present(input, { viewer: "ra" });
}

function rollupTasks(inputs) {
    if (!window.PowTaskPresentation) return { label: "", tone: "rest", total: inputs.length };
    return window.PowTaskPresentation.rollup(inputs, { viewer: "ra" });
}

function featureFromBackendTask(task) {
    const context = task.source_context || {};
    const survey = context.survey || {};
    const coordinates = task.geometry?.coordinates || [];
    const osmUrl = context.osm_object_url || osmObjectUrl(task.osm_object_type, task.matched_osm_id);
    const osmHistoryUrl = task.osm_object_type && task.matched_osm_id ? `${osmUrl}/history` : "";
    const originTag = context.origin_tag || "";
    const originRaw = context.origin_raw || "";
    const closureRaw = context.closure_raw || "";
    const properties = {
        task_id: task.task_id,
        master_snapshot_id: ASSIGNMENT_BATCH_ID || task.batch_id || "",
        master_site_id: task.matched_current_site_id || context.matched_current_project_id || "",
        source_record_id: task.source_record_id || context.source_record_id || "",
        batch_id: task.batch_id || "",
        country_code: task.country_code || COUNTRY_CONFIG.countryCode,
        name: task.name || context.latest_name || context.matched_current_name || "Unnamed place of worship",
        address: task.address || "",
        locality: task.locality || "",
        religion: context.religion || survey.religion_as_given || "",
        denomination: context.denomination || survey.denomination_or_tradition_raw || "",
        source_denomination_label: survey.religion_as_given || context.denomination || "",
        denomination_code: context.denomination_code || survey.denomination_code || "",
        verification_priority: task.priority || "medium",
        automated_suggested_action: backendTaskAction(task, context),
        automated_check_count: (task.automated_checks || []).length,
        automated_checks: task.automated_checks || [],
        task_brief: task.task_brief || context.main_question || "",
        source_hints: context.source_hints || "",
        selection_reason: context.selection_reason || "",
        case_type: context.case_type || task.task_type || "",
        osm_object_url: osmUrl,
        osm_history_url: osmHistoryUrl,
        osm_map_url: osmUrl,
        google_maps_url: mapUrlForCoordinates(coordinates),
        street_view_url: streetViewUrlForCoordinates(coordinates),
        search_queries: {
            name_locality: {
                google_url: searchUrlForTask(task.name || context.latest_name || "", task.locality || ""),
            },
        },
        osm_type: task.osm_object_type || "",
        osm_id: task.matched_osm_id || "",
        osm_start_date: originTag === "start_date" ? originRaw : "",
        osm_old_start_date: originTag === "old_start_date" ? originRaw : "",
        osm_end_date: closureRaw,
        osm_lifecycle_date_notes: context.osm_date_tags_by_year || "",
        source_context: context,
        initial_location_assertion: task.initial_location_assertion,
        nearby_site_refs: task.nearby_site_refs || [],
        ...backendTargetYearFields(context),
    };
    return {
        type: "Feature",
        geometry: task.geometry || { type: "Point", coordinates: [] },
        properties,
    };
}

function actionLabel(action) {
    if (action === "needs_human_review") return "Needs human review";
    if (action === "review_when_sampling") return "Spot-check in sample";
    if (action === "candidate_no_action") return "Candidate no action";
    return cap(action);
}

function assignmentQuickstartHtml() {
    if (COUNTRY_CONFIG.countryCode === "VU") {
        return `
            <ol>
                <li>Sign in with Google at the top of this panel.</li>
                <li>Use this as a Vanuatu source-first test, not as the final country task map.</li>
                <li>Work from source-backed leads. OSM is sparse in Vanuatu, so treat any OSM record as context rather than the main evidence.</li>
                <li>Record 1989, 1999, 2009, and 2020 status only where a source supports a target-year judgement.</li>
                <li>Use lifecycle fields for older historical evidence, including mission, church, building, relocation, closure, or changed-use dates back to 1600.</li>
            </ol>
        `;
    }
    if (COUNTRY_CONFIG.countryCode !== "NZ") {
        return `
            <ol>
                <li>Sign in with Google at the top of this panel.</li>
                <li>Work down the assigned ${COUNTRY_CONFIG.countryName} task list in order. Stop at a natural stopping point and tell JB where you stopped.</li>
                <li>Use Street View or Google Maps as a reality check on a place that an independent source, such as OpenStreetMap, already records. Treat the OSM record as context for identity, not proof of current use. Do not add a place from Street View alone. Record the imagery capture date if you cite Street View.</li>
                <li>Record ${TARGET_YEARS.length ? `${targetYearAndListText()} status` : "the current status"}, confidence, source title, source URL or file reference, and any useful lifecycle date.</li>
            </ol>
        `;
    }
    return `
        <ol>
            <li>Sign in with Google at the top of this panel.</li>
            <li>Work down the assigned task list in order. Stop at a natural stopping point and tell JB where you stopped.</li>
            <li>Use Street View or Google Maps as a reality check on a place that an independent source, such as OpenStreetMap, already records. Treat the OSM record as context for identity, not proof of current use. Do not add a place from Street View alone. Record the imagery capture date if you cite Street View.</li>
            <li>Record 2013, 2018, and 2023 status, confidence, source title, source URL or file reference, and any useful lifecycle date.</li>
        </ol>
    `;
}

class NzVerificationMap {
    constructor() {
        // the task whose form is open, for the date floor (dateFloorCountryCode)
        this.dateFloorTaskKey = null;
        this.taskCountryById = new Map();
        this.bindDateFloor();
        this.map = null;
        this.markerLayer = null;
        this.tasks = [];
        this.filteredTasks = [];
        this.markersByTaskId = new Map();
        this.selectedTask = null;
        this.visibleLimit = 80;
        this.targetYear = DEFAULT_TARGET_YEAR;
        this.sessionEntries = this.readSessionLog();
        this.backend = window.PowConvexTaskClient
            ? new window.PowConvexTaskClient({
                ...(window.POW_CONVEX_CONFIG || {}),
                countryCode: COUNTRY_CONFIG.countryCode,
            })
            : null;
        this.backendUser = null;
        this.backendTasksById = new Map();
        this.latestDraftsByTaskId = new Map();
        this.myWorkItems = [];
        this.myNominationItems = [];
        // the raw landing reads (batch tasks, manual-batch tasks, my work)
        // behind the derived lists; the single-row refresh edits these and
        // applyTaskState() derives everything again
        this.landingState = null;
        // a landing read that arrived with the session restore, taken once
        // by the first refresh
        this.pendingLanding = null;
        this.refreshesInFlight = 0;
        this.nominationFeatures = [];
        // candidates cancelled on their confirmation screen this session
        this.withdrawnNominationTaskIds = new Set();
        this.revisionDraftIdsByTaskId = new Map();
        // rapid tasks awaiting review that the observer has chosen to correct;
        // a correction is a new observation, so no server draft exists until
        // it is submitted and the set is cleared
        this.rapidCorrectionTaskIds = new Set();
        this.backendLastError = "";
        // transport axis: "signing_in" or "saving" while a flight is up,
        // else derived from the sign-in and error state (transportState)
        this.transportBusy = "";
        this.signedOutDeliberately = false;
        // unsaved-entry protection: dirty flag for the evidence form plus
        // per-task snapshots reapplied after programmatic rebuilds
        this.formDirty = false;
        this.formDirtyTaskId = null;
        this.formSnapshotsByTaskId = new Map();
        // pr-e: the period cards typed inside the guided form, by task id
        this.guidedPeriodsByTaskId = new Map();
        // my work list: show every item or just the recent slice
        this.myWorkShowAll = false;
        // transient signed-in card status, e.g. refresh feedback
        this.backendTransientStatus = "";
        // which task's issue form should render expanded (survives re-renders)
        this.issueFormOpenTaskId = null;
        // pin-drop nomination state: mode flag, live marker, confirmed
        // position, and locally created manual tasks (the assignment-batch
        // refresh cannot see the manual batch, so we re-merge these)
        this.pinMode = false;
        this.reviseContext = null;
        // a ?revise=1 or ?nominate=1 hand-off waiting for sign-in (assignment
        // mode gates the sidebar): parsed here so the first sign-in card can
        // say so, applied once the contributor is in. one request is held at
        // a time
        const deepLink = deepLinkContextFromParams(SEARCH_PARAMS);
        this.pendingDeepLink = deepLink?.mode === "revise" || deepLink?.mode === "nominate" ? deepLink : null;
        // the point of a nominate link once it has been taken from
        // pendingDeepLink: { latitude, longitude, hasCoords, startedEntry }.
        // the notice and its button read it; pendingDeepLink stays free for
        // a later request to revise
        this.mapPinRequest = null;
        this.mapPinNoticeKind = null;
        this.pinMarker = null;
        this.pinUncertaintyCircle = null;
        this.pinConfirmed = null;
        this.pinNearbyCount = 0;
        // quick photo (jb 2026-09-22): the open card, and a photo carried
        // into the pin flow when no position was found
        this.quickPhoto = null;
        this.quickPhotoCarry = null;
        // the pin's country while an entry is open (entry follows the pin)
        this.pinCountry = null;
        this.entryPageRegions = null;
        this.entryWorldRegions = null;
        // nearby tasks the contributor linked as probably this same place
        // while keeping the new pin (guy, 2026-09-07)
        this.pinLinkedRefs = [];
        // the record this new place was referred from by the one-body gate
        // ("No": a different body, so a separate place sharing the precinct)
        this.pinSharedPrecinctRef = null;
        this.pinSubmissionId = null;
        // occupancy lane: the period cards under entry, and the card whose
        // location the pin flow is currently placing
        this.occupancyDraft = null;
        this.occupancyPinContext = null;
        this.pinHistory = [];
        this.manualTasksById = new Map();
        // signed-in portal activity: null while signed out or choosing,
        // otherwise "assigned" or "add" (see setPortalMode)
        this.portalMode = null;
        // basemap: streets by default; auto switches (add mode, pin
        // placement) yield to a manual choice for the rest of the session
        this.basemap = "streets";
        this.basemapUserChosen = false;
        this.streetsLayer = null;
        this.satelliteLayer = null;
        this.hybridLayer = null;
        this.imageryBroken = false;
        this.lastNominatimRequestAt = 0;
        // context dots: lazily fetched dated places, keyed off the target
        // year in period mode; task history responses cached per task
        this.pointsMode = "off";
        this.contextDotLayer = null;
        this.datedFeatures = null;
        this.datedLoadPromise = null;
        this.tileDotLayers = null;
        this.taskHistoryByTaskId = new Map();
        this.init();
    }

    readSessionLog() {
        try {
            const currentKey = this.sessionLogKey();
            const raw = localStorage.getItem(currentKey)
                || localStorage.getItem(COUNTRY_SESSION_LOG_KEY)
                || (COUNTRY_CONFIG.countryCode === "NZ" ? localStorage.getItem(LEGACY_SESSION_LOG_KEY) : "");
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            const entries = Array.isArray(parsed) ? parsed : [];
            if (entries.length && !localStorage.getItem(currentKey)) {
                localStorage.setItem(currentKey, JSON.stringify(entries));
            }
            return entries;
        } catch (error) {
            console.warn("Could not read session log:", error);
            return [];
        }
    }

    writeSessionLog() {
        try {
            localStorage.setItem(this.sessionLogKey(), JSON.stringify(this.sessionEntries));
        } catch (error) {
            console.warn("Could not save session log:", error);
        }
    }

    appendSessionEntry(entry) {
        this.sessionEntries.push(entry);
        this.writeSessionLog();
        this.renderSessionPanel();
        this.renderTaskList();
    }

    clearSessionLog() {
        const ok = window.confirm(
            "Clear your session log? This removes the local record of copied or skipped demo rows."
        );
        if (!ok) return;
        this.sessionEntries = [];
        this.writeSessionLog();
        this.renderSessionPanel();
        this.renderTaskList();
    }

    sessionTaskOutcome(taskId) {
        if (!taskId) return null;
        for (let i = this.sessionEntries.length - 1; i >= 0; i -= 1) {
            const entry = this.sessionEntries[i];
            if (entry?.task_id === taskId) return entry;
        }
        return null;
    }

    getRaInitials() {
        try {
            return localStorage.getItem(RA_INITIALS_KEY)
                || (COUNTRY_CONFIG.countryCode === "NZ" ? localStorage.getItem(LEGACY_RA_INITIALS_KEY) : "")
                || "";
        } catch (error) {
            return "";
        }
    }

    sessionLogKey(initials = this.getRaInitials()) {
        const suffix = String(initials || "anon")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, "-")
            .replace(/^-|-$/g, "")
            || "anon";
        return `${SESSION_LOG_KEY_PREFIX}${suffix}`;
    }

    setRaInitials(value) {
        const previousKey = this.sessionLogKey();
        const trimmed = String(value || "").trim().slice(0, 8);
        try {
            if (trimmed) {
                localStorage.setItem(RA_INITIALS_KEY, trimmed);
            } else {
                localStorage.removeItem(RA_INITIALS_KEY);
            }
            const nextKey = this.sessionLogKey(trimmed);
            if (previousKey !== nextKey && this.sessionEntries?.length) {
                const existing = localStorage.getItem(nextKey);
                if (existing) {
                    const parsed = JSON.parse(existing);
                    this.sessionEntries = Array.isArray(parsed) ? parsed : this.sessionEntries;
                } else {
                    localStorage.setItem(nextKey, JSON.stringify(this.sessionEntries));
                }
            }
        } catch (error) {
            console.warn("Could not save RA initials:", error);
        }
        this.renderRaInitialsBadge();
        this.renderSessionPanel();
        this.renderTaskList();
    }

    promptForRaInitials(force) {
        const current = this.getRaInitials();
        if (!force && current) return current;
        let value = current;
        try {
            value = window.prompt(
                "Enter your initials so JB knows who recorded each row (max 8 characters). Stored only on this browser.",
                current || ""
            );
        } catch (error) {
            console.warn("Could not show RA initials prompt:", error);
            return current;
        }
        if (value === null) return current;
        this.setRaInitials(value);
        return this.getRaInitials();
    }

    renderRaInitialsBadge() {
        const host = document.getElementById("modeNotice");
        if (!host) return;
        let badge = document.getElementById("raInitialsBadge");
        if (!DEMO_MODE) {
            if (badge) badge.remove();
            return;
        }
        const initials = this.getRaInitials();
        const text = initials ? `RA: ${initials}` : "RA: not set";
        if (!badge) {
            badge = document.createElement("span");
            badge.id = "raInitialsBadge";
            badge.className = "ra-initials";
            host.appendChild(badge);
        }
        badge.innerHTML = `${escapeHtml(text)}<button type="button" id="raInitialsEdit" title="Change RA initials stored on this browser">Change</button>`;
        document.getElementById("raInitialsEdit")?.addEventListener("click", () => {
            this.promptForRaInitials(true);
        });
    }

    // what the signed-out card says of a held nominate link: the pin's point
    // from the parsed numbers, or why the RA will drop the pin by hand
    nominateSignInNoteText(link) {
        // outside assignment mode the nomination opens in the standard
        // portal, through a link shown after sign-in
        const after = ASSIGNMENT_MODE ? "it opens here after sign-in, once nothing else is open" : "after sign-in, a link opens it in the standard portal in a new tab";
        if (!link?.hasCoords) {
            return `Sign in to nominate a missing place of worship; the link held no usable location, so you will drop the pin yourself${ASSIGNMENT_MODE ? "" : `; ${after}`}.`;
        }
        return `Sign in to nominate the place at the pin (${link.latitude.toFixed(5)}, ${link.longitude.toFixed(5)}); ${after}`;
    }

    // removes the map pin's parameters from the address and keeps every
    // other one (country, batch, detailed, email), so a reload cannot
    // restore a link that has been applied, replaced or dismissed
    retireMapPinParams() {
        const params = new URLSearchParams(window.location.search);
        for (const name of ["nominate", "lat", "lng"]) params.delete(name);
        const query = params.toString();
        window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash || ""}`,
        );
    }

    renderBackendPanel() {
        const panel = document.getElementById("backendPanel");
        if (!panel) return;
        const assignmentLabel = ASSIGNMENT_MODE
            ? (COUNTRY_CONFIG.assignmentsOffered === false ? "" : `<span>Assigned batch: <strong>${escapeHtml(ASSIGNMENT_BATCH_ID)}</strong></span>`)
            : "";
        if (!this.backend?.configured) {
            panel.innerHTML = `
                <div class="backend-card disabled">
                    <strong>${ASSIGNMENT_MODE ? "Sign-in required" : "Shared task backend"}</strong>
                    ${assignmentLabel}
                    <span>${ASSIGNMENT_MODE
                        ? "This assignment needs the shared backend. Ask JB for the backend-enabled link before starting."
                        : "Not configured on this deployment. The page is using the local demo and spreadsheet fallback."}</span>
                </div>
            `;
            this.syncPortalChrome();
            return;
        }

        if (!this.backendUser) {
            // an expired session leaves no nomination waiting in the notice
            this.holdMapPinRequestForSignIn();
            // fewer words (jb 2026-09-19): the google button, one line to
            // ask for access, and the account help folded away. the batch
            // id already sits in the header; the invited address shows only
            // when the link carries it
            panel.innerHTML = `
                <div class="backend-card auth-required">
                    <strong>${ASSIGNMENT_MODE ? "1. Sign in to start" : "Sign in"}</strong>
                    ${this.pendingDeepLink?.mode === "revise" ? `<span role="note">Sign in to revise <em>${escapeHtml(this.pendingDeepLink.name || "a place on the map")}</em>; it opens here after sign-in.</span>` : ""}
                    ${this.pendingDeepLink?.mode === "nominate" ? `<span role="note" id="pendingLinkNote"></span>` : ""}
                    ${INVITED_EMAIL_HINT ? `<span>Use <strong class="inline">${escapeHtml(INVITED_EMAIL_HINT)}</strong>.</span>` : ""}
                    <div id="googleSignInButton" class="google-sign-in-host"></div>
                    <a class="join-button" href="https://github.com/go-bayes/places-of-worship" target="_blank" rel="noopener">Contact to join</a>
                    <details class="backend-help"><summary>Wrong account showing?</summary>The button lists accounts already signed in to this browser. Pick another, or open a browser profile signed in to the invited account.</details>
                    ${this.transportDotHtml()}
                    ${this.backendLastError ? `<span class="copy-status${this.signedOutDeliberately ? "" : " error"}">${escapeHtml(this.backendLastError)}</span>` : ""}
                </div>
            `;
            // the nominate note carries coordinates, so it is set as text
            const pendingLinkNote = document.getElementById("pendingLinkNote");
            if (pendingLinkNote) pendingLinkNote.textContent = this.nominateSignInNoteText(this.pendingDeepLink);
            // the signed-out layout first, so the button's cell is measured
            // in the one-row card and not in the work sidebar it leaves
            // (sonnet review, pr #213: a sign-out or an expired session)
            this.syncPortalChrome();
            const signInHost = document.getElementById("googleSignInButton");
            this.backend.renderSignInButton(signInHost, {
                width: this.signInButtonWidth(signInHost),
                initials: this.getRaInitials(),
                onSignedIn: user => this.onBackendSignedIn(user),
                onError: error => {
                    this.backendLastError = error.message || "Could not sign in to the shared backend.";
                    this.renderBackendPanel();
                },
            }).catch(error => {
                this.backendLastError = error.message || "Could not initialise sign-in.";
                this.renderBackendPanel();
            });
            return;
        }

        const label = this.backendUser.initials || this.backendUser.email || "signed in";
        const pastSubmissions = (this.myNominationItems || []).length;
        const assignmentStatusText = !ASSIGNMENT_MODE
            ? "Saves and submissions go to Convex for reviewer follow-up."
            : this.portalMode === "add"
                ? `${pastSubmissions} past submission${pastSubmissions === 1 ? "" : "s"}.`
                : "";
        // one rollup for the batch: the available tasks and my work, each
        // task once, the most urgent tone first
        const batchRollup = ASSIGNMENT_MODE && this.portalMode !== "add"
            ? this.stateRollupHtml(this.batchPresentationInputs())
            : "";
        const signedInHeading = !ASSIGNMENT_MODE
            ? "Shared task backend"
            : this.portalMode === "assigned"
                ? "Signed in. Choose a task below."
                : "Signed in.";
        // add / revise keeps the card to one line (jb 2026-09-20: one
        // button on the phone): the account, the transport dot, the past
        // submissions and a sign-out link; the heading, the batch label and
        // the task-list refresh belong to the assignment sheet
        const addMode = ASSIGNMENT_MODE && this.portalMode === "add";
        panel.innerHTML = `
            <div class="backend-card signed-in">
                ${addMode ? "" : `<strong class="entry-hide">${signedInHeading}</strong>
                <span class="entry-hide">${assignmentLabel}</span>`}
                <span>Signed in as ${escapeHtml(label)}. ${this.transportDotHtml()}<span class="entry-hide"> ${escapeHtml(assignmentStatusText)}</span><span class="entry-only"> <button type="button" class="link-button" id="showTaskListButton">Show task list</button></span>${addMode ? ` <button type="button" class="link-button entry-hide" id="signOutButton">Sign out</button>` : ""}</span>
                ${batchRollup ? `<span class="entry-hide">${batchRollup}</span>` : ""}
                <span id="backendRefreshStatus" class="copy-status entry-hide" aria-live="polite">${escapeHtml(this.backendTransientStatus || "")}</span>
                ${addMode ? "" : `<div class="backend-actions entry-hide">
                    <button type="button" class="secondary" id="refreshBackendTasksButton">Refresh task list</button>
                    <button type="button" class="tertiary" id="signOutButton">Sign out</button>
                </div>`}
            </div>
        `;
        this.syncPortalChrome();
        document.getElementById("showTaskListButton")?.addEventListener("click", () => this.setEntryOpen(false));
        document.getElementById("refreshBackendTasksButton")?.addEventListener("click", async event => {
            // lock the button for the flight; the refresh re-renders this
            // card, so the outcome reports through the fresh copy
            const button = event.currentTarget;
            button.disabled = true;
            await this.refreshBackendTasks();
            // if the refresh bailed early without re-rendering, unlock
            if (button.isConnected) button.disabled = false;
            this.applyFilters();
            if (this.selectedTask) {
                this.renderDetailPreservingForm(this.selectedTask);
            }
            this.setBackendTransientStatus(this.backendLastError
                ? this.backendLastError
                : `Task list refreshed — ${this.tasks.filter(feature => !isNominationProps(feature.properties)).length} available, ${this.myWorkItems.length} in My work.`,
            { error: Boolean(this.backendLastError) });
        });
        document.getElementById("signOutButton")?.addEventListener("click", () => this.signOutBackend());
    }

    // transport is the other axis (jb ruling 2026-09-19): whether the page
    // can talk to the backend, never what a task is doing. shown as a dot by
    // the account name; a deliberate sign-out is not an error
    transportState() {
        if (!this.backend?.configured) return "unconfigured";
        if (this.transportBusy) return this.transportBusy;
        if (this.backendLastError && !this.signedOutDeliberately) return "error";
        return this.backendUser ? "ready" : "signed_out";
    }

    // the google button takes a width in pixels and never reflows. on a
    // phone it shares a row with contact to join, so it takes its cell's
    // width, within the 200 to 300 the button reads well at; elsewhere the
    // 300 it has always had
    signInButtonWidth(host) {
        if (!window.matchMedia?.(MAP_DATA_PHONE_QUERY)?.matches) return 300;
        const cell = Math.floor(host?.getBoundingClientRect?.().width || 0);
        return cell > 0 ? Math.max(200, Math.min(300, cell)) : 300;
    }

    transportDotHtml() {
        const state = window.PowTaskPresentation.transport(this.transportState());
        return `<span class="transport-dot tone-${state.tone}" id="transportDot" aria-live="polite" data-state="${escapeHtml(state.state)}">${escapeHtml(state.label)}</span>`;
    }

    // mark a flight ("signing_in", "saving") or clear it, updating the dot
    // in place so the card need not re-render mid-flight
    setTransportBusy(state) {
        this.transportBusy = state || "";
        const dot = document.getElementById("transportDot");
        if (!dot) return;
        const next = window.PowTaskPresentation.transport(this.transportState());
        dot.className = `transport-dot tone-${next.tone}`;
        dot.textContent = next.label;
        dot.setAttribute?.("data-state", next.state);
    }

    // the one presentation input for a task wherever the page shows it: the
    // server status, the latest review decision the my-work row carries,
    // and whether a revision draft rides alongside. a task known only from
    // this browser's session log maps its outcome to the matching status
    taskPresentationInput(taskId, item) {
        const workItem = item || (this.myWorkItems || []).find(entry => entry?.task?.task_id === taskId) || null;
        const backendTask = this.backendTasksById?.get(taskId);
        let status = backendTask?.status ?? workItem?.task?.status;
        if (!status && Array.isArray(this.sessionEntries)) {
            const outcome = this.sessionTaskOutcome(taskId);
            if (outcome) status = outcome.type === "skipped" ? "skipped" : "provisionally_closed";
        }
        const queued = status === "needs_review" || status === "unresolved_note";
        return {
            status,
            task_name: backendTask?.name || workItem?.task?.name || "",
            latest_decision_status: workItem?.latestReview?.decision_status,
            revision_draft_saved: Boolean(this.revisionDraftIdsByTaskId?.has(taskId))
                || (queued && workItem?.latestDraft?.draft_status === "draft"),
        };
    }

    // one pill per row from present(): a span, or a button carrying the
    // task id when the status is itself the next action; className binds
    // the button to the row's open handler and never lands on a span
    statePillHtml(presented, { button = false, taskId = "", className = "" } = {}) {
        if (!presented?.label) return "";
        const title = presented.hint ? ` title="${escapeHtml(presented.hint)}"` : "";
        if (button && presented.action) {
            const classes = `state-pill tone-${presented.tone}${className ? ` ${className}` : ""}`;
            return `<button type="button" class="${classes}" data-task-id="${escapeHtml(taskId)}" data-action="${escapeHtml(presented.action.id)}"${title}>${escapeHtml(presented.label)}</button>`;
        }
        return `<span class="state-pill tone-${presented.tone}"${title}>${escapeHtml(presented.label)}</span>`;
    }

    // one line for a batch or a queue; "of N" only when the pill counts a
    // subset of the rows
    stateRollupHtml(inputs) {
        const rolled = rollupTasks(inputs);
        const counted = Number.parseInt(rolled.label, 10);
        const ofTotal = Number.isFinite(counted) && counted !== rolled.total
            ? `<span>of ${rolled.total}</span>`
            : "";
        return `<span class="state-rollup"><span class="state-pill tone-${rolled.tone}">${escapeHtml(rolled.label)}</span>${ofTotal}</span>`;
    }

    // the assignment batch as the ra sees it: available tasks and my work,
    // each task once
    batchPresentationInputs() {
        const seen = new Set();
        const inputs = [];
        const add = (taskId, item) => {
            if (!taskId || seen.has(taskId)) return;
            seen.add(taskId);
            inputs.push(this.taskPresentationInput(taskId, item));
        };
        this.tasks
            .filter(feature => !isNominationProps(feature.properties))
            .forEach(feature => add(feature.properties?.task_id));
        (this.myWorkItems || []).forEach(item => add(item?.task?.task_id, item));
        return inputs;
    }

    // transient status line on the signed-in card; clears itself so stale
    // refresh feedback never lingers. a failed refresh reads in red
    setBackendTransientStatus(text, { error = false } = {}) {
        this.backendTransientStatus = text;
        const statusEl = document.getElementById("backendRefreshStatus");
        if (statusEl) {
            statusEl.textContent = text;
            statusEl.classList?.toggle("error", Boolean(error));
        }
        clearTimeout(this._backendStatusTimer);
        this._backendStatusTimer = setTimeout(() => {
            this.backendTransientStatus = "";
            const current = document.getElementById("backendRefreshStatus");
            if (current) current.textContent = "";
        }, 6000);
    }

    // after the google button, after an expired session's re-sign-in, and
    // after a reload with the sign-in kept on the device
    async onBackendSignedIn(user, { refreshTasks = true } = {}) {
        // the same contributor coming back after an expiry, not a new one
        const sameContributor = Boolean(this.lastSignedInUserId) && this.lastSignedInUserId === user?._id;
        this.lastSignedInUserId = user?._id || null;
        this.backendUser = user;
        this.signedOutDeliberately = false;
        if (refreshTasks) {
            this.setTransportBusy("signing_in");
            try {
                await this.refreshBackendTasks();
            } finally {
                this.setTransportBusy("");
            }
        }
        // a reload or an expired session lands back in the
        // activity the contributor had chosen, else the chooser
        this.restorePortalMode();
        this.renderBackendPanel();
        this.applyFilters();
        if (this.selectedTask) {
            // sign-in after an expired save must not wipe typed values
            this.renderDetailPreservingForm(this.selectedTask);
        } else if (!ASSIGNMENT_MODE || this.detailPanelAtRest() || !sameContributor) {
            // the resting card was painted signed out, before the mode was
            // known; a restored mode must not keep the other mode's intro.
            // a pane holding anything else (an issue form) is left as it is
            // only for the contributor who was signed in before; anyone else
            // gets the resting card
            this.renderInitialDetail();
        }
        // the one place a held link is applied, after the repaint above,
        // for the google button and a kept sign-in alike
        this.applyPendingDeepLink();
        // a refresh above that found the session expired has signed out
        if (this.backendUser) this.resumeRapidPinFromDevice();
    }

    // a sign-in kept on the device from before a reload (a phone discards
    // the tab while the contributor is in the photo gallery, then reloads
    // it) names the user again before the panel paints (jb 2026-09-05)
    async restoreBackendSession() {
        if (!this.backend?.configured || !this.backend.authToken || this.backendUser) return null;
        this.setTransportBusy("signing_in");
        try {
            // the user and the landing lists arrive in one round trip; the
            // first refresh takes the lists (landing is null on a
            // deployment without tasks:raLanding, and that refresh reads
            // the old way)
            const { user, landing } = await this.backend.restoreSessionWithLanding(this.landingArgs());
            if (user) {
                this.backendUser = user;
                this.pendingLanding = landing;
            }
            return user;
        } finally {
            this.setTransportBusy("");
        }
    }

    signOutBackend() {
        const signedOutUserId = this.backendUser?._id || this.backend?.user?._id || "";
        this.lastSignedInUserId = null;
        this.backend?.signOut({ deliberate: true });
        this.backendUser = null;
        this.signedOutDeliberately = true;
        // a held request belongs to the session that opened it, so a
        // deliberate sign-out uses the link up: its parameters leave the
        // address before exitPinMode below, which no longer sees the request,
        // and a reload cannot offer it to the next person. the device record
        // stays for the next sign-in
        // a nominate link still held for sign-in (a sign-out while a kept
        // sign-in was loading) goes the same way
        const heldNomination = this.pendingDeepLink?.mode === "nominate";
        if (heldNomination) this.pendingDeepLink = null;
        if (this.mapPinRequest || heldNomination) {
            this.releaseMapPinRequest();
        } else {
            this.renderMapPinNotice(null);
        }
        // a deliberate sign-out forgets the chosen activity; an expired
        // session (backendUser cleared elsewhere) keeps it for the return
        if (this.pinMode) this.exitPinMode();
        this.portalMode = null;
        try {
            sessionStorage.removeItem(PORTAL_MODE_KEY);
        } catch (error) {
            // storage unavailable: nothing to forget
        }
        this.backendTasksById.clear();
        this.latestDraftsByTaskId.clear();
        this.myWorkItems = [];
        this.myNominationItems = [];
        this.landingState = null;
        this.pendingLanding = null;
        this.revisionDraftIdsByTaskId.clear();
        // sign-out discards the form with the panel; a lingering dirty flag
        // would fire beforeunload against a page showing no form at all
        this.clearFormDirty();
        this.clearFormSnapshots();
        // pr-e: period cards leave with the session; on a shared computer
        // the next user must not find them
        this.clearAllGuidedPeriods(signedOutUserId);
        this.backendLastError = "Signed out here. On a shared computer, also sign out of Google in the browser.";
        if (ASSIGNMENT_MODE) {
            this.tasks = [];
            this.filteredTasks = [];
            this.selectedTask = null;
            this.assignedAvailableCount = 0;
            this.markerLayer?.clearLayers();
            const snapshotEl = document.getElementById("snapshotId");
            if (snapshotEl) {
                snapshotEl.textContent = COUNTRY_CONFIG.assignmentsOffered === false
                    ? `${COUNTRY_CONFIG.countryName} | sign in to add or revise places`
                    : `${ASSIGNMENT_BATCH_ID} | sign in to load assigned tasks`;
            }
            this.renderInitialDetail();
        }
        this.renderBackendPanel();
        this.applyFilters();
    }

    async init() {
        // a kept sign-in starts its one landing request now, so the round
        // trip overlaps leaflet's boot and the basemap instead of following
        // them. the continuation runs only after init first yields, by when
        // the page is built
        const restoring = this.restoreBackendSession();
        this.setupMap();
        this.setupPageMode();
        this.setupFilters();
        this.setupPaneDivider();
        // browser-level guard while typed evidence is unsaved
        window.addEventListener("beforeunload", event => {
            if (!this.formDirty) return;
            event.preventDefault();
            event.returnValue = "";
        });
        // keyboard starts: cmd/ctrl+enter submits, plain "n" opens the next task
        document.addEventListener("keydown", event => this.handleGlobalKeydown(event));
        // the file button hides the native input, so the chosen count is shown beside it
        document.addEventListener("change", event => this.syncFilePickCount(event.target));
        document.addEventListener("click", event => this.handleDetailReopenClick(event));
        const restoredUser = await restoring;
        this.renderBackendPanel();
        await this.loadTasks();
        await this.refreshBackendTasks();
        this.applyFilters();
        this.renderSessionPanel();
        this.maybeOpenIssueDeepLink();
        // the restored user stands only while it is still the signed-in one:
        // a sign-out or an expiry during the loads above ends it
        if (restoredUser && this.backendUser === restoredUser) await this.onBackendSignedIn(restoredUser, { refreshTasks: false });
        if (DEMO_MODE && !ASSIGNMENT_MODE) {
            this.renderRaInitialsBadge();
            // Defer the initials prompt so the map paints first.
            setTimeout(() => this.promptForRaInitials(false), 250);
        }
    }

    renderSessionPanel() {
        const panel = document.getElementById("sessionPanel");
        if (!panel) return;
        if (ASSIGNMENT_MODE) {
            this.renderMyWorkPanel(panel);
            return;
        }
        if (!DEMO_MODE || ASSIGNMENT_MODE) {
            panel.innerHTML = "";
            return;
        }
        const entries = this.sessionEntries.slice().reverse();
        const recent = entries.slice(0, SESSION_RECENT_LIMIT);
        const total = entries.length;
        const copied = entries.filter(e => e?.type === "copied").length;
        const skipped = entries.filter(e => e?.type === "skipped").length;

        panel.innerHTML = `
            <details ${total > 0 ? "open" : ""}>
                <summary>My session
                    <span class="ra-initials">${escapeHtml(`${total} entr${total === 1 ? "y" : "ies"}: ${copied} tentatively closed, ${skipped} skipped`)}</span>
                </summary>
                ${total === 0 ? `
                    <div class="session-empty">No rows copied or skipped yet on this browser.</div>
                ` : `
                    <div class="session-entries" role="list">
                        ${recent.map((entry, idx) => this.sessionEntryHtml(entry, idx)).join("")}
                    </div>
                    <div class="session-buttons">
                        <button type="button" id="sessionExportButton">Export session JSON</button>
                        <button type="button" class="danger" id="sessionClearButton">Clear session</button>
                    </div>
                    <div class="session-empty">The JSON export is a local demo log. It does not upload or submit data.</div>
                `}
            </details>
        `;

        document.getElementById("sessionExportButton")?.addEventListener("click", () => this.exportSession());
        document.getElementById("sessionClearButton")?.addEventListener("click", () => this.clearSessionLog());
        panel.querySelectorAll(".session-recopy").forEach(btn => {
            btn.addEventListener("click", () => this.recopyEntry(Number(btn.dataset.entryIndex)));
        });
        panel.querySelectorAll(".session-open").forEach(btn => {
            btn.addEventListener("click", () => this.selectTaskById(btn.dataset.taskId));
        });
    }

    renderMyWorkPanel(panel) {
        if (!this.backend?.configured || !this.backendUser) {
            panel.innerHTML = "";
            this.renderChangesRequestedBadge(0);
            return;
        }
        const items = this.myWorkItems || [];
        const total = items.length;
        // a bounced nomination must reach the ra with the reviewer's note
        // wherever they are working, so the alert panel and badge cover
        // nominations too even though the my-work list itself is batch-only
        const nominationChangesRequested = (this.myNominationItems || [])
            .filter(item => item.task?.status === "changes_requested");
        // my work is the assigned activity's list (jb 2026-09-04, phone
        // walkthrough: the selected work holds the sidebar). add or revise
        // shows only a bounced nomination's alert; past submissions open
        // from the card button
        if (ASSIGNMENT_MODE && this.portalMode === "add") {
            panel.innerHTML = this.changesRequestedPanelHtml(nominationChangesRequested);
            panel.querySelectorAll(".revise-now").forEach(btn => {
                btn.addEventListener("click", () => this.reviseNow(btn.dataset.taskId, btn.closest(".changes-entry")));
            });
            panel.querySelectorAll(".comment-reply-send").forEach(btn => {
                btn.addEventListener("click", () => this.sendCommentReply(btn.dataset.taskId, btn.closest(".changes-entry")));
            });
            this.renderChangesRequestedBadge(nominationChangesRequested.length
                + items.filter(item => item.task?.status === "changes_requested").length);
            return;
        }
        // a task awaiting review with an editable draft alongside is a
        // revision in progress; count it as a draft, not as submitted work
        const changesRequested = items
            .filter(item => item.task?.status === "changes_requested")
            .concat(nominationChangesRequested);
        const needsMore = changesRequested.length;
        panel.innerHTML = `
            ${this.changesRequestedPanelHtml(changesRequested)}
            <details ${total > 0 ? "open" : ""}>
                <summary>My work
                    ${this.stateRollupHtml(items.map(item => this.taskPresentationInput(item?.task?.task_id, item)))}
                </summary>
                ${total === 0 ? `
                    <div class="state-empty">Nothing saved or submitted yet.</div>
                ` : `
                    <div class="session-entries" role="list">
                        ${(this.myWorkShowAll ? items : items.slice(0, SESSION_RECENT_LIMIT)).map(item => this.myWorkEntryHtml(item)).join("")}
                    </div>
                    ${total > SESSION_RECENT_LIMIT ? `
                        <button type="button" class="secondary" id="myWorkShowAllButton">${this.myWorkShowAll ? `Show recent ${SESSION_RECENT_LIMIT} only` : `Show all ${total}`}</button>
                    ` : ""}
                `}
            </details>
        `;
        document.getElementById("myWorkShowAllButton")?.addEventListener("click", () => {
            this.myWorkShowAll = !this.myWorkShowAll;
            this.renderMyWorkPanel(panel);
        });
        panel.querySelectorAll(".my-work-open").forEach(btn => {
            btn.addEventListener("click", () => this.selectTaskById(btn.dataset.taskId, { focusDetail: true }));
        });
        panel.querySelectorAll(".revise-now").forEach(btn => {
            btn.addEventListener("click", () => this.reviseNow(btn.dataset.taskId, btn.closest(".changes-entry")));
        });
        panel.querySelectorAll(".comment-reply-send").forEach(btn => {
            btn.addEventListener("click", () => this.sendCommentReply(btn.dataset.taskId, btn.closest(".changes-entry")));
        });
        this.renderChangesRequestedBadge(needsMore);
    }

    // pinned panel above My work; shows the reviewer's verbatim decision note and
    // required follow-up for each changes_requested task, with a one-click path to
    // an editable revision. renders nothing when there are no such tasks.
    changesRequestedPanelHtml(items) {
        if (!items || items.length === 0) return "";
        return `
            <section class="changes-panel" role="alert" aria-label="Changes requested">
                <div class="changes-panel-head">Changes requested (${items.length})</div>
                <div class="changes-entries" role="list">
                    ${items.map(item => this.changesRequestedEntryHtml(item)).join("")}
                </div>
            </section>
        `;
    }

    changesRequestedEntryHtml(item) {
        const task = item.task || {};
        const review = item.latestReview || {};
        const taskId = task.task_id || "";
        const question = task.pending_reviewer_comment || "";
        const note = review.decision_note
            ? `<div class="changes-note"><span class="changes-label">Reviewer note</span>${escapeHtml(review.decision_note)}</div>`
            : "";
        const followUp = review.required_follow_up
            ? `<div class="changes-note"><span class="changes-label">Required follow-up</span>${escapeHtml(review.required_follow_up)}</div>`
            : "";
        // a pending question offers a reply box beside the revision path:
        // answering returns the task to the review queue without a new draft
        const commentBlock = question ? `
            <div class="changes-note"><span class="changes-label">Reviewer question</span>${escapeHtml(question)}</div>
            <textarea class="comment-reply-input" rows="2" maxlength="2000" placeholder="Answer the reviewer (at least 8 characters)"></textarea>
        ` : "";
        return `
            <div class="changes-entry" role="listitem">
                <span class="entry-title">${escapeHtml(task.name || "Unnamed site")}</span>
                <span class="entry-meta">${escapeHtml(taskId)}</span>
                ${note}
                ${followUp}
                ${commentBlock}
                <div class="changes-error" role="alert"></div>
                <div class="entry-actions">
                    ${question ? `<button type="button" class="comment-reply-send" data-task-id="${escapeHtml(taskId)}">Send answer</button>` : ""}
                    <button type="button" class="revise-now${question ? " secondary" : ""}" data-task-id="${escapeHtml(taskId)}">Revise now</button>
                </div>
            </div>
        `;
    }

    // answers a reviewer's return-for-comment question from the panel; the
    // reply lands in the audit trail and the task rejoins the review queue
    async sendCommentReply(taskId, entryEl) {
        const input = entryEl?.querySelector(".comment-reply-input");
        const errorEl = entryEl?.querySelector(".changes-error");
        const button = entryEl?.querySelector(".comment-reply-send");
        const response = (input?.value || "").trim();
        if (response.length < 8) {
            if (errorEl) errorEl.textContent = "Write a short answer (at least 8 characters).";
            return;
        }
        if (button) button.disabled = true;
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            await this.backend.respondToReviewerComment({ taskId, response });
            this.taskHistoryByTaskId.delete(taskId);
            await this.refreshTaskRow(taskId);
            this.applyFilters();
        } catch (error) {
            if (button) button.disabled = false;
            if (errorEl) errorEl.textContent = error.message || "Could not send the answer.";
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    // starts an editable revision for a changes_requested task via the server
    // mutation, then refreshes work state and opens the task for editing. the
    // returned draft id is tracked so the next save writes the clone, not the
    // immutable submitted draft.
    async reviseNow(taskId, entryEl) {
        if (!taskId || !this.backend?.signedIn) return;
        const button = entryEl?.querySelector(".revise-now");
        const errorEl = entryEl?.querySelector(".changes-error");
        if (errorEl) errorEl.textContent = "";
        if (button) {
            button.disabled = true;
            button.textContent = "Starting revision...";
        }
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            const result = await this.backend.reviseEvidenceDraft({ taskId });
            this.revisionDraftIdsByTaskId.set(taskId, result.evidence_draft_id);
            this.latestDraftsByTaskId.delete(taskId);
            await this.refreshTaskRow(taskId);
            this.selectTaskById(taskId, { focusDetail: true });
            const status = document.getElementById("copyStatus");
            if (status) {
                status.textContent = "Editable revision draft ready. Update the evidence, then submit the revision for review when ready.";
            }
        } catch (error) {
            if (button) {
                button.disabled = false;
                button.textContent = "Revise now";
            }
            if (errorEl) {
                errorEl.textContent = error.message || "Could not start a revision. Try again.";
            }
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    // count badge near sign-in; hidden when no changes_requested items remain.
    renderChangesRequestedBadge(count) {
        const host = document.getElementById("modeNotice");
        if (!host) return;
        let badge = document.getElementById("changesRequestedBadge");
        if (!count) {
            if (badge) badge.remove();
            return;
        }
        if (!badge) {
            badge = document.createElement("span");
            badge.id = "changesRequestedBadge";
            badge.className = "changes-badge";
            host.appendChild(badge);
        }
        badge.textContent = `${count} change${count === 1 ? "" : "s"} requested`;
    }

    myWorkEntryHtml(item) {
        const task = item.task || {};
        const draft = item.latestDraft || {};
        const review = item.latestReview || {};
        // the status pill is the control when the status carries an action
        // (jb ruling 2026-09-19); it opens the task like the row's view button
        const presented = presentTask(this.taskPresentationInput(task.task_id, item));
        const statePill = this.statePillHtml(presented, { button: true, taskId: task.task_id || "", className: "my-work-open" })
            + this.reopenFlagPillHtml(task);
        const reviewNote = review.decision_note
            ? `<div class="entry-meta">Review note: ${escapeHtml(review.decision_note)}</div>`
            : "";
        const draftAction = draft.action
            ? `<div class="entry-meta">Finding: ${escapeHtml(actionLabelForRa(draft.action))}${draft.source_title ? ` · ${escapeHtml(draft.source_title)}` : ""}</div>`
            : "";
        return `
            <div class="session-entry" role="listitem">
                <span class="entry-title">${escapeHtml(task.name || "Unnamed site")}</span>
                <span class="entry-state">${statePill}<span class="entry-meta">${escapeHtml(task.task_id || "")}</span></span>
                ${draftAction}
                ${reviewNote}
                ${presented.action ? "" : `
                    <div class="entry-actions">
                        <button type="button" class="tertiary my-work-open" data-task-id="${escapeHtml(task.task_id || "")}">View</button>
                    </div>
                `}
            </div>
        `;
    }

    sessionEntryHtml(entry, displayIndex) {
        const when = (entry.copied_at || entry.skipped_at || "").slice(11, 19);
        const isSkipped = entry.type === "skipped";
        const cls = isSkipped ? "session-entry skipped" : "session-entry";
        const label = isSkipped ? "skipped" : (entry.action_label || entry.action || "copied");
        const initials = entry.ra_initials ? ` · ${escapeHtml(entry.ra_initials)}` : "";
        const reason = isSkipped && entry.reason ? `<div class="entry-meta">Reason: ${escapeHtml(entry.reason)}</div>` : "";
        const reissue = isSkipped ? "" : `
            <button type="button" class="secondary session-recopy" data-entry-index="${displayIndex}">Re-copy row</button>
        `;
        const open = entry.task_id ? `
            <button type="button" class="tertiary session-open" data-task-id="${escapeHtml(entry.task_id)}">Open task</button>
        ` : "";
        return `
            <div class="${cls}" role="listitem">
                <span class="entry-title">${escapeHtml(entry.name || "Unnamed site")}</span>
                <span class="entry-meta">${escapeHtml(when)} · ${escapeHtml(label)}${initials}</span>
                ${reason}
                <div class="entry-actions">${reissue}${open}</div>
            </div>
        `;
    }

    async recopyEntry(displayIndex) {
        // Reverse-display index back into the absolute index.
        const reversed = this.sessionEntries.slice().reverse();
        const entry = reversed[displayIndex];
        if (!entry || entry.type !== "copied" || !entry.tsv) {
            window.alert("This session entry has no copyable row.");
            return;
        }
        try {
            await navigator.clipboard.writeText(entry.tsv);
            window.alert("Copied the previous row again.");
        } catch (error) {
            window.prompt("Could not auto-copy. Select and copy manually:", entry.tsv);
        }
    }

    exportSession() {
        const blob = new Blob([JSON.stringify(this.sessionEntries, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const initials = this.getRaInitials() || "anon";
        link.download = `pow-${COUNTRY_CONFIG.countryCode.toLowerCase()}-ra-session-${slug(initials, 16)}-${stamp}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    setupMap() {
        // the double click adds a place (below) rather than zooming; the
        // buttons, the wheel and the pinch still zoom
        this.map = L.map("map", { preferCanvas: true, doubleClickZoom: false }).setView(COUNTRY_CONFIG.mapCentre, COUNTRY_CONFIG.mapZoom);
        // the dot whose popup is open is the revise target of the one add /
        // revise control (jb 2026-09-20); closing it returns the control to
        // dropping a pin
        this.map.on("popupclose", () => this.setSelectedContextFeature(null));
        // a held touch on the map, or a double click on a computer, adds a
        // place at that spot with the pin already down (jb 2026-09-22: "if
        // you press longer on the map you automatically get add (double
        // click on desktop)"). leaflet turns a held touch into contextmenu
        // on mobile safari (its tapHold handler) and android does so
        // natively; a right click on a computer takes the same path
        this.map.on("dblclick", event => this.handleAddGesture(event));
        this.map.on("contextmenu", event => this.handleAddGesture(event));
        // openstreetmap standard tiles: no key to ship, and building
        // footprints render unwatermarked at the zooms pin placement needs
        // keep the zoom-out floor at 5 for compact countries, but let
        // continental configs (au/br/ca/mx/us open below 5) take effect
        const minZoom = Math.min(5, Math.floor(COUNTRY_CONFIG.mapZoom));
        this.streetsBaseMinZoom = minZoom;
        this.streetsLayer = L.tileLayer(STREETS_TILE_URL, {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19,
            minZoom,
            className: "streets-tiles",
        }).addTo(this.map);
        this.syncStreetsTheme();
        // the dark raster is maptiler's too: its first tile releases the probe
        this.streetsLayer.on("tileload", () => {
            if (STREETS_DARK_TILE_URL && this.streetsUrl === STREETS_DARK_TILE_URL) this.noteImageryTilePainted();
        });
        // the layer's container is made anew each time a basemap swap puts
        // it back, so the filter class is set again on each add
        this.streetsLayer.on("add", () => this.syncStreetsTheme());
        window.addEventListener?.("pow-theme-change", () => {
            this.syncStreetsTheme();
            this.syncMarkEdges();
        });
        if (SATELLITE_TILE_URL) {
            // imagery so the pin can be steered onto the real building;
            // maptiler serves z20 (upsampled where no aerial exists)
            const imageryAttribution = '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
            this.satelliteLayer = L.tileLayer(SATELLITE_TILE_URL, {
                attribution: imageryAttribution,
                maxZoom: 20,
                ...imageryTileOptions(minZoom),
            });
            this.hybridLayer = L.tileLayer(HYBRID_TILE_URL, {
                attribution: imageryAttribution,
                maxZoom: 20,
                ...imageryTileOptions(minZoom),
            });
            this.watchImageryLayer(this.satelliteLayer);
            this.watchImageryLayer(this.hybridLayer);
            this.addBasemapControl();
            // land on hybrid; a refused key drops the map back to streets
            this.setBasemap(DEFAULT_BASEMAP);
        }

        // context dots ride the canvas (preferCanvas), so they always paint
        // beneath the dom-based task markers
        this.contextDotLayer = L.layerGroup();
        this.map.addLayer(this.contextDotLayer);
        this.markerLayer = L.layerGroup();
        this.map.addLayer(this.markerLayer);
        this.addPointsLegendControl();
        this.addLocateControl();
        this.addRecentreControl();
    }

    // ---- phone panes (jb 2026-09-05) ----
    // the entry pane and the map share a phone screen, split by a divider
    // with three detents; the portal snaps it as the work changes (aiming a
    // pin wants the map, typing wants the entry) and a drag by hand sets
    // the resting split, remembered on the device

    paneLayoutActive() {
        return Boolean(window.matchMedia?.(PANE_PHONE_QUERY)?.matches && document.getElementById("paneDivider"));
    }

    // side by side: the same divider drags the sidebar width instead
    paneColumnsActive() {
        return Boolean(document.getElementById("paneDivider") && !window.matchMedia?.(PANE_PHONE_QUERY)?.matches);
    }

    // the user's stacking choice wins; the mode default stands otherwise
    paneEntryOnTop() {
        const chosen = this.paneStack ?? this.paneShell?.getAttribute?.("data-stack");
        if (chosen === "map-top") return false;
        if (chosen === "entry-top") return true;
        return Boolean(document.body?.classList?.contains?.("assignment-mode"));
    }

    // chosen: a tap on the swap button; the device remembers it
    setPaneStack(order, { chosen = false } = {}) {
        const valid = order === "map-top" || order === "entry-top" ? order : null;
        this.paneStack = valid;
        const shell = this.paneShell ?? document.querySelector?.(".app-shell");
        if (shell) {
            if (valid) shell.setAttribute?.("data-stack", valid);
            else shell.removeAttribute?.("data-stack");
        }
        if (chosen) {
            try {
                if (valid) localStorage.setItem(PANE_STACK_KEY, valid);
                else localStorage.removeItem(PANE_STACK_KEY);
            } catch (error) {
                // storage unavailable: the order lives for this page only
            }
        }
        this.refreshPaneAxis();
        this.applyPaneShare(this.paneShare ?? PANE_DETENTS[1], { animate: false });
        return valid;
    }

    // the sidebar width implied by a pointer at clientX over the shell,
    // clamped so neither pane can be dragged away
    sidebarWidthFromPointer(clientX, rect = this.paneShell?.getBoundingClientRect?.()) {
        if (!rect || !(rect.width > 0)) return SIDEBAR_W_DEFAULT;
        return this.clampSidebarWidth(clientX - rect.left, rect.width);
    }

    // the widest the sidebar may be: six tenths of the shell, never under the floor
    sidebarWidthMax(shellWidth) {
        return Number.isFinite(shellWidth) && shellWidth > 0 ? Math.max(SIDEBAR_W_MIN, Math.floor(shellWidth * SIDEBAR_W_MAX_SHARE)) : Infinity;
    }

    clampSidebarWidth(width, shellWidth) {
        const value = Number(width);
        if (!Number.isFinite(value)) return SIDEBAR_W_DEFAULT;
        return Math.round(Math.min(this.sidebarWidthMax(shellWidth), Math.max(SIDEBAR_W_MIN, value)));
    }

    // the width reaches the shell as a css variable and leaflet re-measures;
    // a chosen width is remembered on the device apart from the stacked split
    applySidebarWidth(width, { chosen = false } = {}) {
        const shell = this.paneShell;
        if (!shell) return false;
        const value = this.clampSidebarWidth(width, shell.getBoundingClientRect?.()?.width);
        this.sidebarWidth = value;
        shell.style.setProperty("--sidebar-w", `${value}px`);
        const divider = document.getElementById("paneDivider");
        if (divider && this.paneColumnsActive()) divider.setAttribute("aria-valuenow", String(value));
        if (chosen) {
            try {
                localStorage.setItem(PANE_COLS_KEY, String(value));
            } catch (error) {
                // storage unavailable: the width lives for this page only
            }
        }
        this.map?.invalidateSize();
        this.syncPanePresets();
        return true;
    }

    // the divider describes the axis it drags: the split between stacked
    // panes, or the sidebar width beside the map
    refreshPaneAxis() {
        const divider = document.getElementById("paneDivider");
        if (!divider) return;
        const grip = divider.querySelector?.(".pane-grip");
        const gripText = divider.querySelector?.(".pane-grip-text") || grip;
        if (this.paneLayoutActive()) {
            divider.setAttribute("aria-orientation", "horizontal");
            divider.setAttribute("aria-label", "Resize the entry pane and the map");
            divider.setAttribute("aria-valuemin", String(PANE_DETENTS[0]));
            divider.setAttribute("aria-valuemax", String(PANE_DETENTS[PANE_DETENTS.length - 1]));
            divider.setAttribute("aria-valuenow", String(Math.round(this.paneShare ?? PANE_DETENTS[1])));
            if (grip) gripText.textContent = gripText === grip ? (this.paneEntryOnTop() ? "⠿ drag · entry ↕ map" : "⠿ drag · map ↕ entry") : (this.paneEntryOnTop() ? "drag · entry ↕ map" : "drag · map ↕ entry");
        } else {
            divider.setAttribute("aria-orientation", "vertical");
            divider.setAttribute("aria-label", "Resize the sidebar and the map");
            divider.setAttribute("aria-valuemin", String(SIDEBAR_W_MIN));
            const shellWidth = this.paneShell?.getBoundingClientRect?.()?.width;
            const max = this.sidebarWidthMax(shellWidth);
            divider.setAttribute("aria-valuemax", String(Number.isFinite(max) ? max : SIDEBAR_W_DEFAULT));
            divider.setAttribute("aria-valuenow", String(this.sidebarWidth ?? SIDEBAR_W_DEFAULT));
            if (grip) gripText.textContent = gripText === grip ? "⠿ drag · sidebar ↔ map" : "drag · sidebar ↔ map";
        }
    }

    // the nearest detent to a share
    paneDetentFor(share) {
        const value = Number(share);
        if (!Number.isFinite(value)) return PANE_DETENTS[1];
        return PANE_DETENTS.reduce((best, detent) => (Math.abs(detent - value) < Math.abs(best - value) ? detent : best), PANE_DETENTS[0]);
    }

    // the entry share implied by a pointer at clientY over the shell,
    // clamped to the outer detents
    paneShareFromPointer(clientY, rect = this.paneShell?.getBoundingClientRect?.()) {
        if (!rect || !(rect.height > 0)) return PANE_DETENTS[1];
        const fromTop = ((clientY - rect.top) / rect.height) * 100;
        const share = this.paneEntryOnTop() ? fromTop : 100 - fromTop;
        return Math.min(PANE_DETENTS[PANE_DETENTS.length - 1], Math.max(PANE_DETENTS[0], share));
    }

    // the detent one step towards the top or the bottom of the screen
    paneDetentTowards(direction) {
        const index = Math.max(PANE_DETENTS.indexOf(this.paneShare), 0);
        const step = this.paneEntryOnTop() ? direction : -direction;
        return PANE_DETENTS[Math.min(PANE_DETENTS.length - 1, Math.max(0, index + step))];
    }

    // the share reaches the shell as a css variable; an animated change
    // eases there over a few frames in script (a css transition on the
    // calc() grid rows stalled in chrome), and leaflet re-measures at the end
    applyPaneShare(share, { animate = true } = {}) {
        const shell = this.paneShell;
        if (!shell) return;
        // the target is the state at once; the painted value catches up
        const from = Number.isFinite(Number(this.panePainted)) ? Number(this.panePainted) : Number(this.paneShare);
        this.paneShare = share;
        const paint = (value) => {
            this.panePainted = value;
            shell.style.setProperty("--entry-share", String(value));
        };
        const settle = () => {
            if (this.paneSettled === share && this.panePainted === share) return;
            this.paneSettled = share;
            shell.setAttribute?.("data-pane", share >= PANE_DETENTS[2] ? "entry" : share <= PANE_DETENTS[0] ? "map" : "half");
            const divider = document.getElementById("paneDivider");
            if (divider && this.paneLayoutActive()) divider.setAttribute("aria-valuenow", String(Math.round(share)));
            paint(share);
            this.map?.invalidateSize();
            this.syncPanePresets();
        };
        if (this.paneAnimation) window.cancelAnimationFrame?.(this.paneAnimation);
        this.paneAnimation = 0;
        window.clearTimeout(this.paneSettleTimer);
        if (!animate || !window.requestAnimationFrame || !Number.isFinite(from) || from === share) {
            settle();
            return;
        }
        const duration = 180;
        const start = performance.now();
        const step = (now) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - (1 - t) * (1 - t);
            if (t < 1) {
                paint(from + (share - from) * eased);
                this.paneAnimation = window.requestAnimationFrame(step);
            } else {
                this.paneAnimation = 0;
                settle();
            }
        };
        this.paneAnimation = window.requestAnimationFrame(step);
        // frames pause in a background tab; the split still settles
        this.paneSettleTimer = window.setTimeout(() => {
            if (this.paneAnimation) window.cancelAnimationFrame?.(this.paneAnimation);
            this.paneAnimation = 0;
            settle();
        }, duration + 120);
    }

    // chosen: a drag or key by hand sets the resting split
    setPaneSplit(share, { chosen = false } = {}) {
        if (!this.paneLayoutActive()) return false;
        const detent = this.paneDetentFor(share);
        this.applyPaneShare(detent);
        if (chosen) {
            this.paneRestShare = detent;
            try {
                localStorage.setItem(PANE_SPLIT_KEY, String(detent));
            } catch (error) {
                // storage unavailable: the split lives for this page only
            }
        }
        return true;
    }

    // map: aiming a pin; half: the pin and its confirm card together;
    // entry: typing; rest: where the contributor last put the divider
    paneSnap(kind) {
        const share = kind === "map" ? PANE_DETENTS[0]
            : kind === "entry" ? PANE_DETENTS[2]
                : kind === "half" ? PANE_DETENTS[1]
                    : (this.paneRestShare ?? PANE_DETENTS[1]);
        return this.setPaneSplit(share);
    }

    // r-u7 (jb 2026-09-19): the three named positions on the bar. stacked
    // they are the detents (mostly map, half, mostly entry); side by side
    // they are the narrowest sidebar, half the shell, and the widest the
    // sidebar may be
    panePresetTarget(kind) {
        if (this.paneLayoutActive()) {
            return kind === "map" ? PANE_DETENTS[0] : kind === "form" ? PANE_DETENTS[2] : PANE_DETENTS[1];
        }
        if (this.paneColumnsActive()) {
            const shellWidth = this.paneShell?.getBoundingClientRect?.()?.width;
            if (kind === "map") return SIDEBAR_W_MIN;
            if (kind === "form") return this.sidebarWidthMax(shellWidth);
            return Number.isFinite(shellWidth) && shellWidth > 0 ? Math.round(shellWidth / 2) : SIDEBAR_W_DEFAULT;
        }
        return null;
    }

    // a preset is a choice by hand: remembered like a drag
    applyPanePreset(kind) {
        const target = this.panePresetTarget(kind);
        if (target === null) return false;
        if (this.paneLayoutActive()) return this.setPaneSplit(target, { chosen: true });
        return this.applySidebarWidth(target, { chosen: true });
    }

    // the preset in force; a dragged position between presets is none
    activePanePreset() {
        if (this.paneLayoutActive()) {
            const share = this.paneShare;
            return share === PANE_DETENTS[0] ? "map" : share === PANE_DETENTS[2] ? "form" : share === PANE_DETENTS[1] ? "even" : null;
        }
        if (this.paneColumnsActive()) {
            const width = this.sidebarWidth ?? SIDEBAR_W_DEFAULT;
            const shellWidth = this.paneShell?.getBoundingClientRect?.()?.width;
            for (const kind of ["map", "even", "form"]) {
                if (this.clampSidebarWidth(this.panePresetTarget(kind), shellWidth) === width) return kind;
            }
        }
        return null;
    }

    syncPanePresets() {
        const divider = document.getElementById("paneDivider");
        const buttons = divider?.querySelectorAll?.("[data-pane-preset]");
        if (!buttons || !buttons.length) return;
        const active = this.activePanePreset();
        buttons.forEach((button) => button.setAttribute?.("aria-pressed", String(button.getAttribute?.("data-pane-preset") === active)));
    }

    setupPaneDivider() {
        const divider = document.getElementById("paneDivider");
        const shell = document.querySelector(".app-shell");
        if (!divider || !shell) return;
        this.paneShell = shell;
        let rest = PANE_DETENTS[1];
        try {
            const saved = Number(localStorage.getItem(PANE_SPLIT_KEY));
            if (PANE_DETENTS.includes(saved)) rest = saved;
        } catch (error) {
            // storage unavailable or unreadable: start at half
        }
        this.paneRestShare = rest;
        this.paneShare = rest;
        // the stacking order and the sidebar width the device remembers
        let stack = null;
        let width = SIDEBAR_W_DEFAULT;
        try {
            const savedStack = localStorage.getItem(PANE_STACK_KEY);
            if (savedStack === "map-top" || savedStack === "entry-top") stack = savedStack;
            const savedWidth = Number(localStorage.getItem(PANE_COLS_KEY));
            if (Number.isFinite(savedWidth) && savedWidth > 0) width = savedWidth;
        } catch (error) {
            // storage unavailable or unreadable: mode default and default width
        }
        this.paneStack = stack;
        if (stack) shell.setAttribute?.("data-stack", stack);
        this.applySidebarWidth(width);
        this.applyPaneShare(rest, { animate: false });
        this.refreshPaneAxis();
        const swap = document.getElementById("paneSwapButton");
        if (swap) {
            // the button sits on the drag bar; its taps are not drags
            swap.addEventListener("pointerdown", (event) => event.stopPropagation());
            swap.addEventListener("click", (event) => {
                event.stopPropagation();
                this.setPaneStack(this.paneEntryOnTop() ? "map-top" : "entry-top", { chosen: true });
            });
        }
        // the presets sit on the drag bar too: their taps are not drags,
        // and a quick second tap is not the bar's reset
        divider.querySelectorAll?.("[data-pane-preset]")?.forEach?.((button) => {
            button.addEventListener("pointerdown", (event) => event.stopPropagation());
            button.addEventListener("dblclick", (event) => event.stopPropagation());
            button.addEventListener("click", (event) => {
                event.stopPropagation();
                this.applyPanePreset(button.getAttribute("data-pane-preset"));
            });
        });
        this.syncPanePresets();
        let drag = null;
        divider.addEventListener("pointerdown", (event) => {
            if (event.button !== undefined && event.button !== 0) return;
            const axis = this.paneLayoutActive() ? "rows" : this.paneColumnsActive() ? "cols" : null;
            if (!axis) return;
            drag = { axis, startX: event.clientX, startY: event.clientY, moved: false };
            divider.setPointerCapture?.(event.pointerId);
            shell.classList.add("pane-dragging");
            event.preventDefault();
        });
        divider.addEventListener("pointermove", (event) => {
            if (!drag) return;
            const travel = drag.axis === "rows" ? Math.abs(event.clientY - drag.startY) : Math.abs(event.clientX - drag.startX);
            if (travel > 4) drag.moved = true;
            if (!drag.moved) return;
            if (drag.axis === "rows") this.applyPaneShare(this.paneShareFromPointer(event.clientY), { animate: false });
            else this.applySidebarWidth(this.sidebarWidthFromPointer(event.clientX));
        });
        const end = (event) => {
            if (!drag) return;
            const { axis, moved } = drag;
            drag = null;
            divider.releasePointerCapture?.(event.pointerId);
            shell.classList.remove("pane-dragging");
            if (!moved) return;
            if (axis === "rows") this.setPaneSplit(this.paneShareFromPointer(event.clientY), { chosen: true });
            else this.applySidebarWidth(this.sidebarWidthFromPointer(event.clientX), { chosen: true });
        };
        divider.addEventListener("pointerup", end);
        divider.addEventListener("pointercancel", end);
        // ios safari (jb 2026-09-20, iphone): the bar took the touch and
        // turned blue, then safari scrolled the page under the finger with
        // the map on top. touch-action: none is not enough there; the
        // touchmove itself is refused while a drag is live
        divider.addEventListener("touchmove", (event) => {
            if (drag && event.cancelable) event.preventDefault();
        }, { passive: false });
        // a double tap on the bar returns it to half, or to the default width
        divider.addEventListener("dblclick", () => {
            if (this.paneLayoutActive()) this.setPaneSplit(PANE_DETENTS[1], { chosen: true });
            else this.applySidebarWidth(SIDEBAR_W_DEFAULT, { chosen: true });
        });
        divider.addEventListener("keydown", (event) => {
            if (this.paneLayoutActive()) {
                if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault();
                    this.setPaneSplit(this.paneDetentTowards(event.key === "ArrowUp" ? -1 : 1), { chosen: true });
                } else if (event.key === "Home") {
                    event.preventDefault();
                    this.setPaneSplit(PANE_DETENTS[1], { chosen: true });
                }
            } else if (this.paneColumnsActive()) {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    const step = event.key === "ArrowLeft" ? -SIDEBAR_W_STEP : SIDEBAR_W_STEP;
                    this.applySidebarWidth((this.sidebarWidth ?? SIDEBAR_W_DEFAULT) + step, { chosen: true });
                } else if (event.key === "Home") {
                    event.preventDefault();
                    this.applySidebarWidth(SIDEBAR_W_DEFAULT, { chosen: true });
                }
            }
        });
        // typing needs the entry pane: a field taking focus snaps to it
        document.querySelector(".sidebar")?.addEventListener("focusin", (event) => {
            const target = event.target;
            if (!target || !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
            if (target.type === "checkbox" || target.type === "radio") return;
            this.paneSnap("entry");
        });
        // a rotation or a resize across the stacked boundary changes the axis
        window.matchMedia?.(PANE_PHONE_QUERY)?.addEventListener?.("change", () => {
            this.refreshPaneAxis();
            this.applySidebarWidth(this.sidebarWidth ?? SIDEBAR_W_DEFAULT);
            this.applyPaneShare(this.paneShare, { animate: false });
        });
        // a narrower window inside the same layout re-clamps the width, so a
        // wide sidebar cannot leave the map a sliver; the remembered width is
        // untouched and returns when the window widens
        window.addEventListener?.("resize", () => {
            window.clearTimeout(this.sidebarResizeTimer);
            this.sidebarResizeTimer = window.setTimeout(() => {
                if (!this.paneColumnsActive()) return;
                let remembered = this.sidebarWidth ?? SIDEBAR_W_DEFAULT;
                try {
                    const saved = Number(localStorage.getItem(PANE_COLS_KEY));
                    if (Number.isFinite(saved) && saved > 0) remembered = saved;
                } catch (error) {
                    // storage unavailable: the current width is the memory
                }
                this.applySidebarWidth(remembered);
                this.refreshPaneAxis();
            }, 80);
        });
    }

    // ---- the contributor's own position (jb 2026-09-05: "so the pin can
    // drop near where the RA is standing") ----

    geolocationAvailable() {
        return Boolean(window.isSecureContext !== false && navigator.geolocation?.getCurrentPosition);
    }

    // one fix from the device; a failure carries the sentence for the status line
    requestPosition() {
        return new Promise((resolve, reject) => {
            if (!this.geolocationAvailable()) {
                reject(new Error("This browser offers no location here. Search, type coordinates, or tap the map instead."));
                return;
            }
            navigator.geolocation.getCurrentPosition(
                (position) => resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                    accuracyM: Math.round(position.coords.accuracy || 0),
                }),
                (error) => {
                    const messages = {
                        1: "Location access was refused. Allow it for this site in the browser's settings, or search, type coordinates, or tap the map.",
                        2: "Your position is not available right now. Try again outdoors, or search, type coordinates, or tap the map.",
                        3: "Finding your position took too long. Try again, or search, type coordinates, or tap the map.",
                    };
                    reject(new Error(messages[error?.code] || "Could not find your position. Search, type coordinates, or tap the map."));
                },
                GEOLOCATION_OPTIONS,
            );
        });
    }

    // a blue dot inside its accuracy ring, replaced on each fix
    showPositionOnMap(fix) {
        if (!this.map || !window.L?.circle) return;
        if (this.positionLayer) this.map.removeLayer(this.positionLayer);
        const latlng = L.latLng(fix.latitude, fix.longitude);
        this.positionLayer = L.layerGroup([
            L.circle(latlng, { radius: Math.max(fix.accuracyM, 5), color: "#2563eb", weight: 1, fillColor: "#2563eb", fillOpacity: 0.12, interactive: false }),
            L.circleMarker(latlng, { radius: 7, color: "#ffffff", weight: 2, fillColor: "#2563eb", fillOpacity: 1, interactive: false }),
        ]).addTo(this.map);
    }

    // the map button: centre on the contributor, no pin
    addLocateControl() {
        if (!this.map || !this.geolocationAvailable()) return;
        const control = L.control({ position: "topleft" });
        control.onAdd = () => {
            const div = L.DomUtil.create("div", "leaflet-bar map-icon-control locate-control");
            div.innerHTML = `
                <button type="button" id="locateMeButton" title="Centre the map on my location" aria-label="Centre the map on my location">
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>
                </button>
                <span id="locateNote" class="locate-note" role="status" hidden></span>
            `;
            L.DomEvent.disableClickPropagation(div);
            L.DomEvent.disableScrollPropagation(div);
            div.querySelector("#locateMeButton").addEventListener("click", () => this.centreOnMyLocation());
            return div;
        };
        control.addTo(this.map);
    }

    locateNote(text) {
        const note = document.getElementById("locateNote");
        if (!note) return;
        window.clearTimeout(this.locateNoteTimer);
        note.textContent = text || "";
        note.hidden = !text;
        if (text) this.locateNoteTimer = window.setTimeout(() => { note.hidden = true; }, 8000);
    }

    async centreOnMyLocation() {
        const button = document.getElementById("locateMeButton");
        if (button) button.disabled = true;
        this.locateNote("Finding your position…");
        this.locationRequestsInFlight = (this.locationRequestsInFlight || 0) + 1;
        try {
            const fix = await this.requestPosition();
            this.lastPositionFix = fix;
            this.showPositionOnMap(fix);
            this.map.setView([fix.latitude, fix.longitude], Math.max(this.map.getZoom(), POSITION_ZOOM));
            this.locateNote(`You are inside the blue ring (about ${fix.accuracyM} m).`);
        } catch (error) {
            this.locateNote(error.message);
        } finally {
            this.locationRequestsInFlight = Math.max((this.locationRequestsInFlight || 1) - 1, 0);
            if (button) button.disabled = false;
        }
    }

    // the map button under locate: back to the work after a pan or a zoom
    // away (jb 2026-10-01: "as if you scroll off it won't work"). the
    // shared control draws the button and moves the map; this page says
    // where, afresh at each press
    addRecentreControl() {
        if (!this.map || !window.PowRecentreControl) return;
        window.PowRecentreControl.create(L, this.map, {
            position: "topleft",
            id: "recentreButton",
            resolve: () => this.recentreTarget(),
        });
    }

    // where recentre goes, first match wins: the pin of the open entry, the
    // open task's place (its area when the location is approximate, as
    // selectTask frames it), the record being revised with its pin lifted,
    // the dot whose popup is open, else the country's opening view. plain
    // data, so the choice is testable without leaflet
    recentreTarget() {
        const pin = this.pinMarker?.getLatLng?.();
        if (Number.isFinite(pin?.lat) && Number.isFinite(pin?.lng)) {
            return { latlng: [pin.lat, pin.lng], minZoom: 17, label: "Recentre the map on your pin" };
        }
        const task = this.selectedTask;
        const taskCoordinates = task?.geometry?.coordinates || [];
        if (taskCoordinates.length >= 2 && Number.isFinite(taskCoordinates[0]) && Number.isFinite(taskCoordinates[1])) {
            const [lng, lat] = taskCoordinates;
            const props = task.properties || {};
            const assertion = props.initial_location_assertion
                || this.backendTasksById?.get?.(props.task_id)?.initial_location_assertion;
            if (assertion?.mode === "approximate_area" && Number.isFinite(assertion.uncertainty_radius_m) && assertion.uncertainty_radius_m > 0) {
                return { latlng: [lat, lng], radiusM: assertion.uncertainty_radius_m, maxZoom: 14, label: "Recentre the map on the open task's area" };
            }
            return { latlng: [lat, lng], minZoom: 16, label: "Recentre the map on the open task" };
        }
        const revise = this.reviseContext;
        if (Number.isFinite(revise?.latitude) && Number.isFinite(revise?.longitude)) {
            return { latlng: [revise.latitude, revise.longitude], minZoom: 17, label: "Recentre the map on the place you are revising" };
        }
        const dotCoordinates = this.selectedContextFeature?.geometry?.coordinates || [];
        if (dotCoordinates.length >= 2 && Number.isFinite(dotCoordinates[0]) && Number.isFinite(dotCoordinates[1])) {
            return { latlng: [dotCoordinates[1], dotCoordinates[0]], minZoom: 16, label: "Recentre the map on the selected place" };
        }
        return { centre: COUNTRY_CONFIG.mapCentre, zoom: COUNTRY_CONFIG.mapZoom, label: `Recentre the map on ${COUNTRY_CONFIG.countryName}` };
    }

    // the card button: the pending pin lands where the contributor stands
    async dropPinAtMyLocation() {
        if (!this.pinMode) return false;
        const status = document.getElementById("pinSearchStatus") || document.getElementById("pinStatus");
        const button = document.getElementById("pinLocateMeButton");
        if (this.pinConfirmed) {
            if (status) status.textContent = "The location is already confirmed. Discard this entry to place the pin again.";
            return false;
        }
        if (button) button.disabled = true;
        if (status) status.textContent = "Finding your position…";
        this.locationRequestsInFlight = (this.locationRequestsInFlight || 0) + 1;
        try {
            const fix = await this.requestPosition();
            this.lastPositionFix = fix;
            this.showPositionOnMap(fix);
            this.setPendingPin(fix.latitude, fix.longitude, { zoom: POSITION_ZOOM });
            if (status) status.textContent = "";
            const pinStatus = document.getElementById("pinStatus");
            if (pinStatus) {
                pinStatus.textContent = `Pin dropped at your position, inside the blue ring (about ${fix.accuracyM} m). Drag it onto the building before confirming.`
                    + (fix.accuracyM > 50 ? " The fix is rough here, so check the building on the imagery." : "");
            }
            return true;
        } catch (error) {
            if (status) status.textContent = error.message;
            return false;
        } finally {
            this.locationRequestsInFlight = Math.max((this.locationRequestsInFlight || 1) - 1, 0);
            if (button) button.disabled = false;
        }
    }

    // r-u3: the streets basemap follows the theme. with a key the tile url
    // swaps to the dark raster (and the attribution with it); without one
    // the openstreetmap tiles take the css filter. imagery layers never
    // change
    syncStreetsTheme() {
        const layer = this.streetsLayer;
        if (!layer) return;
        const dark = document.documentElement?.getAttribute?.("data-theme-effective") === "dark";
        const container = layer.getContainer?.();
        // a refused key takes the no-key path: the openstreetmap tiles
        // back on the layer, filtered in the dark
        const useDark = Boolean(STREETS_DARK_TILE_URL) && !this.imageryBroken && dark;
        const url = useDark ? STREETS_DARK_TILE_URL : STREETS_TILE_URL;
        // the dark raster is served on the same key as the imagery, and a
        // refusal shows only to the probe
        if (useDark) this.probeImagery();
        if (STREETS_DARK_TILE_URL && this.streetsUrl !== url) {
            this.streetsUrl = url;
            // the dark raster is maptiler's 512 px tile and the openstreetmap
            // raster is 256 px, so the tile mapping follows the url
            if (layer.options) {
                const baseMinZoom = this.streetsBaseMinZoom ?? layer.options.minZoom;
                retileLayer(layer, useDark
                    ? imageryTileOptions(baseMinZoom)
                    : { tileSize: 256, zoomOffset: 0, minZoom: baseMinZoom }, url);
            } else {
                layer.setUrl?.(url);
            }
            // the attribution lives on the layer, so a later add reads
            // the right one; a layer on the map swaps it at once
            const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
            const maptiler = `&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> ${osm}`;
            const previous = layer.options?.attribution;
            const next = useDark ? maptiler : osm;
            if (layer.options) layer.options.attribution = next;
            const control = this.map?.attributionControl;
            if (control && this.map.hasLayer(layer) && previous !== next) {
                control.removeAttribution(previous);
                control.addAttribution(next);
            }
        }
        container?.classList?.toggle("streets-tiles-filtered", dark && !useDark);
    }

    // "drop pin on map": the map takes the screen and the status says to
    // tap; the click handler armed with the entry lands or moves the pin
    aimPinOnMap() {
        if (!this.pinMode) return;
        this.setPinSearchOpen(false);
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = this.pinConfirmed
            ? "The location is already confirmed. Discard this entry to place the pin again."
            : (this.pinMarker ? "Tap the map to move the pin, or drag it." : "Tap the building on the map to drop the pin.");
        this.paneSnap("map");
    }

    // "search and drop": the address search and the coordinate boxes fold
    // open under the options and the search box takes focus
    togglePinSearch() {
        if (!this.pinMode) return;
        const block = document.getElementById("pinSearchBlock");
        const open = Boolean(block?.hidden);
        this.setPinSearchOpen(open);
        if (open) {
            this.paneSnap("half");
            document.getElementById("pinSearchInput")?.focus?.({ preventScroll: true });
        }
    }

    setPinSearchOpen(open) {
        const block = document.getElementById("pinSearchBlock");
        if (block) block.hidden = !open;
        document.getElementById("pinSearchToggleButton")?.setAttribute?.("aria-expanded", open ? "true" : "false");
    }

    // the map data legend (jb 2026-11-03, ui item 8): a grid of fill rows
    // (target-year status) against ring columns (validation), so every cell
    // is a marker the map can draw; then the marks that stand alone. each
    // cell wears the map's own marker classes, so the key follows the
    // basemap's halo as the markers do. without target years the fill
    // carries no status, and one row stands for any place
    mapDataLegendHtml(source) {
        // the row labels are the definition's yearly statuses; unknown (no
        // source covers the year) is hatched, never the hollow not-assessed
        // mark
        const fillClasses = {
            present: "legend-fill-present",
            absent: "legend-fill-absent",
            uncertain: "legend-fill-uncertain",
            unknown: "legend-fill-unknown",
            not_assessed: "vm-unknown",
        };
        const fills = TARGET_YEARS.length
            ? TARGET_YEAR_STATUS_ORDER.map(status => [statusLabel(status), fillClasses[status], status])
            : [["any place", "legend-fill-any", ""]];
        const rings = [
            ["open case", "vm-unvalidated"],
            ["validated", "vm-validated-present"],
            ["validated absent", "vm-validated-absent"],
            ["disputed", "vm-disputed"],
        ];
        // a grid cell names its combination; a single mark sits beside
        // its own words, so it is hidden from assistive technology
        const cell = (classes, label) => `<span class="verification-marker legend-mark ${classes}" role="img" aria-label="${label}"></span>`;
        const single = classes => `<span class="verification-marker legend-mark ${classes}" aria-hidden="true"></span>`;
        const head = rings.map(([ring]) => `<th scope="col">${ring}</th>`).join("");
        const rows = fills.map(([fill, fillClass, status]) => `
                        <tr><th scope="row">${status ? `<span class="status-glyph" aria-hidden="true">${STATUS_GLYPHS[status]}</span>` : ""}${fill}</th>${rings.map(([ring, ringClass]) => `<td>${cell(`${fillClass} ${ringClass}`, `${fill}, ${ring}`)}</td>`).join("")}</tr>`).join("");
        // the glosses show at all times, so uncertain,
        // unknown and not assessed are never read from colour alone
        const glosses = TARGET_YEARS.length
            ? `<dl class="legend-glosses">${TARGET_YEAR_STATUS_ORDER
                .filter(status => VOCAB.gloss("TARGET_YEAR_STATUS", status))
                .map(status => `<div><dt>${escapeHtml(statusLabel(status))}</dt><dd>${escapeHtml(VOCAB.gloss("TARGET_YEAR_STATUS", status))}</dd></div>`)
                .join("")}</dl>`
            : "";
        return `
                <div class="map-legend">
                    <table class="legend-grid">
                        <caption>${TARGET_YEARS.length ? "Fill: status in the target year" : "Fill"} · Ring: validation</caption>
                        <thead><tr><td></td>${head}</tr></thead>
                        <tbody>${rows}
                        </tbody>
                    </table>
                    ${glosses}
                    <div class="legend-singles">
                        <span class="legend-row">${single("vm-in-review")}in review</span>
                        <span class="legend-row">${single("vm-nomination")}your nomination</span>
                        ${source !== "none" ? `<span class="legend-row"><span class="legend-dot context-dot-swatch" aria-hidden="true"></span>place on today's map, tap to revise</span>` : ""}
                    </div>
                </div>`;
    }

    // corner control: the map data legend, then the points toggle where
    // the country has unreviewed places to show
    addPointsLegendControl() {
        const control = L.control({ position: "bottomleft" });
        control.onAdd = () => {
            const div = L.DomUtil.create("div", "points-legend-control");
            // uniform option order across surfaces (per the historical-points
            // standard): period first where a dated product is wired, then all,
            // then off; all/off only where no dated product exists
            // without a dated context layer the select would load nothing,
            // so it does not render: an inert control reads as broken
            // two states (jb 2026-09-04): on, every unreviewed place; off.
            // the former "period" filtered the places by their osm date
            // tags, which most lack, and history belongs to the occupancy
            // slider driven by reviewed periods (occupancy plan section 8)
            const source = this.contextDotSource();
            // the control is movable (jb 2026-09-04, phone walkthrough): on
            // a phone the bottom-left corner sits under the browser's own
            // toolbar, so the contributor drags it by the grip to wherever
            // the map is clear; the spot is kept on this device
            // one bar: the grip moves the panel, the "Map data" button folds
            // it to the bar alone (jb 2026-09-19), both kept on this device
            div.innerHTML = `
                <div class="legend-bar">
                    <button type="button" class="legend-grip" aria-label="Move this panel: drag it">⠿</button>
                    <button type="button" class="legend-fold" aria-expanded="true" aria-controls="portalMapData">Map data <span class="legend-caret" aria-hidden="true">▾</span></button>
                </div>
                <div id="portalMapData" class="legend-body">
                ${themeChoiceHtml("portalMapTheme")}
                ${this.mapDataLegendHtml(source)}
                ${source !== "none" ? `
                <button type="button" id="portalPointsToggle" class="points-toggle" aria-pressed="${this.pointsMode === "off" ? "false" : "true"}">${this.pointsMode === "off" ? "Show points" : "Hide points"}</button>` : ""}
                </div>
            `;
            // keep map gestures away from the control
            L.DomEvent.disableClickPropagation(div);
            L.DomEvent.disableScrollPropagation(div);
            // one toggle (jb 2026-09-20: the on/off select and the note
            // about the target year were artefacts): points show by default
            div.querySelector("#portalPointsToggle")?.addEventListener("click", () => {
                this.setPointsMode(this.pointsMode === "off" ? "all" : "off");
            });
            // the phone's theme control (the header has no room for it
            // under 700 px): bound here, since the panel is built after
            // theme.js wires the page
            window.PowTheme?.bind?.(div);
            this.mapDataMovable = this.makeControlMovable(div, div.querySelector(".legend-grip"));
            this.mapDataPanel = div;
            div.querySelector(".legend-fold")?.addEventListener("click", () => {
                this.setMapDataFolded(!div.classList.contains("folded"), { chosen: true });
            });
            this.setMapDataFolded(this.mapDataFoldedOnDevice());
            return div;
        };
        control.addTo(this.map);
        // the unvalidated places show on arrival for everyone (r-h4:
        // looking is free): every place, in amber, whatever the country
        const source = this.contextDotSource();
        if (source !== "none" && this.pointsMode === "off") {
            // every unreviewed place shows on arrival (jb 2026-09-04)
            this.setPointsMode("all");
        }
    }

    // the toggle's label and pressed state follow the mode
    syncPointsToggle() {
        const toggle = document.getElementById("portalPointsToggle");
        if (!toggle) return;
        const on = this.pointsMode !== "off";
        toggle.textContent = on ? "Hide points" : "Show points";
        toggle.setAttribute?.("aria-pressed", on ? "true" : "false");
    }

    // the floating sign-in panel drags by the grip in its header (jb
    // 2026-09-19: "with the panes movable"); the spot is kept per device.
    // bound once; the grip only shows while the panel floats
    makeSignInPanelMovable() {
        if (this.signInPanelMovable || !this.map) return false;
        const panel = document.querySelector(".app-shell > .sidebar");
        const grip = document.getElementById("signInPanelGrip");
        if (!panel || !grip) return false;
        this.signInPanelMovable = true;
        // the offset paints only while the panel floats; signed in, the
        // same element is the work sidebar in its grid column
        this.makeControlMovable(panel, grip, "pow-signin-panel-offset", {
            active: () => Boolean(document.body?.classList?.contains?.("portal-signed-out")),
        });
        return true;
    }

    // the map data panel folds to its bar; the choice is kept per device.
    // with no choice yet a phone opens it folded (jb 2026-11-03), since the
    // open panel sits under the attribution and hides its own toggle
    mapDataFoldedOnDevice() {
        try {
            const stored = localStorage.getItem(MAP_DATA_FOLD_KEY);
            if (stored === "1" || stored === "0") return stored === "1";
        } catch (error) {
            // storage unavailable: fall through to the width default
        }
        return Boolean(window.matchMedia?.(MAP_DATA_PHONE_QUERY)?.matches);
    }

    setMapDataFolded(folded, { chosen = false } = {}) {
        const div = this.mapDataPanel;
        if (!div) return false;
        const on = Boolean(folded);
        div.classList.toggle("folded", on);
        const button = div.querySelector(".legend-fold");
        if (button) button.setAttribute("aria-expanded", on ? "false" : "true");
        const caret = div.querySelector(".legend-caret");
        if (caret) caret.textContent = on ? "▸" : "▾";
        const body = div.querySelector(".legend-body");
        if (body) body.hidden = on;
        // the open grid can be taller than a short map (a phone's even
        // split), so the body is capped to the map and the panel pulled
        // back inside it, keeping the bar and its fold in reach (greptile,
        // pr #217)
        this.fitMapDataBody();
        this.mapDataMovable?.clamp();
        if (chosen) {
            try {
                localStorage.setItem(MAP_DATA_FOLD_KEY, on ? "1" : "0");
            } catch (error) {
                // storage unavailable: the fold lives for this page only
            }
        }
        return on;
    }

    // caps the open map data body to the map's height less the bar, so
    // the whole panel fits the map and the body scrolls inside it
    fitMapDataBody() {
        const div = this.mapDataPanel;
        const body = div?.querySelector?.(".legend-body");
        if (!body || body.hidden) return null;
        const mapHeight = this.map?.getContainer?.()?.clientHeight || 0;
        // an unmeasured map leaves the stylesheet's viewport cap in place
        if (!mapHeight) return null;
        const barHeight = div.querySelector(".legend-bar")?.offsetHeight || 0;
        // leaflet's corner margins and the panel's padding and gap
        const cap = Math.max(48, mapHeight - barHeight - 40);
        body.style.maxHeight = `${cap}px`;
        return cap;
    }

    // drags a leaflet control by its grip (pointer events, so touch and
    // mouse alike): the control keeps its corner and carries an offset as
    // a transform, clamped so it never leaves the map. the offset is kept
    // per device so the panel stays where the contributor put it; a map
    // resize (rotation, keyboard) re-clamps it into view
    // `active` says when the offset applies: a panel that floats only in
    // one state (the sign-in card) paints no offset outside it, and a
    // resize outside it neither clamps nor rewrites the remembered spot
    makeControlMovable(div, grip, key = "pow-points-control-offset", { active = () => true } = {}) {
        if (!div || !grip || !this.map) return;
        let offset = { x: 0, y: 0 };
        try {
            const saved = JSON.parse(localStorage.getItem(key) || "null");
            if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) offset = saved;
        } catch (error) {
            // storage unavailable or unreadable: start in the corner
        }
        const apply = () => {
            const on = active() && Boolean(offset.x || offset.y);
            div.style.transform = on ? `translate(${offset.x}px, ${offset.y}px)` : "";
            div.classList.toggle("moved", on);
        };
        // keep the whole control inside the map container
        const clamp = () => {
            // inactive: paint nothing and leave the remembered spot alone
            if (!active()) { apply(); return; }
            const mapRect = this.map.getContainer().getBoundingClientRect();
            // an unsized map or panel measures zero, which would wipe the
            // remembered spot; leave it until it can be measured
            if (!(mapRect.right - mapRect.left) || !(mapRect.bottom - mapRect.top) || div.isConnected === false) { apply(); return; }
            div.style.transform = "";
            const rest = div.getBoundingClientRect();
            if (!(rest.right - rest.left) && !(rest.bottom - rest.top)) { apply(); return; }
            const minX = mapRect.left - rest.left;
            const maxX = mapRect.right - rest.right;
            const minY = mapRect.top - rest.top;
            const maxY = mapRect.bottom - rest.bottom;
            offset = {
                x: Math.round(Math.min(Math.max(offset.x, Math.min(minX, 0)), Math.max(maxX, 0))),
                y: Math.round(Math.min(Math.max(offset.y, Math.min(minY, 0)), Math.max(maxY, 0))),
            };
            apply();
        };
        const save = () => {
            try {
                localStorage.setItem(key, JSON.stringify(offset));
            } catch (error) {
                // storage unavailable: the spot lives for this page only
            }
        };
        let drag = null;
        grip.addEventListener("pointerdown", (event) => {
            if (event.button !== undefined && event.button !== 0) return;
            drag = { startX: event.clientX, startY: event.clientY, fromX: offset.x, fromY: offset.y };
            grip.setPointerCapture?.(event.pointerId);
            div.classList.add("dragging");
            event.preventDefault();
        });
        grip.addEventListener("pointermove", (event) => {
            if (!drag) return;
            offset = { x: drag.fromX + (event.clientX - drag.startX), y: drag.fromY + (event.clientY - drag.startY) };
            apply();
        });
        const end = (event) => {
            if (!drag) return;
            drag = null;
            grip.releasePointerCapture?.(event.pointerId);
            div.classList.remove("dragging");
            clamp();
            save();
        };
        grip.addEventListener("pointerup", end);
        grip.addEventListener("pointercancel", end);
        // a double tap on the grip sends the panel home
        grip.addEventListener("dblclick", () => {
            offset = { x: 0, y: 0 };
            apply();
            save();
        });
        this.map.on("resize", () => {
            // a resized map re-caps the open map data body before clamping
            if (div === this.mapDataPanel) this.fitMapDataBody();
            clamp();
        });
        // the corner is laid out after the control is added; clamp then
        setTimeout(clamp, 0);
        return { clamp };
    }

    // where the unvalidated dots come from: the country's dated product
    // where one ships (it carries the dates the period mode needs), else
    // the places tiles, else nothing (no leaflet.vectorgrid on the page)
    contextDotSource() {
        if (COUNTRY_CONFIG.datedPlaces) return "dated";
        if (typeof L !== "undefined" && L.vectorGrid && typeof L.vectorGrid.protobuf === "function") return "tiles";
        return "none";
    }

    // one-line note under the points select explaining the active mode, per
    // the historical-points standard: period names the date filter, all warns
    // the dots are today's snapshot, off hides the note. Updates on both mode
    // change and target-year change (the year appears in the copy).
    // whether "all" can draw every place from the tiles (jb 2026-09-04:
    // australia showed only the dated subset, so most places had no dot
    // and no revise entry); without leaflet.vectorgrid the dated product
    // stands in
    tilesAvailable() {
        return Boolean(UNVALIDATED_PLACES) && typeof L !== "undefined" && Boolean(L.vectorGrid) && typeof L.vectorGrid.protobuf === "function";
    }

    setPointsMode(mode) {
        this.pointsMode = mode;
        this.syncPointsToggle();
        // on ("all"): every place of worship on the tiles, whatever the
        // country, the dated product standing in without vectorgrid; off: none
        if (mode === "all" && this.tilesAvailable()) {
            this.contextDotLayer?.clearLayers();
            this.syncTileDots();
            return;
        }
        if (UNVALIDATED_PLACES) UNVALIDATED_PLACES.removeFrom(this.map, this.tileDotLayers);
        if (mode === "off" || !COUNTRY_CONFIG.datedPlaces) {
            this.contextDotLayer?.clearLayers();
            return;
        }
        // lazy, cached load on the first non-off selection
        this.ensureDatedPlaces().then(() => this.syncContextDots());
    }

    // the tile-backed unvalidated layers: built once, shown in "all",
    // removed in "off". a click builds a geojson-shaped feature from the
    // tile properties so the popup, the task match and the revise card are
    // the ones the dated dots use. the feature's exact coordinate comes
    // back from the tile; the pin flow lets the contributor settle the spot
    syncTileDots() {
        if (!this.map || !UNVALIDATED_PLACES) return;
        if (this.pointsMode === "off") {
            UNVALIDATED_PLACES.removeFrom(this.map, this.tileDotLayers);
            return;
        }
        if (!this.tileDotLayers) {
            // below zoom 8 the module loads this country's own ra-dots
            // archive, so only its places are fetched and drawn: sweden's
            // 7,500 stood among the 317,000 the shared overview tiles of a
            // phone's viewport carried, and ios safari killed the page on the
            // first zoom (jb 2026-09-22). a country with no archive, and the
            // world view (ZZ), get the slim overview sample. from zoom 8 the
            // full tier draws every place, a neighbour's dot with its own
            // portal named in the popup
            const ownIso = this.ownIsoCode();
            // on the light streets map each dot takes a dark outer edge
            // (proposed 2026-11-20); syncMarkEdges redraws when that changes
            this.tileDotLayers = UNVALIDATED_PLACES.createLayers(L, {
                countryCode: ownIso === "ZZ" ? "" : ownIso,
                edged: () => this.markEdgesWanted(),
            });
            if (!this.tileDotLayers) return;
            // vectorgrid's own hit-testing never fires here (see the module),
            // so the map's click is hit-tested against the rendered dots
            this.map.on("click", event => this.handleTileDotClick(event));
        }
        UNVALIDATED_PLACES.addTo(this.map, this.tileDotLayers);
    }

    // the iso code the tiles use for this country (gb where the project
    // says uk)
    ownIsoCode() {
        const ownEntry = COUNTRY_REGISTRY.get(COUNTRY_CONFIG.countryCode.toLowerCase());
        return String(ownEntry?.iso2 || COUNTRY_CONFIG.countryCode).toUpperCase();
    }

    // the rendered tile dot nearest a container point, with its feature
    // rebuilt in geojson shape; null when none sits within `radiusPx`
    tileDotAt(containerPoint, radiusPx = 14) {
        if (!UNVALIDATED_PLACES || !this.tileDotLayers) return null;
        return UNVALIDATED_PLACES.nearestDot(L, this.map, this.tileDotLayers, containerPoint, radiusPx);
    }

    handleTileDotClick(event) {
        if (this.pointsMode === "off" || !UNVALIDATED_PLACES || !UNVALIDATED_PLACES.isShown(this.map, this.tileDotLayers)) return;
        // a placed pin owns the click (later clicks move it); before the
        // pin lands, a dot under the click is offered for revision instead
        if (this.pinMode && !this.pinArmedWithoutPin()) return;
        const hit = this.tileDotAt(event.containerPoint);
        if (!hit) return;
        // a dot of the grid-thinned overview (a country with no dots set, the
        // world view) names nothing: zoom in to where every place is named
        if (UNVALIDATED_PLACES.isRepresentativeDot && UNVALIDATED_PLACES.isRepresentativeDot(hit.feature.properties)) {
            const target = Math.min(this.map.getMaxZoom(), Math.max(UNVALIDATED_PLACES.PLACES_MIN_ZOOM, Math.floor(this.map.getZoom()) + 2));
            this.map.flyTo(hit.latlng, target, { duration: 0.6 });
            return;
        }
        this.openContextDot(hit.feature, hit.latlng);
    }

    // one entry for a tile dot (r-h4, jb 2026-09-03): the popup opens for
    // everyone; signed in, a matched task opens beside it, else the revise
    // card, the popup kept for its links. the dated dots reach the same
    // outcome through their bound popup and click handler
    openContextDot(feature, latlng) {
        // the tap is the edit (jb 2026-09-22: "hit a dot on the map and
        // press, you automatically get edit"): signed in, with no pin armed
        // and no task already on the record, the revise entry opens on the
        // record with no popup between; the popup stays for the signed-out
        // reader (its sign-in entry), the armed pin (revise or add here)
        // and the flag-only card
        const matched = this.backendUser ? this.matchContextTask(feature) : null;
        if (this.backendUser && !this.pinArmedWithoutPin() && !matched?.task_id && this.canReviseDirectly(feature)) {
            this.reviseFromFeature(feature);
            return;
        }
        const popup = L.popup({ maxWidth: 320 }).setLatLng(latlng).setContent(this.contextDotPopupHtml(feature));
        popup.openOn(this.map);
        this.bindContextDotPopup(popup, feature);
        if (!this.backendUser) return;
        // a new pin is armed but not yet placed: the popup alone offers the
        // choice, revise this place or add a new one here
        if (this.pinArmedWithoutPin()) return;
        if (matched?.task_id) {
            this.selectTaskById(matched.task_id, { focusDetail: true });
        } else {
            this.reviseFromFeature(feature, { keepPopup: true });
        }
    }

    // the add gesture (a held touch, a double click): on a recorded place
    // the press belongs to that place, since a pin never lands on one
    // without the offer to revise it (a tap already opened it; a hold
    // opens it now); with a pin armed and not yet down it lands the pin;
    // with the pin down the taps and the drag already move it; at rest it
    // opens the add entry with the pin on the spot, so the locate card's
    // three options are there to move it, not to place it
    handleAddGesture(event) {
        if (!this.map || !event?.latlng) return;
        const tileDot = this.tileDotAt(event.containerPoint);
        if (!this.pinMode || this.pinArmedWithoutPin()) {
            if (tileDot) {
                if (event.type === "contextmenu" && !this.pinMode) this.openContextDot(tileDot.feature, tileDot.latlng);
                return;
            }
            if (this.tapTargetAt(event)) return;
        }
        if (this.pinMode) {
            if (this.pinConfirmed || this.pinMarker) return;
            this.placePin(event.latlng);
            return;
        }
        this.map.closePopup();
        this.enterPinMode();
        if (!this.pinMode) return;
        this.placePin(event.latlng);
    }

    // a dated dot or a task marker under the press: each owns its tap
    tapTargetAt(event) {
        if (event.originalEvent?.target?.closest?.(".leaflet-marker-icon")) return true;
        const layers = this.contextDotLayer?.getLayers?.() || [];
        return layers.some(layer => layer.options?.interactive && typeof layer.getLatLng === "function"
            && this.map.latLngToContainerPoint(layer.getLatLng()).distanceTo(event.containerPoint) <= 14);
    }

    // the rapid revise entry can open straight on a record: the lane is
    // on, the record has a coordinate and the contributor is signed in
    canReviseDirectly(feature) {
        const coords = feature?.geometry?.coordinates || [];
        return RAPID_NOMINATION_ENTRY && Number.isFinite(Number(coords[1])) && Number.isFinite(Number(coords[0]))
            && Boolean(this.backend?.configured && this.backend.signedIn);
    }

    // one control for add and revise (jb 2026-09-20: "ADD/REVISE the only
    // button on the phone"): with a dot selected on the map it revises that
    // place, otherwise it drops a pin; while an entry is open the same
    // button is the way out, since a phone has no Escape key
    handleAddReviseClick() {
        if (this.quickPhoto) {
            this.cancelQuickPhoto();
            return;
        }
        if (this.pinMode) {
            // a period placement returns to its periods pane with nothing
            // lost; an add or revise entry is discarded, asking first only
            // when a pin or text would go
            if (this.occupancyPinContext) this.exitPinMode();
            else this.discardEntryAttempt();
            return;
        }
        const feature = this.selectedContextFeature;
        if (feature) {
            if (!this.backendUser && this.backend?.configured) {
                this.requestSignInToRevise(feature);
                return;
            }
            this.reviseFromFeature(feature);
            return;
        }
        this.enterPinMode();
    }

    setSelectedContextFeature(feature) {
        this.selectedContextFeature = feature || null;
        this.renderAddReviseControl();
    }

    // the control's label and its one-line hint follow the state: Cancel
    // while an entry is open, otherwise Add / Revise with the hint naming
    // what a press does now
    renderAddReviseControl() {
        const button = document.getElementById("addPlaceButton");
        const hint = document.getElementById("addReviseHint");
        if (!button) return;
        button.disabled = false;
        button.removeAttribute?.("disabled");
        if (this.pinMode || this.quickPhoto) {
            button.textContent = "Cancel";
            button.classList.add("cancelling");
            if (hint) hint.textContent = "";
            // the sheet's button and the quick photo leave with the hint
            // while an entry is open
            this.renderAssignedTasksButton();
            this.renderQuickPhotoButton();
            return;
        }
        button.classList.remove("cancelling");
        button.textContent = "Add / Revise";
        const selected = this.selectedContextFeature;
        const name = String(selected?.properties?.name || "").trim();
        if (hint) {
            hint.textContent = selected
                ? `Revises ${name || "the selected place"}.`
                : "Drops a pin for a new place. Hold on the map (double-click on a computer) to add one there; tap a dot to revise it.";
        }
        this.renderAssignedTasksButton();
        this.renderQuickPhotoButton();
    }

    // the specialist sheet's button sits under the control at the same
    // size, and only while the batch holds work for this contributor:
    // tasks open to them, or work of theirs in progress (jb 2026-09-20:
    // "reveal a third large button only if relevant")
    assignedTaskCount() {
        if (!ASSIGNMENT_MODE || COUNTRY_CONFIG.assignmentsOffered === false) return 0;
        const available = Number(this.assignedAvailableCount) || 0;
        const mine = Array.isArray(this.myWorkItems) ? this.myWorkItems.length : 0;
        return Math.max(available, mine);
    }

    renderAssignedTasksButton() {
        const assigned = document.getElementById("assignedTasksButton");
        if (!assigned) return;
        const count = this.assignedTaskCount();
        const show = Boolean(count) && !this.pinMode && !this.quickPhoto && this.portalMode === "add";
        assigned.hidden = !show;
        assigned.textContent = show ? `Assigned tasks (${count})` : "Assigned tasks";
    }

    // the count beside the file button, since the native input is hidden
    syncFilePickCount(input) {
        if (!input?.classList?.contains?.("attachment-file-input")) return;
        const count = input.closest?.(".file-pick")?.querySelector?.(".file-pick-count");
        if (!count) return;
        const carried = input.id === "pinEvidenceFiles" ? (this.quickPhotoCarry?.files?.length || 0) : 0;
        const n = (input.files?.length || 0) + carried;
        count.textContent = n ? `${n} chosen` : "";
    }

    // --- quick photo (jb 2026-09-22: "a quick photo entry button, where a
    // user snaps a shot of a possible PoW for further (potentially AI)
    // review"). one press opens the camera; the photo, the phone's
    // position and today's date go to review as a flagged partial entry
    // on the rapid lane (an approximate area the size of the fix), and the
    // photo attaches to the task that entry creates. the reviewer, or a
    // later entry, fills in the details; nothing reaches the public map

    quickPhotoOffered() {
        return ASSIGNMENT_MODE && RAPID_NOMINATION_ENTRY
            && Boolean(this.backend?.configured && this.backendUser)
            && this.portalMode === "add";
    }

    // shown only signed in, in Add / Revise, with attachment storage
    // wired, and while no entry is open
    renderQuickPhotoButton() {
        const wrap = document.getElementById("quickPhotoWrap");
        if (!wrap) return;
        const offered = this.quickPhotoOffered();
        if (offered && this.attachmentsEnabledCache === undefined) this.probeAttachmentsEnabled();
        wrap.hidden = !(offered && this.attachmentsEnabledCache === true && !this.pinMode && !this.quickPhoto);
        if (offered) this.loadEntryCountryOutlines();
    }

    // one probe per sign-in; the answer re-renders the button
    probeAttachmentsEnabled() {
        if (this.attachmentsProbe) return this.attachmentsProbe;
        this.attachmentsProbe = Promise.resolve()
            .then(() => this.backend.attachmentsEnabled())
            .then(enabled => { this.attachmentsEnabledCache = Boolean(enabled); }, () => { this.attachmentsEnabledCache = false; })
            .then(() => {
                this.attachmentsProbe = null;
                this.renderQuickPhotoButton();
            });
        return this.attachmentsProbe;
    }

    // --- entry follows the pin (jb ruling 2026-09-23). the outlines load
    // once, off the critical path, the first time an entry could need them
    loadEntryCountryOutlines() {
        if (this.entryOutlinesRequested || typeof window.fetch !== "function") return;
        this.entryOutlinesRequested = true;
        const read = (url, key) => window.fetch(url)
            .then(res => (res && res.ok ? res.json() : null))
            .then(doc => {
                if (!doc || !Array.isArray(doc.regions)) return;
                this[key] = doc.regions;
                this.refreshEntryCountry();
            })
            .catch(() => {});
        read(ENTRY_COUNTRY_PAGE_MANIFEST, "entryPageRegions");
        read(ENTRY_COUNTRY_WORLD_MANIFEST, "entryWorldRegions");
    }

    // the country under a point: the page manifest's outlines, then the
    // world outlines, then the registry's boxes (smallest containing box,
    // so a neighbour's wide box never claims an island). null over open
    // water or before any source can answer
    countryAtPoint(lat, lng) {
        const resolver = window.RegionResolve;
        if (!resolver || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const x = resolver.normaliseLng(lng);
        for (const regions of [this.entryPageRegions, this.entryWorldRegions, REGISTRY_REGIONS]) {
            if (!Array.isArray(regions) || !regions.length) continue;
            const hit = resolver.resolveAt(regions, x, lat);
            if (hit) {
                return { code: String(hit.code || "").toLowerCase(), name: hit.name || "", method: Array.isArray(hit.rings) ? "outline" : "box" };
            }
        }
        return null;
    }

    // the country an entry at this point records: its config (census
    // years, batches) and whether it differs from the page's. a point no
    // source can place keeps the page's country, and the server's intake
    // box has the last word
    entryCountryFor(lat, lng) {
        const hit = this.countryAtPoint(lat, lng);
        const key = hit ? countryConfigKey(hit.code) : "";
        const config = key ? COUNTRY_CONFIGS[key] : COUNTRY_CONFIG;
        return {
            key: key || COUNTRY_KEY,
            config,
            code: config.countryCode,
            name: config.countryName,
            moved: Boolean(key) && key !== COUNTRY_KEY,
            resolved: Boolean(hit),
            method: hit?.method || "",
        };
    }

    pageCountry() {
        return { key: COUNTRY_KEY, config: COUNTRY_CONFIG, code: COUNTRY_CONFIG.countryCode, name: COUNTRY_CONFIG.countryName, moved: false, resolved: true, method: "page" };
    }

    // the country the open entry records: the pin's, else the quick
    // photo fix's, else the page's
    entryCountry() {
        return this.pinCountry || this.quickPhoto?.country || this.pageCountry();
    }

    // a task this session created or submitted against, with the country it
    // was recorded in: the task list may not hold the task yet when its
    // history or periods pane opens
    noteTaskCountry(taskId, countryCode) {
        if (!taskId || !countryCode) return;
        if (!this.taskCountryById) this.taskCountryById = new Map();
        this.taskCountryById.set(taskId, String(countryCode).toUpperCase());
    }

    taskCountryCode(taskId) {
        if (!taskId) return "";
        const selected = this.selectedTask?.properties;
        if (selected?.task_id === taskId && selected.country_code) return selected.country_code;
        return this.featureForTaskId(taskId)?.properties?.country_code || this.taskCountryById?.get(taskId) || "";
    }

    // the country whose date floor governs the open form, which is the
    // country the server validates against. for a task's form (guided
    // periods, the history pane, the periods pane, a period's pin) that is
    // the task's own country, which can differ from the page's; for a new
    // entry it is the country the entry records. each form names its task
    // in dateFloorTaskKey when it opens and again before it validates
    dateFloorCountryCode() {
        const key = this.occupancyPinContext?.context?.taskId || this.dateFloorTaskKey;
        if (key === RAPID_PIN_PERIODS_KEY) return this.entryCountry().code;
        const taskCountry = key
            ? this.taskCountryCode(key)
            : this.selectedTask?.properties?.country_code;
        return taskCountry || this.entryCountry().code;
    }

    // F1: the contracts read window.POW_DATE_FLOOR_YEAR each time they
    // validate, so the floor is computed on read and cannot go stale when
    // a pin crosses a border or another task opens
    bindDateFloor() {
        Object.defineProperty(window, "POW_DATE_FLOOR_YEAR", {
            configurable: true,
            get: () => (window.PowDateFloor ? window.PowDateFloor.yearFor(this.dateFloorCountryCode()) : 1600),
        });
    }

    notePinCountry(latlng) {
        this.pinCountry = latlng && Number.isFinite(latlng.lat) && Number.isFinite(latlng.lng)
            ? this.entryCountryFor(latlng.lat, latlng.lng)
            : null;
        this.renderEntryCountryNote();
    }

    entryCountryNoteText(country) {
        if (!country?.moved) return "";
        return `This pin is in ${country.name}; this page opened for ${COUNTRY_CONFIG.countryName}. The entry is recorded as ${country.name}.`;
    }

    // the warning, on the entry and in the header, whenever the entry's
    // country is not the page's; it never blocks
    renderEntryCountryNote() {
        const country = this.pinCountry || this.quickPhoto?.country || null;
        const text = this.entryCountryNoteText(country);
        ["pinCountryNote", "quickPhotoCountryNote"].forEach(id => {
            const note = document.getElementById(id);
            if (!note) return;
            note.textContent = text;
            note.hidden = !text;
        });
        const title = document.querySelector?.(".sidebar-header h1");
        if (title) {
            if (this.pageTitleText === undefined) this.pageTitleText = title.textContent;
            title.textContent = text ? `${this.pageTitleText} · entry in ${country.name}` : this.pageTitleText;
        }
    }

    // an outline manifest arriving mid-entry re-reads the open entry's point
    refreshEntryCountry() {
        if (this.pinMarker?.getLatLng) {
            this.notePinCountry(this.pinMarker.getLatLng());
        } else if (this.quickPhoto?.fix) {
            this.quickPhoto.country = this.entryCountryFor(this.quickPhoto.fix.latitude, this.quickPhoto.fix.longitude);
            this.renderEntryCountryNote();
        }
    }

    // the contributor's own work follows the user, not the page (jb
    // 2026-09-23): the assignment batch, and any country's nomination or
    // issue batch
    ownWorkBatch(batchId) {
        const id = String(batchId || "");
        return id === ASSIGNMENT_BATCH_ID || /^manual-[a-z]{2}$/.test(id) || /^ra-issues-[a-z]{2}$/.test(id);
    }

    startQuickPhoto() {
        const input = document.getElementById("quickPhotoInput");
        if (!input || !this.quickPhotoOffered() || this.pinMode || this.quickPhoto) return;
        // the position request starts with the press so the fix is usually
        // in hand when the shutter closes; it settles, never rejects. it
        // counts as a location request, and the open camera as a quick photo,
        // so a map-pin link waits for both
        if (this.geolocationAvailable()) {
            this.locationRequestsInFlight = (this.locationRequestsInFlight || 0) + 1;
            this.quickPhotoFix = this.requestPosition()
                .then(fix => ({ fix }), error => ({ error: error.message }))
                .finally(() => { this.locationRequestsInFlight = Math.max((this.locationRequestsInFlight || 1) - 1, 0); });
        } else {
            this.quickPhotoFix = Promise.resolve({ error: "This browser offers no location here." });
        }
        this.quickPhotoPicking = true;
        input.value = "";
        input.click();
    }

    quickPhotoChosen(file) {
        this.quickPhotoPicking = false;
        const hint = document.getElementById("quickPhotoHint");
        if (!file || this.quickPhoto) return;
        if (!QUICK_PHOTO_TYPES.has(file.type)) {
            if (hint) hint.textContent = "That file is not a JPEG, PNG or WebP photo. Take the photo again.";
            return;
        }
        if (file.size > QUICK_PHOTO_MAX_BYTES) {
            if (hint) hint.textContent = "That photo is over 10 MB. Take it again at a smaller size.";
            return;
        }
        if (this.pinMode) this.exitPinMode();
        this.quickPhoto = {
            file,
            fix: null,
            positionError: "",
            // one id per card so a retry of a failed send never lands twice
            submissionId: window.PowRapidEntry?.secureSubmissionId?.() || "",
            previewUrl: window.URL?.createObjectURL?.(file) || "",
        };
        // a new entry starts from a clean slate, as the pin flow does
        this.selectedTask = null;
        this.issueFormOpenTaskId = null;
        this.map?.closePopup?.();
        this.setEntryOpen(true);
        document.body?.classList?.add("pin-open");
        this.mountQuickPhotoCard();
        this.renderAddReviseControl();
        this.paneSnap("entry");
        this._quickPhotoKeyHandler = (event) => {
            if (event.key === "Escape") this.cancelQuickPhoto();
        };
        document.addEventListener?.("keydown", this._quickPhotoKeyHandler);
        const fix = this.quickPhotoFix || Promise.resolve({ error: "Your position was not requested." });
        this.quickPhotoFix = null;
        fix.then(result => this.quickPhotoPositioned(result));
    }

    quickPhotoCardHtml() {
        const preview = this.quickPhoto?.previewUrl
            ? `<img id="quickPhotoPreview" class="quick-photo-preview" src="${escapeHtml(this.quickPhoto.previewUrl)}" alt="Your photo">`
            : "";
        return `
            <h2 class="pin-host-title">Quick photo</h2>
            <div id="quickPhotoCard" class="pin-card">
                ${preview}
                <div id="quickPhotoPosition" class="copy-help" aria-live="polite">Finding your position…</div>
                <div id="quickPhotoCountryNote" class="pilot-note entry-country-note" aria-live="polite" hidden></div>
                <label>
                    Place name, if you know it (optional)
                    <input id="quickPhotoName" type="text" maxlength="200" placeholder="e.g. St Mary's Church" autocomplete="off">
                </label>
                <label>
                    Note for the reviewer (optional)
                    <input id="quickPhotoNote" type="text" maxlength="500" placeholder="e.g. small church on the corner" autocomplete="off">
                </label>
                <div id="quickPhotoNearby" class="pilot-note" hidden></div>
                <div class="copy-help">Sent for review with your position and today's date, flagged for a reviewer to fill in the details. Review-only, never public.</div>
                <div class="button-row">
                    <button id="quickPhotoSendButton" class="primary" type="button" disabled>Send for review</button>
                    <button id="quickPhotoDropPinButton" type="button" hidden>Drop the pin instead</button>
                    <button id="quickPhotoCancelButton" type="button">Cancel</button>
                </div>
                <div id="quickPhotoStatus" class="copy-status" aria-live="polite"></div>
            </div>
        `;
    }

    mountQuickPhotoCard() {
        const host = document.getElementById("pinCardHost");
        if (!host) return;
        host.innerHTML = this.quickPhotoCardHtml();
        host.hidden = false;
        document.getElementById("quickPhotoSendButton")?.addEventListener("click", () => this.sendQuickPhoto());
        document.getElementById("quickPhotoDropPinButton")?.addEventListener("click", () => this.quickPhotoDropPinInstead());
        document.getElementById("quickPhotoCancelButton")?.addEventListener("click", () => this.cancelQuickPhoto());
        ["quickPhotoName", "quickPhotoNote"].forEach(id => {
            document.getElementById(id)?.addEventListener("keydown", event => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    this.sendQuickPhoto();
                }
            });
        });
        // the position line and the send button start in the waiting state
        this.renderQuickPhotoPosition();
        this.revealPinHost();
    }

    // the fix arrives after the card is up: the map goes to the spot and
    // the send button opens; without one the pin flow is the way on
    quickPhotoPositioned(result) {
        if (!this.quickPhoto) return;
        if (result?.fix) {
            this.quickPhoto.fix = result.fix;
            this.quickPhoto.positionError = "";
            this.quickPhoto.country = this.entryCountryFor(result.fix.latitude, result.fix.longitude);
            this.renderEntryCountryNote();
            this.lastPositionFix = result.fix;
            this.showPositionOnMap(result.fix);
            this.map?.setView?.([result.fix.latitude, result.fix.longitude], POSITION_ZOOM);
        } else {
            this.quickPhoto.fix = null;
            this.quickPhoto.positionError = result?.error || "Could not find your position.";
        }
        this.renderQuickPhotoPosition();
    }

    renderQuickPhotoPosition() {
        const line = document.getElementById("quickPhotoPosition");
        const send = document.getElementById("quickPhotoSendButton");
        const dropPin = document.getElementById("quickPhotoDropPinButton");
        const fix = this.quickPhoto?.fix;
        if (fix) {
            const radius = this.quickPhotoRadius(fix);
            if (line) {
                line.textContent = `Position: your phone's fix, about ${fix.accuracyM} m, shown by the blue ring on the map. The place is recorded as an area of ${radius} m around it.`
                    + (fix.accuracyM > 50 ? " The fix is rough here; the reviewer will place the building." : "");
            }
            if (send) send.disabled = false;
            if (dropPin) dropPin.hidden = true;
            return;
        }
        if (line) {
            line.textContent = this.quickPhoto?.positionError
                ? `${this.quickPhoto.positionError} Drop the pin where the photo was taken instead; the photo comes with it.`
                : "Finding your position…";
        }
        if (send) send.disabled = true;
        if (dropPin) dropPin.hidden = !this.quickPhoto?.positionError;
    }

    // the recorded area is the fix's accuracy, within the contract's bounds
    quickPhotoRadius(fix) {
        const accuracy = Math.round(Number(fix?.accuracyM) || 0);
        return Math.min(QUICK_PHOTO_MAX_RADIUS_M, Math.max(QUICK_PHOTO_MIN_RADIUS_M, accuracy));
    }

    quickPhotoDiscussionNote(note, fix, nearby) {
        const radius = this.quickPhotoRadius(fix);
        const names = (nearby || []).map(row => `${row.name} (${row.distance} m)`);
        const checked = names.length
            ? ` Nearby check: ${names.length} recorded within ${Math.max(PIN_PROXIMITY_METRES, radius)} m, sent anyway: ${names.join("; ")}.`
            : ` Nearby check: nothing recorded within ${Math.max(PIN_PROXIMITY_METRES, radius)} m on this device's map.`;
        return `Quick photo capture: a photo taken on the spot for review, position from the phone (about ${fix.accuracyM} m); details not entered.`
            + checked
            + (note ? ` Note: ${note}` : "");
    }

    // what this device can see near the fix: the task features the portal
    // holds, and the rendered dot nearest the fix on the map's tiles (the
    // map moved there when the fix arrived, so the tiles are usually in).
    // the pin flow makes the same two checks, with the contributor's eyes
    // on the map; here the card names what was found instead
    quickPhotoNearby(fix, radius) {
        const rows = this.nearbyTaskRows({ lat: fix.latitude, lng: fix.longitude }, radius).map(row => ({ ...row, source: "task" }));
        const map = this.map;
        const zoom = map?.getZoom?.();
        if (map?.latLngToContainerPoint && Number.isFinite(zoom) && this.tileDotLayers) {
            // metres to pixels at this zoom and latitude, capped so a rough
            // fix never scans the whole screen
            const metresPerPixel = 40075016.686 * Math.cos(fix.latitude * Math.PI / 180) / (256 * 2 ** zoom);
            const reach = Math.max(PIN_PROXIMITY_METRES, radius);
            const radiusPx = Math.min(600, Math.max(14, reach / metresPerPixel));
            const point = map.latLngToContainerPoint(L.latLng(fix.latitude, fix.longitude));
            const dot = this.tileDotAt(point, radiusPx);
            if (dot?.latlng) {
                const distance = Math.round(L.latLng(fix.latitude, fix.longitude).distanceTo(dot.latlng));
                rows.push({ name: dot.feature?.properties?.name || "Unnamed place on the map", distance, status: "on the map", source: "dot", feature: dot.feature });
            }
        }
        return rows.sort((a, b) => a.distance - b.distance);
    }

    // a recorded place near the fix is shown once before sending; the
    // second press sends anyway and the note names what was found
    renderQuickPhotoNearby(rows) {
        const block = document.getElementById("quickPhotoNearby");
        if (!block) return;
        block.hidden = !rows.length;
        if (!rows.length) return;
        const shown = rows.slice(0, 5);
        block.innerHTML = `Already recorded near here: ${shown.map(row => `<strong>${escapeHtml(row.name)}</strong> (${row.distance} m, ${escapeHtml(row.status)})`).join(", ")}${rows.length > shown.length ? ` and ${rows.length - shown.length} more` : ""}. If your photo is one of these, cancel and revise it from its dot; otherwise press <em>Send for review</em> again.`;
    }

    async sendQuickPhoto() {
        const capture = this.quickPhoto;
        const status = document.getElementById("quickPhotoStatus");
        const send = document.getElementById("quickPhotoSendButton");
        const refuse = text => {
            if (!status) return;
            status.textContent = text;
            status.classList.add("copy-status-error");
        };
        status?.classList.remove("copy-status-error");
        if (!capture) return;
        if (!capture.fix) {
            refuse("Your position is not known yet. Wait for the fix, or drop the pin instead.");
            return;
        }
        if (!this.backend?.configured || !this.backend.signedIn) {
            refuse("Sign in before sending this photo.");
            return;
        }
        if (!window.PowRapidEntry || !window.PowLocationAssertion) {
            refuse("The entry contracts did not load. Reload the portal before sending.");
            return;
        }
        const name = (document.getElementById("quickPhotoName")?.value || "").trim().slice(0, 200);
        const note = (document.getElementById("quickPhotoNote")?.value || "").trim().slice(0, 500);
        const fix = capture.fix;
        const radius = this.quickPhotoRadius(fix);
        const entryCountry = capture.country || this.entryCountryFor(fix.latitude, fix.longitude);
        const nearby = this.quickPhotoNearby(fix, radius);
        if (nearby.length && !capture.nearbyShown) {
            capture.nearbyShown = true;
            this.renderQuickPhotoNearby(nearby);
            refuse("A recorded place is near this spot. Check the line above, then press Send for review again to send anyway.");
            return;
        }
        let locationAssertion;
        try {
            locationAssertion = window.PowLocationAssertion.payload({
                mode: "approximate_area",
                basis: "local_investigator_account",
                latitude: fix.latitude,
                longitude: fix.longitude,
                uncertaintyRadiusM: radius,
                sourceWording: `Phone position while photographing the place, accuracy about ${fix.accuracyM} m.`,
                confidence: fix.accuracyM <= 50 ? "moderate" : "low",
                contributorConfirmed: true,
            });
        } catch (error) {
            refuse(error.message || "The position could not be recorded.");
            return;
        }
        const values = {
            currentStatus: "",
            observationBasis: "",
            observedOn: window.PowRapidEntry.localIsoDate(),
            privacyFlag: "needs_review",
            discussionNote: this.quickPhotoDiscussionNote(note, fix, nearby),
            uncertaintyNote: "",
        };
        const flagOptions = { flagForDiscussion: true };
        const problem = window.PowRapidEntry.validateObservationDetailed(values, flagOptions);
        if (problem) {
            refuse(problem.message);
            return;
        }
        const candidate = {
            name: name || "Unknown place of worship",
            latitude: fix.latitude,
            longitude: fix.longitude,
            locationAssertion,
        };
        const zoom = Number.isFinite(this.map?.getZoom?.()) ? this.map.getZoom() : POSITION_ZOOM;
        if (send) send.disabled = true;
        // counted apart from the card: cancelling the card does not stop the send
        this.quickPhotoSendsInFlight = (this.quickPhotoSendsInFlight || 0) + 1;
        if (status) status.textContent = "Sending securely for review...";
        try {
            const result = await this.backend.submitCurrentObservation({
                clientSubmissionId: capture.submissionId,
                countryCode: entryCountry.code,
                candidate,
                observation: window.PowRapidEntry.observationPayload(values, flagOptions),
                flagForDiscussion: true,
                clientContext: {
                    placement_zoom: zoom,
                    proximity_checked: true,
                    nearby_count: nearby.length,
                    portal_version: "rapid-current-v1-multicountry",
                },
            });
            this.noteTaskCountry(result.task_id, entryCountry.code);
            // synthesise the backend-task shape locally so the entry is on
            // the map and in the list before the batch queries catch up
            const manualTask = {
                task_id: result.task_id,
                batch_id: `manual-${entryCountry.code.toLowerCase()}`,
                country_code: entryCountry.code,
                task_type: "missing_from_project_map",
                priority: "high",
                status: result.task_status,
                assigned_to: this.backendUser?._id,
                target_years: entryCountry.config.targetYears.map(Number),
                candidate_site_id: result.candidate_site_id,
                name: candidate.name,
                geometry: { type: "Point", coordinates: [fix.longitude, fix.latitude] },
                initial_location_assertion: locationAssertion,
                automated_checks: [{
                    check_id: "quick_photo_capture",
                    severity: "info",
                    message: "A contributor sent a quick photo of a possible place of worship from the spot; the details are not entered.",
                    suggested_action: "review_photo_and_place_building",
                }],
                task_brief: "Review this quick photo capture. Place the building from the photo and the position ring, confirm it is a place of worship, and check whether an existing project or OSM record already represents it.",
            };
            this.manualTasksById.set(result.task_id, manualTask);
            this.backendTasksById.set(result.task_id, manualTask);
            this.latestDraftsByTaskId.set(result.task_id, null);
            await this.refreshBackendTasks();
            this.applyFilters();
            const file = capture.file;
            this.closeQuickPhoto({ keepEntry: true });
            const submittedProps = { task_id: result.task_id, name: candidate.name };
            // the confirmation screen uploads the photo against the new
            // task, exactly as the form's chosen files do
            this.renderSubmissionRecordedDetail(submittedProps, {
                deduped: Boolean(result.deduped),
                nomination: true,
                countryNote: this.entryCountryNoteText(entryCountry),
                hasEvidenceFiles: true,
                pendingFiles: { files: [file], caption: "Quick photo capture" },
                withdrawDraftId: result.evidence_draft_id,
                knownHistory: {
                    taskId: result.task_id,
                    parentEvidenceDraftId: result.evidence_draft_id,
                    taskName: candidate.name,
                    referenceDate: values.observedOn,
                    referenceDateFromParent: true,
                    nomination: true,
                },
            });
            this.focusDetailPanel();
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            if (send) send.disabled = false;
            refuse(`${error.message || "Could not send the photo."} Nothing was sent — try again.`);
        } finally {
            this.quickPhotoSendsInFlight = Math.max((this.quickPhotoSendsInFlight || 1) - 1, 0);
        }
    }

    // no position: the photo rides into the ordinary add flow and uploads
    // with whatever the contributor saves there
    quickPhotoDropPinInstead() {
        const capture = this.quickPhoto;
        if (!capture) return;
        this.closeQuickPhoto({ keepEntry: true });
        this.quickPhotoCarry = { files: [capture.file], caption: "Quick photo capture" };
        this.enterPinMode();
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "Drop the pin where the photo was taken. Your photo attaches when you save.";
    }

    cancelQuickPhoto() {
        if (!this.quickPhoto) return;
        if (!window.confirm("Discard this photo? Nothing has been saved.")) return;
        this.closeQuickPhoto();
        const status = document.getElementById("copyStatus");
        if (status) status.textContent = "Entry discarded. Nothing was saved.";
    }

    // tears the card down; keepEntry leaves the entry-open state to the
    // screen that follows (the recorded screen or the pin flow)
    closeQuickPhoto({ keepEntry = false } = {}) {
        const capture = this.quickPhoto;
        if (capture?.previewUrl) window.URL?.revokeObjectURL?.(capture.previewUrl);
        this.quickPhoto = null;
        this.quickPhotoFix = null;
        this.renderEntryCountryNote();
        if (this._quickPhotoKeyHandler) {
            document.removeEventListener?.("keydown", this._quickPhotoKeyHandler);
            this._quickPhotoKeyHandler = null;
        }
        const host = document.getElementById("pinCardHost");
        if (host) {
            host.innerHTML = "";
            host.hidden = true;
        }
        document.body?.classList?.remove("pin-open");
        if (!keepEntry) {
            this.setEntryOpen(false);
            this.renderInitialDetail();
        }
        this.renderAddReviseControl();
    }

    // the add flow is armed (the contributor pressed Add a place) but no
    // pin has landed yet: a click on an existing place then offers to
    // revise it rather than silently dropping the pin on it (jb 2026-09-04:
    // "i can add places but not revise them")
    pinArmedWithoutPin() {
        return Boolean(this.pinMode && !this.pinMarker && !this.reviseContext && !this.occupancyPinContext);
    }

    // a revise route taken from the popup while the add flow is open:
    // leave the pin entry (asking first only when a pin or text would be
    // lost), so the revise card takes the sidebar cleanly
    leavePinForRevise() {
        if (!this.pinMode || this.reviseContext || this.occupancyPinContext) return true;
        return this.discardEntryAttempt({ confirmFirst: Boolean(this.pinMarker || this.formDirty) });
    }

    // r-h4: signed out, the place becomes the pending deep link, the
    // sign-in card names it, and applyPendingDeepLink opens its card after
    // sign-in — the path the public map's ?revise=1 link already takes
    requestSignInToRevise(feature) {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates || [];
        const latitude = Number(coords[1]);
        const longitude = Number(coords[0]);
        const osmId = props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : "";
        const osmTypeRaw = window.PowOsmHistory ? window.PowOsmHistory.normaliseType(props.osm_type) : String(props.osm_type || "");
        // one request is held: a revise replaces a nominate link, and its
        // parameters leave the address so a reload cannot bring it back
        // an earlier nomination still held in this tab (its entry left open
        // through an expiry) goes the same way; the open entry stays
        if (this.pendingDeepLink?.mode === "nominate" || this.mapPinRequest) {
            this.retireMapPinParams();
            this.mapPinRequest = null;
            this.renderMapPinNotice(null);
        }
        this.pendingDeepLink = {
            mode: "revise",
            name: String(props.name || "").trim(),
            latitude,
            longitude,
            hasCoords: Number.isFinite(latitude) && Number.isFinite(longitude),
            siteId: undefined,
            osmId: osmId || undefined,
            osmType: osmId ? (osmTypeRaw || "node") : undefined,
            hasTypedOsmKey: Boolean(osmId && osmTypeRaw),
        };
        if (this.map && typeof this.map.closePopup === "function") this.map.closePopup();
        this.renderBackendPanel();
        const panel = document.getElementById("backendPanel");
        if (panel && typeof panel.scrollIntoView === "function") panel.scrollIntoView({ block: "start", behavior: "smooth" });
    }

    ensureDatedPlaces() {
        if (this.datedFeatures) return Promise.resolve(this.datedFeatures);
        if (!COUNTRY_CONFIG.datedPlaces) {
            this.datedFeatures = [];
            return Promise.resolve(this.datedFeatures);
        }
        if (!this.datedLoadPromise) {
            this.datedLoadPromise = fetch(COUNTRY_CONFIG.datedPlaces)
                .then(response => response.ok ? response.json() : { features: [] })
                .then(geo => {
                    this.datedFeatures = geo.features || [];
                    return this.datedFeatures;
                })
                .catch(() => {
                    this.datedFeatures = [];
                    return this.datedFeatures;
                });
        }
        return this.datedLoadPromise;
    }

    // the light streets map: the page is light and the basemap is not
    // imagery. there every map mark takes a dark outer edge (proposed
    // 2026-11-20): the dom markers through theme.css, the canvas dots here
    markEdgesWanted() {
        if (UNVALIDATED_PLACES?.edgeWanted) return UNVALIDATED_PLACES.edgeWanted(this.map);
        return document.documentElement?.getAttribute?.("data-theme-effective") === "light"
            && !this.map?.getContainer?.()?.classList?.contains("basemap-imagery");
    }

    // redraws the dots when the edge test changes its answer; returns
    // whether it rebuilt the fallback dots, so a caller about to rebuild
    // them does not do it twice
    syncMarkEdges() {
        const on = Boolean(this.markEdgesWanted());
        if (on === this.markEdgesOn) return false;
        this.markEdgesOn = on;
        if (this.tileDotLayers) UNVALIDATED_PLACES?.redraw?.(this.map, this.tileDotLayers);
        this.syncContextDots();
        return true;
    }

    // context dots for the current mode; period mirrors the data maps'
    // DATED filter: start_year present and <= year, end_year absent, null,
    // or >= year (open-ended places carry an explicit null end_year)
    syncContextDots() {
        if (!this.contextDotLayer) return;
        this.contextDotLayer.clearLayers();
        if (this.pointsMode === "off" || !this.datedFeatures) return;
        // with the tiles the dated product is not drawn; without them
        // (no vectorgrid) every dated feature stands in
        if (this.tilesAvailable()) return;
        const show = this.datedFeatures;
        // r-d1' (jb 2026-09-04): a recorded place no reviewer has confirmed
        // is an open case on every basemap: a small amber disc with a white
        // halo, the halo doing the work on streets and on imagery alike
        show.forEach(feature => {
            const coords = feature.geometry?.coordinates || [];
            if (coords.length < 2) return;
            const latlng = [coords[1], coords[0]];
            const edged = this.markEdgesWanted();
            this.contextDotLayer.addLayer(L.circleMarker(latlng, {
                radius: 7.5,
                // the halo's dark outer edge on the light streets map
                stroke: edged,
                color: UNVALIDATED_PLACES?.EDGE || "#17202a",
                weight: 1,
                opacity: 1,
                fillColor: CONTEXT_DOT_HALO,
                fillOpacity: 0.9,
                interactive: false,
            }));
            // interactive: each dot opens the shared action row with the
            // revise entry first
            const dot = L.circleMarker(latlng, {
                radius: 5,
                color: CONTEXT_DOT_HALO,
                weight: 2,
                fillColor: CONTEXT_DOT_COLOUR,
                fillOpacity: 0.95,
                opacity: 1,
                interactive: true,
            });
            dot.bindPopup(() => this.contextDotPopupHtml(feature), { maxWidth: 320 });
            dot.on("popupopen", event => this.bindContextDotPopup(event.popup, feature));
            // a single click opens the case, matching task markers: a
            // matched task's detail, or the revise/issue card for a place
            // with no task yet. the popup stays open beside it for the
            // street view / osm links and the explicit reopen entry
            dot.on("click", () => {
                // signed out: the bound popup alone, with its sign-in entry (r-h4)
                if (!this.backendUser) return;
                // an armed pin: the popup alone offers revise or add-here;
                // a placed pin keeps the entry, the popup's buttons ask first
                if (this.pinMode) return;
                const matched = this.matchContextTask(feature);
                if (matched?.task_id) {
                    this.selectTaskById(matched.task_id, { focusDetail: true });
                } else {
                    // the tap is the edit (jb 2026-09-22): straight into the
                    // revise entry where the rapid lane allows
                    this.reviseFromFeature(feature, { keepPopup: true });
                }
            });
            this.contextDotLayer.addLayer(dot);
        });
    }

    // match typed osm keys by type and id in both task stores. untyped
    // records can fall back to an id or exact 5 dp coordinates.
    matchContextTask(feature, { hasTypedOsmKey = Boolean(feature.properties?.osm_type) } = {}) {
        const props = feature.properties || {};
        const osmId = props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : "";
        const coords = feature.geometry?.coordinates || [];
        if (osmId) {
            const sameObject = (id, type) => String(id ?? "") === osmId
                && (!hasTypedOsmKey || (props.osm_type && type === props.osm_type));
            const byFeature = this.tasks.find(f => {
                const p = f.properties || {};
                return sameObject(p.osm_id, p.osm_type);
            });
            if (byFeature) return byFeature.properties;
            for (const task of this.backendTasksById.values()) {
                if (sameObject(task.matched_osm_id, task.osm_object_type)) {
                    return featureFromBackendTask(task).properties;
                }
            }
            if (hasTypedOsmKey) return null;
        }
        if (coords.length >= 2) {
            const key = `${Number(coords[1]).toFixed(5)},${Number(coords[0]).toFixed(5)}`;
            const byCoord = this.tasks.find(f => {
                const c = f.geometry?.coordinates || [];
                return c.length >= 2 && `${Number(c[1]).toFixed(5)},${Number(c[0]).toFixed(5)}` === key;
            });
            if (byCoord) return byCoord.properties;
        }
        return null;
    }

    // popup for an interactive context dot: name, coords, the shared action
    // row (Street View / Open OSM / Copy coords), and an issue entry that
    // reopens a matched under-review task or files a fresh issue report
    contextDotPopupHtml(feature) {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates || [];
        const lat = Number(coords[1]);
        const lng = Number(coords[0]);
        const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
        const name = props.name || "Unnamed place";
        const coordStr = hasCoords ? `${lat.toFixed(5)},${lng.toFixed(5)}` : "";
        const osmType = window.PowOsmHistory ? window.PowOsmHistory.normaliseType(props.osm_type) : "";
        const osmId = props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : "";
        const matched = this.matchContextTask(feature);
        const matchedTaskId = matched?.task_id || "";
        const backendTask = matchedTaskId ? this.backendTasksById.get(matchedTaskId) : null;
        const canReopen = Boolean(backendTask && REOPEN_ELIGIBLE_STATUSES.has(backendTask.status));
        // a tile dot in a neighbouring country (a border, an enclave) is
        // offered with its own portal rather than filed under this one
        const dotCountry = String(props.country_code || "").toUpperCase();
        const ownIso = this.ownIsoCode();
        const foreign = dotCountry && dotCountry !== ownIso ? COUNTRY_REGISTRY_BY_ISO.get(dotCountry) : null;
        const foreignNote = foreign
            ? `<span class="popup-foreign-note">In ${escapeHtml(foreign.name)}: revising it here records it as ${escapeHtml(foreign.name)}.</span><br>`
            : "";
        let issueButton;
        if (!this.backendUser && this.backend?.configured) {
            // r-h4 (jb 2026-09-03): looking is free, revising needs an
            // account; the place waits on the sign-in card as a deep link does.
            // a deployment without a backend keeps the copy-json issue form
            issueButton = `<button class="popup-report-issue popup-revise-primary" type="button" data-sign-in-revise="1">Sign in to revise this place</button>`;
        } else if (matchedTaskId && canReopen) {
            issueButton = `<button class="popup-report-issue popup-revise-primary" type="button" data-reopen-task-id="${escapeHtml(matchedTaskId)}">Reopen this place's issue</button>`;
        } else if (matchedTaskId) {
            // matched a task not in a reopenable state: route into its issue form
            issueButton = `<button class="popup-report-issue popup-revise-primary" type="button" data-open-task-id="${escapeHtml(matchedTaskId)}">Revise this place</button>`;
        } else {
            issueButton = `<button class="popup-report-issue popup-revise-primary" type="button" data-report-issue="1">Revise this place</button>`;
        }
        const armed = this.pinArmedWithoutPin() && hasCoords;
        return `
            <strong>${escapeHtml(name)}</strong><br>
            ${foreignNote}<span>${escapeHtml(coordStr)}</span><br>
            ${armed ? `<span class="popup-foreign-note">This place is already recorded. Revise it, or add a new place here instead.</span><br>` : ""}
            <div class="popup-actions">
                ${issueButton}
                ${armed ? `<button class="popup-link popup-add-here" type="button" data-add-here="${escapeHtml(coordStr)}">Add a new place here instead</button>` : ""}
                ${matchedTaskId && this.taskCanAddOccupancy(matchedTaskId) ? `<button class="popup-link popup-add-occupancy" type="button" data-occupancy-task-id="${escapeHtml(matchedTaskId)}">Add where and when</button>` : ""}
                ${this.sourceLinksItemsHtml({
                    lat: hasCoords ? lat : undefined,
                    lng: hasCoords ? lng : undefined,
                    osmType,
                    osmId,
                    name: props.name,
                    locality: matched?.locality,
                })}
            </div>
        `;
    }

    bindContextDotPopup(popup, feature) {
        this.setSelectedContextFeature(feature);
        const el = popup.getElement();
        if (!el) return;
        this.bindCopyCoords(el);
        this.bindSourceLinks(el);
        el.querySelector("[data-reopen-task-id]")?.addEventListener("click", (event) => {
            const button = event.currentTarget;
            const taskId = button.dataset.reopenTaskId;
            if (!this.leavePinForRevise()) return;
            const status = this.backendTasksById.get(taskId)?.status;
            if (!DECIDED_STATUSES.has(status)) {
                this.reopenIssueFromContext(taskId, feature);
                return;
            }
            // a decided task needs a reason: ask inside the popup first
            if (el.querySelector("[data-reopen-reason-for]")) return;
            button.hidden = true;
            button.insertAdjacentHTML("afterend", this.reopenReasonBlockHtml(taskId));
            const block = el.querySelector("[data-reopen-reason-for]");
            this.bindReopenReason(
                block,
                reason => this.reopenIssueFromContext(taskId, feature, reason),
                () => { button.hidden = false; popup.update?.(); },
            );
            popup.update?.();
            block.querySelector("textarea")?.focus();
        });
        el.querySelector("[data-open-task-id]")?.addEventListener("click", (event) => {
            const taskId = event.currentTarget.dataset.openTaskId;
            if (!this.leavePinForRevise()) return;
            this.issueFormOpenTaskId = taskId;
            this.map.closePopup();
            this.selectTaskById(taskId, { focusDetail: true });
        });
        el.querySelector("[data-report-issue]")?.addEventListener("click", () => {
            if (!this.leavePinForRevise()) return;
            this.reviseFromFeature(feature);
        });
        el.querySelector("[data-add-here]")?.addEventListener("click", (event) => {
            const [lat, lng] = String(event.currentTarget.dataset.addHere || "").split(",").map(Number);
            this.map.closePopup();
            if (this.pinArmedWithoutPin() && Number.isFinite(lat) && Number.isFinite(lng)) this.placePin(L.latLng(lat, lng));
        });
        el.querySelector("[data-sign-in-revise]")?.addEventListener("click", () => {
            this.requestSignInToRevise(feature);
        });
        el.querySelector("[data-occupancy-task-id]")?.addEventListener("click", (event) => {
            const taskId = event.currentTarget.dataset.occupancyTaskId;
            const task = this.featureForTaskId(taskId)?.properties || this.matchContextTask(feature) || { task_id: taskId };
            this.openOccupancyFromRecord(task);
        });
    }

    // routes an unmatched (or non-reopenable) context dot into the existing
    // standalone issue form, pre-filled with the place name and coordinates.
    // Reuses issueFormHtml/bindIssueForm, so signed-out degrades the same way
    // (disabled submit plus a sign-in prompt).
    // the chooser (and assigned mode) hide the detail panel and the pin
    // cards, so a revise taken from the map there went nowhere (jb
    // 2026-09-04: "hit Revise this place, I am not directed to revising");
    // the add activity holds the revise flow, so it takes over first
    ensureAddModeForRevise() {
        if (!ASSIGNMENT_MODE || !this.backendUser || this.portalMode === "add") return true;
        this.setPortalMode("add");
        return this.portalMode === "add";
    }

    // the map's revise entry for a recorded place: signed in with the rapid
    // lane and a coordinate, straight into the pin flow on the record;
    // otherwise the card with its flag-only issue form
    reviseFromFeature(feature, options = {}) {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates || [];
        const latitude = Number(coords[1]);
        const longitude = Number(coords[0]);
        if (!this.canReviseDirectly(feature)) {
            this.openContextIssueForm(feature, options);
            return;
        }
        if (!this.ensureAddModeForRevise()) return;
        this.map?.closePopup();
        this.enterReviseMode({
            taskId: "",
            name: props.name || "",
            latitude,
            longitude,
            siteId: undefined,
            osmId: props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : undefined,
            osmType: window.PowOsmHistory ? window.PowOsmHistory.normaliseType(props.osm_type) : String(props.osm_type || ""),
        });
    }

    openContextIssueForm(feature, options = {}) {
        if (this.backendUser && !this.ensureAddModeForRevise()) return;
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates || [];
        const context = {
            taskId: "",
            name: props.name || "",
            latitude: Number(coords[1]),
            longitude: Number(coords[0]),
            siteId: undefined,
            osmId: props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : undefined,
        };
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        if (!options.keepPopup) this.map.closePopup();
        const hasCoords = Number.isFinite(context.latitude) && Number.isFinite(context.longitude);
        // the evidence lane mirrors a nomination (location, current use,
        // how you know, photos) with the record as prefill; flag-only stays
        // for an ra who noticed something but has nothing to add
        const canRevise = RAPID_NOMINATION_ENTRY && hasCoords
            && Boolean(this.backend?.configured && this.backend.signedIn);
        panel.innerHTML = `
            <h2 class="revise-heading">Revise this place or report an issue</h2>
            <div class="pilot-note" role="note">
                <strong>${escapeHtml(context.name || "An unnamed place")}</strong>${hasCoords ? ` at ${context.latitude.toFixed(5)}, ${context.longitude.toFixed(5)}` : ""}.
            </div>
            ${canRevise ? `
                <div class="button-row revise-primary-row">
                    <button id="reviseWithEvidenceButton" type="button" class="revise-primary">Revise this place</button>
                    <button id="reviseReturnButton" type="button" class="secondary">Back to the map</button>
                </div>
            ` : ""}
            ${(() => {
                const t = window.PowOsmHistory ? window.PowOsmHistory.normaliseType(props.osm_type) : "";
                return t && context.osmId ? `<div id="reviseOsmHistory" class="osm-history-host" data-osm-type="${escapeHtml(t)}" data-osm-id="${escapeHtml(context.osmId)}"></div>` : "";
            })()}
            ${canRevise ? `
                <div class="copy-help"><strong>Revise this place</strong> records what you can establish about it today — its location, current worship use, how you know, and photos — exactly as for a new place. Your evidence goes to human review; the record is not edited directly.</div>
            ` : ""}
            ${this.issueFormHtml(context, { open: !canRevise, flagOnly: canRevise })}
            ${canRevise ? "" : `
            <div class="button-row">
                <button id="reviseReturnButton" type="button" class="secondary">Back to the map</button>
            </div>
            `}
        `;
        document.getElementById("reviseWithEvidenceButton")?.addEventListener("click", () => this.enterReviseMode(context));
        document.getElementById("reviseReturnButton")?.addEventListener("click", () => this.discardEntryAttempt());
        const historyHost = document.getElementById("reviseOsmHistory");
        if (historyHost && window.PowOsmHistory) {
            window.PowOsmHistory.loadInto(historyHost, historyHost.dataset.osmType, historyHost.dataset.osmId);
        }
        this.bindIssueForm(context);
        this.bindCopyCoords(panel);
        this.focusDetailPanel();
    }

    // the reason field a decided task's reopen needs (jb ruling 2026-10-15):
    // inline, never window.prompt. the id comes from a counter, not the task
    reopenReasonBlockHtml(taskId) {
        this.reopenReasonSeq = (this.reopenReasonSeq || 0) + 1;
        const id = `reopenReason${this.reopenReasonSeq}`;
        return `
            <div class="reopen-reason" data-reopen-reason-for="${escapeHtml(taskId)}">
                <label for="${id}">Why does this place need reopening? Give at least ${REOPEN_REASON_MIN} characters; the reviewers and the PI will read it.</label>
                <textarea id="${id}" rows="3" maxlength="2000" data-reopen-reason-input="1"></textarea>
                <div class="button-row">
                    <button type="button" class="primary" data-reopen-reason-confirm="1">Reopen this place</button>
                    <button type="button" class="secondary" data-reopen-reason-cancel="1">Cancel</button>
                </div>
                <div class="muted" role="status" data-reopen-reason-problem="1"></div>
            </div>
        `;
    }

    // wires a block from reopenReasonBlockHtml: confirm checks the trimmed
    // length before it sends, cancel removes the block
    bindReopenReason(block, send, onCancel) {
        if (!block) return;
        const input = block.querySelector("[data-reopen-reason-input]");
        const problem = block.querySelector("[data-reopen-reason-problem]");
        block.querySelector("[data-reopen-reason-confirm]")?.addEventListener("click", () => {
            const text = String(input?.value ?? "").trim();
            const message = text.length < REOPEN_REASON_MIN
                ? `Give a reason of at least ${REOPEN_REASON_MIN} characters.`
                : "";
            if (problem) problem.textContent = message;
            if (message) {
                input?.focus?.();
                return;
            }
            send(text);
        });
        block.querySelector("[data-reopen-reason-cancel]")?.addEventListener("click", () => {
            block.remove();
            if (typeof onCancel === "function") onCancel();
        });
    }

    // the "Reopen with a reason" button in a task's detail note: one
    // delegated listener, since the note is rebuilt with each render
    handleDetailReopenClick(event) {
        const button = event.target?.closest?.("[data-detail-reopen]");
        if (!button) return;
        const taskId = button.dataset.detailReopen;
        const host = button.closest("[data-reopen-host]") || button.parentElement;
        if (!host || host.querySelector("[data-reopen-reason-for]")) return;
        button.hidden = true;
        host.insertAdjacentHTML("beforeend", this.reopenReasonBlockHtml(taskId));
        const block = host.querySelector("[data-reopen-reason-for]");
        this.bindReopenReason(
            block,
            reason => this.reopenIssueFromContext(taskId, null, reason),
            () => { button.hidden = false; },
        );
        block?.querySelector("textarea")?.focus?.();
    }

    // the note a decided task shows in place of the plain closed note: what
    // happened to it, and the one route back
    decidedTaskNoteHtml(taskId, status) {
        const word = DECIDED_STATUS_WORDS[status] || "decided";
        return `
            <div class="pilot-note" data-reopen-host="1">
                This task has been ${escapeHtml(word)}. You can view the saved evidence. If you have new evidence, reopen the task with a reason first; the reviewers and the PI will see the reason.
                <div class="button-row">
                    <button type="button" class="secondary" data-detail-reopen="${escapeHtml(taskId)}">Reopen with a reason</button>
                </div>
            </div>
        `;
    }

    // the "reopened after decision" marker (jb ruling 2026-10-15): a pill
    // for list rows, and a line with the reason for the detail. both empty
    // when the task carries no flag
    reopenFlagPillHtml(task) {
        const flag = window.PowTaskPresentation?.reopenFlag?.(task);
        if (!flag) return "";
        const title = `${flag.summary}: ${flag.reason}`;
        return `<span class="state-pill tone-act" title="${escapeHtml(title)}">${escapeHtml(flag.label)}</span>`;
    }

    reopenFlagDetailHtml(task) {
        const flag = window.PowTaskPresentation?.reopenFlag?.(task);
        if (!flag) return "";
        return `<div class="muted reopen-flag-detail">${escapeHtml(flag.summary)}. Reason given: ${escapeHtml(flag.reason)}</div>`;
    }

    // reopens a matched under-review/closed task through the existing
    // reopenTask mutation, then refreshes the task list and lands on it.
    // Signed-out or misconfigured backends fall back to the issue form.
    // a task in a decided status needs the RA's own reason (at least 8
    // characters, enforced again by the server); other reopens send the
    // fixed context-dot reason
    async reopenIssueFromContext(taskId, feature, reason) {
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (feature) this.openContextIssueForm(feature);
            return;
        }
        const decided = DECIDED_STATUSES.has(this.backendTasksById.get(taskId)?.status);
        const typed = typeof reason === "string" ? reason.trim() : "";
        if (decided && typed.length < REOPEN_REASON_MIN) {
            const status = document.getElementById("copyStatus");
            if (status) status.textContent = `Give a reason of at least ${REOPEN_REASON_MIN} characters to reopen this place.`;
            return;
        }
        this.map.closePopup();
        // counted, so a map-pin link waits for the reopened task to land
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            await this.backend.reopenTask({
                taskId,
                reason: typed || "Reopened from map context-dot inspection.",
            });
            // drop the cached history so the new reopened event shows
            this.taskHistoryByTaskId.delete(taskId);
            await this.refreshBackendTasks();
            this.applyFilters();
            this.selectTaskById(taskId, { focusDetail: true });
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            // land on the task so the reviewer sees its state and the error
            this.selectTaskById(taskId, { focusDetail: true });
            const status = document.getElementById("copyStatus");
            if (status) status.textContent = `${error.message || "Could not reopen the task."}`;
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    setupPageMode() {
        document.body.classList.toggle("assignment-mode", ASSIGNMENT_MODE);
        document.title = `${PRODUCT_NAME} · ${COUNTRY_CONFIG.countryName} · Contributor portal`;
        const title = document.querySelector(".sidebar-header h1");
        if (title) {
            title.textContent = `${PRODUCT_NAME} · ${COUNTRY_CONFIG.countryName}`;
        }

        this.renderModeNotice();

        const quickstart = document.getElementById("quickstartBanner");
        const quickstartKey = ASSIGNMENT_MODE
            ? `pow_ra_quickstart_dismissed_v1:${ASSIGNMENT_BATCH_ID}`
            : "pow_ra_quickstart_dismissed_v1";
        if (quickstart && DEMO_MODE && localStorage.getItem(quickstartKey) !== "1") {
            // closed by default and shrunk to a one-line pointer at the full
            // Guide; the detailed steps stay one click away for anyone who
            // wants them, and the dismiss/localStorage plumbing is unchanged
            quickstart.innerHTML = `
                <details class="quickstart" role="note">
                    <summary><strong>New here? Follow the step-by-step <a href="https://religionmap.org/apps/guides/ra.html" target="_blank" rel="noopener">Guide</a>.</strong></summary>
                    ${ASSIGNMENT_MODE ? `
                        ${assignmentQuickstartHtml()}
                    ` : `
                        <ol>
                            <li>Set <em>Target year</em> and <em>Priority</em> in the filters above.</li>
                            <li>Click a task in the list or on the map.</li>
                            <li>Open the source links in step 1 of the task panel.</li>
                            <li>In step 2, choose what your evidence shows and confirm year statuses.</li>
                            <li>In step 3, paste a short evidence note and the source URL or file reference.</li>
                            <li>In step 4, save or submit; use <em>Copy spreadsheet row</em> only as the fallback.</li>
                        </ol>
                    `}
                    <button type="button" class="quickstart-dismiss" id="quickstartDismiss">Hide this guide for this workpack</button>
                </details>
            `;
            document.getElementById("quickstartDismiss")?.addEventListener("click", () => {
                quickstart.innerHTML = "";
                localStorage.setItem(quickstartKey, "1");
            });
        } else if (quickstart) {
            quickstart.innerHTML = "";
        }

        const nominationPanel = document.getElementById("nominationPanel");
        if (nominationPanel) {
            // refit: assignment mode (previously an empty panel) hosts the
            // pin-drop missing-place flow; demo keeps its local json form
            nominationPanel.innerHTML = ASSIGNMENT_MODE ? this.pinNominationHtml() : DEMO_MODE ? this.nominationFormHtml() : `
                <div class="disabled-panel">
                    Nominations are disabled for this feedback pilot. Use the map for inspection and send notes separately.
                    To inspect mock entry fields, <a href="${escapeHtml(demoUrl())}">open demo mode</a>.
                </div>
            `;
            if (ASSIGNMENT_MODE) {
                // one label serves every country (rapid entry included);
                // the transient cards render into #pinCardHost on demand
                document.getElementById("addPlaceButton")?.addEventListener("click", () => this.handleAddReviseClick());
                document.getElementById("assignedTasksButton")?.addEventListener("click", () => this.setPortalMode("assigned"));
                document.getElementById("quickPhotoButton")?.addEventListener("click", () => this.startQuickPhoto());
                document.getElementById("quickPhotoInput")?.addEventListener("change", event => this.quickPhotoChosen(event.target?.files?.[0]));
                // a closed camera without a photo ends the capture
                document.getElementById("quickPhotoInput")?.addEventListener("cancel", () => { this.quickPhotoPicking = false; });
            }
        }

        this.renderPortalChooser();
        this.renderPortalModeBar();
        this.syncPortalChrome();
        this.renderInitialDetail();
    }

    // header notice; re-rendered when sign-in state changes so a signed-in
    // sidebar never keeps a stale "sign in to load tasks" instruction
    renderModeNotice() {
        const notice = document.getElementById("modeNotice");
        if (!notice) return;
        notice.classList.toggle("demo-warning", DEMO_MODE);
        notice.innerHTML = DEMO_MODE
            ? (ASSIGNMENT_MODE
                ? (this.backend?.configured
                    // one line, load-bearing: the blanket rule must appear on
                    // the live signed-in flow, not only inside the forms
                    ? "Do not enter private or sensitive data."
                    : `Assigned web workpack: <strong>${escapeHtml(ASSIGNMENT_BATCH_ID)}</strong>. The shared backend is not configured here, so the assignment cannot be used on this deployment yet.`)
                : this.backend?.configured
                ? "Draft controls enabled. Sign in through the shared backend panel to save or submit evidence."
                : "Draft controls enabled. The shared backend is not configured here, so nothing is uploaded or saved until you use the spreadsheet fallback.")
            : `Inspection only: form controls live in <a href="${escapeHtml(demoUrl())}">demo mode</a>. Nothing is uploaded either way.`;
        notice.setAttribute("role", DEMO_MODE ? "alert" : "note");
    }

    // --- signed-in portal activity: chooser, assigned sheet, add flow ---

    // body classes drive which sidebar sections show (see the css gating
    // block); derived from the user and the chosen activity, never set by
    // hand elsewhere
    // entry focus (jb 2026-09-03): while an entry or revision is open the
    // sidebar shows only the entry; the task list, My work, filters, and
    // counts return when it closes. a body class carries it so the css
    // decides what leaves
    setEntryOpen(open) {
        document.body?.classList?.toggle("entry-open", Boolean(open));
        if (!open) this.paneSnap("rest");
    }

    syncPortalChrome() {
        if (!ASSIGNMENT_MODE) {
            document.body.classList.remove("portal-signed-out", "portal-chooser", "portal-assigned", "portal-add");
            return;
        }
        const signedOut = !this.backendUser;
        const mode = signedOut ? null : (PORTAL_MODES.has(this.portalMode) ? this.portalMode : "chooser");
        this.renderModeNotice();
        document.body.classList.toggle("portal-signed-out", signedOut);
        // signed out the map fills the screen and the sign-in floats on it;
        // leaflet re-measures when that changes either way
        if (this.portalSignedOutPainted !== signedOut) {
            this.portalSignedOutPainted = signedOut;
            // the floating card's drag offset never follows it into the
            // work sidebar; the map's resize restores it when signed out again
            if (!signedOut) document.querySelector(".app-shell > .sidebar")?.style?.removeProperty?.("transform");
            if (this.map) window.setTimeout?.(() => this.map?.invalidateSize(), 0);
        }
        if (signedOut) this.makeSignInPanelMovable();
        document.body.classList.toggle("portal-chooser", mode === "chooser");
        document.body.classList.toggle("portal-assigned", mode === "assigned");
        document.body.classList.toggle("portal-add", mode === "add");
        const chooser = document.getElementById("portalChooser");
        if (chooser) chooser.hidden = mode !== "chooser";
        // the bar heads the assigned sheet only; in add / revise the sheet
        // is a button under the control, present when the batch holds work
        const bar = document.getElementById("portalModeBar");
        if (bar) bar.hidden = mode !== "assigned";
        if (mode === "chooser") this.renderPortalChooser();
        if (mode === "assigned") this.renderPortalModeBar();
        this.renderAddReviseControl();
    }

    // the portal lands in add / revise (jb 2026-09-20: the task list is
    // specialist assignment work, one link away on the mode bar); the
    // chooser no longer renders
    renderPortalChooser() {
        if (!ASSIGNMENT_MODE) return;
        this.setPortalMode("add");
    }

    renderPortalModeBar() {
        const bar = document.getElementById("portalModeBar");
        if (!bar || !ASSIGNMENT_MODE) return;
        bar.classList.remove("mode-add");
        // the way back from the specialist sheet; add / revise itself
        // carries no bar (jb 2026-09-20: words to cut)
        bar.innerHTML = `
            <span>Assigned tasks</span>
            <button type="button" class="link-button" id="changeActivityButton">← Add / Revise</button>
        `;
        document.getElementById("changeActivityButton")?.addEventListener("click", () => this.setPortalMode("add"));
    }

    // switches activity in place (no reload); null returns to the chooser.
    // the choice persists for the tab so a reload lands where the
    // contributor was
    setPortalMode(mode) {
        if (!ASSIGNMENT_MODE || !this.backendUser) return;
        const next = PORTAL_MODES.has(mode) ? mode : null;
        if (next === this.portalMode) return;
        if (this.formDirty && !window.confirm("You have unsaved entries. Change activity and discard them?")) return;
        if (this.pinMode) this.exitPinMode();
        this.clearFormDirty();
        this.portalMode = next;
        this.setPastSubmissionsOpen(false);
        try {
            if (next) {
                sessionStorage.setItem(PORTAL_MODE_KEY, next);
            } else {
                sessionStorage.removeItem(PORTAL_MODE_KEY);
            }
        } catch (error) {
            // storage unavailable: the choice lives in memory only
        }
        if (next === "add") {
            // "revise" in the mode's name must be visible on arrival: show
            // the mapped places so their revise entry point exists on screen
            const source = this.contextDotSource();
            if (this.pointsMode === "off" && source !== "none") {
                // every unreviewed place shows on arrival (jb 2026-09-04)
                this.setPointsMode("all");
            }
        } else if (this.basemap !== DEFAULT_BASEMAP && !this.basemapUserChosen) {
            this.setBasemap(DEFAULT_BASEMAP);
        }
        this.selectedTask = null;
        this.renderInitialDetail();
        this.renderBackendPanel();
        document.querySelector(".sidebar")?.scrollTo({ top: 0 });
        // an entry left open by a reload resumes on its kept pin
        if (next === "add") this.resumeRapidPinFromDevice();
    }

    restorePortalMode() {
        if (!ASSIGNMENT_MODE) return;
        if (PORTAL_MODES.has(this.portalMode)) return;
        let stored = "";
        try {
            stored = sessionStorage.getItem(PORTAL_MODE_KEY) || "";
        } catch (error) {
            stored = "";
        }
        this.portalMode = PORTAL_MODES.has(stored) ? stored : null;
    }

    // structures must be visible so the pin lands on the actual building: an
    // automatic streets map lifts to hybrid; streets the contributor chose by
    // hand stands, since a chosen basemap holds for the session
    liftBasemapForPin() {
        if (this.basemap !== "streets" || this.basemapUserChosen) return false;
        this.setBasemap(DEFAULT_BASEMAP);
        return true;
    }

    // --- basemap: streets (osm) or satellite (maptiler) ---

    addBasemapControl() {
        const control = L.control({ position: "topright" });
        control.onAdd = () => {
            const div = L.DomUtil.create("div", "basemap-toggle");
            div.setAttribute("role", "group");
            div.setAttribute("aria-label", "Basemap");
            div.innerHTML = `
                <button type="button" data-basemap="streets" aria-pressed="false">Streets</button>
                <button type="button" data-basemap="hybrid" aria-pressed="true">Hybrid</button>
                <button type="button" data-basemap="satellite" aria-pressed="false">Satellite</button>
            `;
            L.DomEvent.disableClickPropagation(div);
            L.DomEvent.disableScrollPropagation(div);
            div.querySelectorAll("button").forEach(button => {
                button.addEventListener("click", () => {
                    this.basemapUserChosen = true;
                    this.setBasemap(button.dataset.basemap);
                });
            });
            return div;
        };
        control.addTo(this.map);
    }

    // a referrer-blocked or exhausted key must not leave the contributor on
    // a blank map: repeated tile errors with no successful load drop the map
    // to streets and retire the imagery options for the session
    watchImageryLayer(layer) {
        let errors = 0;
        let loaded = false;
        layer.on("tileload", () => {
            loaded = true;
            this.noteImageryTilePainted();
        });
        layer.on("tileerror", () => {
            errors += 1;
            if (loaded || errors < 3) return;
            this.markImageryBroken();
        });
    }

    // img tiles render even on http 403 — maptiler ships a blocked-notice
    // image — so tileerror alone cannot detect a refused key. one fetch
    // probe per session sees the real status the first time imagery is used.
    // the probe asks for the style's tiles.json rather than a tile, and waits
    // for the first maptiler tile to paint, or for eight seconds, so it starts
    // after the first tile loads rather than alongside the first request
    probeImagery() {
        if (this._imageryProbe) return this._imageryProbe;
        const firstTile = this._imageryTilePainted
            ? Promise.resolve()
            : new Promise(resolve => {
                this._imageryProbeStart = resolve;
                setTimeout(resolve, IMAGERY_PROBE_FALLBACK_MS);
            });
        this._imageryProbe = firstTile
            .then(() => fetch(IMAGERY_PROBE_URL))
            .then(response => {
                if (!response.ok) this.markImageryBroken();
            })
            .catch(() => this.markImageryBroken());
        return this._imageryProbe;
    }

    // a maptiler layer painted a tile: a waiting key probe may go
    noteImageryTilePainted() {
        this._imageryTilePainted = true;
        const start = this._imageryProbeStart;
        this._imageryProbeStart = null;
        if (start) start();
    }

    markImageryBroken() {
        if (this.imageryBroken) return;
        this.imageryBroken = true;
        // the dark streets raster is maptiler's too, refused by the same
        // key: the streets layer drops to the openstreetmap tiles under the
        // css filter, as it does without a key (measured 2026-10-01: from
        // an origin the key does not allow, both layers filled the map with
        // "invalid key" notices and no map ever painted)
        this.syncStreetsTheme();
        this.setBasemap("streets");
        document.querySelectorAll(".basemap-toggle button").forEach(button => {
            if (button.dataset.basemap !== "streets") {
                button.setAttribute("disabled", "true");
                button.title = "Imagery is unavailable right now";
            }
        });
    }

    setBasemap(name) {
        if (!this.map || !this.streetsLayer) return;
        const layers = { streets: this.streetsLayer, hybrid: this.hybridLayer, satellite: this.satelliteLayer };
        const next = layers[name] && !(this.imageryBroken && name !== "streets") ? name : "streets";
        if (next !== "streets") this.probeImagery();
        if (next !== this.basemap) {
            const incoming = layers[next];
            // the incoming tiles go on before the outgoing come off: with only
            // the country-scale dots layer left for a moment, leaflet takes
            // its maxZoom (7) as the map's and snaps the view out to the whole
            // country (guy, 2026-09-05: "zooms right out to the whole of
            // Vanuatu" on Add a missing place, which forces satellite)
            if (!this.map.hasLayer(incoming)) incoming.addTo(this.map);
            Object.entries(layers).forEach(([key, layer]) => {
                if (layer && key !== next && this.map.hasLayer(layer)) this.map.removeLayer(layer);
            });
            // tiles sit beneath the canvas dots and dom markers
            incoming.bringToBack();
            this.basemap = next;
            // imagery needs haloed markers: the css rings and the canvas
            // context dots switch treatment on this class (jb 2026-09-02)
            this.map.getContainer().classList.toggle("basemap-imagery", next !== "streets");
            // one rebuild of the fallback dots: syncMarkEdges makes it when
            // the edge changes, and this line otherwise
            if (!this.syncMarkEdges()) this.syncContextDots();
        }
        document.querySelectorAll(".basemap-toggle button").forEach(button => {
            button.setAttribute("aria-pressed", button.dataset.basemap === this.basemap ? "true" : "false");
        });
    }

    // reset the sidebar filters to their defaults and re-run them
    clearFilters() {
        const search = document.getElementById("searchInput");
        if (search) search.value = "";
        ["priorityFilter", "actionFilter", "statusFilter"].forEach(id => {
            const select = document.getElementById(id);
            if (select) select.value = "all";
        });
        this.applyFilters();
    }

    applyFiltersSoon() {
        clearTimeout(this._filterTimer);
        this._filterTimer = setTimeout(() => {
            this._filterTimer = null;
            this.applyFilters();
        }, SEARCH_DEBOUNCE_MS);
    }

    setupFilters() {
        // typing waits for a pause: with ?full=1 each applyFilters() rebuilds
        // thousands of markers, so one rebuild per pause instead of per key.
        // selects and a committed search (change, on enter or blur) run at once
        ["searchInput", "priorityFilter", "actionFilter", "statusFilter"].forEach(id => {
            const element = document.getElementById(id);
            element?.addEventListener("input", () => {
                if (id === "searchInput") this.applyFiltersSoon();
                else this.applyFilters();
            });
            element?.addEventListener("change", () => this.applyFilters());
        });

        const targetYearSelect = document.getElementById("targetYearSelect");
        if (targetYearSelect) {
            // no census years: the select has nothing to offer, so hide it
            // with its label rather than render an empty control
            if (!TARGET_YEARS.length) {
                const wrapper = typeof targetYearSelect.closest === "function" ? targetYearSelect.closest("label") : null;
                (wrapper || targetYearSelect).hidden = true;
            }
            targetYearSelect.innerHTML = TARGET_YEARS.slice().reverse().map(year => `
                <option value="${escapeHtml(year)}">${escapeHtml(year)}</option>
            `).join("");
            targetYearSelect.value = String(this.targetYear);
            targetYearSelect.addEventListener("change", () => {
                const selectedYear = TARGET_YEARS.find(year => String(year) === targetYearSelect.value);
                this.targetYear = selectedYear === undefined ? DEFAULT_TARGET_YEAR : selectedYear;
                this.applyFilters();
                // period-mode context dots key off the same year select
                this.syncContextDots();
                // the note copy carries the year, so refresh it too
                if (this.selectedTask) {
                    // same-task rebuild: carry typed values across the re-render
                    this.renderDetailPreservingForm(this.selectedTask);
                }
            });
        }

        if (INTAKE_ENABLED) {
            document.getElementById("copyNominationButton")?.addEventListener("click", () => this.copyNomination());
        }
    }

    async loadTasks() {
        if (ASSIGNMENT_MODE) {
            this.tasks = [];
            const snapshotEl = document.getElementById("snapshotId");
            if (snapshotEl) {
                snapshotEl.textContent = this.backend?.configured
                    ? (COUNTRY_CONFIG.assignmentsOffered === false
                        ? `${COUNTRY_CONFIG.countryName} | sign in to add or revise places`
                        : `${ASSIGNMENT_BATCH_ID} | sign in to load assigned tasks`)
                    : `${ASSIGNMENT_BATCH_ID} | shared backend not configured`;
            }
            return;
        }
        if (!COUNTRY_CONFIG.dataPath) {
            this.tasks = [];
            const snapshotEl = document.getElementById("snapshotId");
            if (snapshotEl) {
                snapshotEl.textContent = `${COUNTRY_CONFIG.countryName} task data not configured`;
            }
            return;
        }
        const response = await fetch(dataUrl("verification_tasks.geojson"));
        if (!response.ok) {
            throw new Error(`Failed to load verification tasks: ${response.status}`);
        }
        const geojson = await response.json();
        this.tasks = geojson.features || [];

        const snapshotEl = document.getElementById("snapshotId");
        if (snapshotEl) {
            const meta = geojson.metadata || {};
            snapshotEl.textContent = `${meta.master_snapshot_id || "unknown snapshot"} | ${meta.feature_count || this.tasks.length} tasks`;
        }
    }

    // a refresh that lands after a newer one must not move a task back
    // (greptile on #127: nothing sequenced the reads). two guards: a
    // whole response superseded by a later refresh is dropped, and each
    // row is merged against the copy held, so a copy stamped older than
    // the held one is a stale read and stays out. with no stamps to
    // compare, a terminal status absorbs the read (task-presentation
    // absorb). a curator's reopen of an exported task carries a newer
    // stamp, so it still lands
    mergeTaskRead(previous, incoming) {
        if (!previous) return incoming;
        if (!incoming) return previous;
        const heldAt = Number(previous.updated_at);
        const readAt = Number(incoming.updated_at);
        if (Number.isFinite(heldAt) && Number.isFinite(readAt)) return readAt < heldAt ? previous : incoming;
        const absorb = window.PowTaskPresentation?.absorb;
        return typeof absorb === "function" ? absorb(previous, incoming) : incoming;
    }

    mergeTaskReads(previousById, rows) {
        const merged = new Map();
        for (const task of rows || []) {
            if (!task?.task_id) continue;
            merged.set(task.task_id, this.mergeTaskRead(previousById?.get?.(task.task_id), task));
        }
        return merged;
    }

    // what the signed-in landing reads, by page: the assignment batch and the
    // country's manual batch with my work (statuses as the portal lists
    // them), or the country's tasks alone where the page shows neither
    landingArgs() {
        const args = { countryCode: COUNTRY_CONFIG.countryCode, limit: 1000 };
        if (ASSIGNMENT_MODE) {
            args.batchId = ASSIGNMENT_BATCH_ID;
            args.myStatuses = MY_WORK_STATUSES;
        } else {
            args.includeMine = false;
        }
        return args;
    }

    landingStateFrom(landing) {
        return {
            allTasks: landing?.tasks || [],
            // nominated candidates live in the manual batch, which the
            // assignment-scoped query cannot return; it is read as well so
            // nominations stay reachable and visible to the duplicate
            // check after a reload, not only in this page's memory
            manualBatchTasks: ASSIGNMENT_MODE ? landing?.manualTasks || [] : [],
            myItems: ASSIGNMENT_MODE ? landing?.myWork || [] : [],
        };
    }

    // the three list reads tasks:raLanding replaces, kept for a deployment
    // that does not have it yet
    async readLandingLegacy() {
        const query = {
            countryCode: COUNTRY_CONFIG.countryCode,
            limit: 1000,
        };
        if (ASSIGNMENT_MODE) {
            query.batchId = ASSIGNMENT_BATCH_ID;
        }
        const allTasks = (await this.backend.listTasks(query)) || [];
        let manualBatchTasks = [];
        let myItems = [];
        if (ASSIGNMENT_MODE) {
            const manualBatchId = `manual-${COUNTRY_CONFIG.countryCode.toLowerCase()}`;
            manualBatchTasks = (await this.backend.listTasks({
                countryCode: COUNTRY_CONFIG.countryCode,
                batchId: manualBatchId,
                limit: 1000,
            })) || [];
            // no batch scope: my work covers the assignment batch and the
            // ra's own nominated candidates in the manual batch
            myItems = (await this.backend.listMyTasks({
                statuses: MY_WORK_STATUSES,
                limit: 200,
            })) || [];
        }
        return { allTasks, manualBatchTasks, myItems };
    }

    async readLandingState() {
        const landing = await this.backend.readLanding(this.landingArgs());
        return landing ? this.landingStateFrom(landing) : await this.readLandingLegacy();
    }

    // the full read: sign-in, the Refresh button and anything that changes
    // which tasks the lists hold. one query (tasks:raLanding), or the
    // session restore's own landing the first time
    async refreshBackendTasks() {
        if (!this.backend?.configured || !this.backend.signedIn) return;
        const generation = (this.refreshGeneration || 0) + 1;
        this.refreshGeneration = generation;
        this.refreshesInFlight = (this.refreshesInFlight || 0) + 1;
        try {
            const pending = this.pendingLanding;
            this.pendingLanding = null;
            const state = pending ? this.landingStateFrom(pending) : await this.readLandingState();
            // a later refresh finished first: its rows are newer, so this
            // response is dropped whole
            if (generation !== this.refreshGeneration) return;
            this.landingState = state;
            this.applyTaskState();
        } catch (error) {
            this.reportRefreshError(error);
        } finally {
            this.refreshesInFlight = Math.max((this.refreshesInFlight || 1) - 1, 0);
        }
    }

    reportRefreshError(error) {
        // an expired session ends the portal's sign-in as well as the
        // client's, as every other authExpired handler does, so nothing
        // keeps acting on the cached user
        if (error?.authExpired) this.backendUser = null;
        this.backendLastError = error.message || "Could not refresh shared task state.";
        this.renderBackendPanel();
    }

    // after one task changed (a save, skip, withdraw or revision): reads that
    // row alone (tasks:raTaskRow) and derives the lists again from the held
    // reads, instead of re-reading three lists. a full read stands in when
    // none is held, when one is in flight (it may predate this write), when
    // the server hides the row, or when raTaskRow is not deployed yet. a row
    // that lands after a full read began is dropped: that read is newer
    async refreshTaskRow(taskId) {
        if (!this.backend?.configured || !this.backend.signedIn) return;
        if (!taskId || !this.landingState || this.refreshesInFlight > 0) {
            await this.refreshBackendTasks();
            return;
        }
        const generation = this.refreshGeneration || 0;
        // row reads are sequenced per task: only the newest request for a
        // task may land, so an older response that arrives late cannot pair
        // its draft and review with a newer task copy
        this.rowRequestSeq = this.rowRequestSeq || new Map();
        const sequence = (this.rowRequestSeq.get(taskId) || 0) + 1;
        this.rowRequestSeq.set(taskId, sequence);
        let read;
        try {
            read = await this.backend.readTaskRow({ taskId });
        } catch (error) {
            if (error?.authExpired) {
                this.reportRefreshError(error);
                return;
            }
            // not this caller's row, or a transient failure: reconcile in full
            await this.refreshBackendTasks();
            return;
        }
        if (generation !== this.refreshGeneration || sequence !== this.rowRequestSeq.get(taskId)) return;
        if (!read?.row?.task) {
            await this.refreshBackendTasks();
            return;
        }
        try {
            this.mergeRowIntoLanding(read.row);
            this.applyTaskState();
        } catch (error) {
            this.reportRefreshError(error);
        }
    }

    // one row into the held reads: the task replaces its copy in the batch
    // and manual lists, and my work gains, loses or updates its entry
    mergeRowIntoLanding(row) {
        const state = this.landingState;
        const taskId = row.task.task_id;
        const merged = this.mergeTaskRead(this.backendTasksById.get(taskId), row.task);
        const swap = list => (list || []).map(task => (task?.task_id === taskId ? merged : task));
        state.allTasks = swap(state.allTasks);
        state.manualBatchTasks = swap(state.manualBatchTasks);
        const others = (state.myItems || []).filter(item => item?.task?.task_id !== taskId);
        const mine = Boolean(merged.assigned_to) && merged.assigned_to === this.backendUser?._id
            && MY_WORK_STATUSES.includes(merged.status);
        if (mine) {
            others.push({ ...row, task: merged });
            const stamp = item => item.task.last_event_at ?? item.task.updated_at ?? 0;
            others.sort((left, right) => stamp(right) - stamp(left));
        }
        state.myItems = others;
    }

    // derives every list and panel from the held reads; shared by the full
    // and the single-row refresh
    applyTaskState() {
        const state = this.landingState;
        if (!state) return;
        const allTasks = state.allTasks || [];
        const manualBatchTasks = state.manualBatchTasks || [];
        const held = this.backendTasksById;
        this.backendTasksById = this.mergeTaskReads(held, allTasks);
        for (const [taskId, task] of this.mergeTaskReads(held, manualBatchTasks)) {
            this.backendTasksById.set(taskId, task);
        }
        // re-merge local copies so the ra stays landed in a task
        // created moments ago that the queries have not indexed yet
        for (const [taskId, manualTask] of this.manualTasksById) {
            if (!this.backendTasksById.has(taskId)) {
                this.backendTasksById.set(taskId, manualTask);
            }
        }
        // no batch scope: my work covers the assignment batch and the
        // ra's own nominated candidates in the manual batch
        // no country scope (jb 2026-09-23): an entry made from another
        // country's page is still this contributor's work
        const myItems = ASSIGNMENT_MODE
            ? (state.myItems || []).filter(item => this.ownWorkBatch(item?.task?.batch_id))
            : [];
        // assignment work and the ra's own nominations are separate
        // lists (jb 2026-08-31): my work covers the batch; nominations
        // live in their own panel in add mode
        // a nomination whose only submission was withdrawn is no longer
        // a case: it leaves the list and the map (jb 2026-09-04, cancel
        // at stage two), though the audit history keeps it
        const withdrawn = item => this.withdrawnNominationTaskIds.has(item?.task?.task_id)
            || (isNominationProps(item?.task) && item?.latestDraft?.draft_status === "withdrawn");
        this.myWorkItems = myItems.filter(item => !isNominationProps(item?.task));
        this.myNominationItems = myItems.filter(item => isNominationProps(item?.task) && !withdrawn(item));
        // the nominations panel depends on this list and the selection
        // only, so it renders here and on selectTask, not per keystroke
        this.renderNominationList();
        // the add card counts past submissions; refresh it while at rest
        if (ASSIGNMENT_MODE && this.portalMode === "add" && !this.selectedTask
            && !document.body?.classList?.contains("entry-open") && this.detailPanelRestKind() === "intro") {
            this.renderInitialDetail();
        }
        if (ASSIGNMENT_MODE) {
            // nominated candidates join the map and list whatever their
            // status: their author needs a route back to them, and the
            // pin-drop proximity check needs to see them
            const nominatedTasks = manualBatchTasks.filter(task => !this.withdrawnNominationTaskIds.has(task.task_id));
            for (const [taskId, manualTask] of this.manualTasksById) {
                if (this.withdrawnNominationTaskIds.has(taskId)) continue;
                if (!nominatedTasks.some(task => task.task_id === taskId)) {
                    nominatedTasks.push(manualTask);
                }
            }
            const availableTasks = allTasks.filter(task => this.assignmentTaskIsAvailable(task));
            // the assigned-tasks button under Add / Revise reads this
            this.assignedAvailableCount = availableTasks.length;
            this.tasks = availableTasks
                .concat(nominatedTasks)
                .map(featureFromBackendTask);
            const snapshotEl = document.getElementById("snapshotId");
            if (snapshotEl) {
                // batch numbers only: nominations are separate work and
                // count in their own panel, not the assignment header
                snapshotEl.textContent = `${ASSIGNMENT_BATCH_ID} | ${availableTasks.length} available of ${allTasks.length}`;
            }
            const selectedId = this.selectedTask?.properties?.task_id;
            if (selectedId && !this.backendTasksById.has(selectedId)) {
                this.selectedTask = null;
                this.renderInitialDetail();
            } else if (selectedId) {
                this.selectedTask = this.featureForTaskId(selectedId) || this.selectedTask;
            }
        }
        this.backendLastError = "";
        this.renderBackendPanel();
        this.renderSessionPanel();
        this.renderAddReviseControl();
    }

    assignmentTaskIsAvailable(task) {
        const status = task?.status || "";
        if (!ACTIVE_ASSIGNMENT_STATUSES.has(status)) return false;
        const assignedTo = task.assigned_to || "";
        if (!assignedTo) return true;
        return assignedTo === this.backendUser?._id;
    }

    applyFilters() {
        // a run now supersedes a pending debounced one
        if (this._filterTimer) {
            clearTimeout(this._filterTimer);
            this._filterTimer = null;
        }
        const search = document.getElementById("searchInput")?.value.trim().toLowerCase() || "";
        const priority = document.getElementById("priorityFilter")?.value || "all";
        const action = document.getElementById("actionFilter")?.value || "all";
        const status = document.getElementById("statusFilter")?.value || "all";

        const matchesFilters = feature => {
            const props = feature.properties || {};
            const temporal = deriveTargetYearStatus(props, this.targetYear);
            const searchText = [
                props.name,
                props.address,
                props.master_site_id,
                props.source_record_id,
                props.osm_id,
                props.religion,
                props.denomination,
                props.case_type,
                props.task_brief,
            ].join(" ").toLowerCase();

            if (search && !searchText.includes(search)) return false;
            if (priority !== "all" && props.verification_priority !== priority) return false;
            if (action !== "all" && props.automated_suggested_action !== action) return false;
            if (status !== "all" && temporal.status !== status) return false;
            return true;
        };
        // one partition pass: nominations stay off the assignment sheet and
        // its filters, but always stay on the map for the duplicate check
        // and the route back to them
        this.nominationFeatures = [];
        this.filteredTasks = [];
        for (const feature of this.tasks) {
            if (isNominationProps(feature.properties)) {
                this.nominationFeatures.push(feature);
            } else if (matchesFilters(feature)) {
                this.filteredTasks.push(feature);
            }
        }
        // the most urgent row first, then by name; the backend list has no
        // order of its own (per-status index reads), and the static demo
        // snapshot keeps its file order
        if (this.backendTasksById.size > 0) {
            const inputs = new Map(this.filteredTasks.map(feature => [feature, this.taskPresentationInput(feature.properties?.task_id)]));
            this.filteredTasks.sort((left, right) => window.PowTaskPresentation.compare(inputs.get(left), inputs.get(right), { viewer: "ra" }));
        }

        this.renderMarkers();
        this.renderTaskList();
        this.updateStats();
    }

    // the ra's own nominations, listed apart from the assignment sheet in
    // add mode: name, status, and the route back — nothing else. the list
    // sits below the card and opens from its "Revise a past submission"
    // button (jb 2026-09-04): the selected work holds the top of the
    // sidebar, past work is a step away
    setPastSubmissionsOpen(open) {
        this.pastSubmissionsOpen = Boolean(open);
        const panel = document.getElementById("nominationsPanel");
        if (panel) panel.classList.toggle("open", this.pastSubmissionsOpen);
        document.getElementById("pastSubmissionsButton")?.setAttribute("aria-expanded", String(this.pastSubmissionsOpen));
        if (this.pastSubmissionsOpen) {
            panel?.scrollIntoView({ block: "start", behavior: "smooth" });
        }
    }

    renderNominationList() {
        const panel = document.getElementById("nominationsPanel");
        if (!panel) return;
        panel.classList.toggle("open", Boolean(this.pastSubmissionsOpen));
        // author-scoped: listMyTasks returns only the signed-in ra's work,
        // so this list never presents another contributor's nominations as
        // "my nominations" (the country-wide manual batch stays map-only)
        const rows = this.myNominationItems || [];
        panel.innerHTML = `
            <div class="nominations-head">
                <h2>My past submissions${rows.length ? ` (${rows.length})` : ""}</h2>
                <button type="button" class="link-button" id="hidePastSubmissionsButton">Hide</button>
            </div>
            ${rows.length ? rows.map(item => {
                const task = item.task || {};
                const statusText = (task.status || "in review").replaceAll("_", " ");
                const activeClass = this.selectedTask?.properties?.task_id === task.task_id ? " active" : "";
                return `
                    <button class="task-row entry-card${activeClass}" type="button" data-task-id="${escapeHtml(task.task_id || "")}">
                        <span class="task-row-title">${escapeHtml(task.name || "Unnamed place")}<span class="entry-badge">${escapeHtml(statusText)}</span></span>
                        <span class="task-row-meta">${escapeHtml(task.locality || task.address || "")}</span>
                    </button>
                `;
            }).join("") : `<div class="task-row-meta">None yet.</div>`}
        `;
        panel.querySelectorAll(".task-row").forEach(row => {
            row.addEventListener("click", () => this.selectTaskById(row.dataset.taskId));
        });
        document.getElementById("hidePastSubmissionsButton")?.addEventListener("click", () => this.setPastSubmissionsOpen(false));
    }

    renderMarkers() {
        this.markerLayer.clearLayers();
        this.markersByTaskId.clear();

        this.filteredTasks.concat(this.nominationFeatures || []).forEach(feature => {
            const coordinates = feature.geometry?.coordinates || [];
            if (coordinates.length < 2) return;
            const [lng, lat] = coordinates;
            const props = { ...(feature.properties || {}) };
            props.google_maps_url = mapUrlForCoordinates(coordinates) || props.google_maps_url || "";
            props.street_view_url = streetViewUrlForCoordinates(coordinates) || props.street_view_url || "";
            const temporal = deriveTargetYearStatus(props, this.targetYear);
            const verifState = validationState(this.backendTasksById.get(props.task_id)?.status, temporal.status);
            const locationAssertion = props.initial_location_assertion
                || this.backendTasksById.get(props.task_id)?.initial_location_assertion;
            if (
                locationAssertion?.mode === "approximate_area"
                && Number.isFinite(locationAssertion.uncertainty_radius_m)
            ) {
                const area = L.circle([lat, lng], {
                    radius: locationAssertion.uncertainty_radius_m,
                    color: "#9a6700",
                    weight: 2,
                    opacity: 0.85,
                    fillColor: "#9a6700",
                    fillOpacity: 0.14,
                    interactive: false,
                });
                this.markerLayer.addLayer(area);
            }
            const marker = L.marker([lat, lng], {
                icon: this.createIcon(props.verification_priority, temporal.status, verifState, isNominationProps(props)),
            });

            marker.on("click", () => this.selectTask(feature, true));
            marker.bindPopup(this.popupHtml(props, lat, lng), { maxWidth: 360 });
            marker.on("popupopen", event => this.bindPopupOpenTask(event.popup));
            // hover provenance from data already client-side; built lazily at
            // hover time so it reflects the current backend snapshot, and it
            // replaces the old native title (tooltip and click popup coexist)
            marker.bindTooltip(() => this.markerTooltipText(props), { direction: "top", offset: [0, -10], opacity: 0.95 });
            this.markerLayer.addLayer(marker);
            this.markersByTaskId.set(props.task_id, marker);
        });
    }

    // zero-fetch hover summary: name, backend status, last activity
    markerTooltipText(props) {
        const backendTask = this.backendTasksById.get(props.task_id);
        const statusText = (backendTask?.status || "not started").replaceAll("_", " ");
        const lastActivity = relativeTimeText(backendTask?.last_event_at || backendTask?.updated_at);
        // leaflet writes a string tooltip as html, and the name is contributor
        // entered: escape each part
        return [
            props.name || "Unnamed site",
            statusText,
            lastActivity ? `last activity ${lastActivity}` : "",
        ].filter(Boolean).map(escapeHtml).join(" · ");
    }

    createIcon(priority, status, verifState = "unvalidated", isNomination = false) {
        const size = priority === "high" ? 15 : priority === "medium" ? 13 : 11;
        const color = statusColor(status);
        // a nomination is pure-entry work, worn as a dashed teal ring on a
        // hollow marker (state = ring, never fill), apart from every
        // validation-state ring hue. only the healthy states take the teal:
        // disputed and validated nominations keep their state ring so a
        // stalled nomination stays visible on the map
        if (isNomination && (verifState === "unvalidated" || verifState === "in_review")) {
            return L.divIcon({
                className: "",
                html: `<div class="verification-marker vm-nomination" style="width:${size}px;height:${size}px;"></div>`,
                iconSize: [size, size],
                iconAnchor: [size / 2, size / 2],
            });
        }
        // the validation state is worn as a RING (box-shadow) or, for in_review,
        // a dashed hollow border — never as the fill hue, so it never competes
        // with the religion/context colour. Ring hues (open-case amber,
        // validated blue, validated-absent ink, disputed red-violet, stale
        // violet) are chosen colourblind-distinct from each other and from
        // the fills. stale_validation is plumbed but unreachable today.
        const stateClass = {
            validated_present: " vm-validated-present",
            validated_absent: " vm-validated-absent",
            in_review: " vm-in-review",
            disputed: " vm-disputed",
            stale_validation: " vm-stale",
            // every case no reviewer has confirmed is open and wears amber
            // (jb 2026-09-04), the same amber as the unreviewed dots
            unvalidated: " vm-unvalidated",
        }[verifState] || "";
        // two hollow treatments: in_review (white, dashed validation-blue
        // border, set in CSS) and not assessed (white, grey border), so a
        // validated not-assessed site is no longer a blue dot in a blue ring.
        // Every other state keeps the status fill and adds its ring via
        // box-shadow.
        const hollow = verifState === "in_review" || !color;
        // unknown takes its hatch from the vm-status-unknown class, not an
        // inline fill
        const hatched = !hollow && status === "unknown";
        const style = hollow || hatched
            ? `width:${size}px;height:${size}px;`
            : `width:${size}px;height:${size}px;background:${color};`;
        const fillClass = !color && verifState !== "in_review" ? " vm-unknown" : hatched ? " vm-status-unknown" : "";
        return L.divIcon({
            className: "",
            html: `<div class="verification-marker${stateClass}${fillClass}" style="${style}"></div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
        });
    }

    popupHtml(props, lat, lng) {
        const temporal = deriveTargetYearStatus(props, this.targetYear);
        // the eight open source links (jb 2026-09-04), the same row as the
        // review map and the detail's "1. Open source links"
        return `
            <strong>${escapeHtml(props.name || "Unnamed site")}</strong><br>
            <span>${escapeHtml(cap(props.religion))}${props.denomination ? ` | ${escapeHtml(cap(props.denomination))}` : ""}</span><br>
            <span>Priority: ${escapeHtml(props.verification_priority)}</span><br>
            ${TARGET_YEARS.length ? `<span>${escapeHtml(this.targetYear)}: ${escapeHtml(statusLabel(temporal.status))} (${escapeHtml(temporal.basis)})</span><br>` : ""}
            <span>Action: ${escapeHtml(actionLabel(props.automated_suggested_action))}</span><br>
            <div class="popup-actions">
                <button class="popup-open-task primary" type="button" data-task-id="${escapeHtml(props.task_id)}">Open task</button>
                ${this.taskCanAddOccupancy(props.task_id) ? `<button class="popup-link popup-add-occupancy" type="button" data-task-id="${escapeHtml(props.task_id)}">Add where and when</button>` : ""}
                <button class="popup-report-issue" type="button" data-task-id="${escapeHtml(props.task_id)}">Report an issue</button>
                ${this.sourceLinksItemsHtml({
                    lat,
                    lng,
                    osmType: props.osm_type,
                    osmId: props.osm_id,
                    name: props.name,
                    locality: props.locality,
                    approximate: props.initial_location_assertion?.mode === "approximate_area",
                })}
            </div>
        `;
    }

    // the shared open source links row (js/source-links.js), inside a
    // .popup-actions or .link-grid container; the copy and history buttons
    // are wired by bindSourceLinks on the container after it renders
    sourceLinksItemsHtml(place, options = {}) {
        if (!window.PowSourceLinks) return "";
        return window.PowSourceLinks.itemsHtml(
            { ...place, countryName: COUNTRY_CONFIG.countryName },
            { className: "popup-link", ...options },
        );
    }

    bindSourceLinks(rootEl) {
        window.PowSourceLinks?.bind(rootEl);
    }

    bindPopupOpenTask(popup) {
        // mirror the public map's data-copy handler for the Copy coords button
        this.bindCopyCoords(popup.getElement());
        this.bindSourceLinks(popup.getElement());
        const button = popup.getElement()?.querySelector(".popup-open-task");
        if (button) {
            button.addEventListener("click", () => {
                this.selectTaskById(button.dataset.taskId, { focusDetail: true });
            });
        }
        // periods for a place this ra has already recorded (site-card route)
        const occupancyButton = popup.getElement()?.querySelector(".popup-add-occupancy");
        if (occupancyButton) {
            occupancyButton.addEventListener("click", () => {
                const feature = this.featureForTaskId(occupancyButton.dataset.taskId);
                this.openOccupancyFromRecord(feature?.properties || { task_id: occupancyButton.dataset.taskId });
            });
        }
        // low-prominence issue entry: open the task with its issue form expanded
        const issueButton = popup.getElement()?.querySelector(".popup-report-issue");
        if (issueButton) {
            issueButton.addEventListener("click", () => {
                this.issueFormOpenTaskId = issueButton.dataset.taskId;
                this.selectTaskById(issueButton.dataset.taskId, { focusDetail: true });
            });
        }
    }

    // shared Copy coords binder mirroring the public map's data-copy handler
    // (region-map.js:1040): writes "lat,lng" and flashes brief "Copied"
    // feedback, restoring the original label after 1.2 s. Works in Leaflet
    // popup DOM (root from popup.getElement()) and in the detail panel.
    bindCopyCoords(rootEl) {
        if (!rootEl) return;
        rootEl.querySelectorAll("[data-copy]").forEach(button => {
            if (button.dataset.copyBound === "1") return;
            button.dataset.copyBound = "1";
            const original = button.textContent;
            button.addEventListener("click", async (event) => {
                event.preventDefault();
                const value = button.getAttribute("data-copy");
                try {
                    await navigator.clipboard.writeText(value || "");
                    button.textContent = "Copied";
                } catch (error) {
                    button.textContent = "Copy failed";
                }
                window.setTimeout(() => { button.textContent = original; }, 1200);
            });
        });
    }

    renderTaskList() {
        const taskList = document.getElementById("taskList");
        if (!taskList) return;

        const visible = this.filteredTasks.slice(0, this.visibleLimit);
        if (visible.length === 0) {
            // one line and one action (jb ruling 2026-09-19); the sign-in
            // control is already on screen, so that case has no button
            const signedIn = Boolean(this.backend?.configured && this.backendUser);
            const filtersActive = Boolean(this.filterActiveHint());
            const empty = ASSIGNMENT_MODE && !signedIn
                ? { text: "Sign in to load this workpack." }
                : filtersActive
                    ? { text: "No tasks match your filters.", button: "Clear filters", act: () => this.clearFilters() }
                    : ASSIGNMENT_MODE
                        ? { text: "Nothing assigned in this batch yet.", button: "Refresh", act: () => this.refreshTaskListFromEmpty() }
                        : { text: "No tasks in this snapshot." };
            taskList.innerHTML = `
                <div class="state-empty">
                    <span>${escapeHtml(empty.text)}</span>
                    ${empty.button ? `<button type="button" id="taskListEmptyAction">${escapeHtml(empty.button)}</button>` : ""}
                </div>
            `;
            if (empty.act) document.getElementById("taskListEmptyAction")?.addEventListener("click", empty.act);
            return;
        }
        taskList.innerHTML = visible.map(feature => {
            const props = feature.properties || {};
            const temporal = deriveTargetYearStatus(props, this.targetYear);
            const activeClass = this.selectedTask?.properties?.task_id === props.task_id ? " active" : "";
            const backendTask = this.backendTasksById.get(props.task_id);
            // one state pill per row (jb ruling 2026-09-19); a row known
            // only from this browser's session log presents its outcome
            const statePill = this.statePillHtml(presentTask(this.taskPresentationInput(props.task_id)))
                + this.reopenFlagPillHtml(backendTask);
            // subtle state dot mirroring the map's validation ring
            const verifState = validationState(backendTask?.status, temporal.status);
            const stateSwatch = {
                validated_present: ["vm-validated-present-swatch", "validated"],
                validated_absent: ["vm-validated-absent-swatch", "validated absent"],
                in_review: ["vm-in-review-swatch", "in review"],
                disputed: ["vm-disputed-swatch", "disputed"],
                stale_validation: ["vm-stale-swatch", "stale validation"],
            }[verifState];
            const stateDot = stateSwatch
                ? `<span class="legend-dot ${stateSwatch[0]}" title="${stateSwatch[1]}"></span>`
                : "";
            return `
                <button class="task-row${activeClass}" type="button" data-task-id="${escapeHtml(props.task_id)}">
                    <span class="task-row-title">
                        ${stateDot}${escapeHtml(props.name || "Unnamed site")}${statePill}
                    </span>
                    ${TARGET_YEARS.length ? statusPillHtml(temporal.status, `${this.targetYear}: `) : ""}
                    <span class="task-row-meta">Priority: ${escapeHtml(props.verification_priority || "unknown")} | ${escapeHtml(cap(props.religion)) || "Unknown"} | ${escapeHtml(props.master_site_id || props.source_record_id || "")}</span>
                    <span class="task-row-meta">${escapeHtml(actionLabel(props.automated_suggested_action))} | ${props.automated_check_count} checks</span>
                </button>
            `;
        }).join("");

        taskList.querySelectorAll(".task-row").forEach(row => {
            row.addEventListener("click", () => this.selectTaskById(row.dataset.taskId));
        });

        if (this.filteredTasks.length > this.visibleLimit) {
            const more = document.createElement("button");
            more.type = "button";
            more.className = "secondary";
            more.textContent = `Show ${Math.min(80, this.filteredTasks.length - this.visibleLimit)} more`;
            more.addEventListener("click", () => {
                this.visibleLimit += 80;
                this.renderTaskList();
            });
            taskList.appendChild(more);
        }
    }

    // the empty list's refresh goes through the card's button so the lock
    // and the status line behave as one handler
    refreshTaskListFromEmpty() {
        const button = document.getElementById("refreshBackendTasksButton");
        if (button && typeof button.click === "function") {
            button.click();
            return;
        }
        this.refreshBackendTasks().then(() => this.applyFilters());
    }

    updateStats() {
        const shown = this.filteredTasks.length;
        const high = this.filteredTasks.filter(feature => feature.properties?.verification_priority === "high").length;
        const present = this.filteredTasks.filter(feature => deriveTargetYearStatus(feature.properties || {}, this.targetYear).status === "present").length;
        const missingLifecycle = this.filteredTasks.filter(feature => hasMissingLifecycleCheck(feature.properties || {})).length;
        document.getElementById("shownCount").textContent = shown.toLocaleString();
        document.getElementById("highCount").textContent = high.toLocaleString();
        document.getElementById("presentCount").textContent = present.toLocaleString();
        document.getElementById("lifecycleNeededCount").textContent = missingLifecycle.toLocaleString();
    }

    featureForTaskId(taskId) {
        const activeFeature = this.tasks.find(feature => feature.properties?.task_id === taskId);
        if (activeFeature) return activeFeature;
        const backendTask = this.backendTasksById.get(taskId);
        return backendTask ? featureFromBackendTask(backendTask) : null;
    }

    selectTaskById(taskId, options = {}) {
        const task = this.featureForTaskId(taskId);
        if (task) {
            this.selectTask(task, false, options);
        }
    }

    selectTask(feature, fromMarker, options = {}) {
        // switching tasks rebuilds the form; confirm before typed work is lost
        const nextTaskId = feature?.properties?.task_id || "";
        if (this.formDirty && this.formDirtyTaskId && this.formDirtyTaskId !== nextTaskId) {
            if (!window.confirm("You have unsaved evidence on the current task. Discard it and open the other task?")) {
                return;
            }
            this.deleteFormSnapshot(this.formDirtyTaskId);
            this.clearGuidedPeriods(this.formDirtyTaskId);
            this.clearFormDirty();
        }
        this.selectedTask = feature;
        const props = feature.properties || {};
        const coordinates = feature.geometry?.coordinates || [];
        const locationAssertion = props.initial_location_assertion
            || this.backendTasksById.get(props.task_id)?.initial_location_assertion;
        const [lng, lat] = coordinates;

        if (!fromMarker && coordinates.length >= 2) {
            if (
                locationAssertion?.mode === "approximate_area"
                && Number.isFinite(locationAssertion.uncertainty_radius_m)
            ) {
                const bounds = L.circle([lat, lng], { radius: locationAssertion.uncertainty_radius_m }).getBounds();
                this.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
            } else {
                this.map.setView([lat, lng], Math.max(this.map.getZoom(), 16));
            }
            const marker = this.markersByTaskId.get(props.task_id);
            if (marker) {
                marker.openPopup();
            }
        }

        this.renderTaskList();
        this.renderNominationList();
        this.renderDetailPreservingForm(feature);
        if (this.backend?.signedIn && props.task_id && !this.latestDraftsByTaskId.has(props.task_id)) {
            this.loadLatestDraftForTask(props.task_id).then(() => {
                if (this.selectedTask?.properties?.task_id === props.task_id) {
                    // async draft load re-renders; keep anything typed meanwhile
                    this.renderDetailPreservingForm(this.selectedTask);
                    if (options.focusDetail) {
                        this.focusDetailPanel();
                    }
                }
            });
        }
        if (options.focusDetail) {
            this.focusDetailPanel();
        }
    }

    async loadLatestDraftForTask(taskId) {
        if (!this.backend?.signedIn || !taskId) return null;
        try {
            const drafts = await this.backend.listTaskEvidence({ taskId, limit: 1 });
            const latestDraft = Array.isArray(drafts) && drafts.length ? drafts[0] : null;
            this.latestDraftsByTaskId.set(taskId, latestDraft);
            const backendTask = this.backendTasksById.get(taskId);
            if (
                latestDraft?.draft_status === "draft"
                && backendTask
                && REVISION_AUTO_ATTACH_STATUSES.has(backendTask.status)
                && latestDraft.evidence_draft_id
            ) {
                this.revisionDraftIdsByTaskId.set(taskId, latestDraft.evidence_draft_id);
            }
            return latestDraft;
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            console.warn("Could not load latest evidence draft:", error);
            return null;
        }
    }

    focusDetailPanel() {
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        panel.scrollTop = 0;
        panel.focus({ preventScroll: true });
        // "start" rather than "nearest": when the sidebar is the scroll
        // container (desktop, and phone assignment mode) "nearest" leaves the
        // panel bottom-aligned with only its heading visible
        panel.scrollIntoView({ block: "start", behavior: "smooth" });
    }

    // the card's route to past add or revise work (jb 2026-09-04): a button
    // on the card, not a list at the top of the sidebar
    pastSubmissionsButtonHtml() {
        const count = (this.myNominationItems || []).length;
        if (!count) return `<p class="past-submissions-none">No past submissions yet.</p>`;
        return `
            <div class="button-row card-actions">
                <button type="button" class="secondary" id="pastSubmissionsButton" aria-expanded="${this.pastSubmissionsOpen ? "true" : "false"}" aria-controls="nominationsPanel">Revise a past submission (${count})</button>
            </div>
        `;
    }

    renderInitialDetail() {
        this.dateFloorTaskKey = null;
        this.setEntryOpen(false);
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        if (ASSIGNMENT_MODE) {
            panel.innerHTML = `
                <h2 data-detail-rest="intro">${this.portalMode === "add" ? "Add / Revise" : "Assigned web workpack"}</h2>
                <div class="${this.backend?.configured ? "pilot-note" : "demo-warning"}" role="${this.backend?.configured ? "note" : "alert"}">
                    ${this.backend?.configured
                        ? this.portalMode === "add"
                            ? `<strong>Add / Revise</strong> drops a pin for a new place, or revises the dot you tapped. Drag the pin onto the building, then confirm.`
                            : RAPID_ASSIGNED_ENTRY
                                ? `Work through <strong>${escapeHtml(ASSIGNMENT_BATCH_ID)}</strong>. For each place, choose one current-status answer, record how you know it, and use <em>Submit for review</em>.`
                                : `Work through <strong>${escapeHtml(ASSIGNMENT_BATCH_ID)}</strong>. Use <em>Save draft</em> while working, <em>Submit unresolved note</em> when useful evidence remains incomplete, and <em>Submit for review</em> when a case is ready for JB.`
                        : `This link points to <strong>${escapeHtml(ASSIGNMENT_BATCH_ID)}</strong>, but this deployment does not yet have the shared backend enabled.`}
                </div>
                <div class="detail-section">
                    <h3>What to check</h3>
                    <div class="disabled-panel">
                        ${this.portalMode === "add"
                            ? `Before nominating, check whether the place is already on the map. Nearby existing records are listed automatically after you confirm a pin location.`
                            : RAPID_ASSIGNED_ENTRY
                            ? `For each assigned place, record what you can confirm at the observation date: whether the place exists and whether it is used for worship. Do not infer worship use from the building alone. ${COUNTRY_CONFIG.targetYears.length ? `Historical target years (${escapeHtml(COUNTRY_CONFIG.targetYears.join(", "))}) stay unassessed here; use` : "Use"} the detailed form for historical or complicated cases.`
                            : `For each assigned case, answer the task question, seek non-OSM evidence where possible, ${COUNTRY_CONFIG.targetYears.length ? `record ${escapeHtml(COUNTRY_CONFIG.targetYears.join(", "))} status, ` : ""}preserve any useful opening or closure dates, and submit unresolved notes for cases that should stay visible but cannot yet be resolved.`}
                    </div>
                </div>
                ${this.portalMode === "add" && this.backend?.configured ? this.pastSubmissionsButtonHtml() : ""}
            `;
            document.getElementById("pastSubmissionsButton")?.addEventListener("click", () => {
                this.setPastSubmissionsOpen(!this.pastSubmissionsOpen);
            });
            return;
        }
        panel.innerHTML = DEMO_MODE ? `
            <h2>Mock entry preview</h2>
            <div class="demo-warning" role="alert">
                Nothing entered here is saved or submitted. Do not enter private or sensitive data.
            </div>
            <div class="detail-section">
                <h3>RA action builder</h3>
                <div class="disabled-panel">
                    Select any task from the list or map to generate a spreadsheet-ready evidence row and review JSON.
                </div>
            </div>
            <div class="detail-section">
                <h3>New or missing sites</h3>
                <button type="button" class="secondary" id="openNominationPanelButton">Open draft nomination form</button>
            </div>
        ` : `
            <h2>Read-only pilot</h2>
            <div class="disabled-panel">
                Select a task to inspect the current record. Entry controls are available only in
                <a href="${escapeHtml(demoUrl())}">demo mode</a>, where nothing is saved or submitted.
            </div>
        `;
        document.getElementById("openNominationPanelButton")?.addEventListener("click", () => {
            this.focusNominationPanel();
        });
    }

    // post-submit (or post-skip) confirmation pane, mirroring the review
    // portal's "decision recorded" return-to-list. the finished task rightly
    // leaves the available list in assignment mode, so the prompt points at
    // the next task rather than the one just closed.
    renderSubmissionRecordedDetail(props, {
        unresolved = false,
        skipped = false,
        corrected = false,
        deduped = false,
        knownHistory = null,
        nomination = false,
        revision = false,
        hasEvidenceFiles = false,
        periodsRecorded = null,
        periodsError = "",
        pendingFiles = null,
        withdrawDraftId = "",
        countryNote = "",
    } = {}) {
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        this.setEntryOpen(false);
        // stage two can still cancel the candidate (jb 2026-09-04): the
        // audited withdraw, offered only for the submission just made
        const canWithdraw = Boolean(!skipped && nomination && withdrawDraftId && props.task_id);
        const periodYears = Array.isArray(periodsRecorded?.result?.derived_years) ? periodsRecorded.result.derived_years : [];
        const periodsLine = periodsRecorded
            ? `Recorded ${periodsRecorded.count} period${periodsRecorded.count === 1 ? "" : "s"}; ${periodYears.length} census-year proposal${periodYears.length === 1 ? "" : "s"}${periodYears.length ? ` (${periodYears.join(", ")})` : ""} await${periodYears.length === 1 ? "s" : ""} reviewer confirmation.`
            : "";
        panel.innerHTML = `
            <h2>${skipped ? "Task skipped" : unresolved ? "Unresolved note submitted" : corrected ? "Correction submitted" : revision ? "Revision submitted for review" : "Submitted for review"}</h2>
            <div class="copy-status" role="status">
                ${escapeHtml(props.name || "Unnamed site")} ${props.task_id ? `(${escapeHtml(props.task_id)})` : ""} —
                ${skipped
                    ? "skipped in the shared backend."
                    : unresolved
                        ? "saved as an unresolved note for review."
                        : deduped
                            ? "this observation was already recorded; nothing was duplicated."
                            : corrected
                                ? "corrected observation submitted for review; the earlier record is kept as superseded."
                                : "saved to the shared backend and submitted for review."}
            </div>
            ${periodsLine ? `<div class="copy-status" role="status">${escapeHtml(periodsLine)}</div>` : ""}
            ${periodsError ? `<div class="pilot-note" role="alert">Your observation is recorded, but the periods were not: ${escapeHtml(periodsError)} Your cards are kept — press <em>Add where and when</em> to record them.</div>` : ""}
            ${countryNote ? `<div class="pilot-note entry-country-note">${escapeHtml(countryNote)}</div>` : ""}
            ${!skipped && props.task_id ? `<div id="confirmAttachmentsBlock" class="attachments-block" hidden></div>` : ""}
            <div class="button-row">
                ${knownHistory ? `<button id="addKnownHistoryButton" class="primary" type="button">Add known history</button>` : ""}
                ${knownHistory && window.PowOccupancy ? `<button id="addOccupancyButton" class="secondary" type="button">Add where and when</button>` : ""}
                ${nomination
                    ? `<button id="nominateAnotherButton" class="${knownHistory ? "secondary" : "primary"}" type="button">Add another place</button>`
                    : `<button id="openNextTaskButton" class="${knownHistory ? "secondary" : "primary"}" type="button">Open next task</button>`}
                ${skipped ? `<button id="undoSkipButton" class="secondary" type="button">Undo skip</button>` : ""}
                ${!skipped && props.task_id ? `<button id="requestOpinionButton" class="secondary" type="button">Request a second opinion</button>` : ""}
                ${canWithdraw ? `<button id="withdrawSubmissionButton" class="secondary" type="button">Cancel this ${revision ? "revision" : "candidate"}</button>` : ""}
                ${periodsError ? "" : `<button id="confirmDoneButton" class="secondary" type="button">Done</button>`}
            </div>
            ${canWithdraw ? `
            <div id="withdrawConfirmRow" class="button-row" hidden>
                <span class="copy-help">Withdraw it from review? It stays in your history as withdrawn.</span>
                <button id="withdrawConfirmButton" class="danger" type="button">Yes, withdraw</button>
                <button id="withdrawKeepButton" class="secondary" type="button">Keep it</button>
            </div>` : ""}
            <div id="confirmPaneStatus" class="copy-status" aria-live="polite"></div>
            <div class="pilot-note" role="note">
                Pick another task from the map or list.${this.filterActiveHint()}
            </div>
        `;
        // leaving this pane forfeits the promised attach step, so each exit
        // button asks first when files were promised or an upload is running
        const guarded = handler => () => {
            if (!this.confirmLeavePendingAttachments()) return;
            handler();
        };
        document.getElementById("openNextTaskButton")?.addEventListener("click", guarded(() => this.openNextAvailableTask()));
        // periods that failed to save stay on this pane for their retry, so
        // the blank placement opens beside it as before
        document.getElementById("nominateAnotherButton")?.addEventListener("click", guarded(() => (periodsError ? this.enterPinMode() : this.nominateAnother())));
        // back to the resting pane, so a waiting map-pin nomination can open
        document.getElementById("confirmDoneButton")?.addEventListener("click", () => this.finishConfirmation());
        document.getElementById("addKnownHistoryButton")?.addEventListener("click", guarded(() => this.renderHistoricalClaimEntry(knownHistory)));
        document.getElementById("addOccupancyButton")?.addEventListener("click", guarded(() => this.renderOccupancyEntry(knownHistory, { restore: Boolean(this.occupancyDraft && this.occupancyDraft.taskId === knownHistory?.taskId) })));
        document.getElementById("undoSkipButton")?.addEventListener("click", () => this.undoSkip(props.task_id));
        // submission-side second-opinion call (jb 2026-09-01): the entry
        // then needs an extra independent reviewer before acceptance
        document.getElementById("requestOpinionButton")?.addEventListener("click", async () => {
            const note = window.prompt("Why should a second reviewer look at this entry? (at least 8 characters)") || "";
            if (!note.trim()) return;
            const statusEl = document.getElementById("confirmPaneStatus");
            const done = document.getElementById("confirmDoneButton");
            if (done) done.disabled = true;
            this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
            try {
                const result = await this.backend.requestAdditionalOpinion({ taskId: props.task_id, note: note.trim() });
                if (statusEl) statusEl.textContent = `Second opinion requested: acceptance now needs ${result.extra_opinions_required} extra independent reviewer decision${result.extra_opinions_required === 1 ? "" : "s"}.`;
            } catch (error) {
                if (statusEl) statusEl.textContent = error.message || "Could not request a second opinion.";
            } finally {
                this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
                if (done) done.disabled = false;
            }
        });
        // photos and documents attach to the task record just created, so a
        // nomination can carry its site photo immediately after submission
        this.pendingEvidenceAttachTaskId = !skipped && nomination && hasEvidenceFiles && props.task_id
            ? props.task_id
            : null;
        if (!skipped && props.task_id) {
            const block = document.getElementById("confirmAttachmentsBlock");
            const files = pendingFiles?.files || [];
            // the files chosen in the form upload now, against the task the
            // save just created, once the block has confirmed storage is on
            // the storage check and the attachment list, and any files waiting
            // for them, count as attachment work until the upload starts
            this.attachmentUploadsQueued = (this.attachmentUploadsQueued || 0) + 1;
            this.initAttachmentsBlock(props, block, { prominent: nomination || files.length > 0 }).then(() => {
                if (files.length && block && !block.hidden) {
                    this.uploadFiles(props.task_id, block, files, pendingFiles.caption || "");
                }
            }).finally(() => {
                this.attachmentUploadsQueued = Math.max((this.attachmentUploadsQueued || 1) - 1, 0);
            });
        }
        if (canWithdraw) {
            const confirmRow = document.getElementById("withdrawConfirmRow");
            document.getElementById("withdrawSubmissionButton")?.addEventListener("click", () => {
                if (confirmRow) confirmRow.hidden = false;
            });
            document.getElementById("withdrawKeepButton")?.addEventListener("click", () => {
                if (confirmRow) confirmRow.hidden = true;
            });
            document.getElementById("withdrawConfirmButton")?.addEventListener("click", () => {
                this.withdrawFreshSubmission(props, { evidenceDraftId: withdrawDraftId, revision });
            });
        }
    }

    // cancels the candidate (or revision) just submitted: the audited
    // withdraw marks its draft withdrawn and the task leaves review; the
    // nomination then leaves the map, the list and the past-submissions
    // count on this device, and the contributor is back on the add card
    async withdrawFreshSubmission(props, { evidenceDraftId, revision = false } = {}) {
        const statusEl = document.getElementById("confirmPaneStatus");
        // Done waits with the others, so the outcome shows on this pane
        const buttons = ["withdrawConfirmButton", "withdrawKeepButton", "withdrawSubmissionButton", "confirmDoneButton"]
            .map(id => document.getElementById(id)).filter(Boolean);
        if (!evidenceDraftId || !this.backend?.configured || !this.backend.signedIn) return;
        if (this.attachmentUploadInFlight) {
            if (statusEl) statusEl.textContent = "Wait for the file upload to finish, then withdraw.";
            return;
        }
        buttons.forEach(button => { button.disabled = true; });
        if (statusEl) statusEl.textContent = "Withdrawing...";
        // counted, so a map-pin link waits until the outcome shows
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            await this.backend.withdrawEvidenceDraft({
                evidenceDraftId,
                reason: `${revision ? "Revision" : "Candidate"} cancelled by its contributor on the confirmation screen.`,
            });
            const taskId = props.task_id;
            this.withdrawnNominationTaskIds.add(taskId);
            this.pendingEvidenceAttachTaskId = null;
            this.manualTasksById.delete(taskId);
            this.backendTasksById.delete(taskId);
            this.latestDraftsByTaskId.delete(taskId);
            this.taskHistoryByTaskId.delete(taskId);
            this.selectedTask = null;
            await this.refreshBackendTasks();
            this.applyFilters();
            this.renderInitialDetail();
            const panel = document.getElementById("detailPanel");
            const note = document.createElement("div");
            note.className = "copy-status";
            note.setAttribute("role", "status");
            note.textContent = `${props.name || "The place"} was withdrawn from review. It stays in your history as withdrawn.`;
            panel?.prepend(note);
            this.focusDetailPanel();
        } catch (error) {
            buttons.forEach(button => { button.disabled = false; });
            if (statusEl) statusEl.textContent = error.message || "Could not withdraw the submission.";
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    // a nominator who said they had photos gets one chance to reconsider
    // before leaving the confirmation pane with nothing attached
    confirmLeavePendingAttachments() {
        if (!this.pendingEvidenceAttachTaskId && !this.attachmentUploadInFlight) return true;
        const message = this.attachmentUploadInFlight
            ? "An upload is still in progress. Leave anyway?"
            : "You said you had photos or documents for this place and none are attached yet. Leave anyway?";
        const leave = window.confirm(message);
        if (leave) this.pendingEvidenceAttachTaskId = null;
        return leave;
    }

    // first task in the current filtered list order — the same
    // this.filteredTasks order the task list renders
    openNextAvailableTask() {
        const next = this.filteredTasks[0];
        if (!next) {
            const status = document.getElementById("confirmPaneStatus");
            if (status) status.textContent = "No more tasks match your filters.";
            return;
        }
        this.selectTaskById(next.properties?.task_id, { focusDetail: true });
    }

    async undoSkip(taskId) {
        const status = document.getElementById("confirmPaneStatus");
        if (!taskId) return;
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in to the shared backend before undoing the skip.";
            return;
        }
        const button = document.getElementById("undoSkipButton");
        // Done waits too, and a map-pin link counts the undo as in flight
        const done = document.getElementById("confirmDoneButton");
        if (button) button.disabled = true;
        if (done) done.disabled = true;
        if (status) status.textContent = "Undoing the skip...";
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            const result = await this.backend.unskipTask({ taskId });
            this.taskHistoryByTaskId.delete(taskId);
            await this.refreshTaskRow(taskId);
            this.applyFilters();
            // land the ra back in the reopened task's detail panel
            this.selectTaskById(result.task_id, { focusDetail: true });
            const copyStatus = document.getElementById("copyStatus");
            if (copyStatus) copyStatus.textContent = "Skip undone. The task is back in progress.";
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            if (button) button.disabled = false;
            if (done) done.disabled = false;
            if (status) status.textContent = `${error.message || "Could not undo the skip."} The task stays skipped.`;
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    // low-prominence issue report: files map problems (duplicates, wrong
    // locations, non-places) as open tasks in the country's ra-issues batch
    issueFormHtml(context, { open = false, flagOnly = false } = {}) {
        const signedIn = Boolean(this.backend?.configured && this.backend.signedIn);
        return `
            <details id="issueReportDetails" class="skip-form issue-form"${open ? " open" : ""}>
                <summary${flagOnly ? "" : ` class="revise-heading"`}>${flagOnly ? "Just flag it — nothing to add" : "Revise this place or report an issue"}</summary>
                <div class="copy-help">
                    Nothing is edited or removed directly: your report opens a review task, and a reviewer decides against sources.
                </div>
                ${signedIn ? "" : `
                    <div class="demo-warning" role="alert">
                        Sign in with Google at the top of this panel to file an issue.
                    </div>
                `}
                <label>
                    What is wrong?
                    <select id="issueTypeSelect">
                        ${selectOptionsHtml(ISSUE_TYPE_OPTIONS, "other")}
                    </select>
                </label>
                <label>
                    Describe the issue (required)
                    <textarea id="issueNoteInput" rows="3" placeholder="What did you notice, and how could a reviewer confirm it?"></textarea>
                </label>
                <label>
                    Source title (optional)
                    <input id="issueSourceTitleInput" type="text">
                </label>
                <label>
                    Source URL (optional)
                    <input id="issueSourceUrlInput" type="url">
                </label>
                <div class="button-row">
                    <button id="issueSubmitButton" class="primary" type="button"${signedIn ? "" : " disabled"}>File issue for review</button>
                    <button id="issueCancelButton" class="secondary" type="button">Close without filing</button>
                </div>
                <div id="issueStatus" class="copy-status" aria-live="polite"></div>
            </details>
        `;
    }

    bindIssueForm(context) {
        const details = document.getElementById("issueReportDetails");
        if (!details) return;
        // remember the open state so async detail re-renders keep the form up
        details.addEventListener("toggle", () => {
            this.issueFormOpenTaskId = details.open ? (context.taskId || "__standalone__") : null;
        });
        document.getElementById("issueSubmitButton")?.addEventListener("click", () => this.submitIssueReport(context));
        document.getElementById("issueCancelButton")?.addEventListener("click", () => {
            details.open = false;
            const status = document.getElementById("issueStatus");
            if (status) status.textContent = "";
        });
    }

    async submitIssueReport(context) {
        const status = document.getElementById("issueStatus");
        const note = (document.getElementById("issueNoteInput")?.value || "").trim();
        if (!note) {
            if (status) status.textContent = "Describe the issue before filing it. Nothing was sent.";
            return;
        }
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in to the shared backend before filing an issue.";
            return;
        }
        if (!Number.isFinite(context.latitude) || !Number.isFinite(context.longitude)) {
            if (status) status.textContent = "This place has no usable coordinates, so the issue cannot be filed from here.";
            return;
        }
        const button = document.getElementById("issueSubmitButton");
        if (button) button.disabled = true;
        if (status) status.textContent = "Filing the issue...";
        // counted, so a map-pin link waits until the issue is filed
        this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;
        try {
            const result = await this.backend.createIssueTask({
                countryCode: COUNTRY_CONFIG.countryCode,
                name: context.name || "Unnamed site",
                issueType: document.getElementById("issueTypeSelect")?.value || "other",
                note,
                latitude: context.latitude,
                longitude: context.longitude,
                siteId: context.siteId || undefined,
                osmId: context.osmId || undefined,
                sourceTitle: (document.getElementById("issueSourceTitleInput")?.value || "").trim() || undefined,
                sourceUrl: (document.getElementById("issueSourceUrlInput")?.value || "").trim() || undefined,
                targetYears: COUNTRY_CONFIG.targetYears.map(Number),
                clientContext: {
                    source: "portal_issue_report",
                    country_code: COUNTRY_CONFIG.countryCode,
                    page_path: window.location.pathname,
                },
            });
            if (status) {
                status.textContent = result.deduped
                    ? `An open issue for this place already exists — your note was added to it (task ${result.task_id}).`
                    : `Issue filed for review (task ${result.task_id}).`;
            }
            // clear the note so a stray second click cannot double-file
            const noteInput = document.getElementById("issueNoteInput");
            if (noteInput) noteInput.value = "";
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            // the form stays open with the error visible; nothing is cleared
            if (status) status.textContent = `${error.message || "Could not file the issue."} Nothing was filed — adjust and try again.`;
        } finally {
            this.entrySubmitsInFlight = Math.max((this.entrySubmitsInFlight || 1) - 1, 0);
            if (button) button.disabled = false;
        }
    }

    // public-map hand-off. ?revise=1&name=..&lat=..&lng=..&osm_type=..&osm_id=..
    // (jb 2026-09-03) opens the revise card for that place, the same one a
    // click on its dot opens, waiting for sign-in where the sidebar is
    // gated. ?report_issue=1 (plus site_id) keeps opening the prefilled
    // standalone issue form; tolerant of missing params — submit
    // validation names anything absent
    maybeOpenIssueDeepLink() {
        const link = deepLinkContextFromParams(SEARCH_PARAMS);
        if (!link) return;
        // a nominate link centres the map only while it is still held (a
        // sign-out during startup retires it) and nothing else owns the view
        const centre = link.mode !== "nominate"
            || (this.pendingDeepLink?.mode === "nominate" && !this.mapPinBusyReason());
        if (link.hasCoords && centre) {
            this.map.setView([link.latitude, link.longitude], Math.max(this.map.getZoom(), 16));
        }
        // revise and nominate links wait for onBackendSignedIn, which
        // applies them after its repaint
        if (link.mode === "revise" || link.mode === "nominate") return;
        const context = {
            taskId: "",
            name: link.name,
            latitude: link.latitude,
            longitude: link.longitude,
            siteId: link.siteId,
            osmId: link.osmId,
        };
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        const hasCoords = link.hasCoords;
        panel.innerHTML = `
            <h2>Report an issue</h2>
            <div class="pilot-note" role="note">
                Reporting an issue for <strong>${escapeHtml(context.name || "an unnamed place")}</strong>${hasCoords ? ` at ${context.latitude.toFixed(5)}, ${context.longitude.toFixed(5)}` : ""}.
            </div>
            ${this.issueFormHtml(context, { open: true })}
        `;
        this.bindIssueForm(context);
        this.focusDetailPanel();
    }

    // opens the pending hand-off, called from onBackendSignedIn only. a
    // revise link opens in assignment mode only once a contributor is signed
    // in, landing in add places where the revise entry lives. a place matched
    // to a loaded task opens that task, as the dot's popup does; otherwise
    // the revise card for the place. a nominate link opens the nomination
    // flow at its point (applyNominateLink)
    applyPendingDeepLink() {
        const link = this.pendingDeepLink;
        if (!link) return;
        // revising and nominating need an account in every mode (r-h4)
        if (!this.backendUser) return;
        // a nominate link checks the client's own sign-in too
        if (link.mode === "nominate" && this.endStaleSignIn()) return;
        this.pendingDeepLink = null;
        if (link.mode === "nominate") {
            this.applyNominateLink(link);
            return;
        }
        if (ASSIGNMENT_MODE) this.setPortalMode("add");
        const feature = {
            type: "Feature",
            properties: { name: link.name, osm_type: link.osmType, osm_id: link.osmId },
            geometry: link.hasCoords ? { type: "Point", coordinates: [link.longitude, link.latitude] } : null,
        };
        const matched = this.matchContextTask(feature, { hasTypedOsmKey: link.hasTypedOsmKey });
        if (matched?.task_id) {
            this.issueFormOpenTaskId = matched.task_id;
            this.selectTaskById(matched.task_id, { focusDetail: true });
        } else {
            this.openContextIssueForm(feature);
        }
    }

    // the nominate branch (brief 3.2, changes 4 and 5). the link holds a
    // request and opens a fresh nomination at its point only when the portal
    // is idle; otherwise it waits in the notice, which names what is in the
    // way. it never discards, replaces, clears or moves anything another
    // activity holds, and never asks the contributor to discard
    applyNominateLink(link) {
        this.mapPinRequest = {
            latitude: link.latitude,
            longitude: link.longitude,
            hasCoords: Boolean(link.hasCoords),
            startedEntry: false,
        };
        this.openMapPinWhenIdle();
    }

    // what keeps the link waiting, or null when the portal is idle. any open
    // entry or revision, a quick photo open or being sent, a submission, an
    // attachment step or a location request in flight, unsaved changes, and
    // (quick-entry lane) an entry or period cards kept on this device
    mapPinBusyReason({ ignorePane = false } = {}) {
        if (this.reviseContext) return "revision";
        if (this.pinMode) return "entry";
        if (this.quickPhoto || this.quickPhotoPicking || this.quickPhotoSendsInFlight > 0) return "photo";
        // any backend call still running (a revision starting, a storage
        // check, a save) counts, whoever started it
        if (this.entrySubmitsInFlight > 0 || this.transportBusy || this.refreshesInFlight > 0 || this.detailLoadsInFlight > 0
            || this.backend?.requestsInFlight > 0) return "submission";
        // the promised-files reminder holds only while its confirmation is
        // mounted; once the contributor has left that pane it is stale
        const reminder = this.pendingEvidenceAttachTaskId && document.getElementById("confirmAttachmentsBlock");
        if (this.attachmentUploadInFlight || this.attachmentUploadsQueued > 0 || this.attachmentRemovalsInFlight > 0
            || reminder || this.attachmentFilesChosen()) return "attachments";
        if (this.locationRequestsInFlight > 0) return "location";
        if (this.formDirty || this.reviewerReplyTyped()) return "unsaved";
        // the work pane must show its resting card: an open task, an issue,
        // known-history or period form, or the confirmation of a finished
        // entry all replace it
        // a task still selected behind the periods receipt is not open work
        const receipt = this.detailPanelRestKind() === "receipt";
        if (!ignorePane && ((this.selectedTask && !receipt) || document.body?.classList?.contains?.("entry-open") || !this.detailPanelAtRest())) return "task";
        if (RAPID_NOMINATION_ENTRY && (this.keptRapidDraft() || this.keptRapidPeriods())) return "saved";
        return null;
    }

    // true while the work pane shows the resting card renderInitialDetail
    // paints (marked data-detail-rest); a page without the pane counts as
    // at rest
    detailPanelAtRest() {
        const panel = document.getElementById("detailPanel");
        if (!panel) return false;
        if (typeof panel.querySelector === "function") return Boolean(panel.querySelector(":scope > h2[data-detail-rest]"));
        return String(panel.innerHTML || "").includes("<h2 data-detail-rest=");
    }

    // which resting card: "intro" (renderInitialDetail) or "receipt" (the
    // periods receipt); "" when the pane is not at rest
    detailPanelRestKind() {
        const panel = document.getElementById("detailPanel");
        if (!panel) return "";
        if (typeof panel.querySelector === "function") return panel.querySelector(":scope > h2[data-detail-rest]")?.getAttribute("data-detail-rest") || "";
        return String(panel.innerHTML || "").match(/<h2 data-detail-rest="([a-z]+)">/)?.[1] || "";
    }

    // an answer to a reviewer typed in the sidebar and not yet sent
    // also text typed into a map popup's form (a reason to reopen an issue)
    reviewerReplyTyped() {
        const inputs = document.querySelectorAll?.("#sessionPanel .comment-reply-input, .leaflet-popup textarea, .leaflet-popup input[type='text']") || [];
        return Array.from(inputs).some(input => String(input?.value || "").trim() !== "");
    }

    // a quick-entry record with something to resume: a pin, or typed values.
    // a record holding only its timestamp is not kept work
    keptRapidDraft() {
        const record = this.readRapidDraft("rapid-pin");
        if (!record) return false;
        const pin = record.pin;
        if (Number.isFinite(pin?.latitude) && Number.isFinite(pin?.longitude)) return true;
        // the saved place fields (name, address, locality) and any value
        // count, defaults included, since a later entry would restore them;
        // only a record written after the form was gone (every value empty)
        // holds nothing
        const filled = value => (typeof value === "string" ? value.trim() !== "" : value === true || (value !== null && typeof value === "object"));
        if (Object.values(record.extra || {}).some(filled)) return true;
        return Object.entries(record.values || {}).some(([name, value]) => (name === "denominationLabelBasis" ? value !== "unknown" && filled(value) : filled(value)));
    }

    // quick-entry period cards that differ from the blank card entering
    // placement writes: any typed field, a second card, a gap answer, the
    // shared source or the chain. an unreadable comparison counts as kept
    keptRapidPeriods() {
        const key = RAPID_PIN_PERIODS_KEY;
        // the tab's own cards and the device copy, which another tab may
        // have written since
        const copies = [this.guidedPeriodsByTaskId?.get(key), this.readGuidedPeriodsStorage(key)];
        return copies.some(held => this.periodsHeldAsWork(held) || this.periodsHeldAsWorkByFields(held));
    }

    periodsHeldAsWork(held) {
        const key = RAPID_PIN_PERIODS_KEY;
        if (!held?.segments?.length) return false;
        // the whole record against a blank one: cards, gap answer, shared
        // source and its switch, and the chain. generated ids, the place key
        // entering placement writes, and timestamps are not entries
        const skip = new Set(["id", "linkId", "submissionId", "saved_at", "placeKey", "referenceDate", "loadedFrom", "moreOpen"]);
        const norm = value => {
            if (Array.isArray(value)) return value.map(norm);
            if (value && typeof value === "object") {
                return Object.keys(value).sort()
                    .filter(name => !skip.has(name))
                    .map(name => [name, norm(value[name])])
                    .filter(([, inner]) => inner !== "" && inner !== null && inner !== undefined && inner !== false
                        && !(Array.isArray(inner) && inner.length === 0));
            }
            return value;
        };
        try {
            // a blank card's as-of date is the observation date it inherited,
            // stored with the record; a record without it (written before)
            // and a typed date compare as work
            const referenceDate = held.referenceDate || this.guidedReferenceDate(key);
            const blank = {
                segments: [this.occupancyBlankSegment({ referenceDate, referenceDateFromParent: true })],
                gapAnswer: "",
                gapNote: "",
                sameSource: this.guidedPeriodsDefaultSameSource(key),
                provenance: this.occupancyBlankProvenance(),
                chain: window.PowFunctionChain ? window.PowFunctionChain.blankChain() : null,
            };
            const record = {
                segments: held.segments,
                gapAnswer: held.gapAnswer || "",
                gapNote: held.gapNote || "",
                sameSource: held.sameSource === undefined ? blank.sameSource : held.sameSource !== false,
                provenance: held.provenance || blank.provenance,
                chain: held.chain || blank.chain,
            };
            return JSON.stringify(norm(record)) !== JSON.stringify(norm(blank));
        } catch (error) {
            return true;
        }
    }

    // the earlier, field-by-field comparison, kept as a second test: either
    // reading kept work keeps the link waiting
    periodsHeldAsWorkByFields(held) {
        const key = RAPID_PIN_PERIODS_KEY;
        if (!held?.segments?.length) return false;
        if (held.segments.length > 1 || held.gapAnswer || held.gapNote) return true;
        if (held.chain && window.PowFunctionChain?.chainTouched?.(held.chain)) return true;
        // ids the renderer assigns (the card's and its link's) are not entries
        const filled = value => {
            const { id, linkId, moreOpen, ...rest } = value || {};
            return JSON.stringify(Object.keys(rest).sort()
                .filter(name => rest[name] !== "" && rest[name] !== null && rest[name] !== undefined && rest[name] !== false)
                .map(name => [name, rest[name]]));
        };
        try {
            const referenceDate = held.referenceDate || this.guidedReferenceDate(key);
            const blank = this.occupancyBlankSegment({ referenceDate, referenceDateFromParent: true });
            if (filled(held.segments[0]) !== filled(blank)) return true;
            if (held.provenance && filled(held.provenance) !== filled(this.occupancyBlankProvenance())) return true;
            return false;
        } catch (error) {
            return true;
        }
    }

    // a file chosen in the work pane but not yet added, or a caption typed
    // in an attachments block
    attachmentFilesChosen() {
        const files = document.querySelectorAll?.('#detailPanel input[type="file"]') || [];
        if (Array.from(files).some(input => input?.files?.length > 0)) return true;
        const captions = document.querySelectorAll?.("#detailPanel .attachment-caption-input") || [];
        return Array.from(captions).some(input => String(input?.value || "").trim() !== "");
    }

    // opens the waiting request when nothing is in the way; otherwise the
    // notice names what is
    openMapPinWhenIdle() {
        const request = this.mapPinRequest;
        if (!request) return;
        if (!ASSIGNMENT_MODE) {
            this.renderMapPinNotice("standard_portal");
            return;
        }
        // every opening path checks the session: an expired one holds the
        // request behind sign-in
        if (!this.backendUser || this.endStaleSignIn()) {
            if (!this.backendUser) this.holdMapPinRequestForSignIn();
            return;
        }
        const busy = this.mapPinBusyReason();
        if (busy) {
            this.renderMapPinNotice("waiting", busy);
            return;
        }
        // idle: the mode change has nothing to ask about and nothing to
        // resume; if it opened something after all (a draft written since the
        // check), the link waits
        this.setPortalMode("add");
        if (this.portalMode !== "add" || this.pinMode || this.quickPhoto) {
            this.renderMapPinNotice("waiting", this.mapPinBusyReason() || "unavailable");
            return;
        }
        if (request.hasCoords) {
            this.map.setView([request.latitude, request.longitude], Math.max(this.map.getZoom(), PIN_MIN_PLACEMENT_ZOOM));
        }
        this.enterPinMode();
        if (request.hasCoords) this.placePin(L.latLng(request.latitude, request.longitude));
        // the request has started an entry only once that entry is open with
        // its pin; otherwise it keeps waiting in the notice
        if (!this.pinMode || (request.hasCoords && !this.pinMarker)) {
            this.renderMapPinNotice("waiting", "unavailable");
            return;
        }
        request.startedEntry = true;
        this.renderMapPinNotice(null);
    }

    // the notice's address for a page outside assignment mode: this address
    // without full and batch, so the point is carried to the standard portal
    standardPortalHref() {
        const params = new URLSearchParams(window.location.search);
        for (const name of ["full", "batch"]) params.delete(name);
        const query = params.toString();
        return `${window.location.pathname}${query ? `?${query}` : ""}`;
    }

    // one notice, in the sidebar outside the detail panel so repaints leave
    // it be. kind is "waiting" (with the reason from mapPinBusyReason),
    // "standard_portal" (the page is not in assignment mode) or null to hide
    // it. built with DOM nodes and textContent, never innerHTML
    renderMapPinNotice(kind, reason = null) {
        const notice = document.getElementById("mapPinNotice");
        const reasonText = `${MAP_PIN_WAIT_REASONS[reason] || MAP_PIN_WAIT_REASONS.unavailable} It opens when you press Nominate at the map pin with nothing else open.`;
        // a waiting notice shown again only changes its reason, in place, so
        // a keyboard user stays on the button they pressed
        const update = kind === "waiting" && this.mapPinNoticeKind === "waiting" && this.mapPinReasonNode && notice && !notice.hidden;
        this.mapPinNoticeKind = kind || null;
        this.mapPinNoticeReason = kind === "waiting" ? reason : null;
        if (!notice) return;
        if (update) {
            this.mapPinReasonNode.textContent = reasonText;
            if (reason) notice.setAttribute("data-reason", reason);
            return;
        }
        this.mapPinReasonNode = null;
        notice.textContent = "";
        if (!kind) {
            notice.hidden = true;
            return;
        }
        notice.setAttribute("data-kind", kind);
        if (reason) notice.setAttribute("data-reason", reason);
        const append = (tag, text) => {
            const node = document.createElement(tag);
            node.textContent = text;
            notice.appendChild(node);
            return node;
        };
        if (kind === "standard_portal") {
            append("span", "Nominations from the map open in the ");
            const anchor = append("a", "standard portal");
            anchor.setAttribute("href", this.standardPortalHref());
            // a new tab, so nothing open on this page is left behind
            anchor.setAttribute("target", "_blank");
            anchor.setAttribute("rel", "noopener");
            append("span", " (opens in a new tab).");
        } else {
            const request = this.mapPinRequest;
            append("span", request?.hasCoords
                ? `A nomination from the map is waiting at (${request.latitude.toFixed(5)}, ${request.longitude.toFixed(5)}). `
                : "A nomination from the map is waiting; the link held no usable location. ");
            this.mapPinReasonNode = append("span", reasonText);
            const nominate = append("button", "Nominate at the map pin");
            nominate.setAttribute("type", "button");
            nominate.addEventListener("click", () => this.nominateAtMapPin());
            const dismiss = append("button", "Dismiss");
            dismiss.setAttribute("type", "button");
            // dismissing releases the request; nothing else is touched
            dismiss.addEventListener("click", () => this.releaseMapPinRequest());
        }
        notice.hidden = false;
    }

    // the client signs itself out when a call finds the token expired, and a
    // few such calls leave the portal's cached user in place. before a held
    // or waiting nomination acts, the two are reconciled: a client that is
    // no longer signed in ends the portal's sign-in too, and the repaint
    // shows the sign-in card with the request held behind it. true when it
    // ended a stale sign-in
    endStaleSignIn() {
        if (!this.backendUser) return false;
        // a token past its expiry is stale too: a failed silent renewal leaves
        // it in place until the next backend call
        const expiresAt = Number(this.backend?.authExpiresAt) || 0;
        const expired = expiresAt > 0 && Date.now() >= expiresAt;
        if (this.backend?.signedIn !== false && !expired) return false;
        // the client lets go of the expired session too (not a deliberate
        // sign-out), so nothing keeps calling the backend with it
        this.backend?.signOut?.();
        this.backendUser = null;
        this.backendLastError = "Your session expired. Sign in again.";
        this.renderBackendPanel();
        this.holdMapPinRequestForSignIn();
        return true;
    }

    // signed out with a request still waiting (an expired session; a
    // deliberate sign-out has already released it): the request goes back
    // behind sign-in as a held link, so the sign-in card names its point
    // again, onBackendSignedIn applies it after the next sign-in, and the
    // notice, whose button could otherwise open placement while signed out,
    // is hidden. an entry the request has already started stays as it is
    holdMapPinRequestForSignIn() {
        const request = this.mapPinRequest;
        if (!request || request.startedEntry) return;
        if (!this.pendingDeepLink) {
            this.pendingDeepLink = {
                mode: "nominate",
                latitude: request.latitude,
                longitude: request.longitude,
                hasCoords: request.hasCoords,
            };
        }
        this.mapPinRequest = null;
        this.renderMapPinNotice(null);
    }

    // the link is used up: its parameters leave the address, the request is
    // forgotten and the notice is hidden (brief 3.2, change 6)
    releaseMapPinRequest() {
        this.retireMapPinParams();
        this.mapPinRequest = null;
        this.renderMapPinNotice(null);
    }

    // the notice's button checks the sign-in and then opens the request if
    // the portal is idle; otherwise the notice names what is in the way and
    // nothing changes
    nominateAtMapPin() {
        const request = this.mapPinRequest;
        if (!request) return;
        // open work comes first: the button never sends the contributor to
        // sign in again over it, since the sign-in repaints the work pane
        const busy = ASSIGNMENT_MODE && this.backendUser ? this.mapPinBusyReason() : null;
        if (busy) {
            this.renderMapPinNotice("waiting", busy);
            return;
        }
        // nominating needs an account, as the held link does (r-h4); the
        // client's own state counts, since it signs out on an expired token
        if (this.endStaleSignIn()) return;
        if (!this.backendUser) {
            this.holdMapPinRequestForSignIn();
            return;
        }
        this.openMapPinWhenIdle();
    }

    focusNominationPanel() {
        const panel = document.getElementById("nominationPanel");
        const details = document.getElementById("nominationDetails");
        if (!panel) return;
        if (details) details.open = true;
        panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
        const firstInput = panel.querySelector("select, input, textarea, button");
        firstInput?.focus({ preventScroll: true });
    }

    backendTaskForProps(props) {
        return props?.task_id ? this.backendTasksById.get(props.task_id) : null;
    }

    taskCanRevise(taskId) {
        const backendTask = this.backendTasksById.get(taskId);
        return Boolean(backendTask && REVISION_ELIGIBLE_STATUSES.has(backendTask.status));
    }

    taskIsRevisionMode(taskId) {
        return this.revisionDraftIdsByTaskId.has(taskId);
    }

    // which form a task's detail shows: assigned tasks follow the country's
    // batch design; nominations use the rapid pure-entry form wherever the
    // server's intake registry allows it (jb 2026-08-31)
    taskUsesRapidForm(props) {
        if (RAPID_ASSIGNED_ENTRY) return true;
        if (!(RAPID_NOMINATION_ENTRY && isNominationProps(props))) return false;
        // a nomination already holding guided evidence stays on the guided
        // form: the rapid form must never hide or overwrite a guided draft
        // (mirrors the read-only branch's contract check)
        const taskId = props?.task_id;
        const latest = taskId ? this.latestDraftForTask(taskId) : null;
        const draftLoaded = taskId ? this.latestDraftsByTaskId.has(taskId) : false;
        return !draftLoaded || !latest || latest.observation_contract_version === "rapid_current_v1";
    }

    taskIsReadOnly(taskId) {
        const backendTask = this.backendTasksById.get(taskId);
        if (!ASSIGNMENT_MODE || !backendTask) return false;
        if (RAPID_ANY_ENTRY && this.rapidCorrectionTaskIds.has(taskId)) return false;
        return READ_ONLY_ASSIGNMENT_STATUSES.has(backendTask.status) && !this.taskIsRevisionMode(taskId);
    }

    // a task whose latest evidence is a rapid observation by the signed-in
    // observer: the server accepts a correction only from that author while
    // the task awaits review (needs_review, unresolved_note, changes_requested)
    taskCanCorrectRapid(taskId) {
        const backendTask = this.backendTasksById.get(taskId);
        const draft = this.latestDraftForTask(taskId);
        return Boolean(
            RAPID_ANY_ENTRY
            && backendTask
            && REVISION_ELIGIBLE_STATUSES.has(backendTask.status)
            && draft?.observation_contract_version === "rapid_current_v1"
            && draft.created_by === this.backendUser?._id
        );
    }

    // historical claims may follow either supported evidence contract, but
    // only while the parent submission remains active and only for its author.
    taskCanAddHistory(taskId) {
        const backendTask = this.backendTasksById.get(taskId);
        const draft = this.latestDraftForTask(taskId);
        const supportedParent = draft?.observation_contract_version === "rapid_current_v1"
            || draft?.observation_contract_version === "guided_observation_v1";
        return Boolean(
            HISTORICAL_CLAIM_ENTRY
            && backendTask
            && REVISION_ELIGIBLE_STATUSES.has(backendTask.status)
            && supportedParent
            && ["submitted", "unresolved_note"].includes(draft?.draft_status)
            && draft.created_by === this.backendUser?._id
        );
    }

    historicalClaimContext(props, draft, nomination = false) {
        const parentDate = (draft?.source_date_or_capture_date || "").trim();
        return {
            taskId: props.task_id,
            parentEvidenceDraftId: draft.evidence_draft_id,
            taskName: props.name || "Unnamed site",
            referenceDate: parentDate || window.PowRapidEntry.localIsoDate(),
            referenceDateFromParent: Boolean(parentDate),
            nomination,
        };
    }

    // periods attach to the same parent as known history, under the same
    // author-and-status rule; the site card offers them wherever it offers
    // history (brief section 5, second route)
    taskCanAddOccupancy(taskId) {
        return Boolean(window.PowOccupancy) && this.taskCanAddHistory(taskId);
    }

    // the "nominate another" buttons after a submission: a map-pin link that
    // is waiting opens at its own point once the finished work has left the
    // pane; otherwise, or if anything is still in the way, a blank placement
    // opens as before
    nominateAnother() {
        const request = this.mapPinRequest;
        if (request && !request.startedEntry) {
            // an ended session puts the request behind sign-in and opens
            // nothing
            if (!this.backendUser || this.endStaleSignIn()) {
                if (!this.backendUser) this.holdMapPinRequestForSignIn();
                return;
            }
            // the finished pane is left only when it is all that stands in
            // the way: chosen files, a retry, a request or save in flight and
            // the rest keep it mounted, and the blank placement opens beside
            // it as before
            if (!this.mapPinBusyReason({ ignorePane: true })) {
                this.selectedTask = null;
                this.issueFormOpenTaskId = null;
                this.renderInitialDetail();
                this.openMapPinWhenIdle();
                // opened, or the session ended between the checks: nothing more
                if (this.pinMode || !this.backendUser) return;
            }
        }
        this.enterPinMode();
    }

    // any field in the work pane changed from how it was drawn (an issue
    // note, its source title or link, the issue type, a tick box), since
    // not all of them mark the form dirty
    detailPaneTextTyped() {
        const fields = Array.from(document.querySelectorAll?.("#detailPanel textarea, #detailPanel input, #detailPanel select") || []);
        return fields.some(field => {
            if (!field || field.readOnly || field.disabled) return false;
            const type = String(field.type || "").toLowerCase();
            if (["button", "submit", "reset", "hidden", "file"].includes(type)) return false;
            if (type === "checkbox" || type === "radio") return Boolean(field.checked) !== Boolean(field.defaultChecked);
            if (field.tagName === "SELECT" || type.startsWith("select")) {
                // with no option marked selected the browser shows the first
                const options = Array.from(field.options || []);
                const drawn = options.findIndex(option => option.defaultSelected);
                const current = options.findIndex(option => option.selected);
                return current !== (drawn >= 0 ? drawn : 0);
            }
            return String(field.value || "") !== String(field.defaultValue || "");
        });
    }

    // "Back to the map" on a task opened in Add / Revise: unsaved changes are
    // asked about, then the same checks as Done
    leaveTaskView() {
        // anything still running for this place (a filing, a save, any
        // backend call) settles on this pane first
        if (this.entrySubmitsInFlight > 0 || this.transportBusy || this.refreshesInFlight > 0
            || this.detailLoadsInFlight > 0 || this.backend?.requestsInFlight > 0) {
            const status = document.getElementById("taskBackStatus");
            if (status) status.textContent = "Wait for the current step to finish, then go back to the map.";
            return false;
        }
        const changed = this.formDirty || this.detailPaneTextTyped();
        if (changed && !window.confirm("Leave this place without saving your changes?")) return false;
        // the edits the contributor chose to leave go with the pane, as when
        // another task is opened over them, so reopening the place does not
        // bring them back
        const discardTaskId = changed ? (this.formDirtyTaskId || this.selectedTask?.properties?.task_id || "") : "";
        if (!this.finishConfirmation()) return false;
        if (discardTaskId) {
            this.deleteFormSnapshot(discardTaskId);
            this.clearGuidedPeriods(discardTaskId);
        }
        this.clearFormDirty();
        return true;
    }

    // Done on a submission's confirmation: back to the resting pane. files or
    // a caption chosen and not yet added are asked about first, before the
    // promised-files question, which forgets its reminder once answered
    finishConfirmation() {
        // a withdrawal, undo or request, a queued upload or a removal still
        // running shows its outcome on this pane first
        if (this.detailLoadsInFlight > 0 || this.attachmentUploadsQueued > 0 || this.attachmentRemovalsInFlight > 0 || this.attachmentUploadInFlight) {
            const statusEl = document.getElementById("confirmPaneStatus") || document.getElementById("taskBackStatus");
            if (statusEl) statusEl.textContent = "Wait for the current step to finish, then try again.";
            return false;
        }
        if (this.attachmentFilesChosen()
            && !window.confirm("Leave without adding the chosen files? They have not been uploaded.")) return false;
        // the promised-files question belongs to the confirmation that made
        // the promise; on another pane the reminder is stale
        if (document.getElementById("confirmAttachmentsBlock") && !this.confirmLeavePendingAttachments()) return false;
        this.selectedTask = null;
        this.issueFormOpenTaskId = null;
        this.renderInitialDetail();
        return true;
    }

    // the second route into the periods pane: from a recorded place's site
    // card (popup or detail) rather than the post-submission pane. the ra's
    // periods already recorded for this parent load into the cards, because
    // a new submission replaces the earlier set rather than adding to it.
    // counted while it loads, so a map-pin link waits for the form it opens
    async openOccupancyFromRecord(props) {
        this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;
        try {
            return await this.loadOccupancyFromRecord(props);
        } finally {
            this.detailLoadsInFlight = Math.max((this.detailLoadsInFlight || 1) - 1, 0);
        }
    }

    async loadOccupancyFromRecord(props) {
        const taskId = props?.task_id || "";
        if (!taskId || !window.PowOccupancy) return;
        this.map?.closePopup();
        if (!this.latestDraftsByTaskId.has(taskId)) await this.loadLatestDraftForTask(taskId);
        if (!this.taskCanAddOccupancy(taskId)) {
            const status = document.getElementById("copyStatus");
            if (status) status.textContent = "Periods can be recorded only by the author of this place's submitted evidence while it awaits review.";
            return;
        }
        const draft = this.latestDraftForTask(taskId);
        const context = { ...this.historicalClaimContext(props, draft, isNominationProps(props)), fromRecord: true };
        let rows = [];
        let loadNote = "";
        try {
            rows = (await this.backend.listTaskOccupancies({ taskId })) || [];
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
                return;
            }
            loadNote = "Your earlier periods could not be loaded; saving now would replace them. Reload the portal before recording.";
        }
        const mine = rows
            .filter(row => row.claim_status === "submitted"
                && row.parent_evidence_draft_id === draft.evidence_draft_id
                && row.created_by === this.backendUser?._id)
            .sort((a, b) => a.segment_index - b.segment_index);
        if (!mine.length) {
            this.occupancyDraft = null;
            this.renderOccupancyEntry(context, loadNote ? { statusMessage: loadNote } : {});
            return;
        }
        this.occupancyDraft = {
            taskId,
            context,
            submissionId: window.PowRapidEntry.secureSubmissionId(),
            segments: restoreCardProvenance(restoreCardSources(applyLinkRows(mine.map(row => {
                const segment = window.PowOccupancy.segmentFromRow(row);
                segment.locationSummary = segment.location ? this.occupancyLocationSummary(segment.location) : "";
                return segment;
            }), await this.occupancyLinkRows(draft.evidence_draft_id, mine)), mine), mine),
            provenance: window.PowOccupancy.provenanceFromRow(mine[0]),
        };
        this.renderOccupancyEntry(context, {
            restore: true,
            statusMessage: `Your ${mine.length} recorded period${mine.length === 1 ? "" : "s"} ${mine.length === 1 ? "is" : "are"} loaded. Saving records the whole set again and replaces the earlier set for review.`,
        });
    }

    // one line naming a card's distinct location, from its assertion
    occupancyLocationSummary(assertion) {
        const at = `${Number(assertion.latitude).toFixed(5)}, ${Number(assertion.longitude).toFixed(5)}`;
        if (assertion.mode !== "approximate_area") return `Building at ${at}.`;
        const radius = Number(assertion.uncertainty_radius_m);
        const grade = window.PowLocationAssertion
            ? window.PowLocationAssertion.gradeLabel({ mode: "approximate_area", uncertaintyRadiusM: radius })
            : "approximate";
        return `${grade.charAt(0).toUpperCase()}${grade.slice(1)} area within ${radius >= 1000 ? `${radius / 1000} km` : `${radius} m`} of ${at}.`;
    }

    startRapidCorrection(props) {
        const taskId = props?.task_id || "";
        if (!taskId || !this.taskCanCorrectRapid(taskId)) return;
        this.rapidCorrectionTaskIds.add(taskId);
        this.renderDetail(this.featureForTaskId(taskId) || this.selectedTask);
        this.focusDetailPanel();
    }

    cancelRapidCorrection(props) {
        const taskId = props?.task_id || "";
        this.rapidCorrectionTaskIds.delete(taskId);
        this.clearFormDirty();
        this.renderDetail(this.featureForTaskId(taskId) || this.selectedTask);
    }

    // the audited "delete": withdraws the recorded draft from review while
    // the row stays in the task history, and the task returns to the ra
    async withdrawRapidDraft(props) {
        const taskId = props?.task_id || "";
        const draft = taskId ? this.latestDraftForTask(taskId) : null;
        const status = document.getElementById("copyStatus");
        if (!draft?.evidence_draft_id || !this.backend?.configured || !this.backend.signedIn) return;
        if (!window.confirm("Delete this draft? It is withdrawn from review but stays in the audit history.")) return;
        const button = document.getElementById("withdrawDraftButton");
        if (button) button.disabled = true;
        try {
            await this.backend.withdrawEvidenceDraft({ evidenceDraftId: draft.evidence_draft_id });
            this.rapidCorrectionTaskIds.delete(taskId);
            this.latestDraftsByTaskId.delete(taskId);
            this.taskHistoryByTaskId.delete(taskId);
            this.clearFormDirty();
            await this.refreshTaskRow(taskId);
            this.applyFilters();
            this.renderDetail(this.featureForTaskId(taskId) || this.selectedTask);
            this.focusDetailPanel();
        } catch (error) {
            if (button) button.disabled = false;
            if (status) status.textContent = error.message || "Could not delete the draft.";
        }
    }

    // starts a revision for the selected task through the same server
    // mutation as the changes-requested panel: the server clones the active
    // submission into an editable draft, applies the per-status transition,
    // and records a task event, so every revision start reaches
    // reviews:feedbackLoopMetrics rather than only the changes_requested ones.
    async startSubmissionRevision(props) {
        const taskId = props?.task_id || "";
        if (!taskId || !this.taskCanRevise(taskId) || !this.backend?.signedIn) return;
        const button = document.getElementById("reviseSubmissionButton");
        if (button) {
            button.disabled = true;
            button.textContent = "Starting revision...";
        }
        try {
            const result = await this.backend.reviseEvidenceDraft({ taskId });
            this.revisionDraftIdsByTaskId.set(taskId, result.evidence_draft_id);
            this.latestDraftsByTaskId.delete(taskId);
            await this.refreshTaskRow(taskId);
            await this.loadLatestDraftForTask(taskId);
            this.renderDetail(this.featureForTaskId(taskId) || this.selectedTask);
            const status = document.getElementById("copyStatus");
            if (status) {
                status.textContent = "Revision started. Save a revision draft while working, then submit the revision for review when ready.";
            }
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            if (button) {
                button.disabled = false;
                button.textContent = "Revise submission";
            }
            const status = document.getElementById("copyStatus");
            if (status) {
                status.textContent = `${error.message || "Could not start a revision."} Nothing was changed.`;
            }
        }
    }

    // the selected task's state under its heading, from the same input as
    // its list row; the hint follows in muted prose
    detailStateHtml(taskId) {
        const presented = presentTask(this.taskPresentationInput(taskId));
        if (!presented.label) return "";
        const backendTask = this.backendTasksById.get(taskId);
        return `<div class="detail-state">${this.statePillHtml(presented)}${this.reopenFlagPillHtml(backendTask)}${presented.hint ? `<span class="muted">${escapeHtml(presented.hint)}</span>` : ""}</div>${this.reopenFlagDetailHtml(backendTask)}`;
    }

    backendStatusHtml(props) {
        if (!this.backend?.configured) return "";
        const backendTask = this.backendTaskForProps(props);
        if (!this.backendUser) {
            return `
                <div class="pilot-note">
                    Sign in from the sidebar to save this task directly to the shared review backend.
                </div>
            `;
        }
        if (!backendTask) {
            return `
                <div class="demo-warning" role="alert">
                    This task is not in Convex yet. Ask JB to seed the current task batch before saving evidence here.
                </div>
            `;
        }
        return "";
    }

    // mark the evidence form as carrying unsaved typed work for a task
    markFormDirty(taskId) {
        this.formDirty = true;
        this.formDirtyTaskId = taskId || this.selectedTask?.properties?.task_id || null;
    }

    clearFormDirty() {
        this.formDirty = false;
        this.formDirtyTaskId = null;
    }

    // ---- typed-but-unsaved guided entries, kept on this device ----
    // the in-memory map is the working copy; the device copy is what a
    // reload mid-entry comes back to (jb 2026-09-05)

    formSnapshotStorageKey(taskId) {
        return `powFormSnapshot:${COUNTRY_CONFIG.countryCode}:${taskId}`;
    }

    setFormSnapshot(taskId, snapshot) {
        this.formSnapshotsByTaskId.set(taskId, snapshot);
        try {
            window.localStorage.setItem(this.formSnapshotStorageKey(taskId), JSON.stringify({ saved_at: Date.now(), snapshot }));
        } catch (error) {
            // private windows or blocked storage keep the snapshot in memory only
        }
    }

    getFormSnapshot(taskId) {
        if (!taskId) return undefined;
        if (this.formSnapshotsByTaskId.has(taskId)) return this.formSnapshotsByTaskId.get(taskId);
        try {
            const raw = window.localStorage.getItem(this.formSnapshotStorageKey(taskId));
            const record = raw ? JSON.parse(raw) : null;
            if (record?.snapshot && typeof record.snapshot === "object") {
                this.formSnapshotsByTaskId.set(taskId, record.snapshot);
                return record.snapshot;
            }
        } catch (error) {
            // unreadable storage: nothing to restore
        }
        return undefined;
    }

    deleteFormSnapshot(taskId) {
        this.formSnapshotsByTaskId.delete(taskId);
        try {
            window.localStorage.removeItem(this.formSnapshotStorageKey(taskId));
        } catch (error) {
            // nothing to clear when storage is unavailable
        }
    }

    clearFormSnapshots() {
        this.formSnapshotsByTaskId.clear();
        try {
            const prefix = this.formSnapshotStorageKey("");
            const keys = [];
            for (let index = 0; index < window.localStorage.length; index += 1) {
                const key = window.localStorage.key(index);
                if (key && key.startsWith(prefix)) keys.push(key);
            }
            keys.forEach(key => window.localStorage.removeItem(key));
        } catch (error) {
            // nothing to clear when storage is unavailable
        }
    }

    // snapshot the typed form as a draft-shaped object so applyDraftToForm
    // can reapply it after a programmatic rebuild
    snapshotFormForTask(taskId) {
        if (!taskId || !document.getElementById("raActionSelect")) return;
        const values = this.currentFormValues();
        this.setFormSnapshot(taskId, {
            observation_contract_version: this.observationContractVersionFor(values),
            action: values.action,
            target_year_statuses: values.targetYearStatuses,
            target_year_confidence: values.targetYearConfidence,
            source_type: values.sourceType,
            existence_status: values.existenceStatus,
            worship_use_status: values.rawWorshipUseStatus,
            assessment_confidence: values.assessmentConfidence,
            match_confidence: values.matchConfidence,
            geocoding_confidence: values.geocodingConfidence,
            provider: values.sourceProvider,
            source_title: values.sourceTitle,
            source_date_or_capture_date: values.sourceDate,
            address_raw: values.addressRaw,
            locality_raw: values.localityRaw,
            address_change_note: values.addressNote,
            lifecycle_event: values.lifecycleEvent,
            lifecycle_date: values.lifecycleDate,
            lifecycle_date_precision: values.lifecycleDatePrecision,
            lifecycle_note: values.lifecycleNote,
            change_class: values.changeClass,
            source_url_or_file: values.sourceUrl,
            related_ids_or_note: values.relatedIds,
            denomination_or_tradition_raw: values.denominationRaw,
            denomination_label_basis: values.denominationLabelBasis,
            denomination_relation: values.denominationRelation,
            privacy_flag: values.privacyFlag,
            evidence_note: values.note,
            interpretation_note: values.interpretationNote,
            uncertainty_note: values.uncertaintyNote,
            target_year_entry_reason: values.yearGridReason,
            pending_occupancy_cards: this.guidedPeriodsSnapshot(taskId),
        });
    }

    // re-render the detail panel without losing typed-but-unsaved values;
    // use for same-task programmatic rebuilds (year change, refresh, sign-in)
    renderDetailPreservingForm(feature) {
        const taskId = feature?.properties?.task_id;
        if (
            RAPID_ANY_ENTRY
            && taskId
            && this.formDirty
            && this.formDirtyTaskId === taskId
            && document.getElementById("taskRapidCurrentForm")
        ) {
            return;
        }
        if (taskId && this.formDirty && this.formDirtyTaskId === taskId) {
            this.snapshotFormForTask(taskId);
        }
        this.renderDetail(feature);
    }

    // cmd/ctrl+enter submits the open evidence form; plain "n" on the
    // confirmation pane opens the next task when no field has focus
    handleGlobalKeydown(event) {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            const withinForm = event.target?.closest?.(".review-form");
            if (!withinForm) return;
            // the shortcut always means submit, never newline: prevent the
            // textarea default even while the in-flight save has it locked
            event.preventDefault();
            const submitButton = document.getElementById("submitReviewButton");
            if (submitButton && !submitButton.disabled) {
                submitButton.click();
            }
            return;
        }
        if (event.key === "n" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const tag = (document.activeElement?.tagName || "").toLowerCase();
            if (tag === "input" || tag === "select" || tag === "textarea") return;
            const nextButton = document.getElementById("openNextTaskButton");
            if (nextButton) {
                event.preventDefault();
                nextButton.click();
            }
        }
    }

    renderDetail(feature) {
        this.dateFloorTaskKey = null;
        const props = { ...(feature.properties || {}) };
        const coordinates = feature.geometry?.coordinates || [];
        const locationAssertion = props.initial_location_assertion
            || this.backendTasksById.get(props.task_id)?.initial_location_assertion;
        const locationIsApproximate = locationAssertion?.mode === "approximate_area";
        props.google_maps_url = mapUrlForCoordinates(coordinates) || props.google_maps_url || "";
        props.street_view_url = streetViewUrlForCoordinates(coordinates) || props.street_view_url || "";
        const checks = props.automated_checks || [];
        const searches = props.search_queries || {};
        // issue reports need the point itself, not the task state
        const issueContext = {
            taskId: props.task_id || "",
            name: props.name || "",
            latitude: Number(coordinates[1]),
            longitude: Number(coordinates[0]),
            siteId: props.master_site_id || undefined,
            osmId: props.osm_id || undefined,
        };
        const panel = document.getElementById("detailPanel");
        if (!panel) return;

        panel.innerHTML = `
            <h2>${escapeHtml(props.name || "Unnamed site")}</h2>
            ${ASSIGNMENT_MODE && this.portalMode === "add" ? `<div class="button-row"><button id="taskBackToMapButton" type="button" class="secondary">Back to the map</button><span id="taskBackStatus" class="copy-status" aria-live="polite"></span></div>` : ""}
            ${this.detailStateHtml(props.task_id)}
            ${this.backendStatusHtml(props)}
            ${INTAKE_ENABLED ? this.workflowStepsHtml("inspect") : ""}

            <div class="detail-section">
                ${this.siteTaskBriefHtml(props)}
            </div>

            ${locationAssertion ? `
                <div class="detail-section">
                    <h3>Location evidence</h3>
                    <dl class="recorded-observation-grid">
                        <dt>Representation</dt><dd>${escapeHtml(locationIsApproximate ? "Approximate area" : "Identified building")}</dd>
                        ${locationIsApproximate ? `<dt>Uncertainty radius</dt><dd>${escapeHtml(`${locationAssertion.uncertainty_radius_m} m`)}</dd>` : ""}
                        <dt>Basis</dt><dd>${escapeHtml(cap(String(locationAssertion.basis || "").replaceAll("_", " ")))}</dd>
                        <dt>Confidence</dt><dd>${escapeHtml(cap(locationAssertion.confidence || ""))}</dd>
                        ${locationAssertion.source_wording ? `<dt>Source wording</dt><dd>${escapeHtml(locationAssertion.source_wording)}</dd>` : ""}
                        <dt>Human confirmation</dt><dd>${locationAssertion.contributor_confirmed ? "Confirmed by contributor" : "Not recorded"}</dd>
                    </dl>
                    ${locationIsApproximate ? `<div class="pilot-note">The marker is the centre of a supported area, not an accepted site point. The shaded radius and retained wording remain evidence for human review.</div>` : ""}
                </div>
            ` : ""}
            ${this.movePinHtml(props, issueContext)}

            <div class="detail-section">
                <h3>1. Open source links</h3>
                <div class="copy-help">
                    Use OSM to identify why this case was flagged. Use Street View, or another non-OSM source, as a reality check on what the record says, and record the imagery capture date when Google shows one.
                </div>
                <div class="link-grid">
                    ${this.linkHtml("Street View", props.street_view_url, "source-link-primary")}
                    ${this.linkHtml(locationIsApproximate ? "Approximate centre in Google Maps" : "Google Maps", props.google_maps_url, "source-link-primary")}
                    ${Number.isFinite(issueContext.latitude) && Number.isFinite(issueContext.longitude) ? `
                    ${this.linkHtml("Open OSM", osmPointUrl(issueContext.latitude, issueContext.longitude))}
                    <button class="coord-copy" type="button" data-copy="${escapeHtml(`${issueContext.latitude.toFixed(5)},${issueContext.longitude.toFixed(5)}`)}">${locationIsApproximate ? "Copy area centre" : "Copy coords"}</button>` : ""}
                    ${this.linkHtml("OSM object", props.osm_object_url)}
                    ${this.linkHtml("OSM history", props.osm_history_url)}
                    ${this.linkHtml("OSM map", props.osm_map_url)}
                    ${this.linkHtml("Name search", searches.name_locality?.google_url)}
                </div>
            </div>

            <div class="detail-section">
                ${INTAKE_ENABLED ? this.reviewFormHtml(props) : this.disabledIntakeHtml()}
            </div>

            <div class="detail-section">
                ${this.issueFormHtml(issueContext, { open: this.issueFormOpenTaskId === props.task_id })}
            </div>

            <div class="detail-section">
                ${this.taskSkipControlHtml(props)}
            </div>

            <div class="detail-section">
                <details id="taskHistoryDetails" class="skip-form history-section">
                    <summary>History</summary>
                    <div id="taskHistoryBody" class="history-body">Loading history...</div>
                </details>
            </div>

            <div class="detail-section">
                ${this.temporalSummaryHtml(props)}
            </div>

            <div class="detail-section">
                <h3>Reference</h3>
                <dl class="kv">
                    <dt>Priority</dt><dd>${escapeHtml(props.verification_priority)}</dd>
                    <dt>Map suggestion</dt><dd>${escapeHtml(actionLabel(props.automated_suggested_action))}</dd>
                    <dt>Master id</dt><dd>${escapeHtml(props.master_site_id)}</dd>
                    <dt>OSM</dt><dd>${escapeHtml(props.osm_type || "")} ${escapeHtml(props.osm_id || "")}</dd>
                    <dt>Religion</dt><dd>${escapeHtml(cap(props.religion)) || "Unknown"}</dd>
                    <dt>Denom.</dt><dd>${escapeHtml(cap(props.denomination)) || "Unknown"}</dd>
                    <dt>Address</dt><dd>${escapeHtml(props.address || "Missing")}</dd>
                    <dt>Start date</dt><dd>${escapeHtml(props.osm_start_date || "Missing")}</dd>
                    <dt>Old start</dt><dd>${escapeHtml(props.osm_old_start_date || "Missing")}</dd>
                    <dt>End date</dt><dd>${escapeHtml(props.osm_end_date || "Missing")}</dd>
                </dl>
            </div>

            <div class="detail-section">
                <h3>Automated checks</h3>
                <ul class="check-list">
                    ${checks.length ? checks.map(check => `
                        <li>
                            <strong>${escapeHtml(check.severity)} | ${escapeHtml(check.check_id)}</strong><br>
                            ${escapeHtml(check.message)}<br>
                            <span>${escapeHtml(check.suggested_action)}</span>
                        </li>
                    `).join("") : "<li><strong>info | no_flags</strong><br>No automated checks flagged this record.</li>"}
                </ul>
            </div>
        `;

        if (INTAKE_ENABLED) {
            this.bindRaActionForm(props);
        }
        panel.querySelectorAll(".linked-task-open").forEach(button => {
            button.addEventListener("click", () => this.selectTaskById(button.dataset.taskId, { focusDetail: true }));
        });
        panel.querySelector(".move-pin-button")?.addEventListener("click", () => this.movePinForTask(props, issueContext));
        this.bindIssueForm(issueContext);
        this.bindCopyCoords(panel);
        this.bindTaskHistory(props.task_id);
        // in Add / Revise a place opened from the map or a past submission
        // has a way back to the resting pane
        document.getElementById("taskBackToMapButton")?.addEventListener("click", () => this.leaveTaskView());
    }

    // history timeline: fetch-on-open with a per-task cache; write actions
    // invalidate the cache so reopening shows the fresh events
    bindTaskHistory(taskId) {
        const details = document.getElementById("taskHistoryDetails");
        if (!details) return;
        details.addEventListener("toggle", () => {
            if (details.open) this.loadTaskHistory(taskId);
        });
    }

    async loadTaskHistory(taskId) {
        const body = document.getElementById("taskHistoryBody");
        if (!body || !taskId) return;
        if (!this.backend?.configured || !this.backend.signedIn) {
            body.innerHTML = `
                <div class="demo-warning" role="alert">
                    Sign in with Google at the top of this panel to see task history.
                </div>
            `;
            return;
        }
        const cached = this.taskHistoryByTaskId.get(taskId);
        if (cached) {
            body.innerHTML = this.taskHistoryHtml(cached);
            return;
        }
        body.textContent = "Loading history...";
        try {
            const history = await this.backend.getTaskHistory({ taskId });
            this.taskHistoryByTaskId.set(taskId, history);
            body.innerHTML = this.taskHistoryHtml(history);
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            body.innerHTML = `<div class="copy-status">${escapeHtml(error.message || "Could not load task history.")}</div>`;
        }
    }

    taskHistoryHtml(history) {
        const events = history?.events || [];
        const draftCount = history?.draft_count ?? 0;
        const latestReview = history?.latest_review || null;
        const summary = `${draftCount} draft${draftCount === 1 ? "" : "s"} · latest review: ${latestReview ? escapeHtml(latestReview.decision_status.replaceAll("_", " ")) : "none"}`;
        if (!events.length) {
            return `
                <div class="history-summary">${summary}</div>
                <div class="copy-help">No recorded events for this task yet.</div>
            `;
        }
        return `
            <div class="history-summary">${summary}</div>
            <ul class="history-timeline">
                ${events.map(event => {
                    const label = EVENT_TYPE_LABELS[event.event_type] || cap(String(event.event_type || "").replaceAll("_", " "));
                    const when = new Date(event.occurred_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
                    const actor = `${escapeHtml(event.actor_role || "")}${event.is_self ? " (you)" : ""}`;
                    return `
                        <li>
                            <strong>${escapeHtml(label)}</strong> — ${escapeHtml(when)} · ${actor}
                            ${event.reason ? `<div class="history-reason">${escapeHtml(event.reason)}</div>` : ""}
                        </li>
                    `;
                }).join("")}
            </ul>
        `;
    }

    // the diagnosis behind the assignment: which flags fired, where the task
    // came from, and what set its priority — the checklist tells the ra what
    // to do, this says why the task exists at all
    taskWhyHtml(props) {
        const checks = props.automated_checks || [];
        const flagged = checks
            .filter(check => check?.message)
            .map(check => `${check.message}${check.severity && check.severity !== "info" ? ` — ${check.severity}` : ""}`);
        const origin = props.batch_id
            ? `From batch ${props.batch_id}${props.case_type ? ` (${String(props.case_type).replaceAll("_", " ")})` : ""}.`
            : "";
        const priorityWhy = props.verification_priority === "high"
            ? "Priority high: flagged checks block export until a person resolves them."
            : props.verification_priority === "low"
                ? "Priority low: background check; no flag demands urgency."
                : "Priority medium: standard verification.";
        const items = uniqueItems([
            props.selection_reason || "",
            origin,
            ...flagged,
            priorityWhy,
        ]);
        if (!items.length) return "";
        return `
            <div class="task-why">
                <strong>Why you have this task</strong>
                <ul>
                    ${items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}
                </ul>
            </div>
        `;
    }

    // a mislocated record reached from its task (jb 2026-09-07: "what if
    // i want to revise the map location of a place"): the revise flow
    // opens on the task's point, the pin is dragged to the building, and
    // the revision lands in the issue batch naming this task; the record
    // itself moves only when a reviewer accepts the moved point
    canMovePin(props, point) {
        return RAPID_NOMINATION_ENTRY
            && Boolean(this.backend?.configured && this.backend.signedIn)
            && Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude)
            && !this.reviseContext
            && !String(props.batch_id || "").startsWith("ra-issues-");
    }

    movePinHtml(props, point) {
        if (!this.canMovePin(props, point)) return "";
        return `
            <div class="detail-section move-pin">
                <button type="button" class="secondary move-pin-button">Move the pin — this record is mislocated</button>
                <small class="label-help">Opens the pin on this record's point. Drag it to the building, then record what you see. The record keeps its point until a reviewer accepts the move.</small>
            </div>
        `;
    }

    movePinForTask(props, point) {
        if (!this.canMovePin(props, point)) return;
        this.enterReviseMode({
            taskId: props.task_id || "",
            name: props.name || "",
            latitude: point.latitude,
            longitude: point.longitude,
            siteId: props.master_site_id || undefined,
            osmId: props.osm_id !== undefined && props.osm_id !== null && props.osm_id !== "" ? String(props.osm_id) : undefined,
            osmType: window.PowOsmHistory ? window.PowOsmHistory.normaliseType(props.osm_type) : String(props.osm_type || ""),
        });
        const issueType = document.getElementById("pinIssueType");
        if (issueType) issueType.value = "geometry_check";
    }

    // the probable-same-place links a task carries, each way (guy,
    // 2026-09-07): the reviewer sees the merge question; a contributor can
    // open the other record
    taskLinksHtml(props) {
        const refs = (props.nearby_site_refs || []).filter(ref => ref?.relation === "probable_same_place" && ref.task_id);
        if (!refs.length) return "";
        return `
            <div class="task-links">
                <strong>Probably the same place as</strong>
                <ul>
                    ${refs.map(ref => `
                        <li>
                            ${escapeHtml(ref.name || "Unnamed record")}${Number.isFinite(ref.distance_m) ? ` (${escapeHtml(String(ref.distance_m))} m away)` : ""}
                            <button type="button" class="tertiary linked-task-open" data-task-id="${escapeHtml(ref.task_id)}">Open</button>
                        </li>
                    `).join("")}
                </ul>
                <small class="label-help">Linked by a contributor and kept as separate records; a reviewer decides whether to merge them.</small>
            </div>
        `;
    }

    siteTaskBriefHtml(props) {
        if (this.taskUsesRapidForm(props) && !this.taskIsReadOnly(props.task_id)) {
            return `
                <h3>Record current information</h3>
                ${this.taskWhyHtml(props)}
                ${this.taskLinksHtml(props)}
            `;
        }
        const checks = props.automated_checks || [];
        const focus = taskFocusForAction(props.automated_suggested_action, props.verification_priority);
        const temporal = deriveTargetYearStatus(props, this.targetYear);
        const context = props.source_context || {};
        const briefText = props.task_brief || focus.text;
        const checklist = uniqueItems([
            "Confirm that the source evidence refers to this site, not only a similarly named organisation or nearby building.",
            TARGET_YEARS.length ? `Assess worship-use status for ${this.targetYear}. The current map aid says ${statusLabel(temporal.status).toLowerCase()}; verify with sources.` : "",
            context.andre_check || "",
            ...checks.map(checklistItemForCheck),
            "Record the closest supported action, target-year statuses, source title, URL or file reference, and a short evidence note.",
        ]);
        const actionHint = actionLabel(props.automated_suggested_action);
        return `
            <h3>Your task for this site</h3>
            <div class="task-brief">
                <div class="task-brief-header">
                    <span class="task-focus">${escapeHtml(focus.label)}</span>
                    ${TARGET_YEARS.length ? statusPillHtml(temporal.status, `${this.targetYear}: `) : ""}
                </div>
                ${this.taskWhyHtml(props)}
                ${this.taskLinksHtml(props)}
                <p>${escapeHtml(briefText)}</p>
                ${props.source_hints ? `<p><strong>Source hints:</strong> ${escapeHtml(props.source_hints)}</p>` : ""}
                <ol>
                    ${checklist.map(item => `<li>${escapeHtml(item)}</li>`).join("")}
                </ol>
                <div class="task-brief-footer">
                    Suggested queue: ${escapeHtml(actionHint)} | Priority: ${escapeHtml(props.verification_priority || "unknown")}
                </div>
            </div>
        `;
    }

    workflowStepsHtml(currentStep, doneSteps = []) {
        // the chips carry the section headings' names: one numbering
        const steps = [
            { id: "inspect", title: "1. Open source links" },
            { id: "decide", title: "2. Choose what your evidence shows" },
            { id: "evidence", title: "3. Evidence" },
            { id: "copy", title: "4. Save or submit" },
        ];
        return `
            <div class="workflow-steps" id="workflowSteps">
                ${steps.map(step => {
                    const isDone = doneSteps.includes(step.id);
                    const isActive = step.id === currentStep && !isDone;
                    const cls = isDone ? "done" : isActive ? "active" : "";
                    return `
                        <div class="workflow-step ${cls}" data-step="${step.id}">
                            <strong>${step.title}</strong>
                        </div>
                    `;
                }).join("")}
            </div>
        `;
    }

    updateWorkflowSteps() {
        const stepsEl = document.getElementById("workflowSteps");
        if (!stepsEl) return;
        const action = document.getElementById("raActionSelect")?.value || "needs_review";
        const values = this.currentFormValues();
        const noteTouched = document.getElementById("decisionNote")?.dataset.touched === "1";
        const copied = stepsEl.dataset.copied === "1";

        const decided = action !== "needs_review";
        const evidenced = !this.evidenceInputError(values) && noteTouched;

        const order = ["inspect", "decide", "evidence", "copy"];
        const done = [];
        if (true) done.push("inspect");
        if (decided) done.push("decide");
        if (evidenced) done.push("evidence");
        if (copied) done.push("copy");

        let active = "inspect";
        for (const id of order) {
            if (!done.includes(id)) { active = id; break; }
            active = "copy";
        }

        stepsEl.querySelectorAll(".workflow-step").forEach(el => {
            const id = el.dataset.step;
            el.classList.toggle("done", done.includes(id) && id !== active);
            el.classList.toggle("active", id === active && !done.includes(id) || (id === "copy" && copied));
        });
    }

    temporalSummaryHtml(props) {
        const temporal = deriveTargetYearStatus(props, this.targetYear);
        const lifecycle = lifecycleDateSummary(props) || "No OSM date tag recorded.";
        const missingLifecycle = hasMissingLifecycleCheck(props);
        return `
            <h3>Target-year status</h3>
            <div class="temporal-summary">
                ${TARGET_YEARS.length ? `<div>${statusPillHtml(temporal.status, `${this.targetYear}: `)}</div>` : `<div>No census years are set for ${escapeHtml(COUNTRY_CONFIG.countryName)} yet.</div>`}
                <div><strong>Basis:</strong> ${escapeHtml(temporal.basis)}</div>
                <div><strong>OSM date tags:</strong> ${escapeHtml(lifecycle)}</div>
                <div><strong>Interpretation:</strong> ${escapeHtml(temporal.note)}</div>
                ${missingLifecycle ? "<div><strong>RA task:</strong> seek source-backed opening, first seen, closure, or changed-use evidence.</div>" : ""}
                <div><strong>Status:</strong> provisional map aid only; reviewer decisions must be source-backed.</div>
            </div>
        `;
    }

    latestDraftForTask(taskId) {
        return this.latestDraftsByTaskId.get(taskId) || null;
    }

    // shows the lifecycle-date hint when the chosen action implies closure or
    // worship-function change; lets RAs see the prompt without forcing a value
    updateClosureLifecycleHint() {
        const hint = document.getElementById("closureLifecycleHint");
        if (!hint) return;
        const action = document.getElementById("raActionSelect")?.value || "";
        const closureActions = new Set([
            "closed_or_changed_use",
            "no_building_present",
            COUNTRY_CONFIG.temporalLossAction.value,
        ]);
        const implied = closureActions.has(action);
        hint.hidden = !implied;
        // a closure-implying action should surface the collapsed lifecycle block
        if (implied) {
            const block = document.getElementById("lifecycleBlockDetails");
            if (block) block.open = true;
        }
    }

    // returns " If your filters hide the next task, clear them above the list."
    // when any sidebar filter is non-default; otherwise empty string
    filterActiveHint() {
        const search = (document.getElementById("searchInput")?.value || "").trim();
        const priority = document.getElementById("priorityFilter")?.value || "all";
        const action = document.getElementById("actionFilter")?.value || "all";
        const statusFilter = document.getElementById("statusFilter")?.value || "all";
        const active = Boolean(search) || priority !== "all" || action !== "all" || statusFilter !== "all";
        return active ? " If your filters hide the next task, clear them above the list." : "";
    }

    formModeNoticeHtml(props) {
        const draft = props?.task_id ? this.latestDraftForTask(props.task_id) : null;
        const backendTask = this.backendTaskForProps(props);
        const status = backendTask?.status || "";
        const readOnly = props?.task_id ? this.taskIsReadOnly(props.task_id) : false;
        const revisionMode = props?.task_id ? this.taskIsRevisionMode(props.task_id) : false;
        if (this.backend?.configured && this.backendUser) {
            if (props?.task_id && DECIDED_STATUSES.has(status)) {
                return this.decidedTaskNoteHtml(props.task_id, status);
            }
            if (this.taskUsesRapidForm(props) && !readOnly) {
                return `
                    <div class="pilot-note">
                        Record only what you can confirm now. The server keeps every historical target year unassessed, derives the provisional review fields, and sends the observation to human review without changing the public map.
                    </div>
                `;
            }
            if (revisionMode) {
                return `
                    <div class="pilot-note">
                        Revision mode is active. Saving now creates a new draft version; submitting sends the revised evidence back to review.
                    </div>
                `;
            }
            if (readOnly && status === "needs_review") {
                return `
                    <div class="pilot-note">
                        Waiting for review — use <strong>Revise submission</strong> if you have new evidence.
                    </div>
                `;
            }
            if (readOnly && status === "unresolved_note") {
                return `
                    <div class="pilot-note">
                        Unresolved note waiting for review — use <strong>Revise submission</strong> if you have new evidence.
                    </div>
                `;
            }
            if (readOnly && status === "changes_requested") {
                return `
                    <div class="pilot-note">
                        Changes requested — use <strong>Revise submission</strong> to respond.
                    </div>
                `;
            }
            if (readOnly) {
                return `
                    <div class="pilot-note">
                        This task is closed for now. You can view the saved evidence, but it should not be changed unless JB reopens it.
                    </div>
                `;
            }
            return `
                <div class="pilot-note">
                    Shared backend enabled. Use <strong>Save draft</strong>, <strong>Submit unresolved note</strong>, or <strong>Submit for review</strong> to record this work.
                    ${draft ? `<br><strong>Draft loaded:</strong> showing the latest saved draft for this task. Change the action above if you want to recompute defaults.` : ""}
                </div>
            `;
        }
        if (ASSIGNMENT_MODE) {
            return `
                <div class="demo-warning" role="alert">
                    Sign in with Google at the top of this panel before recording this assignment.
                </div>
            `;
        }
        return `
            <div class="demo-warning" role="alert">
                Demo only. This generates local text to paste into the working sheet or send to JB; it does not save or submit data. Do not enter private or sensitive data.
            </div>
        `;
    }

    // skip control with quick-reason chips; free text stays allowed, and the
    // duplicate/data-error chips surface a pointer at the issue pipeline
    skipFormHtml() {
        return `
            <details class="skip-form">
                <summary>Nothing to record for this task — skip it</summary>
                <div class="skip-reason-chips">
                    ${SKIP_REASON_CHIPS.map(chip => `
                        <button type="button" class="tertiary skip-chip" data-reason="${escapeHtml(chip.reason)}"${chip.issueHint ? ` data-issue-hint="1"` : ""}>${escapeHtml(chip.reason)}</button>
                    `).join("")}
                </div>
                <label>
                    Reason (optional)
                    <input id="skipReasonInput" type="text" placeholder="e.g. evidence already covered by another task">
                </label>
                <div id="skipIssueHint" class="copy-help" hidden>
                    Consider filing this as an issue instead — <strong>Report an issue</strong> keeps it visible for review.
                </div>
                <button type="button" class="skip-confirm" id="skipTaskButton">Skip this task</button>
            </details>
        `;
    }

    detailedEntryUrl() {
        const url = new URL(window.location.href);
        url.searchParams.set("detailed", "1");
        // a map-pin link belongs to this page's notice, not to the form;
        // other routes (a revise link) keep their coordinates
        if (deepLinkContextFromParams(url.searchParams)?.mode === "nominate") {
            for (const name of ["nominate", "lat", "lng"]) url.searchParams.delete(name);
        }
        return url.toString();
    }

    // the "used for worship" helper follows ruling r-f1' (jb 2026-09-03):
    // worship at any known frequency counts; once a year is intermittent
    // use, never an uncertain one
    rapidObservationFieldsHtml(prefix, options = {}) {
        const submitLabel = options.submitLabel || "Submit for review";
        const submissionId = options.submissionId || window.PowRapidEntry.secureSubmissionId();
        const pre = options.prefill || {};
        const checked = value => pre.current_observation_status === value ? " checked" : "";
        const preBasis = pre.current_observation_basis || "direct_field_observation";
        const preNamed = preBasis === "named_public_source" || preBasis === "other";
        const optionalOpen = Boolean(pre.denomination_or_tradition_raw || pre.evidence_note || pre.uncertainty_note
            || pre.current_observation_status === "could_not_determine");
        return `
            <form id="${prefix}RapidCurrentForm" class="rapid-current-form" data-submission-id="${escapeHtml(submissionId)}">
                <fieldset class="rapid-choice-group" id="${prefix}CurrentStatusGroup">
                    <legend>What can you confirm at the observation date? <span class="req-chip">required</span></legend>
                    <label class="rapid-choice">
                        <input type="radio" name="${prefix}CurrentStatus" value="currently_used_for_worship"${checked("currently_used_for_worship")}>
                        <span><strong>This site is used for worship</strong><small>At the observation date the place exists and worship happens here at any known frequency — weekly, monthly, a few times a year, or once a year. Give the frequency in the periods below; a place used once a year is recorded as in use at an intermittent level, never as uncertain.</small></span>
                    </label>
                    <label class="rapid-choice">
                        <input type="radio" name="${prefix}CurrentStatus" value="place_exists_worship_uncertain"${checked("place_exists_worship_uncertain")}>
                        <span><strong>The place exists, but worship use is uncertain</strong><small>The building or site is there, but you could not establish whether services are held. Do not infer worship use from the building alone.</small></span>
                    </label>
                    <label class="rapid-choice">
                        <input type="radio" name="${prefix}CurrentStatus" value="place_exists_not_used_for_worship"${checked("place_exists_not_used_for_worship")}>
                        <span><strong>The place exists but is not used for worship</strong><small>The building or site is there and is now something else (a home, a hall, a shop) or stands empty. Record when worship stopped in the periods below if you know it.</small></span>
                    </label>
                    <label class="rapid-choice">
                        <input type="radio" name="${prefix}CurrentStatus" value="place_no_longer_exists"${checked("place_no_longer_exists")}>
                        <span><strong>Used to exist here, but no longer does</strong><small>Choose this when the building has gone. You can then record below when it stood and was used for worship.</small></span>
                    </label>
                    <label class="rapid-choice">
                        <input type="radio" name="${prefix}CurrentStatus" value="could_not_determine"${checked("could_not_determine")}>
                        <span><strong>I could not determine its status</strong><small>You could not establish whether the place exists or is used. Say what remained uncertain.</small></span>
                    </label>
                </fieldset>
                <div class="field-grid">
                    <label>
                        Observation date <span class="req-chip">required</span>
                        <input id="${prefix}ObservedOn" type="date" max="${escapeHtml(window.PowRapidEntry.localIsoDate())}" value="${escapeHtml(pre.source_date_or_capture_date || window.PowRapidEntry.localIsoDate())}">
                        <small class="label-help">This is also the source or capture date: the date of your visit, or of the imagery or source you used.</small>
                    </label>
                    <label>
                        How do you know this? <span class="req-chip">required</span>
                        <select id="${prefix}ObservationBasis">
                            ${Object.entries(RAPID_BASIS_LABELS).map(([value, label]) => `<option value="${escapeHtml(value)}"${value === preBasis ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}
                        </select>
                    </label>
                </div>
                <div class="source-links-block" id="${prefix}SourceLinks" hidden>
                    <span class="label-help">Check the place in the usual sources; the reviewer sees these same links:</span>
                    <div class="link-grid" id="${prefix}SourceLinksGrid"></div>
                </div>
                <div class="source-quick-fill" id="${prefix}SourceQuickFill">
                    <span class="label-help">Checked a usual source? Fill it in one click. Street View is a reality check on a place that another source records; do not add a place from Street View alone.</span>
                    <button type="button" class="tertiary" id="${prefix}QuickFillOsm" title="Cite the OpenStreetMap record (or the map at this point) as your named source">OpenStreetMap record</button>
                    <button type="button" class="tertiary" id="${prefix}QuickFillStreetView" title="Cite Google Street View imagery at this point as your named source">Google Street View</button>
                </div>
                <div id="${prefix}NamedSourceFields" class="rapid-conditional"${preNamed ? "" : " hidden"}>
                    <label>
                        Source title or brief description <span class="req-chip">required for a named source</span>
                        <input id="${prefix}SourceTitle" type="text" maxlength="2048" autocomplete="off" value="${escapeHtml(preNamed ? pre.source_title || "" : "")}">
                        <small class="label-help">Start typing to pick a source the team has already registered.</small>
                    </label>
                    <div id="${prefix}SourcePickList" class="source-pick-list" hidden></div>
                    <input id="${prefix}SourceId" type="hidden" value="${escapeHtml(preNamed ? pre.source_id || "" : "")}">
                    <label>
                        Source URL or agreed file reference (if one exists) <span class="req-chip">required for a named source</span>
                        <input id="${prefix}SourceReference" type="text" maxlength="4096" value="${escapeHtml(preNamed ? pre.source_url_or_file || "" : "")}">
                    </label>
                    <label id="${prefix}SourceLocatorField"${preNamed && pre.source_id ? "" : " hidden"}>
                        Page or entry number in this source (optional)
                        <input id="${prefix}SourceLocator" type="text" maxlength="256" placeholder="e.g. p. 214 or entry 1187" value="${escapeHtml(preNamed ? pre.source_locator || "" : "")}">
                    </label>
                    <label class="flag-discussion" id="${prefix}SaveSourceField">
                        <input type="checkbox" id="${prefix}SaveSourceToRegister">
                        <span><strong>Add this source to the shared register</strong><small>Lets the whole team pick and cite it; your name is recorded as its creator.</small></span>
                    </label>
                </div>
                <details id="${prefix}OptionalBlock" class="optional-block"${optionalOpen ? " open" : ""}>
                    <summary>Denomination or notes</summary>
                    <div class="rapid-optional-fields">
                        <label>
                            Exact denomination or tradition wording (optional)
                            <input id="${prefix}DenominationRaw" type="text" maxlength="2048" placeholder="Copy the wording exactly" value="${escapeHtml(pre.denomination_or_tradition_raw || "")}">
                        </label>
                        <label>
                            Where did that wording come from? (if known)
                            <select id="${prefix}DenominationBasis">
                                ${selectOptionsHtml(DENOMINATION_LABEL_BASIS_OPTIONS, pre.denomination_label_basis || "unknown")}
                            </select>
                        </label>
                        <label>
                            What did you directly observe? (optional for an in-person observation)
                            <textarea id="${prefix}DirectObservation" rows="2" maxlength="2000">${escapeHtml(pre.evidence_note || "")}</textarea>
                        </label>
                        <label>
                            What remains uncertain? <span id="${prefix}UncertaintyChip" class="req-chip" hidden>required</span>
                            <textarea id="${prefix}UncertaintyNote" rows="2" maxlength="2000">${escapeHtml(pre.uncertainty_note || "")}</textarea>
                            <small class="label-help">Optional — unless you could not determine the status; then explain in at least 12 characters.</small>
                        </label>
                    </div>
                </details>
                <label>
                    Sensitivity and privacy <span class="req-chip">required</span>
                    <select id="${prefix}PrivacyFlag">
                        ${selectOptionsHtml(PRIVACY_FLAG_OPTIONS, pre.privacy_flag || "needs_review")}
                    </select>
                </label>
                <div class="copy-help">
                    No contact details or private conversations. Choose restricted for culturally restricted places or identifiable people.
                </div>
                <label class="flag-discussion">
                    <input type="checkbox" id="${prefix}FlagForDiscussion">
                    <span><strong>Flag for discussion</strong></span>
                </label>
                <label id="${prefix}DiscussionField" hidden>
                    What needs discussion? <span class="req-chip">required when flagged</span>
                    <textarea id="${prefix}DiscussionNote" rows="2" maxlength="2000" placeholder="e.g. this place is recorded twice on the map; two denominations share the building"></textarea>
                </label>
                ${options.attachmentsHint ? `
                    <div class="attachments-block attachments-inline" id="${prefix}EvidenceFilesBlock">
                        <strong>Photos &amp; documents (optional)</strong>
                        <div class="copy-help">Photos or PDFs, under 10&nbsp;MB each. They upload when you save. Review-only, never public.</div>
                        <label class="file-pick">
                            <input id="${prefix}EvidenceFiles" class="attachment-file-input" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf">
                            <span class="file-pick-button">Take photo or add files</span>
                            <span class="file-pick-count" aria-live="polite"></span>
                        </label>
                        <input id="${prefix}EvidenceFilesCaption" class="attachment-caption-input" type="text" maxlength="500" placeholder="Caption — what do these show? (optional)">
                    </div>
                ` : ""}
                ${options.beforeButtons || ""}
                <div class="button-row">
                    <button id="${prefix}RapidSubmit" class="primary" type="submit" data-submit-label="${escapeHtml(submitLabel)}">${escapeHtml(submitLabel)}</button>
                    ${options.showCancel ? `<button id="${prefix}FormCancelButton" type="button" class="secondary" title="Leaves the form; what you typed stays saved on this device">Back to map (keeps your draft)</button>` : ""}
                </div>
                <div id="${prefix}RapidStatus" class="copy-status" aria-live="polite"></div>
            </form>
        `;
    }

    rapidCurrentReviewFormHtml(props) {
        const taskId = props?.task_id || "";
        const correcting = Boolean(taskId && this.rapidCorrectionTaskIds.has(taskId));
        const previous = correcting ? this.latestDraftForTask(taskId) : null;
        return `
            <h3>${correcting ? "Correct your observation" : "Current observation"}</h3>
            ${correcting ? `
                <div class="pilot-note">
                    Your earlier observation stays on record, marked superseded.
                </div>
            ` : this.formModeNoticeHtml(props)}
            <div id="taskAttachmentsBlock" class="attachments-block" hidden></div>
            ${this.rapidObservationFieldsHtml("task", {
                submitLabel: correcting ? "Submit correction for review" : "Submit for review",
                showCancel: correcting,
                prefill: previous,
            })}
            ${correcting ? "" : `
                <div class="rapid-detailed-link">
                    <a href="${escapeHtml(this.detailedEntryUrl())}">Use the detailed historical or complicated-case form</a>
                </div>
            `}
        `;
    }

    // read-only view of a submitted rapid observation with the single
    // correction action the server supports for its author
    rapidReadOnlyHtml(props, draft, draftLoaded) {
        const taskId = props?.task_id || "";
        const backendTask = this.backendTaskForProps(props);
        const status = backendTask?.status || "";
        const canCorrect = this.taskCanCorrectRapid(taskId);
        const canAddHistory = this.taskCanAddHistory(taskId);
        const canAddOccupancy = this.taskCanAddOccupancy(taskId);
        const statusNote = status === "changes_requested"
            ? "A reviewer asked for more evidence. Submit a corrected observation to respond."
            : status === "needs_review" || status === "unresolved_note"
                ? "This observation is waiting for review."
                : "This task is closed for now. Ask JB to reopen it if new evidence changes the answer.";
        const statusLabelText = RAPID_STATUS_LABELS[draft?.current_observation_status] || draft?.current_observation_status || "";
        const basisLabelText = RAPID_BASIS_LABELS[draft?.current_observation_basis] || draft?.current_observation_basis || "";
        const summary = !draftLoaded
            ? `<div class="copy-status">Loading the recorded observation...</div>`
            : draft
                ? `
                    <dl class="meta-grid rapid-summary">
                        <dt>Confirmed</dt><dd>${escapeHtml(statusLabelText)}</dd>
                        <dt>Observed on</dt><dd>${escapeHtml(draft.source_date_or_capture_date || "")}</dd>
                        <dt>Basis</dt><dd>${escapeHtml(basisLabelText)}</dd>
                        ${draft.source_title && draft.current_observation_basis !== "direct_field_observation" && draft.current_observation_basis !== "local_investigator_account" ? `<dt>Source</dt><dd>${escapeHtml(draft.source_title)}${draft.source_url_or_file ? ` — ${escapeHtml(draft.source_url_or_file)}` : ""}</dd>` : ""}
                        ${draft.denomination_or_tradition_raw ? `<dt>Denomination</dt><dd>${escapeHtml(draft.denomination_or_tradition_raw)}</dd>` : ""}
                        ${draft.evidence_note ? `<dt>Observed</dt><dd>${escapeHtml(draft.evidence_note)}</dd>` : ""}
                        ${draft.uncertainty_note ? `<dt>Uncertain</dt><dd>${escapeHtml(draft.uncertainty_note)}</dd>` : ""}
                        <dt>Privacy</dt><dd>${escapeHtml(String(draft.privacy_flag || "").replaceAll("_", " "))}</dd>
                    </dl>
                `
                : `<div class="copy-status">No observation is attached to this task yet.</div>`;
        return `
            <h3>Recorded observation</h3>
            ${DECIDED_STATUSES.has(status) && taskId
                ? this.decidedTaskNoteHtml(taskId, status)
                : `<div class="pilot-note">${escapeHtml(statusNote)}</div>`}
            ${summary}
            ${canCorrect || canAddHistory ? `
                <div class="button-row">
                    ${canAddHistory ? `<button id="addKnownHistoryFromRecordedButton" class="primary" type="button">Add known history</button>` : ""}
                    ${canAddOccupancy ? `<button id="addOccupancyFromRecordedButton" class="secondary" type="button">Add where and when</button>` : ""}
                    ${canCorrect ? `<button id="correctObservationButton" class="${canAddHistory ? "secondary" : "primary"}" type="button">Correct this observation</button>` : ""}
                    ${canCorrect ? `<button id="withdrawDraftButton" class="secondary" type="button">Delete this draft</button>` : ""}
                </div>
                ${canCorrect ? `<div class="copy-help">Correct only for a mistake or new information. Delete withdraws the draft from review; it stays in the audit history.</div>` : ""}
            ` : ""}
            ${taskId ? `<div id="recordedAttachmentsBlock" class="attachments-block" hidden></div>` : ""}
            <div id="copyStatus" class="copy-status" aria-live="polite"></div>
        `;
    }

    rapidObservationValues(prefix) {
        return {
            currentStatus: document.querySelector(`input[name="${prefix}CurrentStatus"]:checked`)?.value || "",
            observationBasis: document.getElementById(`${prefix}ObservationBasis`)?.value || "",
            observedOn: document.getElementById(`${prefix}ObservedOn`)?.value || "",
            sourceTitle: document.getElementById(`${prefix}SourceTitle`)?.value || "",
            sourceReference: document.getElementById(`${prefix}SourceReference`)?.value || "",
            sourceId: document.getElementById(`${prefix}SourceId`)?.value || "",
            sourceLocator: document.getElementById(`${prefix}SourceLocator`)?.value || "",
            saveSourceToRegister: Boolean(document.getElementById(`${prefix}SaveSourceToRegister`)?.checked),
            denominationRaw: document.getElementById(`${prefix}DenominationRaw`)?.value || "",
            denominationLabelBasis: document.getElementById(`${prefix}DenominationBasis`)?.value || "unknown",
            directObservation: document.getElementById(`${prefix}DirectObservation`)?.value || "",
            uncertaintyNote: document.getElementById(`${prefix}UncertaintyNote`)?.value || "",
            privacyFlag: document.getElementById(`${prefix}PrivacyFlag`)?.value || "",
            flagForDiscussion: Boolean(document.getElementById(`${prefix}FlagForDiscussion`)?.checked),
            discussionNote: document.getElementById(`${prefix}DiscussionNote`)?.value || "",
            hasEvidenceFiles: this.pendingEvidenceFiles(prefix).files.length > 0,
        };
    }

    // ---- unsubmitted rapid drafts, kept on this device only ----

    rapidDraftStorageKey(key) {
        return `powRapidDraft:${COUNTRY_CONFIG.countryCode}:${key}`;
    }

    persistRapidDraft(prefix, key, extraValues = {}) {
        try {
            const record = {
                saved_at: Date.now(),
                values: this.rapidObservationValues(prefix),
                extra: extraValues,
            };
            // the confirmed pin rides on the record while the entry is open
            const previous = this.readRapidDraft(key);
            if (previous?.pin) record.pin = previous.pin;
            window.localStorage.setItem(this.rapidDraftStorageKey(key), JSON.stringify(record));
        } catch (error) {
            // private windows or blocked storage lose autosave only
        }
    }

    readRapidDraft(key) {
        try {
            const raw = window.localStorage.getItem(this.rapidDraftStorageKey(key));
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            return null;
        }
    }

    // the confirmed pin of a new place rides on the device draft while the
    // entry is open, so a reload mid-entry returns to the same spot (guy,
    // 2026-09-05); a revision or a period's location has its own record
    keepRapidPinOnDevice() {
        if (!RAPID_NOMINATION_ENTRY || this.reviseContext || this.occupancyPinContext || !this.pinConfirmed) return;
        const record = this.readRapidDraft("rapid-pin") || { saved_at: Date.now() };
        record.pin = { ...this.pinConfirmed, linkedRefs: this.pinLinkedRefs || [] };
        try {
            window.localStorage.setItem(this.rapidDraftStorageKey("rapid-pin"), JSON.stringify(record));
        } catch (error) {
            // storage unavailable: the pin lives in memory only
        }
    }

    // leaving the pin flow by choice (back to map, cancel, submit, sign-out)
    // ends the resume; the typed values stay as they always have. only the
    // quick-entry lane owns this record: the detailed lane leaves it alone
    dropRapidPinFromDevice() {
        if (!RAPID_NOMINATION_ENTRY) return;
        const record = this.readRapidDraft("rapid-pin");
        if (!record?.pin) return;
        delete record.pin;
        try {
            window.localStorage.setItem(this.rapidDraftStorageKey("rapid-pin"), JSON.stringify(record));
        } catch (error) {
            // nothing to update when storage is unavailable
        }
    }

    // after a reload mid-entry: the pin flow reopens on the kept pin and
    // confirms it, and the form below restores its typed values as it
    // always has; anything short of a confirmable pin is left alone
    resumeRapidPinFromDevice() {
        if (!RAPID_NOMINATION_ENTRY || this.portalMode !== "add" || this.pinMode || !this.map) return false;
        const pin = this.readRapidDraft("rapid-pin")?.pin;
        if (!pin || !Number.isFinite(pin.latitude) || !Number.isFinite(pin.longitude)) return false;
        this.enterPinMode();
        const approximate = pin.locationMode === "approximate_area";
        const minZoom = approximate ? PIN_MIN_APPROXIMATE_ZOOM : PIN_MIN_PLACEMENT_ZOOM;
        const zoom = Math.max(Number.isFinite(pin.zoom) ? pin.zoom : minZoom, minZoom);
        this.map.setView([pin.latitude, pin.longitude], zoom, { animate: false });
        this.placePin(L.latLng(pin.latitude, pin.longitude));
        // links chosen before the reload stand; the nearby list is not re-asked
        this.pinLinkedRefs = Array.isArray(pin.linkedRefs) ? pin.linkedRefs.filter(ref => ref?.task_id) : [];
        const setValue = (id, value) => {
            const el = document.getElementById(id);
            if (el && value !== undefined && value !== null && value !== "") el.value = String(value);
        };
        setValue("pinLocationMode", pin.locationMode);
        if (approximate) {
            const radius = Number(pin.uncertaintyRadiusM);
            const presets = Array.from(document.getElementById("pinLocationRadius")?.options || []).map(option => option.value);
            if (presets.includes(String(radius))) {
                setValue("pinLocationRadius", radius);
            } else {
                setValue("pinLocationRadius", "custom");
                setValue("pinLocationRadiusCustom", radius);
            }
            setValue("pinLocationBasis", pin.basis);
            setValue("pinLocationWording", pin.sourceWording);
        }
        this.updatePinConfirmCard();
        this.confirmPinLocation();
        if (!this.pinConfirmed) {
            // the kept pin could not be confirmed as it stood (for example a
            // radius no longer accepted): the placement stays open for the
            // contributor to finish, and the resume is spent
            this.dropRapidPinFromDevice();
            return false;
        }
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "Your entry resumed where you left it.";
        return true;
    }

    clearRapidDraft(key) {
        try {
            window.localStorage.removeItem(this.rapidDraftStorageKey(key));
        } catch (error) {
            // nothing to clear when storage is unavailable
        }
    }

    restoreRapidDraft(prefix, key) {
        const record = this.readRapidDraft(key);
        if (!record?.values) return null;
        const values = record.values;
        const setValue = (id, value) => {
            const el = document.getElementById(`${prefix}${id}`);
            if (el && value !== undefined && value !== "") el.value = value;
        };
        if (values.currentStatus) {
            const radio = document.querySelector(`input[name="${prefix}CurrentStatus"][value="${values.currentStatus}"]`);
            if (radio) radio.checked = true;
        }
        setValue("ObservationBasis", values.observationBasis);
        setValue("ObservedOn", values.observedOn);
        setValue("SourceTitle", values.sourceTitle);
        setValue("SourceReference", values.sourceReference);
        setValue("SourceId", values.sourceId);
        setValue("SourceLocator", values.sourceLocator);
        setValue("DenominationRaw", values.denominationRaw);
        setValue("DenominationBasis", values.denominationLabelBasis);
        setValue("DirectObservation", values.directObservation);
        setValue("UncertaintyNote", values.uncertaintyNote);
        setValue("PrivacyFlag", values.privacyFlag);
        setValue("DiscussionNote", values.discussionNote);
        const flag = document.getElementById(`${prefix}FlagForDiscussion`);
        if (flag && values.flagForDiscussion) flag.checked = true;
        this.updateRapidSourceFields(prefix);
        this.updateRapidDiscussionFields(prefix);
        this.updateRapidUncertaintyField(prefix);
        this.updateSourceLocatorField(prefix);
        if (values.denominationRaw || values.directObservation || values.uncertaintyNote) {
            const optional = document.querySelector(`#${prefix}RapidCurrentForm .optional-block`);
            if (optional) optional.open = true;
        }
        return record;
    }

    // highlights the field named by validation and scrolls it into view
    showRapidFieldError(prefix, error) {
        document.querySelectorAll(".field-invalid").forEach(el => el.classList.remove("field-invalid"));
        if (!error?.field) return;
        const target = error.field === "CurrentStatus"
            ? document.getElementById(`${prefix}CurrentStatusGroup`)
            : document.getElementById(`${prefix}${error.field}`);
        if (!target) return;
        // a field inside a collapsed <details> cannot be scrolled to or
        // focused; open every enclosing block before pointing at it
        for (let block = target.closest("details"); block; block = block.parentElement?.closest("details")) {
            block.open = true;
        }
        const holder = target.closest("label") || target;
        holder.classList.add("field-invalid");
        holder.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof target.focus === "function") target.focus({ preventScroll: true });
    }

    updateRapidDiscussionFields(prefix) {
        const flagged = Boolean(document.getElementById(`${prefix}FlagForDiscussion`)?.checked);
        const field = document.getElementById(`${prefix}DiscussionField`);
        if (field) field.hidden = !flagged;
        const submit = document.getElementById(`${prefix}RapidSubmit`);
        if (submit) {
            submit.textContent = flagged
                ? "Flag for discussion"
                : submit.dataset.submitLabel || "Submit for review";
        }
    }

    // the usual sources an ra checks (jb 2026-09-02): one click cites the
    // osm record or street view at this point as the named public source,
    // switching the basis and filling title and reference. the ra still
    // owns the observation date (also the capture date) and the status
    // the point an entry form works on: the task's own, else the confirmed
    // pin, else the pin as it sits now
    rapidFormCoordinates(prefix, options = {}) {
        const props = options.props || {};
        const taskPoint = props.geometry?.coordinates || this.featureForTaskId(props.task_id || "")?.geometry?.coordinates;
        if (Array.isArray(taskPoint) && taskPoint.length >= 2) return taskPoint;
        if (prefix === "pin" && this.pinConfirmed) return [this.pinConfirmed.longitude, this.pinConfirmed.latitude];
        if (this.pinMarker?.getLatLng) {
            const at = this.pinMarker.getLatLng();
            return [at.lng, at.lat];
        }
        return null;
    }

    // the open source links row on an entry form (jb 2026-09-04: "we will
    // need this evidence for review"): the same eight links the review
    // portal shows, following the pin until it is confirmed
    renderRapidSourceLinks(prefix, options = {}) {
        const host = document.getElementById(`${prefix}SourceLinks`);
        const grid = document.getElementById(`${prefix}SourceLinksGrid`);
        if (!host || !grid || !window.PowSourceLinks) return;
        const props = options.props || {};
        const revise = prefix === "pin" ? this.reviseContext : null;
        const coordinates = this.rapidFormCoordinates(prefix, options);
        const items = this.sourceLinksItemsHtml({
            lat: coordinates ? coordinates[1] : undefined,
            lng: coordinates ? coordinates[0] : undefined,
            osmType: props.osm_type || revise?.osmType || "",
            osmId: props.osm_id || revise?.osmId || "",
            name: props.name || revise?.name || document.getElementById("pinNameInput")?.value || "",
            locality: props.locality || document.getElementById("pinLocalityInput")?.value || "",
            approximate: prefix === "pin" && this.pinConfirmed?.locationMode === "approximate_area",
        }, { className: "", primaryClassName: "source-link-primary" });
        grid.innerHTML = items;
        host.hidden = !items;
        this.bindSourceLinks(grid);
    }

    rapidQuickSources(prefix, options = {}) {
        const props = options.props || {};
        const coordinates = this.rapidFormCoordinates(prefix, options);
        const osmObject = props.osm_object_url || (props.osm_type && props.osm_id ? osmObjectUrl(props.osm_type, props.osm_id) : "");
        const osmPoint = coordinates ? osmPointUrl(coordinates[1], coordinates[0]) : "";
        const streetView = props.street_view_url || (coordinates ? streetViewUrlForCoordinates(coordinates) : "");
        return {
            osm: {
                title: osmObject ? `OpenStreetMap ${props.osm_type || ""} ${props.osm_id || ""}`.replace(/\s+/g, " ").trim() : "OpenStreetMap map view at this point",
                reference: osmObject || osmPoint,
                missing: "Confirm the pin first so the OpenStreetMap link can point at it.",
            },
            street_view: {
                title: "Google Street View imagery at this point",
                reference: streetView,
                missing: "Confirm the pin first so the Street View link can point at it.",
            },
        };
    }

    rapidQuickFill(prefix, options, kind) {
        const source = this.rapidQuickSources(prefix, options)[kind];
        const status = document.getElementById(`${prefix}RapidStatus`);
        if (!source || !source.reference) {
            if (status) status.textContent = source?.missing || "No link is available for this source yet.";
            return;
        }
        const basis = document.getElementById(`${prefix}ObservationBasis`);
        if (basis) {
            basis.value = "named_public_source";
            basis.dispatchEvent(new Event("change", { bubbles: true }));
        }
        this.updateRapidSourceFields(prefix);
        const title = document.getElementById(`${prefix}SourceTitle`);
        const reference = document.getElementById(`${prefix}SourceReference`);
        const sourceId = document.getElementById(`${prefix}SourceId`);
        if (sourceId) sourceId.value = "";
        if (title) {
            title.value = source.title;
            title.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (reference) {
            reference.value = source.reference;
            reference.dispatchEvent(new Event("input", { bubbles: true }));
        }
        this.updateSourceLocatorField(prefix);
        if (status) {
            status.classList.remove("copy-status-error");
            status.textContent = kind === "street_view"
                ? "Street View cited. Set the observation date to the capture date Google shows."
                : "OpenStreetMap cited. The OSM record is context for identity; say in the note what you saw there.";
        }
        reference?.focus();
    }

    updateRapidSourceFields(prefix) {
        const basis = document.getElementById(`${prefix}ObservationBasis`)?.value || "";
        const fields = document.getElementById(`${prefix}NamedSourceFields`);
        if (fields) fields.hidden = basis !== "named_public_source" && basis !== "other";
    }

    // the locator only means something inside a picked register source
    updateSourceLocatorField(prefix) {
        const picked = Boolean(document.getElementById(`${prefix}SourceId`)?.value);
        const field = document.getElementById(`${prefix}SourceLocatorField`);
        if (field) field.hidden = !picked;
        if (!picked) {
            const locator = document.getElementById(`${prefix}SourceLocator`);
            if (locator) locator.value = "";
        }
        const save = document.getElementById(`${prefix}SaveSourceField`);
        if (save) save.hidden = picked;
    }

    // typeahead over the shared source register: picking a row fills the
    // citation snapshot and stamps the register id on the entry. a
    // deployment without the register simply offers no picker
    bindSourceTypeahead(prefix) {
        const title = document.getElementById(`${prefix}SourceTitle`);
        const list = document.getElementById(`${prefix}SourcePickList`);
        if (!title || !list || !this.backend?.configured) return;
        let searchTimer = 0;
        const hideList = () => {
            list.hidden = true;
            list.innerHTML = "";
        };
        title.addEventListener("input", () => {
            // editing the title breaks the pick: the stored snapshot must
            // match the register row it cites
            const idEl = document.getElementById(`${prefix}SourceId`);
            if (idEl && idEl.value) {
                idEl.value = "";
                this.updateSourceLocatorField(prefix);
            }
            window.clearTimeout(searchTimer);
            const search = title.value.trim();
            if (search.length < 2 || !this.backend.signedIn) {
                hideList();
                return;
            }
            searchTimer = window.setTimeout(async () => {
                let rows = [];
                try {
                    rows = await this.backend.searchSources({ search, countryCode: COUNTRY_CONFIG.countryCode });
                } catch (error) {
                    hideList();
                    return;
                }
                if (!rows.length || (document.getElementById(`${prefix}SourceTitle`)?.value.trim() ?? "") !== search) {
                    hideList();
                    return;
                }
                list.innerHTML = rows.map(row => `
                    <button type="button" class="source-pick-row"
                        data-source-id="${escapeHtml(row.source_id)}"
                        data-title="${escapeHtml(row.title)}"
                        data-reference="${escapeHtml(row.url || row.archive_ref || "")}">
                        ${escapeHtml(row.title)}${row.provider ? ` — ${escapeHtml(row.provider)}` : ""}${row.created_by_initials ? ` <small>(added by ${escapeHtml(row.created_by_initials)})</small>` : ""}
                    </button>
                `).join("");
                list.hidden = false;
                list.querySelectorAll(".source-pick-row").forEach(rowEl => {
                    rowEl.addEventListener("click", () => {
                        title.value = rowEl.dataset.title;
                        const reference = document.getElementById(`${prefix}SourceReference`);
                        if (reference && !reference.value.trim()) reference.value = rowEl.dataset.reference || "";
                        if (idEl) idEl.value = rowEl.dataset.sourceId;
                        hideList();
                        this.updateSourceLocatorField(prefix);
                    });
                });
            }, 300);
        });
        // a click on a pick row fires before this delayed hide
        title.addEventListener("blur", () => window.setTimeout(hideList, 250));
    }

    // the uncertainty note becomes required when the status could not be
    // determined, so the collapsed optional block must open and say so
    updateRapidUncertaintyField(prefix) {
        const selected = document.querySelector(`input[name="${prefix}CurrentStatus"]:checked`)?.value;
        const required = selected === "could_not_determine";
        const chip = document.getElementById(`${prefix}UncertaintyChip`);
        if (chip) chip.hidden = !required;
        if (required) {
            const block = document.getElementById(`${prefix}OptionalBlock`);
            if (block) block.open = true;
        }
    }

    bindRapidObservationForm(prefix, options = {}) {
        const form = document.getElementById(`${prefix}RapidCurrentForm`);
        if (!form || !window.PowRapidEntry) return;
        const draftKey = options.props?.task_id || `rapid-${prefix}`;
        const extraIds = options.draftExtraIds || [];
        const persist = () => {
            const extra = Object.fromEntries(
                extraIds.map(id => [id, document.getElementById(id)?.value || ""]).filter(([, value]) => value),
            );
            this.persistRapidDraft(prefix, draftKey, extra);
            const status = document.getElementById(`${prefix}RapidStatus`);
            // never overwrite a visible validation error with the draft notice
            if (status && !status.classList.contains("copy-status-error")
                && !status.textContent.startsWith("Draft kept")) {
                status.textContent = "Draft kept on this device until you submit.";
            }
        };
        let persistTimer = 0;
        const markDirty = () => {
            this.markFormDirty(options.props?.task_id || `rapid-${prefix}`);
            window.clearTimeout(persistTimer);
            persistTimer = window.setTimeout(persist, 400);
        };
        form.addEventListener("input", markDirty);
        form.addEventListener("change", markDirty);
        form.addEventListener("input", event => {
            event.target?.closest?.("label, fieldset")?.classList?.remove("field-invalid");
        });
        document.getElementById(`${prefix}ObservationBasis`)?.addEventListener("change", () => {
            this.updateRapidSourceFields(prefix);
        });
        document.getElementById(`${prefix}FlagForDiscussion`)?.addEventListener("change", () => {
            this.updateRapidDiscussionFields(prefix);
        });
        form.querySelectorAll(`input[name="${prefix}CurrentStatus"]`).forEach(radio => {
            radio.addEventListener("change", () => {
                this.updateRapidUncertaintyField(prefix);
                if (options.periodsKey) this.syncGoneStatusPeriods(options.periodsKey, radio.checked && radio.value === "place_no_longer_exists");
            });
        });
        this.bindSourceTypeahead(prefix);
        this.rapidFormOptions = { ...(this.rapidFormOptions || {}), [prefix]: options };
        this.renderRapidSourceLinks(prefix, options);
        document.getElementById(`${prefix}QuickFillOsm`)?.addEventListener("click", () => {
            this.rapidQuickFill(prefix, options, "osm");
        });
        document.getElementById(`${prefix}QuickFillStreetView`)?.addEventListener("click", () => {
            this.rapidQuickFill(prefix, options, "street_view");
        });
        this.updateRapidSourceFields(prefix);
        this.updateRapidDiscussionFields(prefix);
        this.updateRapidUncertaintyField(prefix);
        this.updateSourceLocatorField(prefix);
        // a correction prefill outranks the device draft; otherwise restore
        // unsubmitted work so a lost session costs nothing
        if (!options.prefill) {
            const restored = this.restoreRapidDraft(prefix, draftKey);
            if (restored) {
                extraIds.forEach(id => {
                    const value = restored.extra?.[id];
                    const el = document.getElementById(id);
                    if (el && value) el.value = value;
                });
                const status = document.getElementById(`${prefix}RapidStatus`);
                if (status) {
                    const savedAt = restored.saved_at ? new Date(restored.saved_at).toLocaleString() : "";
                    status.textContent = `Restored your unsubmitted draft from this device${savedAt ? ` (saved ${savedAt})` : ""}.`;
                }
            }
        }
        form.addEventListener("submit", event => {
            event.preventDefault();
            this.submitRapidObservation(prefix, { ...options, draftKey });
        });
        this.syncInlineEvidenceFiles(prefix);
    }

    // the files chosen in the form before saving (jb 2026-09-04: "what i
    // cannot do when adding or revising a place is adding an image or
    // pdf"); they upload against the task the save creates
    pendingEvidenceFiles(prefix) {
        const input = document.getElementById(`${prefix}EvidenceFiles`);
        const caption = (document.getElementById(`${prefix}EvidenceFilesCaption`)?.value || "").trim();
        const chosen = [...(input?.files || [])];
        // a quick photo that found no position rides the pin flow instead
        const carry = prefix === "pin" && this.quickPhotoCarry ? this.quickPhotoCarry : null;
        const carried = carry?.files || [];
        return {
            files: [...chosen, ...carried],
            caption: caption || (carried.length && !chosen.length ? carry.caption : ""),
        };
    }

    // a deployment without attachment storage hides the in-form picker,
    // as the confirmation screen already does with its block
    async syncInlineEvidenceFiles(prefix) {
        const block = document.getElementById(`${prefix}EvidenceFilesBlock`);
        if (!block) return;
        if (!this.backend?.configured || !this.backendUser) {
            block.hidden = true;
            return;
        }
        if (this.attachmentsEnabledCache === undefined) {
            try {
                this.attachmentsEnabledCache = await this.backend.attachmentsEnabled();
            } catch (error) {
                this.attachmentsEnabledCache = false;
            }
        }
        block.hidden = !this.attachmentsEnabledCache;
    }

    async submitRapidObservation(prefix, options = {}) {
        const form = document.getElementById(`${prefix}RapidCurrentForm`);
        const status = document.getElementById(`${prefix}RapidStatus`);
        const submitButton = document.getElementById(`${prefix}RapidSubmit`);
        if (!form || !window.PowRapidEntry) return;
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in before recording this observation.";
            return;
        }
        const values = this.rapidObservationValues(prefix);
        const flagOptions = { flagForDiscussion: values.flagForDiscussion };
        const inputError = window.PowRapidEntry.validateObservationDetailed(values, flagOptions);
        if (inputError) {
            if (status) {
                status.textContent = inputError.message;
                status.classList.add("copy-status-error");
            }
            this.showRapidFieldError(prefix, inputError);
            return;
        }
        if (status) status.classList.remove("copy-status-error");
        this.showRapidFieldError(prefix, null);
        const candidate = options.getCandidate?.();
        if ((options.getCandidate && !candidate) || (options.createTask && !this.pinConfirmed)) {
            if (status) status.textContent = "Confirm the map location before recording this observation.";
            return;
        }
        const periodsPlan = this.rapidPeriodsPlan(options.periodsKey, values);
        if (periodsPlan?.problem) {
            if (status) {
                status.textContent = periodsPlan.problem;
                status.classList.add("copy-status-error");
            }
            return;
        }
        submitButton.disabled = true;
        this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;
        if (status) status.textContent = values.flagForDiscussion ? "Flagging securely for discussion..." : "Submitting securely for review...";
        // the form's chosen files travel to the confirmation screen, where
        // they upload against the task the save creates
        const pendingFiles = this.pendingEvidenceFiles(prefix);
        try {
            // an opted-in new source is registered first so this entry can
            // cite it; register failure falls back to the snapshot strings
            if (!values.sourceId && values.saveSourceToRegister
                && values.sourceTitle?.trim() && values.sourceReference?.trim()) {
                try {
                    const created = await this.backend.createSource({
                        countryCode: this.entryCountry().code,
                        sourceType: "other",
                        title: values.sourceTitle.trim(),
                        url: values.sourceReference.trim(),
                    });
                    values.sourceId = created.source_id;
                } catch (error) {
                    // the register is optional; the citation strings still land
                }
            }
            // a revision first opens (or claims) its task in the issue
            // batch, then submits the observation against that task
            const revision = options.createTask ? await options.createTask() : null;
            // the entry's country is the pin's (entry follows the pin)
            const entryCountry = this.entryCountry();
            const result = await this.backend.submitCurrentObservation({
                clientSubmissionId: form.dataset.submissionId,
                countryCode: entryCountry.code,
                ...(options.props?.task_id
                    ? { taskId: options.props.task_id }
                    : revision
                        ? { taskId: revision.task_id }
                        : { candidate }),
                observation: this.withSharedPrecinctObservation(window.PowRapidEntry.observationPayload(values, flagOptions), Boolean(options.getCandidate)),
                ...(values.flagForDiscussion ? { flagForDiscussion: true } : {}),
                clientContext: {
                    ...(this.pinConfirmed?.zoom !== undefined ? { placement_zoom: this.pinConfirmed.zoom } : {}),
                    ...(options.getCandidate ? {
                        proximity_checked: true,
                        nearby_count: this.pinNearbyCount,
                    } : {}),
                    portal_version: "rapid-current-v1-multicountry",
                },
            });
            // a later history or periods pane for this task takes its floor
            if (!options.props?.task_id) this.noteTaskCountry(result.task_id, entryCountry.code);
            this.clearFormDirty();
            if (options.draftKey) this.clearRapidDraft(options.draftKey);
            const periodsOutcome = await this.recordRapidPeriods(periodsPlan, result, options.periodsKey);
            if (options.props?.task_id) {
                const taskId = options.props.task_id;
                this.rapidCorrectionTaskIds.delete(taskId);
                this.deleteFormSnapshot(taskId);
                this.latestDraftsByTaskId.delete(taskId);
                this.taskHistoryByTaskId.delete(taskId);
                await this.refreshTaskRow(taskId);
                this.selectedTask = null;
                this.applyFilters();
                this.renderSubmissionRecordedDetail(options.props, {
                    corrected: Boolean(result.corrected),
                    deduped: Boolean(result.deduped),
                    ...periodsOutcome,
                    knownHistory: {
                        taskId: result.task_id,
                        parentEvidenceDraftId: result.evidence_draft_id,
                        taskName: options.props.name || "Unnamed site",
                        referenceDate: values.observedOn,
                        referenceDateFromParent: true,
                        nomination: false,
                    },
                });
                this.focusDetailPanel();
                return;
            }
            if (revision) {
                await this.refreshBackendTasks();
                this.applyFilters();
                this.exitPinMode();
                const revisedProps = { task_id: revision.task_id, name: revision.name };
                this.renderSubmissionRecordedDetail(revisedProps, {
                    deduped: Boolean(result.deduped),
                    nomination: true,
                    revision: true,
                    ...periodsOutcome,
                    hasEvidenceFiles: Boolean(values.hasEvidenceFiles),
                    pendingFiles,
                    withdrawDraftId: result.evidence_draft_id,
                    knownHistory: {
                        taskId: revision.task_id,
                        parentEvidenceDraftId: result.evidence_draft_id,
                        taskName: revision.name,
                        referenceDate: values.observedOn,
                        referenceDateFromParent: true,
                        nomination: true,
                    },
                });
                this.focusDetailPanel();
                return;
            }
            // synthesise the backend-task shape locally so the nomination
            // stays on the map, in the list, in my work, and visible to
            // the proximity check before the batch queries catch up
            const manualTask = {
                task_id: result.task_id,
                batch_id: `manual-${entryCountry.code.toLowerCase()}`,
                country_code: entryCountry.code,
                task_type: "missing_from_project_map",
                priority: "high",
                status: result.task_status,
                assigned_to: this.backendUser?._id,
                target_years: entryCountry.config.targetYears.map(Number),
                candidate_site_id: result.candidate_site_id,
                name: candidate.name,
                address: candidate.address,
                locality: candidate.locality,
                geometry: {
                    type: "Point",
                    coordinates: [candidate.longitude, candidate.latitude],
                },
                automated_checks: [{
                    check_id: "rapid_current_nomination",
                    severity: "info",
                    message: "An invited RA submitted a current-place observation through the rapid-entry path.",
                    suggested_action: "review_identity_and_current_use",
                }],
                task_brief: "Review this current-place observation. Confirm site identity, present worship use, sensitivity, and whether an existing project or OSM record already represents the place before export.",
            };
            this.manualTasksById.set(result.task_id, manualTask);
            this.backendTasksById.set(result.task_id, manualTask);
            await this.refreshBackendTasks();
            this.applyFilters();
            this.exitPinMode();
            const submittedProps = {
                task_id: result.task_id,
                name: candidate.name || "Unknown place of worship",
            };
            this.renderSubmissionRecordedDetail(submittedProps, {
                ...periodsOutcome,
                deduped: Boolean(result.deduped),
                nomination: true,
                countryNote: this.entryCountryNoteText(entryCountry),
                hasEvidenceFiles: Boolean(values.hasEvidenceFiles),
                pendingFiles,
                withdrawDraftId: result.evidence_draft_id,
                knownHistory: {
                    taskId: result.task_id,
                    parentEvidenceDraftId: result.evidence_draft_id,
                    taskName: submittedProps.name,
                    referenceDate: values.observedOn,
                    referenceDateFromParent: true,
                    nomination: true,
                },
            });
            this.focusDetailPanel();
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            submitButton.disabled = false;
            if (status) status.textContent = `${error.message || "Could not submit the observation."} Your entries remain here; try again.`;
        } finally {
            this.entrySubmitsInFlight = Math.max((this.entrySubmitsInFlight || 1) - 1, 0);
        }
    }

    // renders one repeatable claim form linked to submitted rapid or guided evidence.
    historicalClaimFormHtml(context, { recordedCount = 0, statusMessage = "" } = {}) {
        const submissionId = window.PowRapidEntry.secureSubmissionId();
        const referenceDateLabel = context.referenceDateFromParent
            ? context.referenceDate
            : `the claim-recording date (${context.referenceDate})`;
        return `
            <h2>${recordedCount ? "Historical claim recorded" : "Add known history"}</h2>
            <div class="pilot-note">
                Record one historical event or state at a time. Structure history, worship function, affiliation, leadership, and shared use remain separate claims. This evidence enters review and does not fill a target-year state automatically.
            </div>
            ${statusMessage ? `<div class="copy-status" role="status">${escapeHtml(statusMessage)}</div>` : ""}
            ${recordedCount ? `<div class="history-count">${recordedCount} historical claim${recordedCount === 1 ? "" : "s"} recorded in this entry sequence.</div>` : ""}
            <form id="historicalClaimForm" class="rapid-current-form historical-claim-form" data-submission-id="${escapeHtml(submissionId)}">
                <div class="field-grid">
                    <label>
                        What does this claim concern?
                        <select id="historicalClaimKind">
                            <option value="">Choose one...</option>
                            ${Object.entries(HISTORICAL_CLAIM_KIND_LABELS).map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                        </select>
                    </label>
                    <label id="historicalValueCodeRow" hidden>
                        <span id="historicalValueCodePrompt">Value</span>
                        <select id="historicalValueCodeSelect"></select>
                        <input id="historicalValueCodeText" type="text" maxlength="120" autocomplete="off">
                    </label>
                    <label id="historicalIssuingAuthorityRow" hidden>
                        Issuing authority (required for a legal classification)
                        <input id="historicalIssuingAuthority" type="text" maxlength="500" autocomplete="off">
                    </label>
                    <label>
                        Is this an event or a state?
                        <select id="historicalClaimTiming">
                            <option value="">Choose one...</option>
                            ${Object.entries(HISTORICAL_CLAIM_TIMING_LABELS).map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                        </select>
                    </label>
                </div>
                <label>
                    What event or state does the source support?
                    <input id="historicalClaimText" type="text" maxlength="2048" placeholder="e.g. Anglican leadership or shared Methodist services">
                </label>
                <fieldset class="historical-date-block">
                    <legend>Supported date bounds</legend>
                    <div class="field-grid field-pair">
                        <label>
                            Earliest supported date (optional)
                            <input id="historicalEarliestDate" type="text" inputmode="numeric" placeholder="1880" maxlength="10">
                        </label>
                        <label>
                            Latest supported date (optional)
                            <input id="historicalLatestDate" type="text" inputmode="numeric" placeholder="1890" maxlength="10">
                        </label>
                    </div>
                    <label class="historical-open-state">
                        <input id="historicalContinues" type="checkbox">
                        <span>This state remains open through ${escapeHtml(referenceDateLabel)}.</span>
                    </label>
                </fieldset>
                <div class="field-grid">
                    <label>
                        Confidence
                        <select id="historicalConfidence">
                            <option value="">Choose one...</option>
                            ${Object.entries(HISTORICAL_CONFIDENCE_LABELS).map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                        </select>
                    </label>
                    <label>
                        Why this confidence?
                        <input id="historicalConfidenceBasis" type="text" maxlength="2048">
                    </label>
                </div>
                <div class="copy-help">${escapeHtml(CONFIDENCE_HELP)}</div>
                <div class="field-grid">
                    <label>
                        Source or informant basis
                        <select id="historicalSourceBasis">
                            <option value="">Choose one...</option>
                            ${Object.entries(HISTORICAL_SOURCE_BASIS_LABELS).map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
                        </select>
                    </label>
                    <label>
                        Source title or brief description
                        <input id="historicalSourceTitle" type="text" maxlength="2048" placeholder="e.g. foundation plaque at west entrance">
                    </label>
                </div>
                <label>
                    Source URL, archive reference, or agreed file reference (required for a named public source)
                    <input id="historicalSourceReference" type="text" maxlength="4096">
                </label>
                <label>
                    Source wording or short dictated account
                    <textarea id="historicalSourceAccount" rows="4" maxlength="8000" placeholder="Retain what the source says. Do not translate phrases such as ‘during the war’ into calendar years unless the source supports them."></textarea>
                </label>
                <div class="copy-help">You may use your device’s dictation. Check the resulting text before submitting. The portal stores the confirmed text, not audio.</div>
                <label>
                    What remains uncertain about the dates or claim? (required when both date bounds are blank)
                    <textarea id="historicalUncertainty" rows="3" maxlength="8000"></textarea>
                </label>
                <label>
                    Sensitivity and privacy
                    <select id="historicalPrivacyFlag">
                        ${selectOptionsHtml(PRIVACY_FLAG_OPTIONS, "needs_review")}
                    </select>
                </label>
                <div class="copy-help">Do not enter personal contact details or private conversations. Choose restricted when the claim could expose a culturally restricted place or identifiable person.</div>
                <div class="button-row">
                    <button id="submitHistoricalClaimButton" class="primary" type="submit">Record this claim for review</button>
                    <button id="finishHistoricalClaimsButton" class="secondary" type="button">${context.nomination ? "Done — nominate another PoW" : "Done — open next task"}</button>
                    ${window.PowOccupancy ? `<button id="historyToOccupancyButton" class="secondary" type="button">Add where and when</button>` : ""}
                </div>
                <div id="historicalClaimStatus" class="copy-status" aria-live="polite"></div>
            </form>
        `;
    }

    // reads the compact historical form without deriving scientific values.
    historicalClaimValues() {
        return {
            claimKind: document.getElementById("historicalClaimKind")?.value || "",
            ...this.historicalClaimCodedValues(document.getElementById("historicalClaimKind")?.value || ""),
            claimTiming: document.getElementById("historicalClaimTiming")?.value || "",
            claimText: document.getElementById("historicalClaimText")?.value || "",
            earliestSupportedDate: document.getElementById("historicalEarliestDate")?.value || "",
            latestSupportedDate: document.getElementById("historicalLatestDate")?.value || "",
            continuesThroughObservation: Boolean(document.getElementById("historicalContinues")?.checked),
            confidence: document.getElementById("historicalConfidence")?.value || "",
            confidenceBasis: document.getElementById("historicalConfidenceBasis")?.value || "",
            sourceBasis: document.getElementById("historicalSourceBasis")?.value || "",
            sourceTitle: document.getElementById("historicalSourceTitle")?.value || "",
            sourceReference: document.getElementById("historicalSourceReference")?.value || "",
            sourceAccount: document.getElementById("historicalSourceAccount")?.value || "",
            uncertaintyNote: document.getElementById("historicalUncertainty")?.value || "",
            privacyFlag: document.getElementById("historicalPrivacyFlag")?.value || "",
        };
    }

    // the coded value and issuing authority of a claim kind that takes them:
    // a code chosen from the list (legal standing, site state) or typed
    // (other use, classifications, polity); empty for any other kind
    historicalClaimCodedValues(kind) {
        if (!HISTORICAL_CLAIM_VALUE_PROMPTS[kind]) return {};
        const listed = HISTORICAL_CLAIM_CODE_LISTS()[kind];
        const valueCode = listed
            ? document.getElementById("historicalValueCodeSelect")?.value || ""
            : document.getElementById("historicalValueCodeText")?.value || "";
        const issuingAuthority = HISTORICAL_CLAIM_AUTHORITY_KINDS.includes(kind) ? document.getElementById("historicalIssuingAuthority")?.value || "" : "";
        return { valueCode, ...(issuingAuthority ? { issuingAuthority } : {}) };
    }

    // shows the value and authority fields the chosen claim kind takes
    updateHistoricalKindControls() {
        const kind = document.getElementById("historicalClaimKind")?.value || "";
        const prompt = HISTORICAL_CLAIM_VALUE_PROMPTS[kind];
        const row = document.getElementById("historicalValueCodeRow");
        const select = document.getElementById("historicalValueCodeSelect");
        const textField = document.getElementById("historicalValueCodeText");
        const listed = HISTORICAL_CLAIM_CODE_LISTS()[kind];
        if (row) row.hidden = !prompt;
        const promptEl = document.getElementById("historicalValueCodePrompt");
        if (promptEl) promptEl.textContent = prompt || "Value";
        if (select) {
            select.hidden = !listed;
            if (listed && select.dataset.kind !== kind) {
                select.innerHTML = `<option value="">Choose one...</option>${listed.map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(code.replace(/_/g, " "))}</option>`).join("")}`;
                select.dataset.kind = kind;
            }
        }
        if (textField) textField.hidden = Boolean(listed) || !prompt;
        const authority = document.getElementById("historicalIssuingAuthorityRow");
        if (authority) authority.hidden = !HISTORICAL_CLAIM_AUTHORITY_KINDS.includes(kind);
    }

    // keeps open-state controls consistent with the selected temporal object.
    updateHistoricalTimingControls() {
        const timing = document.getElementById("historicalClaimTiming")?.value || "";
        const continues = document.getElementById("historicalContinues");
        const latest = document.getElementById("historicalLatestDate");
        if (continues) {
            continues.disabled = timing !== "state";
            if (timing !== "state") continues.checked = false;
        }
        if (latest) {
            latest.disabled = Boolean(continues?.checked);
            // a disabled field must not hold a value the validator will
            // reject and the ra can no longer edit
            if (latest.disabled) latest.value = "";
        }
    }

    // mounts and wires a fresh repeatable historical-claim form.
    renderHistoricalClaimEntry(context, options = {}) {
        this.setEntryOpen(true);
        const panel = document.getElementById("detailPanel");
        if (!panel || !context || !window.PowHistoricalClaim) return;
        this.dateFloorTaskKey = context.taskId || null;
        panel.innerHTML = this.historicalClaimFormHtml(context, options);
        const form = document.getElementById("historicalClaimForm");
        const markDirty = () => this.markFormDirty(`history-${context.taskId}`);
        form?.addEventListener("input", markDirty);
        form?.addEventListener("change", markDirty);
        document.getElementById("historicalClaimKind")?.addEventListener("change", () => this.updateHistoricalKindControls());
        this.updateHistoricalKindControls();
        document.getElementById("historicalClaimTiming")?.addEventListener("change", () => this.updateHistoricalTimingControls());
        document.getElementById("historicalContinues")?.addEventListener("change", () => this.updateHistoricalTimingControls());
        this.updateHistoricalTimingControls();
        form?.addEventListener("submit", event => {
            event.preventDefault();
            this.submitHistoricalClaim(context, options.recordedCount || 0);
        });
        document.getElementById("finishHistoricalClaimsButton")?.addEventListener("click", () => {
            if (this.formDirty && !window.confirm("Discard this unfinished historical claim?")) return;
            this.clearFormDirty();
            if (context.nomination) {
                this.enterPinMode();
            } else {
                this.openNextAvailableTask();
            }
        });
        // the periods pane attaches to the same parent evidence record
        document.getElementById("historyToOccupancyButton")?.addEventListener("click", () => {
            if (this.formDirty && !window.confirm("Discard this unfinished historical claim?")) return;
            this.clearFormDirty();
            this.renderOccupancyEntry(context);
        });
        this.focusDetailPanel();
    }

    // submits one claim and returns a clean form for another distinct claim.
    async submitHistoricalClaim(context, recordedCount) {
        const form = document.getElementById("historicalClaimForm");
        const status = document.getElementById("historicalClaimStatus");
        const submitButton = document.getElementById("submitHistoricalClaimButton");
        if (!form || !window.PowHistoricalClaim) return;
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in before recording known history.";
            return;
        }
        const values = this.historicalClaimValues();
        this.dateFloorTaskKey = context.taskId || null;
        const inputError = window.PowHistoricalClaim.validateHistoricalClaim(values, context.referenceDate);
        if (inputError) {
            if (status) status.textContent = inputError;
            return;
        }
        submitButton.disabled = true;
        if (status) status.textContent = "Recording this historical claim for review...";
        this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;
        try {
            const result = await this.backend.submitHistoricalClaim({
                clientSubmissionId: form.dataset.submissionId,
                taskId: context.taskId,
                parentEvidenceDraftId: context.parentEvidenceDraftId,
                claim: window.PowHistoricalClaim.historicalClaimPayload(values),
                clientContext: {
                    portal_version: "historical-claim-v1",
                },
            });
            this.clearFormDirty();
            this.taskHistoryByTaskId.delete(context.taskId);
            this.renderHistoricalClaimEntry(context, {
                recordedCount: recordedCount + 1,
                statusMessage: result.deduped
                    ? "That historical claim was already recorded; nothing was duplicated."
                    : "Historical claim recorded for human review. Add another claim only when it concerns a distinct event or state.",
            });
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            submitButton.disabled = false;
            if (status) status.textContent = `${error.message || "Could not record the historical claim."} Your entries remain here; try again.`;
        } finally {
            this.entrySubmitsInFlight = Math.max((this.entrySubmitsInFlight || 1) - 1, 0);
        }
    }

    // ---- occupancy lane: where and when the place was used for worship ----
    // (docs/development/occupancy-build-brief-2026-09-02.md section 5). one
    // submission is a set of period cards plus one shared provenance block,
    // attached to the same parent evidence record as known history. the
    // cards live in this.occupancyDraft so a detour through the pin flow for
    // one card's location returns to the pane with every card intact.

    occupancyBlankSegment(context, overrides = {}) {
        const fromParent = Boolean(context?.referenceDateFromParent);
        return {
            startMode: "known",
            startDate: "",
            startNotEarlierThan: "",
            startNotLaterThan: "",
            startAround: false,
            startBasis: "",
            endMode: fromParent ? "still_active" : "known",
            endDate: "",
            endNotEarlierThan: "",
            endNotLaterThan: "",
            endAround: false,
            endBasis: "",
            endReason: "",
            stillActiveAsof: fromParent ? context.referenceDate : "",
            // r-f1': not stated until the ra chooses; an unstated frequency
            // derives no level of use
            useFrequency: "",
            // definition 0.1.7: a new card is a period of worship until the
            // contributor says otherwise; coverage has no default;
            // the link id is settled from the card before it (ensureLinkIds)
            cardKind: DEFAULT_CARD_CHOICE.card_kind,
            occurrence: DEFAULT_CARD_CHOICE.occurrence,
            establishedBasis: [],
            coverage: "",
            linkId: "",
            sameAsPin: true,
            location: null,
            locationSummary: "",
            ...overrides,
        };
    }

    occupancyBlankProvenance() {
        return {
            confidence: "",
            confidenceBasis: "",
            sourceBasis: "",
            sourceTitle: "",
            sourceReference: "",
            sourceAccount: "",
            uncertaintyNote: "",
            privacyFlag: "needs_review",
        };
    }

    // the task's point, when the map knows it; the server resolves
    // "same place as the pin" against it either way
    occupancyTaskPoint(taskId) {
        if (taskId === RAPID_PIN_PERIODS_KEY) {
            if (this.pinConfirmed) return { latitude: this.pinConfirmed.latitude, longitude: this.pinConfirmed.longitude };
            const pending = this.pinMarker?.getLatLng?.();
            return pending ? { latitude: pending.lat, longitude: pending.lng } : null;
        }
        const coords = this.featureForTaskId(taskId)?.geometry?.coordinates || [];
        if (coords.length < 2) return null;
        return { latitude: Number(coords[1]), longitude: Number(coords[0]) };
    }

    occupancyCardHtml(segment, index, count, segments = []) {
        const s = segment;
        // the first card's render settles every card's link, so a card just
        // added reads as the community it continues
        if (index === 0 && segments.length) ensureLinkIds(segments);
        const dateInput = (name, placeholder) => `<input data-field="${name}" type="text" inputmode="numeric" maxlength="10" placeholder="${placeholder}" value="${escapeHtml(s[name] || "")}">`;
        const choice = cardChoiceOf(s);
        const attestation = choice.card_kind === "attestation";
        // a card that records other use, or a source silent on worship, asks
        // no worship question: its dates read From and To
        const worshipCard = choice.occurrence === "took_place";
        const cardName = attestation ? "Record" : worshipCard ? "Period" : choice.occurrence === "did_not_take_place" ? "Other use" : "Silent source";
        const link = linkPlacement(segments.length ? segments : [s], segments.length ? index : 0);
        const startModes = attestation
            ? OCCUPANCY_START_MODE_OPTIONS.filter(([value]) => value === "known" || value === "between")
            : OCCUPANCY_START_MODE_OPTIONS;
        const frequencyOptions = s.useFrequency === "uncertain"
            ? [...OCCUPANCY_USE_FREQUENCY_OPTIONS, LEGACY_USE_FREQUENCY_OPTION]
            : OCCUPANCY_USE_FREQUENCY_OPTIONS;
        const ticked = new Set(Array.isArray(s.establishedBasis) ? s.establishedBasis : []);
        return `
            <fieldset class="occupancy-card" data-index="${index}">
                <legend>${cardName} ${index + 1}${count > 1 ? ` of ${count}` : ""}${link.count > 1 ? ` · community ${link.ordinal}` : ""}</legend>
                <label class="occupancy-card-choice">
                    What is this card?
                    <select data-card-choice>${selectOptionsHtml(CARD_CHOICES.map(option => [option.value, option.label]), choice.value)}</select>
                </label>
                <div class="occupancy-block" data-block="start">
                    <div class="occupancy-block-title">${attestation ? "Date of the record" : worshipCard ? "Began" : "From"}</div>
                    <div class="field-grid">
                        <label>
                            ${attestation ? "How is the date known?" : "How is the start known?"}
                            <select data-field="startMode">${selectOptionsHtml(startModes, s.startMode || "known")}</select>
                        </label>
                        <label data-show="known">
                            Date
                            ${dateInput("startDate", "1954 or 1954-03-01")}
                        </label>
                        <label data-show="between">
                            Not earlier than
                            ${dateInput("startNotEarlierThan", "1950")}
                        </label>
                        <label data-show="between by">
                            Not later than
                            ${dateInput("startNotLaterThan", "1956")}
                        </label>
                    </div>
                    <label class="checkbox-label" data-show="known">
                        <input data-field="startAround" type="checkbox"${s.startAround ? " checked" : ""}>
                        <span>Around this year (records the year before to the year after)</span>
                    </label>
                    <label data-show="dated" data-kind="worship-period">
                        How is the start date known?
                        <select data-field="startBasis"><option value="">Choose one...</option>${selectOptionsHtml(OCCUPANCY_START_BASIS_OPTIONS, s.startBasis || "")}</select>
                    </label>
                </div>
                <div class="occupancy-block" data-block="end" data-kind="kind:period">
                    <div class="occupancy-block-title">${worshipCard ? "Ended" : "To"}</div>
                    <div class="field-grid">
                        <label>
                            How is the end known?
                            <select data-field="endMode">${selectOptionsHtml(OCCUPANCY_END_MODE_OPTIONS, s.endMode || "known")}</select>
                        </label>
                        <label data-show="still_active">
                            Still in use as of
                            ${dateInput("stillActiveAsof", "2010-06-01")}
                        </label>
                        <label data-show="known">
                            Date
                            ${dateInput("endDate", "1980 or 1980-11")}
                        </label>
                        <label data-show="between after">
                            Not earlier than
                            ${dateInput("endNotEarlierThan", "1978")}
                        </label>
                        <label data-show="between">
                            Not later than
                            ${dateInput("endNotLaterThan", "1982")}
                        </label>
                    </div>
                    <label class="checkbox-label" data-show="known">
                        <input data-field="endAround" type="checkbox"${s.endAround ? " checked" : ""}>
                        <span>Around this year (records the year before to the year after)</span>
                    </label>
                    <div class="field-grid" data-show="dated" data-kind="worship-period">
                        <label>
                            How is the end date known?
                            <select data-field="endBasis"><option value="">Choose one...</option>${selectOptionsHtml(OCCUPANCY_END_BASIS_OPTIONS, s.endBasis || "")}</select>
                        </label>
                        <label>
                            Why did it end?
                            <select data-field="endReason"><option value="">Choose one...</option>${selectOptionsHtml(OCCUPANCY_END_REASON_OPTIONS, s.endReason || "")}</select>
                        </label>
                    </div>
                    <div class="copy-help" data-show="reason:moved_within_site">${escapeHtml(VOCAB.gloss("END_REASON", "moved_within_site"))} It stays the same place; the next period records its new position.</div>
                    <div data-show="reason:relocated">
                        <div class="copy-help">${escapeHtml(VOCAB.gloss("END_REASON", "relocated"))} Later worship at the destination belongs to that place's own record.</div>
                        <label>
                            Linked place: the identifier of the place at the destination (if it is on the map)
                            <input data-field="successorSiteId" type="text" maxlength="200" autocomplete="off" value="${escapeHtml(s.successorSiteId || "")}">
                        </label>
                    </div>
                </div>
                <fieldset class="occupancy-block occupancy-coverage" data-kind="coverage">
                    <legend>Does the source show worship across all these years, or at some time within them? <span class="req-chip">required</span></legend>
                    ${COVERAGE_OPTIONS.map(([value, label]) => `
                    <label class="checkbox-label">
                        <input data-field="coverage" type="radio" name="occupancy-coverage-${index}" value="${escapeHtml(value)}"${s.coverage === value ? " checked" : ""}>
                        <span>${escapeHtml(label)}</span>
                    </label>`).join("")}
                    <div class="copy-help">If you have two separate records, such as a founding and a later directory entry, enter each as its own card. A reviewer can bridge the years between.</div>
                </fieldset>
                <fieldset class="occupancy-block occupancy-established" data-kind="worship">
                    <legend>What does the source show?</legend>
                    ${ESTABLISHED_BASIS_OPTIONS.map(([value, label]) => `
                    <label class="checkbox-label">
                        <input data-multi="establishedBasis" type="checkbox" value="${escapeHtml(value)}"${ticked.has(value) ? " checked" : ""}>
                        <span>${escapeHtml(label)}</span>
                    </label>`).join("")}
                    <div class="copy-help" data-kind="established-none">${escapeHtml(VOCAB.ESTABLISHED_BASIS_NONE_HELP)}</div>
                </fieldset>
                <div class="occupancy-block" data-block="use" data-kind="worship">
                    <label>
                        How often?
                        <select data-field="useFrequency"><option value=""${s.useFrequency ? "" : " selected"}>Choose one...</option>${selectOptionsHtml(frequencyOptions, s.useFrequency || "")}</select>
                    </label>
                </div>
                <details class="occupancy-block occupancy-card-source"${s.cardSourceTitle || s.cardSourceReference ? " open" : ""}>
                    <summary>This card's own source (if it is a different record)</summary>
                    <div class="copy-help">Use this when the card rests on another record than the periods' source, such as a later directory entry. Two cards with different sources let a reviewer bridge the years between them.</div>
                    <div class="field-grid">
                        <label>
                            Source title
                            <input data-field="cardSourceTitle" type="text" maxlength="500" value="${escapeHtml(s.cardSourceTitle || "")}">
                        </label>
                        <label>
                            Source reference
                            <input data-field="cardSourceReference" type="text" maxlength="2000" placeholder="URL, archive reference, or agreed file reference" value="${escapeHtml(s.cardSourceReference || "")}">
                        </label>
                    </div>
                </details>
                ${this.occupancyCommunityHtml(s, link)}
                <div class="occupancy-block" data-block="location">
                    <div class="occupancy-block-title">Location</div>
                    <label class="checkbox-label">
                        <input data-field="sameAsPin" type="checkbox"${s.sameAsPin !== false ? " checked" : ""}>
                        <span>Same place as the pin</span>
                    </label>
                    <div class="occupancy-distinct" data-role="distinct"${s.sameAsPin === false ? "" : " hidden"}>
                        <div class="copy-status" data-role="locationSummary">${escapeHtml(s.locationSummary || "No location placed yet.")}</div>
                        <button type="button" class="secondary" data-action="place">${s.location ? "Move this period on the map" : "Place this period on the map"}</button>
                    </div>
                </div>
                <div class="occupancy-bounds" data-role="bounds" aria-live="polite"></div>
                ${count > 1 ? `<button type="button" class="tertiary" data-action="remove">Remove period ${index + 1}</button>` : ""}
            </fieldset>
        `;
    }

    // the community block of a card. the first card of each community-use
    // link holds its inputs; a later card of the same link names it only
    occupancyCommunityHtml(s, link) {
        if (!link.head) {
            const named = String(s.communityLabel || "").trim();
            return `<div class="copy-help occupancy-community-ref" data-kind="worship">Community: ${escapeHtml(named || `community ${link.ordinal}`)}, as on period ${link.headIndex + 1}.</div>`;
        }
        const field = (key, label, extra = "") => `
                        <label>
                            ${label}
                            <input data-field="${key}" type="text" maxlength="200" autocomplete="off" value="${escapeHtml(s[key] || "")}"${extra}>
                        </label>`;
        const select = (key, label, options) => `
                        <label>
                            ${label}
                            <select data-field="${key}"><option value="">Not stated</option>${selectOptionsHtml(options, s[key] || "")}</select>
                        </label>`;
        const sameBody = s.groupingBasis === "same_body";
        return `
                <div class="occupancy-block occupancy-community" data-kind="worship">
                    ${field("communityLabel", "Which community worshipped here? (if the source names it)", ' list="occupancyCommunityLabels"')}
                    ${sameBody ? field("organisingBodyLabel", 'The body that organises the worship of these communities <span class="req-chip">required</span>') : ""}
                    ${s.groupingBasis === "uncertain" ? '<div class="copy-status occupancy-flag" role="note">Flagged for review: you were not sure whether one body organises the worship of these communities. A reviewer must settle whether this is one place or two before the record is accepted.</div>' : ""}
                    <details class="optional-block occupancy-link-more"${s.moreOpen || (s.participationMode === "separately" && !s.asyncBasis) ? " open" : ""}>
                        <summary>More about this community's worship (optional)</summary>
                        <div class="field-grid">
                            ${select("communityRole", "Role", COMMUNITY_ROLE_OPTIONS)}
                            ${select("participationMode", "How did participants come?", PARTICIPATION_MODE_OPTIONS)}
                        </div>
                        <label data-kind="mode:separately">
                            Why does worship by people who come separately count here? <span class="req-chip">required when they came separately</span>
                            <select data-field="asyncBasis"><option value="">Choose one...</option>${selectOptionsHtml(ASYNC_BASIS_OPTIONS, s.asyncBasis || "")}</select>
                        </label>
                        <div class="field-grid">
                            ${field("spaceLabel", "The part of the place used")}
                            ${sameBody ? "" : field("organisingBodyLabel", "The organising body")}
                            ${field("worshipFormLabel", "The form of worship")}
                            ${field("traditionLabel", "The tradition")}
                        </div>
                        ${link.ordinal > 1 ? field("groupingNote", "Why these communities belong to one place (needed when their periods overlap at points over 50 m apart)") : ""}
                    </details>
                </div>`;
    }

    occupancyEntryHtml(context, draft, { statusMessage = "" } = {}) {
        const p = draft.provenance;
        const labelledOptions = (labels, selected) => Object.entries(labels)
            .map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`)
            .join("");
        return `
            <h2>Where and when was this place used for worship?</h2>
            <div class="pilot-note">
                One card per period at one location. Bounds are fine. The portal derives a proposal for each census year; a reviewer confirms it.
            </div>
            ${statusMessage ? `<div class="copy-status" role="status">${escapeHtml(statusMessage)}</div>` : ""}
            <form id="occupancyForm" class="rapid-current-form occupancy-form" data-submission-id="${escapeHtml(draft.submissionId)}">
                <div id="occupancyCards" class="occupancy-cards">
                    ${draft.segments.map((segment, index) => this.occupancyCardHtml(segment, index, draft.segments.length, draft.segments)).join("")}
                </div>
                ${communityDatalistHtml(draft.segments)}
                <div class="button-row">
                    <button id="occupancyAddPeriodButton" type="button" class="secondary">Add another period</button>
                    <button id="paneAddCommunityButton" type="button" class="secondary" aria-expanded="false" aria-controls="paneCommunityGate">Add another community here</button>
                </div>
                ${this.communityGateHtml("pane", context.taskId)}
                ${this.periodsGapPromptHtml("pane")}
                ${this.functionChainHtml("pane", draft.chain)}
                ${this.periodsPreviewHtml("pane")}
                ${this.occupancyProvenanceHtml(p, draft.segments[0] || {})}
                <div class="button-row">
                    <button id="occupancySubmitButton" class="primary" type="submit">Record these periods for review</button>
                    <button id="occupancyDoneButton" class="secondary" type="button">${this.occupancyDoneLabel(context)}</button>
                </div>
                <div id="occupancyStatus" class="copy-status" aria-live="polite"></div>
            </form>
        `;
    }

    // how sure the contributor is of a set of periods, and on what kind of
    // source (definition 0.1.7): three confidence levels with
    // their criteria beside the select, a second source for High, and the
    // OpenStreetMap and imagery limits. shared is the first card, which
    // carries the source kind and second source for the set
    occupancyAssessmentHtml(p, shared = {}) {
        const labelledOptions = (labels, selected) => Object.entries(labels)
            .map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`)
            .join("");
        const legacy = p.confidence === "uncertain"
            ? `<option value="uncertain" selected>${escapeHtml(VOCAB.label("CONFIDENCE", "uncertain"))}</option>`
            : "";
        return `
                    <div class="occupancy-assessment" data-role="assessment">
                        <div class="field-grid">
                            <label>
                                Confidence
                                <select id="occConfidence"><option value="">Choose one...</option>${labelledOptions(HISTORICAL_CONFIDENCE_LABELS, p.confidence)}${legacy}</select>
                            </label>
                            <label>
                                Why this confidence?
                                <input id="occConfidenceBasis" type="text" maxlength="2000" value="${escapeHtml(p.confidenceBasis)}">
                            </label>
                        </div>
                        <div class="copy-help">${escapeHtml(CONFIDENCE_HELP)}</div>
                        <div class="field-grid">
                            <label>
                                What kind of source is this?
                                <select id="occSourceKind"><option value="">Choose one...</option>${selectOptionsHtml(SOURCE_KIND_OPTIONS, shared.sourceKind || "")}</select>
                            </label>
                            <label data-role="second-source">
                                Second independent source (needed for High)
                                <input id="occSecondSource" type="text" maxlength="2000" placeholder="URL, archive reference, or agreed file reference" value="${escapeHtml(shared.secondSourceReference || "")}">
                            </label>
                        </div>
                        <div class="copy-help" data-role="source-kind-note" aria-live="polite">${escapeHtml(sourceKindNote(shared.sourceKind))}</div>
                    </div>
        `;
    }

    // the shared provenance block of a periods submission (pane and guided
    // form); the guided form shows the assessment apart, outside the block a
    // "same source" tick hides
    occupancyProvenanceHtml(p, shared = {}, { assessment = true } = {}) {
        const labelledOptions = (labels, selected) => Object.entries(labels)
            .map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`)
            .join("");
        return `
                <fieldset class="historical-date-block occupancy-provenance">
                    <legend>Source for these periods</legend>
                    ${assessment ? this.occupancyAssessmentHtml(p, shared) : ""}
                    <div class="field-grid">
                        <label>
                            Source or informant basis
                            <select id="occSourceBasis"><option value="">Choose one...</option>${labelledOptions(HISTORICAL_SOURCE_BASIS_LABELS, p.sourceBasis)}</select>
                        </label>
                        <label>
                            Source title or brief description
                            <input id="occSourceTitle" type="text" maxlength="2000" placeholder="e.g. foundation plaque at west entrance" value="${escapeHtml(p.sourceTitle)}">
                        </label>
                    </div>
                    <label>
                        Source URL, archive reference, or agreed file reference (required for a named public source)
                        <input id="occSourceReference" type="text" maxlength="2000" value="${escapeHtml(p.sourceReference)}">
                    </label>
                    <label>
                        What the source says about these periods
                        <textarea id="occSourceAccount" rows="3" maxlength="2000" placeholder="Retain the source wording. Do not turn ‘after the war’ into years unless the source does.">${escapeHtml(p.sourceAccount)}</textarea>
                    </label>
                    <label>
                        What remains uncertain? (required when a period has no dated start or end)
                        <textarea id="occUncertainty" rows="2" maxlength="2000">${escapeHtml(p.uncertaintyNote)}</textarea>
                    </label>
                    <label>
                        Sensitivity and privacy
                        <select id="occPrivacyFlag">${selectOptionsHtml(PRIVACY_FLAG_OPTIONS, p.privacyFlag || "needs_review")}</select>
                    </label>
                </fieldset>
        `;
    }

    // ---- pr-e: periods inside the guided form (assigned tasks) ----
    // the ruled route for census-year states on assigned tasks: the ra
    // records periods, the preview states what the server will propose, a
    // reviewer confirms. state lives per task so a rebuild of the detail
    // panel (pin flow, year change, sign-in) keeps the cards

    currentTaskIdForForm() {
        return this.selectedTask?.properties?.task_id || "";
    }

    // the evidence date anchors a still-in-use card (finding 7): the source
    // date typed in the form, else nothing until the ra supplies it
    guidedReferenceDate(taskId) {
        const id = taskId === RAPID_PIN_PERIODS_KEY ? "pinObservedOn" : "sourceDateInput";
        return document.getElementById(id)?.value?.trim() || "";
    }

    // the rapid form's cards default to their own source and confidence: a
    // rapid observation carries no assessment confidence to inherit
    guidedPeriodsDefaultSameSource(taskId) {
        return taskId !== RAPID_PIN_PERIODS_KEY;
    }

    // device persistence, keyed by country, user, and task, so a shared
    // browser never shows one user's cards to another
    guidedPeriodsStorageKey(taskId) {
        const user = this.backendUser?._id || this.backend?.user?._id || "anon";
        const prefix = window.PowOccupancy?.guidedPeriodsStoragePrefix(COUNTRY_CONFIG.countryCode, user)
            || `powGuidedPeriods:${COUNTRY_CONFIG.countryCode}:${user}:`;
        return `${prefix}${taskId}`;
    }

    persistGuidedPeriods(taskId) {
        const state = this.guidedPeriodsByTaskId.get(taskId);
        if (!state) return;
        try {
            window.localStorage.setItem(this.guidedPeriodsStorageKey(taskId), JSON.stringify({
                saved_at: Date.now(),
                submissionId: state.submissionId || "",
                segments: state.segments,
                gapAnswer: state.gapAnswer,
                gapNote: state.gapNote,
                sameSource: state.sameSource,
                provenance: state.provenance,
                chain: state.chain,
                ...(state.placeKey ? { placeKey: state.placeKey } : {}),
                // the observation date a blank quick-entry card inherits, so
                // a later reader can tell an inherited as-of date from one
                // the contributor typed
                ...(taskId === RAPID_PIN_PERIODS_KEY ? { referenceDate: state.referenceDate || "" } : {}),
            }));
        } catch (error) {
            // private windows or blocked storage lose autosave only
        }
    }

    readGuidedPeriodsStorage(taskId) {
        try {
            const raw = window.localStorage.getItem(this.guidedPeriodsStorageKey(taskId));
            const record = raw ? JSON.parse(raw) : null;
            return record && Array.isArray(record.segments) && record.segments.length ? record : null;
        } catch (error) {
            return null;
        }
    }

    clearGuidedPeriods(taskId) {
        if (!taskId) return;
        this.guidedPeriodsByTaskId.delete(taskId);
        try {
            window.localStorage.removeItem(this.guidedPeriodsStorageKey(taskId));
        } catch (error) {
            // nothing to clear when storage is unavailable
        }
    }

    clearAllGuidedPeriods(userId) {
        this.guidedPeriodsByTaskId.clear();
        try {
            const prefix = window.PowOccupancy?.guidedPeriodsStoragePrefix(COUNTRY_CONFIG.countryCode, userId);
            if (!prefix) return;
            const keys = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
                const key = window.localStorage.key(i);
                if (key && key.startsWith(prefix)) keys.push(key);
            }
            keys.forEach(key => window.localStorage.removeItem(key));
        } catch (error) {
            // storage unavailable: nothing persisted to clear
        }
    }

    guidedPeriodsState(taskId) {
        let state = this.guidedPeriodsByTaskId.get(taskId);
        if (!state) {
            const stored = this.readGuidedPeriodsStorage(taskId);
            // before the form mounts the observation date is not readable;
            // the inherited date stored with the cards stands in
            const referenceDate = this.guidedReferenceDate(taskId) || stored?.referenceDate || "";
            const blankChain = () => (window.PowFunctionChain ? window.PowFunctionChain.blankChain() : null);
            state = stored
                ? { submissionId: stored.submissionId || "", segments: stored.segments, gapAnswer: stored.gapAnswer || "", sameSource: stored.sameSource !== false, provenance: stored.provenance || this.occupancyBlankProvenance(), gapNote: stored.gapNote || "", referenceDate, loadedFrom: "", chain: stored.chain || blankChain(), ...(stored.placeKey ? { placeKey: stored.placeKey } : {}) }
                : { submissionId: "", segments: [this.occupancyBlankSegment({ referenceDate, referenceDateFromParent: true })], gapAnswer: "", sameSource: this.guidedPeriodsDefaultSameSource(taskId), provenance: this.occupancyBlankProvenance(), gapNote: "", referenceDate, loadedFrom: "", chain: blankChain() };
            this.guidedPeriodsByTaskId.set(taskId, state);
        }
        return state;
    }

    // the cards as saved with the draft (finding 2): plain card values, the
    // shared provenance, and the gap answer, so a later open restores them
    guidedPeriodsSnapshot(taskId) {
        const state = this.guidedPeriodsByTaskId.get(taskId);
        if (!state || !window.PowOccupancy?.cardsTouched(state.segments)) return [];
        const chain = state.chain && window.PowFunctionChain?.chainTouched(state.chain) ? state.chain : undefined;
        return state.segments.map((seg, index) => ({ ...seg, _gapAnswer: state.gapAnswer, _gapNote: state.gapNote, _sameSource: state.sameSource, _provenance: state.provenance, ...(index === 0 && chain ? { _chain: chain } : {}) }));
    }

    adoptGuidedPeriods(taskId, cards, provenance, reason) {
        const state = this.guidedPeriodsState(taskId);
        const first = cards[0] || {};
        state.segments = cards.map(card => {
            const { _gapAnswer, _gapNote, _sameSource, _provenance, _chain, ...values } = card;
            return values;
        });
        if (first._chain) state.chain = first._chain;
        state.gapAnswer = first._gapAnswer || state.gapAnswer;
        state.gapNote = first._gapNote || state.gapNote;
        state.sameSource = first._sameSource !== false;
        state.provenance = first._provenance || provenance || state.provenance;
        return state;
    }

    // true when the ra has typed anything into the cards beyond the blank
    guidedPeriodsTouched(taskId) {
        const state = this.guidedPeriodsByTaskId.get(taskId);
        return Boolean(state && window.PowOccupancy?.cardsTouched(state.segments));
    }

    guidedChainTouched(taskId) {
        const state = this.guidedPeriodsByTaskId.get(taskId);
        return Boolean(state?.chain && window.PowFunctionChain?.chainTouched(state.chain));
    }

    guidedPeriodsHtml(taskId) {
        if (!window.PowOccupancy || !taskId) return "";
        const state = this.guidedPeriodsState(taskId);
        return `
            <div class="guided-periods" id="guidedPeriods">
                <div class="occupancy-block-title" id="guidedPeriodsTitle">When was this place used for worship?</div>
                <div class="copy-help">One card per period at one location; bounds are fine. The census-year states are derived from these and a reviewer confirms them. Never let one period span a spell when no worship happened here.</div>
                <div id="guidedPeriodsCards" class="occupancy-cards">
                    ${state.segments.map((segment, index) => this.occupancyCardHtml(segment, index, state.segments.length, state.segments)).join("")}
                </div>
                ${communityDatalistHtml(state.segments)}
                <div class="button-row">
                    <button id="guidedAddPeriodButton" class="secondary" type="button">Add another period</button>
                    <button id="guidedAddCommunityButton" class="secondary" type="button" aria-expanded="false" aria-controls="guidedCommunityGate">Add another community here</button>
                </div>
                ${this.communityGateHtml("guided", taskId)}
                ${this.periodsGapPromptHtml("guided")}
                ${this.functionChainHtml("guided", state.chain)}
                ${this.periodsPreviewHtml("guided")}
                <fieldset class="historical-date-block occupancy-provenance">
                    <legend>How sure are you of these periods?</legend>
                    ${this.occupancyAssessmentHtml(state.provenance, state.segments[0] || {})}
                </fieldset>
                <label class="checkbox-label">
                    <input id="guidedPeriodsSameSource" type="checkbox"${state.sameSource ? " checked" : ""}>
                    <span>${taskId === RAPID_PIN_PERIODS_KEY ? "These periods rest on the same source as the observation above (its \"What did you directly observe?\" note becomes their source account)" : "These periods rest on the same source as the evidence below"}</span>
                </label>
                <div id="guidedPeriodsProvenance"${state.sameSource ? " hidden" : ""}>
                    ${this.occupancyProvenanceHtml(state.provenance, state.segments[0] || {}, { assessment: false })}
                </div>
            </div>
        `;
    }

    // pr-f: the function chain under the period cards — "What was it, and
    // did that change?" — shared by the guided form and the periods pane.
    // one starting label, then ordered changes; a state ends when the next
    // begins, so no state carries an end date
    chainDateHtml(prefix, scope, d) {
        const modeSel = selectOptionsHtml(FUNCTION_CHAIN_DATE_MODE_OPTIONS, d.dateMode || "known");
        const input = (name, placeholder) => `<input data-chain-field="${name}" type="text" inputmode="numeric" maxlength="10" placeholder="${placeholder}" value="${escapeHtml(d[name] || "")}">`;
        return `
            <div class="field-grid field-pair chain-date" data-chain-scope="${scope}">
                <label>When<select data-chain-field="dateMode">${modeSel}</select></label>
                <label data-chain-show="known">Date${input("date", "1888 or 1888-03")}</label>
                <label data-chain-show="between">Not earlier than${input("notEarlierThan", "1920")}</label>
                <label data-chain-show="between by">Not later than${input("notLaterThan", "1929")}</label>
                <label class="checkbox-label" data-chain-show="known"><input data-chain-field="around" type="checkbox"${d.around ? " checked" : ""}><span>Around this year</span></label>
            </div>`;
    }

    functionChainHtml(prefix, chain) {
        if (!window.PowFunctionChain) return "";
        const c = chain || window.PowFunctionChain.blankChain();
        const labelBasis = `<option value="">Label basis (choose one)...</option>${selectOptionsHtml(DENOMINATION_LABEL_BASIS_OPTIONS, c.start.labelBasis || "")}`;
        const changeRows = (c.changes || []).map((change, index) => {
            const words = FUNCTION_CHAIN_CHANGE_OPTIONS.find(([value]) => value === change.change)?.[1] || change.change;
            const needsLabel = change.change === "denomination_changed" || change.change === "shared_use_began" || change.change === "worship_resumed";
            const labelPlaceholder = change.change === "shared_use_began"
                ? "Group that shared the place, as the source gives it"
                : change.change === "worship_resumed"
                    ? "Denomination that resumed worship, as the source gives it"
                    : "New denomination, as the source gives it";
            return `
                <fieldset class="chain-change" data-chain-index="${index}">
                    <legend>Change ${index + 1}: ${escapeHtml(words)}</legend>
                    ${needsLabel ? `<label>Label<input data-chain-field="label" type="text" maxlength="256" placeholder="${labelPlaceholder}" value="${escapeHtml(change.label || "")}"></label>` : ""}
                    ${change.change === "use_became_intermittent" ? `<label>How often after the change?<select data-chain-field="frequency"><option value="">Choose one...</option>${selectOptionsHtml(OCCUPANCY_USE_FREQUENCY_OPTIONS.filter(([value]) => value !== "regular"), change.frequency || "")}</select></label>` : ""}
                    ${change.change === "other" ? `<label>What changed? (at least 12 characters)<input data-chain-field="note" type="text" maxlength="2000" value="${escapeHtml(change.note || "")}"></label>` : ""}
                    ${this.chainDateHtml(prefix, `change-${index}`, change)}
                    <button type="button" class="tertiary" data-chain-action="remove" data-chain-index="${index}">Remove change ${index + 1}</button>
                </fieldset>`;
        }).join("");
        return `
            <div id="${prefix}FunctionChain" class="function-chain" data-chain-prefix="${prefix}">
                <div class="occupancy-block-title">What was it, and did that change?</div>
                <div class="copy-help">The tradition or denomination at the start, as the source gives it, then each change in order. A state ends when the next change begins. A desacralisation closes the period above; intermittent use splits it at that date.</div>
                <fieldset class="chain-change chain-start" data-chain-index="start">
                    <legend>At the start</legend>
                    <div class="field-grid">
                        <label>Tradition or denomination<input data-chain-field="label" type="text" maxlength="256" placeholder="e.g. Presbyterian" value="${escapeHtml(c.start.label || "")}"></label>
                        <label>How the label is known<select data-chain-field="labelBasis">${labelBasis}</select></label>
                    </div>
                    ${this.chainDateHtml(prefix, "start", c.start)}
                </fieldset>
                <div id="${prefix}ChainChanges">${changeRows}</div>
                <div class="button-row chain-add">
                    <label>Add a change<select id="${prefix}ChainAddSelect">${selectOptionsHtml(FUNCTION_CHAIN_CHANGE_OPTIONS, "denomination_changed")}</select></label>
                    <button type="button" class="secondary" data-chain-action="add">Add a change</button>
                </div>
                <div class="occupancy-bounds" data-role="chainSummary" aria-live="polite"></div>
            </div>`;
    }

    // reads the chain block back into the state, exactly as typed; the
    // start-date default lives in chainWithDefaultStart, applied only once
    // the chain counts as touched
    readFunctionChain(prefix, chain) {
        const block = document.getElementById(`${prefix}FunctionChain`);
        if (!block || !chain) return;
        const read = (scopeEl, target) => {
            scopeEl.querySelectorAll("[data-chain-field]").forEach(field => {
                if (field.closest("[data-chain-index]") !== scopeEl) return;
                target[field.dataset.chainField] = field.type === "checkbox" ? field.checked : field.value;
            });
        };
        const start = block.querySelector('[data-chain-index="start"]');
        if (start) read(start, chain.start);
        block.querySelectorAll('[data-chain-index]:not([data-chain-index="start"])').forEach(el => {
            const change = chain.changes[Number(el.dataset.chainIndex)];
            if (change) read(el, change);
        });
    }

    // the chain as validated, derived and sent: when the ra named a
    // denomination but typed no start date, the first period's start rides
    // in as the chain's start. this is a copy for the touched chain only;
    // copying the date into the state at read time made a bare build year
    // count as a half-filled chain and demanded a denomination the ra never
    // set out to give (watts, st brigid's loburn, 2026-09-08)
    chainWithDefaultStart(chain, segments) {
        if (!chain) return chain;
        const start = { ...chain.start };
        const first = segments?.[0];
        if (first && !start.date && !start.notEarlierThan && !start.notLaterThan && (first.startDate || first.startNotLaterThan)) {
            start.dateMode = first.startMode === "known" ? "known" : first.startMode === "by" ? "by" : "between";
            start.date = first.startMode === "known" ? first.startDate : "";
            start.around = Boolean(first.startAround);
            start.notEarlierThan = first.startMode === "between" ? first.startNotEarlierThan : "";
            start.notLaterThan = first.startMode !== "known" ? first.startNotLaterThan : "";
        }
        return { ...chain, start };
    }

    // shows only the date fields each mode uses and restates the chain
    updateFunctionChainBlock(prefix, chain) {
        const block = document.getElementById(`${prefix}FunctionChain`);
        if (!block || !chain || !window.PowFunctionChain) return;
        block.querySelectorAll("[data-chain-index]").forEach(el => {
            const target = el.dataset.chainIndex === "start" ? chain.start : chain.changes[Number(el.dataset.chainIndex)];
            const mode = target?.dateMode || "known";
            el.querySelectorAll("[data-chain-show]").forEach(element => {
                if (element.closest("[data-chain-index]") !== el) return;
                element.hidden = !element.dataset.chainShow.split(" ").includes(mode);
            });
        });
        const summary = block.querySelector('[data-role="chainSummary"]');
        if (summary) {
            summary.textContent = window.PowFunctionChain.chainTouched(chain)
                ? window.PowFunctionChain.describeChain(chain).join(" · ")
                : "";
        }
    }

    // wires the chain block: add / remove changes, and the chain's effect on
    // the cards (a desacralisation closes the period, intermittent use
    // splits it); returns true when the cards changed and need a repaint
    handleFunctionChainClick(event, prefix, state, referenceDate) {
        const button = event.target?.closest?.("button[data-chain-action]");
        if (!button || !state.chain || !window.PowFunctionChain) return null;
        if (button.dataset.chainAction === "add") {
            const kind = document.getElementById(`${prefix}ChainAddSelect`)?.value || "denomination_changed";
            state.chain.changes.push(window.PowFunctionChain.blankChange(kind));
            return { cards: false, chain: true };
        }
        if (button.dataset.chainAction === "remove") {
            state.chain.changes.splice(Number(button.dataset.chainIndex), 1);
            return { cards: false, chain: true };
        }
        return null;
    }

    // applies a complete desacralisation or intermittent-use change to the
    // cards; returns the words of what was done, or ""
    applyChainToCards(state, referenceDate) {
        if (!state.chain || !window.PowFunctionChain || !window.PowOccupancy) return "";
        const complete = state.chain.changes.every(change => {
            if (change.change !== "desacralised" && change.change !== "use_became_intermittent") return true;
            const d = window.PowFunctionChain.normaliseDate(change);
            const ok = value => window.PowOccupancy.isValidPartialDate(value);
            const dated = d.dateMode === "known" ? ok(d.date) : d.dateMode === "between" ? ok(d.notEarlierThan) && ok(d.notLaterThan) : ok(d.notLaterThan);
            return dated && (change.change !== "use_became_intermittent" || Boolean(change.frequency));
        });
        if (!complete) return "";
        const applied = window.PowFunctionChain.applyToPeriods(state.chain, state.segments, referenceDate);
        if (applied.notes.length === 0) return "";
        state.segments.splice(0, state.segments.length, ...applied.segments);
        return applied.notes.join(" ");
    }

    // the gap question and the derived preview, shared by the guided form
    // (prefix "guided") and the periods pane (prefix "pane")
    periodsGapPromptHtml(prefix) {
        return `
                <div id="${prefix}GapPrompt" class="gap-prompt" role="group" aria-label="Gap question" hidden>
                    <p><strong>Was there any spell when no worship happened here</strong> — a closure, a demolition, a rebuild?</p>
                    <div class="button-row">
                        <button type="button" class="secondary" data-gap="yes">Yes — add the later period</button>
                        <button type="button" class="secondary" data-gap="no">No</button>
                        <button type="button" class="secondary" data-gap="unsure">Not sure</button>
                    </div>
                    <div id="${prefix}GapUnsure" class="gap-unsure" hidden>
                        <p>Give what you know; leave the rest blank. Bounds are recorded, never an invented date. For the stop, give the date, or both the earliest and latest it could have been. With no dates to give, leave the place as one period and the note records that a gap could not be established.</p>
                        <div class="field-grid field-pair">
                            <label>It stopped in (date)<input id="${prefix}GapStopDate" type="text" inputmode="numeric" maxlength="10" placeholder="2011 or 2011-02"></label>
                            <label>…or between<input id="${prefix}GapStopEarliest" type="text" inputmode="numeric" maxlength="10" placeholder="earliest, e.g. 2011"></label>
                            <label>and<input id="${prefix}GapStopLatest" type="text" inputmode="numeric" maxlength="10" placeholder="latest, e.g. 2012"></label>
                        </div>
                        <div class="field-grid field-pair">
                            <label>In use again from (date)<input id="${prefix}GapAgainDate" type="text" inputmode="numeric" maxlength="10" placeholder="2019"></label>
                            <label>…or by<input id="${prefix}GapAgainBy" type="text" inputmode="numeric" maxlength="10" placeholder="2016"></label>
                        </div>
                        <div class="button-row">
                            <button type="button" class="primary" data-gap="apply">Record as two periods with these bounds</button>
                            <button type="button" class="secondary" data-gap="leave">Leave as one period</button>
                        </div>
                        <div id="${prefix}GapProblem" class="copy-status copy-status-error" aria-live="polite"></div>
                    </div>
                </div>`;
    }

    periodsPreviewHtml(prefix) {
        return `<div id="${prefix}PeriodsPreview" class="periods-preview" aria-live="polite"></div>`;
    }

    // shows the prompt while the state has one complete card and no settled
    // answer; "not sure" is settled only once bounds or the one-period note
    // are recorded, and its bounds panel stays open until then
    updateGapPrompt(prefix, state) {
        const prompt = document.getElementById(`${prefix}GapPrompt`);
        if (!state || !prompt) return;
        const unsettled = !state.gapAnswer || (state.gapAnswer === "unsure" && !state.gapNote);
        const show = state.segments.length === 1 && unsettled && this.guidedPeriodDatesComplete(state.segments[0]);
        prompt.hidden = !show;
        const unsure = document.getElementById(`${prefix}GapUnsure`);
        if (unsure) unsure.hidden = !(show && state.gapAnswer === "unsure");
    }

    updatePeriodsPreview(prefix, state, observed) {
        const preview = document.getElementById(`${prefix}PeriodsPreview`);
        if (!state || !preview || !window.PowOccupancy) return;
        const incomplete = state.segments.map((segment, index) => (this.guidedPeriodDatesComplete(segment) ? null : index + 1)).filter(Boolean);
        if (!window.PowOccupancy.cardsTouched(state.segments)) {
            preview.textContent = state.loadedFrom ? state.loadedFrom : "";
            preview.classList.remove("periods-preview-conflict");
            return;
        }
        if (incomplete.length) {
            preview.textContent = `Complete period ${incomplete.join(", ")} to preview the census-year states.`;
            preview.classList.remove("periods-preview-conflict");
            return;
        }
        if (!TARGET_YEARS.length) {
            preview.textContent = `Periods recorded. No census years are set for ${COUNTRY_CONFIG.countryName} yet; the census-year states derive once they are.`;
            preview.classList.remove("periods-preview-conflict");
            return;
        }
        ensureLinkIds(state.segments);
        const cards = v2Segments(state.segments);
        const links = occupancyLinksOf(cards);
        const derived = window.PowOccupancy.derivePresence(cards, TARGET_YEARS.map(Number), { links });
        const described = window.PowOccupancy.describePresence(derived, TARGET_YEARS, observed || {});
        const advisory = (window.PowOccupancy.advisories?.(cards) || []).map(text => ` ${text}`).join("");
        // pr-f: the denomination per year rides beside the presence when the
        // chain is complete enough to derive from
        let chainSentence = "";
        if (state.chain && window.PowFunctionChain?.chainTouched(state.chain)) {
            const chain = this.chainWithDefaultStart(state.chain, state.segments);
            const problem = window.PowFunctionChain.validateChain(chain, state.referenceDate || "", chainContextOf(cards, links));
            chainSentence = problem
                ? ` Chain: ${problem}`
                : ` ${window.PowFunctionChain.describeFunctions(window.PowFunctionChain.deriveFunctions(chain, TARGET_YEARS.map(Number)), TARGET_YEARS)}`;
        }
        preview.textContent = described.conflicts.length
            ? `${described.sentence} Conflict — ${described.conflicts.join("; ")}. Fix one of them before submitting.${chainSentence}${advisory}`
            : `${described.sentence}${chainSentence}${advisory} A reviewer confirms each year.`;
        preview.classList.toggle("periods-preview-conflict", described.conflicts.length > 0);
    }

    // answers the gap question on any state: "yes" adds the later period,
    // "unsure" records the answer and opens the bounds panel, "apply" takes
    // the bounds (finding 9: a latest-only stop is refused with a message
    // rather than forged into a between), "leave" keeps one period with a
    // note that no gap could be established. rerender(focusIndex) repaints
    // the owner's cards
    answerGap(prefix, state, answer, appendPeriod, rerender) {
        if (answer === "yes") {
            state.gapAnswer = "yes";
            appendPeriod();
            rerender(state.segments.length - 1);
            return;
        }
        if (answer === "no") {
            state.gapAnswer = "no";
            this.updateGapPrompt(prefix, state);
            return;
        }
        if (answer === "unsure") {
            state.gapAnswer = "unsure";
            this.updateGapPrompt(prefix, state);
            return;
        }
        if (answer === "leave") {
            state.gapAnswer = "unsure";
            state.gapNote = "Gap not established: the contributor could not say whether worship ever stopped here, so the place is recorded as one period.";
            rerender();
            return;
        }
        if (answer === "apply") {
            const value = id => document.getElementById(`${prefix}${id}`)?.value || "";
            const bounds = window.PowOccupancy.gapBounds(
                { date: value("GapStopDate"), earliest: value("GapStopEarliest"), latest: value("GapStopLatest") },
                { date: value("GapAgainDate"), by: value("GapAgainBy") },
            );
            const problem = document.getElementById(`${prefix}GapProblem`);
            if (bounds.problem) {
                if (problem) problem.textContent = bounds.problem;
                return;
            }
            if (problem) problem.textContent = "";
            const first = state.segments[0];
            const wasActive = first.endMode === "still_active";
            const asof = first.stillActiveAsof;
            Object.assign(first, bounds.first);
            const second = appendPeriod(bounds.second);
            if (wasActive) {
                second.endMode = "still_active";
                second.stillActiveAsof = asof;
            }
            const stopWords = value("GapStopDate") || [value("GapStopEarliest"), value("GapStopLatest")].filter(Boolean).join("–") || "an unknown date";
            const againWords = value("GapAgainDate") || (value("GapAgainBy") ? `by ${value("GapAgainBy")}` : "an unknown date");
            state.gapNote = `Gap possible, not established: worship may have stopped ${stopWords} and was in use again ${againWords}; the bounds record what is known.`;
            state.gapAnswer = "unsure";
            rerender(1);
        }
    }

    // after the cards are read: every card on a link, the link's attributes
    // from its first card, and the source kind and second source typed once
    // for the set written to every card
    finishCardRead(segments) {
        ensureLinkIds(segments);
        propagateLinkFields(segments);
        const kind = document.getElementById("occSourceKind");
        const second = document.getElementById("occSecondSource");
        if (kind || second) {
            segments.forEach(segment => {
                if (kind) segment.sourceKind = kind.value;
                if (second) segment.secondSourceReference = second.value;
            });
        }
    }

    // the one-body, one-precinct gate on "Add another community here"
    // (definition 0.1.7): yes adds a link organised by one
    // body, not sure adds a link flagged for review, no sends the contributor
    // to a new place at the same point
    communityGateHtml(prefix, taskId) {
        const referral = Boolean(taskId) && taskId !== RAPID_PIN_PERIODS_KEY;
        return `
                <div class="community-gate" id="${prefix}CommunityGate" hidden>
                    <p class="community-gate-question" id="${prefix}CommunityGateQuestion">${escapeHtml(COMMUNITY_GATE_QUESTION)}</p>
                    <div class="button-row" role="group" aria-labelledby="${prefix}CommunityGateQuestion">
                        <button type="button" class="secondary" data-community-gate="yes">Yes</button>
                        <button type="button" class="secondary" data-community-gate="no">No</button>
                        <button type="button" class="secondary" data-community-gate="unsure">Not sure</button>
                    </div>
                    <div class="community-gate-referral" data-role="referral" hidden tabindex="-1">
                        <p class="copy-help">${escapeHtml(SHARED_PRECINCT_REFERRAL)}</p>
                        ${referral
                            ? '<button type="button" class="primary" data-community-referral>Add a new place here instead</button>'
                            : '<p class="copy-help">Record this place first, then choose Add another place and drop the pin at the same point.</p>'}
                    </div>
                </div>
        `;
    }

    // true when the click was the gate's; append(overrides) adds a card to
    // the record and rerender(focusIndex) repaints it
    handleCommunityGateClick(event, prefix, state, { taskId, append, rerender }) {
        const gate = document.getElementById(`${prefix}CommunityGate`);
        const toggle = event.target?.closest?.(`#${prefix}AddCommunityButton`);
        if (toggle) {
            if (!gate) return true;
            gate.hidden = !gate.hidden;
            toggle.setAttribute?.("aria-expanded", gate.hidden ? "false" : "true");
            if (!gate.hidden) gate.querySelector("[data-community-gate]")?.focus?.();
            return true;
        }
        const answer = event.target?.closest?.("[data-community-gate]")?.dataset?.communityGate;
        if (answer) {
            const outcome = communityGateOutcome(answer);
            const referral = gate?.querySelector('[data-role="referral"]');
            if (!outcome) {
                if (referral) {
                    referral.hidden = false;
                    referral.focus?.();
                }
                return true;
            }
            if (referral) referral.hidden = true;
            ensureLinkIds(state.segments);
            // once a record has two links, each says why they are one place
            const firstLink = state.segments[0]?.linkId;
            const head = state.segments[0];
            if (head && !head.groupingBasis) {
                state.segments.filter(segment => segment.linkId === firstLink).forEach(segment => {
                    segment.groupingBasis = outcome.groupingBasis;
                });
            }
            append({
                linkId: mintLinkId(),
                groupingBasis: outcome.groupingBasis,
                ...(outcome.groupingBasis === "same_body" && head?.organisingBodyLabel ? { organisingBodyLabel: head.organisingBodyLabel } : {}),
            });
            rerender(state.segments.length - 1);
            return true;
        }
        if (event.target?.closest?.("[data-community-referral]")) {
            this.startSharedPrecinctReferral(taskId);
            return true;
        }
        return false;
    }

    // "No" at the gate: a new place at this record's point, entered as its
    // own place; the note tells the reviewer it may share the precinct
    startSharedPrecinctReferral(taskId) {
        if (!taskId || taskId === RAPID_PIN_PERIODS_KEY) return;
        if (this.formDirty && !window.confirm("Leave this record to add a new place here? Periods on an assigned task stay saved on this device.")) return;
        const props = this.featureForTaskId(taskId)?.properties || {};
        const point = this.occupancyTaskPoint(taskId);
        this.clearFormDirty();
        this.enterPinMode();
        if (!this.pinMode) return;
        this.pinSharedPrecinctRef = { task_id: taskId, name: String(props.name || "").trim() };
        if (point) this.placePin(L.latLng(point.latitude, point.longitude));
        this.renderPinPrecinctCard();
    }

    sharedPrecinctNote() {
        const ref = this.pinSharedPrecinctRef;
        if (!ref?.task_id) return "";
        const name = ref.name ? `"${ref.name}" (task ${ref.task_id})` : `task ${ref.task_id}`;
        return `Entered as its own place: a different body organises its worship than at ${name}, at the same point. The reviewer can link the two places as sharing a precinct.`;
    }

    // the rapid path carries the referral in the observation's uncertainty
    // note, the text its reviewer reads first
    withSharedPrecinctObservation(observation, newCandidate) {
        const note = newCandidate ? this.sharedPrecinctNote() : "";
        if (!note) return observation;
        return { ...observation, uncertainty_note: [note, observation.uncertainty_note].filter(Boolean).join("\n") };
    }

    renderPinPrecinctCard() {
        const card = document.getElementById("pinPrecinctCard");
        if (!card) return;
        const ref = this.pinSharedPrecinctRef;
        if (!ref?.task_id) {
            card.hidden = true;
            card.innerHTML = "";
            return;
        }
        card.hidden = false;
        card.innerHTML = `<strong>A separate place at the same point</strong><div>${escapeHtml(this.sharedPrecinctNote())}</div>`;
    }

    // the note under the source kind follows the kind chosen
    updateAssessmentBlock() {
        const note = document.querySelector('[data-role="source-kind-note"]');
        if (note) note.textContent = sourceKindNote(document.getElementById("occSourceKind")?.value || "");
    }

    readGuidedPeriods(taskId) {
        const state = this.guidedPeriodsByTaskId.get(taskId);
        const host = document.getElementById("guidedPeriodsCards");
        if (!state || !host) return;
        host.querySelectorAll(".occupancy-card").forEach(card => {
            const segment = state.segments[Number(card.dataset.index)];
            if (!segment) return;
            readCardFields(card, segment);
        });
        this.finishCardRead(state.segments);
        state.sameSource = document.getElementById("guidedPeriodsSameSource")?.checked !== false;
        this.readFunctionChain("guided", state.chain);
        const value = id => document.getElementById(id)?.value || "";
        if (document.getElementById("occConfidence")) {
            state.provenance = {
                confidence: value("occConfidence"),
                confidenceBasis: value("occConfidenceBasis"),
                sourceBasis: value("occSourceBasis"),
                sourceTitle: value("occSourceTitle"),
                sourceReference: value("occSourceReference"),
                sourceAccount: value("occSourceAccount"),
                uncertaintyNote: value("occUncertainty"),
                privacyFlag: value("occPrivacyFlag"),
            };
        }
    }

    // rebuilds only the cards, keeping the rest of the form as typed
    rerenderGuidedPeriods(taskId, { focusIndex } = {}) {
        const state = this.guidedPeriodsState(taskId);
        const host = document.getElementById("guidedPeriodsCards");
        if (!host) return;
        host.innerHTML = state.segments.map((segment, index) => this.occupancyCardHtml(segment, index, state.segments.length, state.segments)).join("");
        host.querySelectorAll(".occupancy-card").forEach(card => this.updateOccupancyCard(card, state.segments[Number(card.dataset.index)]));
        this.rerenderFunctionChain("guided", state.chain);
        this.updateGuidedGapPrompt(taskId);
        this.updateGuidedPeriodsPreview(taskId);
        if (Number.isInteger(focusIndex)) {
            const card = host.querySelector(`.occupancy-card[data-index="${focusIndex}"]`);
            card?.scrollIntoView?.({ block: "start", behavior: "smooth" });
            card?.querySelector("select, input")?.focus({ preventScroll: true });
        }
    }

    // repaints the chain block in place (the block's own host survives)
    rerenderFunctionChain(prefix, chain) {
        const block = document.getElementById(`${prefix}FunctionChain`);
        if (!block || !chain) return;
        block.outerHTML = this.functionChainHtml(prefix, chain);
        this.updateFunctionChainBlock(prefix, chain);
    }

    // a card's dates and bases are complete enough to derive from
    guidedPeriodDatesComplete(segment) {
        const occ = window.PowOccupancy;
        if (!occ) return false;
        const s = occ.normalise(segment);
        const ok = value => occ.isValidPartialDate(value);
        if (s.startMode === "known" && !ok(s.startDate)) return false;
        if (s.startMode === "between" && !(ok(s.startNotEarlierThan) && ok(s.startNotLaterThan))) return false;
        if (s.startMode === "by" && !ok(s.startNotLaterThan)) return false;
        if (s.startMode !== "unknown" && !s.startBasis) return false;
        if (s.endMode === "still_active" && !ok(s.stillActiveAsof)) return false;
        if (s.endMode === "known" && !ok(s.endDate)) return false;
        if (s.endMode === "between" && !(ok(s.endNotEarlierThan) && ok(s.endNotLaterThan))) return false;
        if (s.endMode === "after" && !ok(s.endNotEarlierThan)) return false;
        if (["known", "between", "after"].includes(s.endMode) && !s.endBasis) return false;
        return true;
    }

    updateGuidedGapPrompt(taskId) {
        this.updateGapPrompt("guided", this.guidedPeriodsByTaskId.get(taskId));
    }

    updateGuidedPeriodsPreview(taskId) {
        const observed = Object.fromEntries(TARGET_YEARS.map(year => [year, document.getElementById(`status${year}`)?.value || "not_assessed"]));
        this.updatePeriodsPreview("guided", this.guidedPeriodsByTaskId.get(taskId), observed);
    }

    bindGuidedPeriods(props) {
        const taskId = props?.task_id;
        const block = document.getElementById("guidedPeriods");
        if (!taskId || !block || !window.PowOccupancy) return;
        this.dateFloorTaskKey = taskId;
        const state = this.guidedPeriodsState(taskId);
        const rapidKey = taskId === RAPID_PIN_PERIODS_KEY;
        const sync = event => {
            this.readGuidedPeriods(taskId);
            this.markFormDirty(rapidKey ? "rapid-pin" : taskId);
            this.persistGuidedPeriods(taskId);
            const card = event?.target?.closest?.(".occupancy-card");
            if (card) this.updateOccupancyCard(card, state.segments[Number(card.dataset.index)]);
            if (event?.target?.closest?.(".function-chain")) this.updateFunctionChainBlock("guided", state.chain);
            this.updateGuidedGapPrompt(taskId);
            this.updateGuidedPeriodsPreview(taskId);
        };
        // finding 7: a still-in-use card is anchored to the evidence date
        const sourceDate = document.getElementById(rapidKey ? "pinObservedOn" : "sourceDateInput");
        sourceDate?.addEventListener("input", () => {
            const next = sourceDate.value.trim();
            const changed = window.PowOccupancy.syncStillActive(state.segments, state.referenceDate, next);
            state.referenceDate = next;
            if (changed) {
                this.persistGuidedPeriods(taskId);
                this.rerenderGuidedPeriods(taskId);
            }
        });
        // finding 4: a revision (or any reopened guided form) starts from the
        // periods this ra already recorded for the task, so a resubmission
        // re-records the whole set against the new parent instead of losing it
        if (!rapidKey && !window.PowOccupancy.cardsTouched(state.segments) && this.backend?.configured && this.backend.signedIn && !state.loadedFrom) {
            this.loadGuidedPeriodsFromRows(taskId).catch(() => {});
        }
        block.addEventListener("input", sync);
        block.addEventListener("change", event => {
            sync(event);
            const target = event.target;
            // pr-f: a complete desacralisation or intermittent-use change
            // writes the period it closes or splits, so the ra never types
            // the date twice
            if (target?.closest?.(".function-chain")) {
                const done = this.applyChainToCards(state, state.referenceDate || this.guidedReferenceDate(taskId));
                if (done) {
                    this.persistGuidedPeriods(taskId);
                    this.rerenderGuidedPeriods(taskId);
                    const preview = document.getElementById("guidedPeriodsPreview");
                    if (preview) preview.textContent = `${done} ${preview.textContent}`;
                }
                return;
            }
            if (target?.id === "guidedPeriodsSameSource") {
                const provenance = document.getElementById("guidedPeriodsProvenance");
                if (provenance) provenance.hidden = target.checked;
                return;
            }
            if (target?.id === "occSourceKind") this.updateAssessmentBlock();
            const card = target?.closest?.(".occupancy-card");
            if (!card) return;
            const index = Number(card.dataset.index);
            if (target.dataset?.cardChoice !== undefined) {
                this.persistGuidedPeriods(taskId);
                this.rerenderGuidedPeriods(taskId, { focusIndex: index });
                return;
            }
            if (target.dataset?.field === "endReason" && target.value === "moved_within_site" && index === state.segments.length - 1) {
                state.segments.push(this.occupancyBlankSegment({ referenceDate: state.segments[0].stillActiveAsof, referenceDateFromParent: false }, { sameAsPin: false }));
                state.gapAnswer = state.gapAnswer || "yes";
                this.rerenderGuidedPeriods(taskId, { focusIndex: index + 1 });
            }
        });
        // the grid's own selects also feed the conflict check
        TARGET_YEARS.forEach(year => {
            document.getElementById(`status${year}`)?.addEventListener("change", () => this.updateGuidedPeriodsPreview(taskId));
        });
        block.addEventListener("click", event => {
            if (event.target?.closest?.(".community-gate, #guidedAddCommunityButton")) {
                this.readGuidedPeriods(taskId);
                const handled = this.handleCommunityGateClick(event, "guided", state, {
                    taskId,
                    append: overrides => state.segments.push(this.occupancyBlankSegment({ referenceDate: state.referenceDate || this.guidedReferenceDate(taskId), referenceDateFromParent: true }, overrides)),
                    rerender: focusIndex => {
                        this.markFormDirty(rapidKey ? "rapid-pin" : taskId);
                        this.persistGuidedPeriods(taskId);
                        this.rerenderGuidedPeriods(taskId, { focusIndex });
                    },
                });
                if (handled) return;
            }
            const chainAction = this.handleFunctionChainClick(event, "guided", state, state.referenceDate);
            if (chainAction) {
                this.readGuidedPeriods(taskId);
                this.markFormDirty(taskId);
                this.persistGuidedPeriods(taskId);
                this.rerenderFunctionChain("guided", state.chain);
                this.updateGuidedPeriodsPreview(taskId);
                return;
            }
            const gap = event.target?.closest?.("button[data-gap]");
            if (gap) {
                this.readGuidedPeriods(taskId);
                this.answerGap("guided", state, gap.dataset.gap,
                    overrides => this.guidedAppendPeriod(taskId, overrides),
                    focusIndex => {
                        this.markFormDirty(taskId);
                        this.persistGuidedPeriods(taskId);
                        this.rerenderGuidedPeriods(taskId, { focusIndex });
                    });
                return;
            }
            const button = event.target?.closest?.("button[data-action]");
            if (!button) return;
            const card = button.closest(".occupancy-card");
            const index = Number(card?.dataset.index);
            if (!Number.isInteger(index)) return;
            this.readGuidedPeriods(taskId);
            if (button.dataset.action === "place") {
                // the shared pin flow needs a draft to write into; the guided
                // state's segment array is handed over by reference
                this.snapshotFormForTask(taskId);
                this.occupancyDraft = {
                    taskId,
                    context: { inline: true, taskId, referenceDate: state.segments[0].stillActiveAsof || "" },
                    submissionId: "",
                    segments: state.segments,
                    provenance: state.provenance,
                };
                this.enterOccupancyPin(this.occupancyDraft.context, index);
            } else if (button.dataset.action === "remove" && state.segments.length > 1) {
                state.segments.splice(index, 1);
                this.markFormDirty(taskId);
                this.rerenderGuidedPeriods(taskId);
            }
        });
        document.getElementById("guidedAddPeriodButton")?.addEventListener("click", () => {
            this.readGuidedPeriods(taskId);
            this.guidedAppendPeriod(taskId);
            state.gapAnswer = state.gapAnswer || "yes";
            this.markFormDirty(taskId);
            this.rerenderGuidedPeriods(taskId, { focusIndex: state.segments.length - 1 });
        });
        block.querySelectorAll(".occupancy-card").forEach(card => this.updateOccupancyCard(card, state.segments[Number(card.dataset.index)]));
        this.updateFunctionChainBlock("guided", state.chain);
        this.updateGuidedGapPrompt(taskId);
        this.updateGuidedPeriodsPreview(taskId);
    }

    // the stored community-use links of a v2 set, or none: a v1 set has no
    // links, and a failed read leaves the cards without their attributes
    // rather than blocking the reload
    async occupancyLinkRows(parentDraftId, rows) {
        if (!parentDraftId || !this.backend?.listOccupancyLinks) return [];
        if (!(rows || []).some(row => row.contract_version === "occupancy_v2")) return [];
        try {
            const links = await this.backend.listOccupancyLinks({ parentDraftId });
            return Array.isArray(links) ? links : [];
        } catch (error) {
            return [];
        }
    }

    async loadGuidedPeriodsFromRows(taskId) {
        const rows = await this.backend.listTaskOccupancies({ taskId });
        const state = this.guidedPeriodsState(taskId);
        if (!Array.isArray(rows) || rows.length === 0 || window.PowOccupancy.cardsTouched(state.segments)) return;
        const mine = rows.filter(row => row.claim_status === "submitted" && (!this.backendUser?._id || row.created_by === this.backendUser._id));
        if (mine.length === 0) return;
        // the latest parent's set is the active one
        const latestParent = mine.reduce((best, row) => (best === null || row.created_at > best.created_at ? row : best), null).parent_evidence_draft_id;
        const set = mine.filter(row => row.parent_evidence_draft_id === latestParent).sort((a, b) => a.segment_index - b.segment_index);
        state.segments = restoreCardProvenance(restoreCardSources(applyLinkRows(set.map(row => window.PowOccupancy.segmentFromRow(row)), await this.occupancyLinkRows(latestParent, set)), set), set);
        state.provenance = window.PowOccupancy.provenanceFromRow(set[0]);
        // pr-f: the chain recorded with that set comes back with it
        const storedChain = this.latestDraftsByTaskId.get(taskId)?.function_chain
            || (await this.backend.listTaskEvidence?.({ taskId }).catch(() => null))?.find?.(draft => draft.evidence_draft_id === latestParent)?.function_chain;
        if (storedChain && window.PowFunctionChain) state.chain = window.PowFunctionChain.chainFromPayload(storedChain);
        state.sameSource = false;
        state.gapAnswer = state.segments.length > 1 ? "yes" : "no";
        state.loadedFrom = `Loaded the ${set.length} period${set.length === 1 ? "" : "s"} you recorded earlier for this place; submitting records them again against this evidence and replaces the earlier set.`;
        const sameSource = document.getElementById("guidedPeriodsSameSource");
        if (sameSource) sameSource.checked = false;
        const provenanceBlock = document.getElementById("guidedPeriodsProvenance");
        if (provenanceBlock) {
            provenanceBlock.hidden = false;
            provenanceBlock.innerHTML = this.occupancyProvenanceHtml(state.provenance);
        }
        this.rerenderGuidedPeriods(taskId);
        const preview = document.getElementById("guidedPeriodsPreview");
        if (preview && !preview.textContent) preview.textContent = state.loadedFrom;
    }

    // the newest period is the one still in use; the earlier card needs an end
    guidedAppendPeriod(taskId, overrides = {}) {
        const state = this.guidedPeriodsState(taskId);
        const last = state.segments[state.segments.length - 1];
        const reference = last?.stillActiveAsof || state.referenceDate || this.guidedReferenceDate(taskId);
        if (last?.endMode === "still_active") {
            state.segments.push(this.occupancyBlankSegment({ referenceDate: reference, referenceDateFromParent: Boolean(reference) }, { endMode: "still_active", stillActiveAsof: reference, ...overrides }));
            last.endMode = "known";
            last.stillActiveAsof = "";
        } else {
            state.segments.push(this.occupancyBlankSegment({ referenceDate: reference, referenceDateFromParent: false }, { endMode: "known", stillActiveAsof: "", ...overrides }));
        }
        return state.segments[state.segments.length - 1];
    }

    // {provenance, problem}: the guided form's own source and assessment
    // when the ra ticked "same source" (mapped through the contract mirror,
    // finding 6), else the typed block
    guidedPeriodsProvenance(taskId, values) {
        const state = this.guidedPeriodsState(taskId);
        const gapNote = state.gapNote ? ` ${state.gapNote}` : "";
        if (!state.sameSource) {
            return { provenance: { ...state.provenance, uncertaintyNote: `${state.provenance.uncertaintyNote}${gapNote}`.trim() }, problem: "" };
        }
        // definition 0.1.7: the periods' confidence is the
        // contributor's own choice for them, never inherited from the
        // evidence record's numeric assessment. the parent mapping still
        // supplies the source; the chosen level goes through it unchanged
        const confidence = state.provenance?.confidence || "";
        if (!confidence || confidence === "uncertain") {
            return { provenance: null, problem: "Choose a confidence for these periods: High, Moderate or Low." };
        }
        const parent = window.PowOccupancy.provenanceFromParent({ ...values, assessmentConfidence: confidence }, state.gapNote);
        if (!parent.provenance) return parent;
        const basis = String(state.provenance?.confidenceBasis || "").trim();
        return {
            provenance: {
                ...parent.provenance,
                confidence,
                confidenceBasis: basis || "Same source as the evidence record submitted with these periods; confidence chosen for the periods.",
            },
            problem: "",
        };
    }

    // the periods' own validation, run before the parent is submitted so a
    // bad set never leaves half a submission behind (finding 3: an ordinary
    // submission needs a period unless the hand grid, with its reason, or
    // a duplicate claim stands in)
    guidedPeriodsError(taskId, values) {
        if (!window.PowOccupancy) return "";
        this.dateFloorTaskKey = taskId || null;
        this.readGuidedPeriods(taskId);
        const state = this.guidedPeriodsState(taskId);
        const gridAssessed = Object.values(values.targetYearStatuses || {}).some(status => status && status !== "not_assessed");
        const requirement = window.PowOccupancy.periodsRequirement({
            action: values.action,
            touched: this.guidedPeriodsTouched(taskId),
            gridAssessed,
            reason: values.yearGridReason,
        });
        if (requirement) return requirement;
        if (!this.guidedPeriodsTouched(taskId)) return "";
        const read = this.guidedPeriodsProvenance(taskId, values);
        if (read.problem) return `Periods: ${read.problem}`;
        const provenance = read.provenance;
        ensureLinkIds(state.segments);
        const segments = v2Segments(state.segments.map((segment, index) => ({ ...segment, ...provenance, ...cardOwnProvenance(segment, provenance), ...cardOwnSource(segment), segmentIndex: index })));
        const links = occupancyLinksOf(segments);
        const reference = values.sourceDate || "";
        if (!reference) return "Add the source or capture date: the periods are anchored to it.";
        const error = window.PowOccupancy.validateSet(segments, reference, this.occupancyTaskPoint(taskId), links);
        if (error && state.sameSource && /source|confidence/i.test(error)) {
            return `Periods rest on this evidence's source: ${error.replace(/^Period \d+: /, "").replace(/\.$/, "")} in the source fields below, or untick "same source" and fill the periods' own source block.`;
        }
        if (error) return `Periods: ${error}`;
        const definitionProblem = definitionCardProblem(segments);
        if (definitionProblem) return `Periods: ${definitionProblem}`;
        const observed = values.targetYearStatuses || {};
        const described = window.PowOccupancy.describePresence(window.PowOccupancy.derivePresence(segments, TARGET_YEARS.map(Number), { links }), TARGET_YEARS, observed);
        if (described.conflicts.length) return `Periods: ${described.conflicts[0]}. Fix one of them before submitting.`;
        if (this.guidedChainTouched(taskId) && window.PowFunctionChain) {
            const chainProblem = window.PowFunctionChain.validateChain(this.chainWithDefaultStart(state.chain, state.segments), reference, chainContextOf(segments, links));
            if (chainProblem) return `Chain: ${chainProblem}`;
        }
        if (gridAssessed && !(values.yearGridReason || "").trim()) {
            return "Say why the periods cannot express this case, or clear the hand-set census-year statuses.";
        }
        return "";
    }

    // Compile the guided cards before the atomic evidence + periods mutation.
    // An empty set is intentional only for the server-checked duplicate or
    // hand-grid exception; the browser guard has already applied that rule.
    guidedPeriodsSubmission(taskId, values) {
        if (!window.PowOccupancy) return { clientSubmissionId: window.PowRapidEntry.secureSubmissionId(), segments: [] };
        const state = this.guidedPeriodsState(taskId);
        const submissionId = state.submissionId || window.PowRapidEntry.secureSubmissionId();
        state.submissionId = submissionId;
        this.persistGuidedPeriods(taskId);
        if (!this.guidedPeriodsTouched(taskId)) return { clientSubmissionId: submissionId, segments: [] };
        const provenance = this.guidedPeriodsProvenance(taskId, values).provenance;
        ensureLinkIds(state.segments);
        const segments = v2Segments(state.segments.map((segment, index) => ({ ...segment, ...provenance, ...cardOwnProvenance(segment, provenance), ...cardOwnSource(segment), segmentIndex: index })));
        const chain = this.guidedChainTouched(taskId) && window.PowFunctionChain ? window.PowFunctionChain.payload(this.chainWithDefaultStart(state.chain, state.segments)) : undefined;
        return {
            clientSubmissionId: submissionId,
            segments: segments.map(segment => window.PowOccupancy.payload(segment)),
            links: occupancyLinksOf(segments),
            ...(chain ? { chain } : {}),
        };
    }

    // mounts the pane; a fresh draft unless restoring after the pin flow
    renderOccupancyEntry(context, options = {}) {
        const panel = document.getElementById("detailPanel");
        if (!panel || !context || !window.PowOccupancy) return;
        this.dateFloorTaskKey = context.taskId || null;
        this.setEntryOpen(true);
        const restoring = Boolean(options.restore) && this.occupancyDraft?.taskId === context.taskId;
        if (!restoring) {
            this.occupancyDraft = {
                taskId: context.taskId,
                context,
                submissionId: window.PowRapidEntry.secureSubmissionId(),
                segments: [this.occupancyBlankSegment(context)],
                provenance: this.occupancyBlankProvenance(),
                gapAnswer: "",
                gapNote: "",
                chain: window.PowFunctionChain ? window.PowFunctionChain.blankChain() : null,
                referenceDate: context.referenceDate || "",
            };
        }
        const draft = this.occupancyDraft;
        if (!draft.chain && window.PowFunctionChain) draft.chain = window.PowFunctionChain.blankChain();
        const paneObserved = () => this.latestDraftForTask(context.taskId)?.target_year_statuses || {};
        const paneRefresh = () => {
            this.updateGapPrompt("pane", draft);
            this.updatePeriodsPreview("pane", draft, paneObserved());
        };
        const paneAppend = overrides => {
            const last = draft.segments[draft.segments.length - 1];
            if (last?.endMode === "still_active") {
                draft.segments.push(this.occupancyBlankSegment(context, { endMode: "still_active", stillActiveAsof: last.stillActiveAsof, ...overrides }));
                last.endMode = "known";
                last.stillActiveAsof = "";
            } else {
                draft.segments.push(this.occupancyBlankSegment(context, { endMode: "known", stillActiveAsof: "", ...overrides }));
            }
            return draft.segments[draft.segments.length - 1];
        };
        panel.innerHTML = this.occupancyEntryHtml(context, draft, options);
        const form = document.getElementById("occupancyForm");
        const dirtyKey = `occupancy-${context.taskId}`;
        const syncFrom = event => {
            this.markFormDirty(dirtyKey);
            this.readOccupancyForm();
            const card = event.target?.closest?.(".occupancy-card");
            if (card) this.updateOccupancyCard(card);
            if (event.target?.closest?.(".function-chain")) this.updateFunctionChainBlock("pane", draft.chain);
            paneRefresh();
        };
        form?.addEventListener("input", syncFrom);
        form?.addEventListener("change", event => {
            syncFrom(event);
            const target = event.target;
            if (target?.closest?.(".function-chain")) {
                const done = this.applyChainToCards(draft, context.referenceDate);
                if (done) this.renderOccupancyEntry(context, { restore: true, markDirty: true, statusMessage: done });
                return;
            }
            if (target?.id === "occSourceKind") this.updateAssessmentBlock();
            const card = target?.closest?.(".occupancy-card");
            if (!card) return;
            const index = Number(card.dataset.index);
            // a new card kind shows a different set of fields
            if (target.dataset?.cardChoice !== undefined) {
                this.renderOccupancyEntry(context, { restore: true, focusIndex: index, markDirty: true });
                return;
            }
            // a move within the site opens the next card at the new position;
            // a move to a different property ends the record here (definition 0.1.6)
            if (target.dataset?.field === "endReason" && target.value === "moved_within_site" && index === draft.segments.length - 1) {
                draft.segments.push(this.occupancyBlankSegment(context, { sameAsPin: false }));
                this.renderOccupancyEntry(context, { restore: true, focusIndex: index + 1, markDirty: true });
            }
        });
        form?.addEventListener("click", event => {
            if (event.target?.closest?.(".community-gate, #paneAddCommunityButton")) {
                this.readOccupancyForm();
                const handled = this.handleCommunityGateClick(event, "pane", draft, {
                    taskId: context.taskId,
                    append: overrides => draft.segments.push(this.occupancyBlankSegment(context, overrides)),
                    rerender: focusIndex => this.renderOccupancyEntry(context, { restore: true, focusIndex, markDirty: true }),
                });
                if (handled) return;
            }
            const chainAction = this.handleFunctionChainClick(event, "pane", draft, context.referenceDate);
            if (chainAction) {
                this.readOccupancyForm();
                this.renderOccupancyEntry(context, { restore: true, markDirty: true });
                return;
            }
            const gap = event.target?.closest?.("button[data-gap]");
            if (gap) {
                this.readOccupancyForm();
                this.answerGap("pane", draft, gap.dataset.gap, paneAppend, focusIndex => {
                    this.renderOccupancyEntry(context, { restore: true, focusIndex, markDirty: true });
                });
                return;
            }
            const button = event.target?.closest?.("button[data-action]");
            if (!button) return;
            const card = button.closest(".occupancy-card");
            const index = Number(card?.dataset.index);
            if (!Number.isInteger(index)) return;
            this.readOccupancyForm();
            if (button.dataset.action === "place") {
                this.enterOccupancyPin(context, index);
            } else if (button.dataset.action === "remove" && draft.segments.length > 1) {
                draft.segments.splice(index, 1);
                this.renderOccupancyEntry(context, { restore: true, markDirty: true });
            }
        });
        document.getElementById("occupancyAddPeriodButton")?.addEventListener("click", () => {
            this.readOccupancyForm();
            const last = draft.segments[draft.segments.length - 1];
            let statusMessage = "";
            if (last?.endMode === "still_active") {
                // the newest period is the one still in use; the earlier
                // card now needs an end
                draft.segments.push(this.occupancyBlankSegment(context, { endMode: "still_active", stillActiveAsof: last.stillActiveAsof }));
                last.endMode = "known";
                last.stillActiveAsof = "";
                statusMessage = `Period ${draft.segments.length} is now the one still in use; say how period ${draft.segments.length - 1} ended.`;
            } else {
                draft.segments.push(this.occupancyBlankSegment(context, { endMode: "known", stillActiveAsof: "" }));
            }
            draft.gapAnswer = draft.gapAnswer || "yes";
            this.renderOccupancyEntry(context, { restore: true, focusIndex: draft.segments.length - 1, markDirty: true, statusMessage });
        });
        form?.addEventListener("submit", event => {
            event.preventDefault();
            this.submitOccupancies(context);
        });
        document.getElementById("occupancyDoneButton")?.addEventListener("click", () => this.finishOccupancyEntry(context));
        form?.querySelectorAll(".occupancy-card").forEach(card => this.updateOccupancyCard(card));
        this.updateFunctionChainBlock("pane", draft.chain);
        paneRefresh();
        if (options.markDirty) this.markFormDirty(dirtyKey);
        if (Number.isInteger(options.focusIndex)) {
            const card = form?.querySelector(`.occupancy-card[data-index="${options.focusIndex}"]`);
            card?.scrollIntoView?.({ block: "start", behavior: "smooth" });
            card?.querySelector("select, input")?.focus({ preventScroll: true });
        } else {
            this.focusDetailPanel();
        }
    }

    // copies every card and the shared provenance block into the draft
    readOccupancyForm() {
        const draft = this.occupancyDraft;
        const form = document.getElementById("occupancyForm");
        if (!draft || !form) return;
        form.querySelectorAll(".occupancy-card").forEach(card => {
            const segment = draft.segments[Number(card.dataset.index)];
            if (!segment) return;
            readCardFields(card, segment);
        });
        this.finishCardRead(draft.segments);
        this.readFunctionChain("pane", draft.chain);
        const value = id => document.getElementById(id)?.value || "";
        draft.provenance = {
            confidence: value("occConfidence"),
            confidenceBasis: value("occConfidenceBasis"),
            sourceBasis: value("occSourceBasis"),
            sourceTitle: value("occSourceTitle"),
            sourceReference: value("occSourceReference"),
            sourceAccount: value("occSourceAccount"),
            uncertaintyNote: value("occUncertainty"),
            privacyFlag: value("occPrivacyFlag"),
        };
    }

    // shows only the fields the chosen modes use and restates the bounds
    // the card will record
    updateOccupancyCard(card, segmentOverride) {
        const segment = segmentOverride || this.occupancyDraft?.segments[Number(card.dataset.index)];
        if (!segment || !window.PowOccupancy) return;
        const startMode = segment.startMode || "known";
        const endMode = segment.endMode || "known";
        const startTokens = new Set([startMode, ...(startMode !== "unknown" ? ["dated"] : [])]);
        const endDated = ["known", "between", "after"].includes(endMode);
        const endTokens = new Set([endMode, ...(endDated ? ["dated"] : []), ...(endDated && segment.endReason ? [`reason:${segment.endReason}`] : [])]);
        const apply = (block, tokens) => {
            card.querySelectorAll(`[data-block="${block}"] [data-show]`).forEach(element => {
                element.hidden = !element.dataset.show.split(" ").some(token => tokens.has(token));
            });
        };
        apply("start", startTokens);
        apply("end", endTokens);
        // definition 0.1.7: the fields a card's kind, occurrence and dates
        // make relevant (cardShowTokens)
        const kindTokens = cardShowTokens(segment);
        card.querySelectorAll("[data-kind]").forEach(element => {
            element.hidden = !element.dataset.kind.split(" ").some(token => kindTokens.has(token));
        });
        const distinct = card.querySelector('[data-role="distinct"]');
        if (distinct) distinct.hidden = segment.sameAsPin !== false;
        const bounds = card.querySelector('[data-role="bounds"]');
        if (bounds) bounds.textContent = window.PowOccupancy.describeBounds(segment);
    }

    // re-arms the pin flow for one card; confirmPinLocation hands the
    // confirmed assertion back through completeOccupancyPin
    enterOccupancyPin(context, index) {
        if (!this.map || !this.occupancyDraft?.segments[index]) return;
        this.readOccupancyForm();
        if (this.pinMode) this.exitPinMode();
        this.occupancyPinContext = { context, index };
        this.enterPinMode();
        if (!this.pinMode) {
            this.occupancyPinContext = null;
            return;
        }
        const point = this.occupancyTaskPoint(context.taskId);
        if (point) {
            const latlng = L.latLng(point.latitude, point.longitude);
            this.map.setView(latlng, Math.max(this.map.getZoom(), 17));
            this.placePin(latlng);
        }
        const status = document.getElementById("pinStatus");
        if (status) {
            status.textContent = `Period ${index + 1}: drag the pin, or click the map, to where the place stood then; choose an area if you only know the vicinity; then confirm. Cancel returns to the periods.`;
        }
    }

    completeOccupancyPin() {
        const pin = this.occupancyPinContext;
        const confirmed = this.pinConfirmed;
        const segment = pin ? this.occupancyDraft?.segments[pin.index] : null;
        const status = document.getElementById("pinStatus");
        if (!pin || !confirmed || !segment || !window.PowLocationAssertion) {
            this.exitPinMode();
            return;
        }
        const approximate = confirmed.locationMode === "approximate_area";
        let assertion;
        try {
            assertion = window.PowLocationAssertion.payload({
                mode: confirmed.locationMode,
                basis: approximate ? (confirmed.basis || "address_or_locality") : "map_placement",
                latitude: confirmed.latitude,
                longitude: confirmed.longitude,
                uncertaintyRadiusM: approximate ? confirmed.uncertaintyRadiusM : undefined,
                sourceWording: approximate ? confirmed.sourceWording : "",
                confidence: approximate ? "moderate" : "high",
                contributorConfirmed: true,
            });
        } catch (error) {
            // reopen the confirm card so the ra can fix the assertion
            if (status) status.textContent = error.message || "Could not record this location.";
            this.pinConfirmed = null;
            this.pinMarker?.dragging.enable();
            this._pinZoomHandler = () => this.updatePinConfirmCard();
            this.map.on("zoomend", this._pinZoomHandler);
            ["pinConfirmCard", "pinLocateCard"].forEach(id => {
                const card = document.getElementById(id);
                if (card) card.hidden = false;
            });
            return;
        }
        segment.sameAsPin = false;
        segment.location = assertion;
        segment.locationSummary = this.occupancyLocationSummary(assertion);
        this.occupancyPinContext = null;
        this.exitPinMode();
        if (pin.context.inline) {
            // the card belongs to the guided form: rebuild the task detail,
            // which restores the typed values from the snapshot
            this.occupancyDraft = null;
            this.selectTaskById(pin.context.taskId, { focusDetail: true });
            window.setTimeout(() => {
                document.getElementById("guidedPeriods")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
            }, 0);
            return;
        }
        this.renderOccupancyEntry(pin.context, { restore: true, focusIndex: pin.index, markDirty: true });
    }

    occupancyDoneLabel(context) {
        if (context.fromRecord) return "Done — back to this place";
        return context.nomination ? "Done — nominate another PoW" : "Done — open next task";
    }

    finishOccupancyEntry(context) {
        if (this.formDirty && !window.confirm("Discard these unfinished periods?")) return;
        this.clearFormDirty();
        this.occupancyDraft = null;
        if (context.fromRecord) {
            // the site-card route returns to the record it came from
            this.latestDraftsByTaskId.delete(context.taskId);
            this.selectTaskById(context.taskId, { focusDetail: true });
        } else if (context.nomination) {
            this.enterPinMode();
        } else {
            this.openNextAvailableTask();
        }
    }

    async submitOccupancies(context) {
        const form = document.getElementById("occupancyForm");
        const status = document.getElementById("occupancyStatus");
        const submitButton = document.getElementById("occupancySubmitButton");
        const draft = this.occupancyDraft;
        if (!form || !draft || !window.PowOccupancy) return;
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in before recording periods.";
            return;
        }
        this.readOccupancyForm();
        // the shared provenance is copied into every period; a gap answered
        // "not sure" adds its note to the uncertainty
        const provenance = draft.gapNote
            ? { ...draft.provenance, uncertaintyNote: `${draft.provenance.uncertaintyNote || ""} ${draft.gapNote}`.trim() }
            : draft.provenance;
        ensureLinkIds(draft.segments);
        const segments = v2Segments(draft.segments.map((segment, index) => ({ ...segment, ...provenance, ...cardOwnProvenance(segment, provenance), ...cardOwnSource(segment), segmentIndex: index })));
        const links = occupancyLinksOf(segments);
        this.dateFloorTaskKey = context.taskId || null;
        const inputError = window.PowOccupancy.validateSet(segments, context.referenceDate, this.occupancyTaskPoint(context.taskId), links)
            || definitionCardProblem(segments);
        if (inputError) {
            if (status) status.textContent = inputError;
            return;
        }
        const chainTouched = draft.chain && window.PowFunctionChain?.chainTouched(draft.chain);
        const chainToSend = chainTouched ? this.chainWithDefaultStart(draft.chain, draft.segments) : null;
        if (chainTouched) {
            const chainProblem = window.PowFunctionChain.validateChain(chainToSend, context.referenceDate, chainContextOf(segments, links));
            if (chainProblem) {
                if (status) status.textContent = `Chain: ${chainProblem}`;
                return;
            }
        }
        submitButton.disabled = true;
        if (status) status.textContent = "Recording these periods for review...";
        this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;
        try {
            const result = await this.backend.submitOccupancies({
                clientSubmissionId: draft.submissionId,
                taskId: context.taskId,
                parentEvidenceDraftId: context.parentEvidenceDraftId,
                segments: segments.map(values => window.PowOccupancy.payload(values)),
                links,
                ...(chainTouched ? { chain: window.PowFunctionChain.payload(chainToSend) } : {}),
                clientContext: { portal_version: "occupancy-v2" },
            });
            this.clearFormDirty();
            this.taskHistoryByTaskId.delete(context.taskId);
            this.occupancyDraft = null;
            this.renderOccupancyRecorded(context, result, segments.length);
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            submitButton.disabled = false;
            if (status) status.textContent = `${error.message || "Could not record the periods."} Your entries remain here; try again.`;
        } finally {
            this.entrySubmitsInFlight = Math.max((this.entrySubmitsInFlight || 1) - 1, 0);
        }
    }

    renderOccupancyRecorded(context, result, count) {
        // the receipt closes the periods entry
        this.setEntryOpen(false);
        const panel = document.getElementById("detailPanel");
        if (!panel) return;
        const years = Array.isArray(result?.derived_years) ? result.derived_years : [];
        const conflicts = Array.isArray(result?.conflict_years) ? result.conflict_years : [];
        const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
        const recorded = result?.deduped
            ? "These periods were already recorded; nothing was duplicated."
            : `Recorded ${plural(count, "period")}; ${plural(years.length, "census-year proposal")}${years.length ? ` (${years.join(", ")})` : ""} await${years.length === 1 ? "s" : ""} reviewer confirmation.`;
        // a receipt that holds nothing unsaved counts as the resting pane
        panel.innerHTML = `
            <h2 data-detail-rest="receipt">Periods recorded</h2>
            <div class="copy-status" role="status">${escapeHtml(recorded)}</div>
            ${conflicts.length ? `<div class="pilot-note" role="note">${escapeHtml(`${plural(conflicts.length, "year")} (${conflicts.join(", ")}) conflict${conflicts.length === 1 ? "s" : ""} with the observed status; a reviewer must settle ${conflicts.length === 1 ? "it" : "them"}.`)}</div>` : ""}
            <div class="button-row">
                <button id="occupancyDoneButton" class="primary" type="button">${this.occupancyDoneLabel(context)}</button>
                <button id="occupancyHistoryButton" class="secondary" type="button">Add known history</button>
            </div>
        `;
        document.getElementById("occupancyDoneButton")?.addEventListener("click", () => this.finishOccupancyEntry(context));
        document.getElementById("occupancyHistoryButton")?.addEventListener("click", () => this.renderHistoricalClaimEntry(context));
        this.focusDetailPanel();
    }

    reviewFormHtml(props) {
        const taskId = props?.task_id || "";
        if (ASSIGNMENT_MODE && !this.backendUser) {
            return `
                <h3>2. Sign in first</h3>
                <div class="demo-warning" role="alert">
                    Sign in with Google at the top of this panel before recording this assignment.
                </div>
            `;
        }
        const assignmentTaskAvailable = this.backend?.configured
            && this.backendUser
            && this.backendTasksById.has(taskId);
        if (ASSIGNMENT_MODE && this.backendUser && !assignmentTaskAvailable) {
            return `
                <h3>2. Recording disabled</h3>
                <div class="demo-warning" role="alert">
                    This task is not available in the shared assignment. Refresh the task list, then choose a task from the assigned list.
                </div>
            `;
        }
        const backendTask = this.backendTaskForProps(props);
        const readOnly = taskId ? this.taskIsReadOnly(taskId) : false;
        const revisionMode = taskId ? this.taskIsRevisionMode(taskId) : false;
        const canRevise = taskId ? this.taskCanRevise(taskId) : false;
        const canAddHistory = taskId ? this.taskCanAddHistory(taskId) : false;
        if (this.taskUsesRapidForm(props) && !readOnly) {
            // the rapid form must not render (and accept a submission) while
            // the latest draft is still loading: a nomination that already
            // holds guided evidence belongs on the guided form
            if (
                !RAPID_ASSIGNED_ENTRY
                && taskId
                && this.backend?.signedIn
                && this.backendTasksById.has(taskId)
                && !this.latestDraftsByTaskId.has(taskId)
            ) {
                return `<div class="copy-status">Loading the recorded evidence...</div>`;
            }
            return this.rapidCurrentReviewFormHtml(props);
        }
        if (this.taskUsesRapidForm(props) && readOnly) {
            const latest = this.latestDraftForTask(taskId);
            const draftLoaded = this.latestDraftsByTaskId.has(taskId);
            // a guided (detailed) submission keeps its own revision route; the
            // generic form below handles it, but a rapid record never enters
            // the generic revise path because the server refuses to clone it
            if (!draftLoaded || !latest || latest.observation_contract_version === "rapid_current_v1") {
                return this.rapidReadOnlyHtml(props, latest, draftLoaded);
            }
        }
        // collapsed optional blocks open when the saved draft or a pending
        // unsaved snapshot already carries values for them
        const prefill = this.getFormSnapshot(taskId) || this.latestDraftForTask(taskId) || {};
        const addressOpen = Boolean(prefill.address_raw || prefill.locality_raw || prefill.address_change_note);
        const lifecycleOpen = Boolean(prefill.lifecycle_event || prefill.lifecycle_date || prefill.lifecycle_note);
        const relatedOpen = Boolean(prefill.related_ids_or_note);
        // pr-e: the grid opens only when a saved draft already assessed a year
        const gridOpen = Object.values(prefill.target_year_statuses || {}).some(status => status && status !== "not_assessed");
        return `
            <h3>2. Choose what your evidence shows</h3>
            <div class="review-form">
                ${this.formModeNoticeHtml(props)}
                <label>
                    What did you find?
                    <select id="raActionSelect">
                        <option value="needs_review">Needs review</option>
                        <option value="confirm_current_record">Confirm current site</option>
                        <option value="missing_current_site">Missing from project map</option>
                        <option value="possible_duplicate">Possible duplicate</option>
                        <option value="${escapeHtml(COUNTRY_CONFIG.temporalLossAction.value)}">${escapeHtml(COUNTRY_CONFIG.temporalLossAction.label)}</option>
                        <option value="closed_or_changed_use">Closed or changed use</option>
                        <option value="no_building_present">No building here now</option>
                        <option value="denomination_or_shared_use">Denomination/shared use</option>
                    </select>
                    <small class="label-help">"Confirm current site" means the place exists and worship happens here at any known frequency; give the frequency in the periods below, where once-a-year use counts as in use at an intermittent level. "No building here now" is for a building that has gone: choose it when the building has gone, and you can then record below when it stood and was used for worship.</small>
                </label>
                ${this.guidedPeriodsHtml(taskId)}
                <details class="skip-form optional-block" id="yearGridDetails"${gridOpen ? " open" : ""}>
                    <summary>Set census-year statuses by hand (only if the periods cannot express the case)</summary>
                    ${targetYearStatusControlsHtml()}
                    <label>
                        Why the periods cannot express this case
                        <input id="yearGridReason" type="text" maxlength="500" placeholder="e.g. worship continued in a hall with no fixed site">
                    </label>
                </details>
                <div class="field-grid">
                    <label>
                        Source type
                        <select id="sourceTypeSelect">
                            ${selectOptionsHtml(SOURCE_TYPE_OPTIONS, "osm_history")}
                        </select>
                    </label>
                    <label>
                        Existence status
                        <select id="existenceStatusSelect">
                            ${selectOptionsHtml(EXISTENCE_STATUS_OPTIONS, "uncertain")}
                        </select>
                    </label>
                    <label>
                        Worship-use status
                        <select id="worshipUseStatusSelect">
                            ${selectOptionsHtml(WORSHIP_USE_STATUS_OPTIONS, "uncertain")}
                        </select>
                    </label>
                    <label>
                        Assessment confidence
                        <select id="assessmentConfidenceSelect">
                            ${selectOptionsHtml(ASSESSMENT_CONFIDENCE_OPTIONS, "0.7")}
                        </select>
                    </label>
                    <label>
                        Site-match confidence
                        <select id="matchConfidenceSelect">
                            ${selectOptionsHtml(CONFIDENCE_OPTIONS, "medium")}
                        </select>
                    </label>
                    <label>
                        Location confidence
                        <select id="geocodingConfidenceSelect">
                            ${selectOptionsHtml(CONFIDENCE_OPTIONS, "medium")}
                        </select>
                    </label>
                </div>
                <h3>3. Evidence</h3>
                <label>
                    Provider or observer
                    <input id="sourceProviderInput" type="text" placeholder="e.g. Google Street View, Apple Look Around, Mapillary, RA field observation">
                </label>
                <label>
                    Source title <span class="req-chip">required to submit</span>
                    <input id="sourceTitleInput" type="text" placeholder="e.g. Anglican Diocese of Wellington directory 2018, Google Street View imagery">
                </label>
                <label>
                    Source date or imagery capture date <span class="req-chip">required for a field observation</span>
                    <input id="sourceDateInput" type="text" placeholder="e.g. 2018-09, 2023, or 2026-05-03 for a field visit">
                </label>
                <div class="copy-help">
                    The date belongs to the source, not to today. If the source gives no date, leave this blank and say so in “What did you directly observe or read in the source?” below.
                </div>
                <details class="skip-form optional-block" id="addressBlockDetails"${addressOpen ? " open" : ""}>
                    <summary>Address or locality (optional)</summary>
                    <div class="copy-help">
                        Use these fields when the task says the street address is missing or a source gives a better address than the map record. Leave them blank if your evidence is about worship use only.
                    </div>
                    <div class="field-grid">
                        <label>
                            Street address found
                            <input id="addressRawInput" type="text" placeholder="${escapeHtml(props.address || "e.g. 12 Example Street")}">
                        </label>
                        <label>
                            Locality found
                            <input id="localityRawInput" type="text" placeholder="${escapeHtml(props.locality || "suburb, town, or city")}">
                        </label>
                    </div>
                    <label>
                        Address note
                        <input id="addressNoteInput" type="text" placeholder="e.g. source gives street address; map point remains approximate">
                    </label>
                </details>
                <details class="skip-form optional-block" id="lifecycleBlockDetails"${lifecycleOpen ? " open" : ""}>
                    <summary>Optional opening, closure, or later change</summary>
                    <div class="copy-help">
                        Use this when the source gives a dated opening, closure, first/last seen, relocation, demolition, or later worship-function change. For example, use <em>Use changed / shared use began</em> for evidence that a site became multi-denominational in 2024.
                    </div>
                    <div class="copy-help action-closure-hint" id="closureLifecycleHint" hidden>
                        <strong>Lifecycle date helps:</strong> for this action, please record an opening, closure, or changed-use date if the source gives one. If the date is bracketed, use <em>not earlier than</em> or <em>not later than</em> in the event note. If only a year is supported, set the precision to <em>Year</em> or <em>Bounded / inferred</em>.
                    </div>
                    <div class="field-grid">
                        <label>
                            Event type
                            <select id="lifecycleEventSelect">
                                ${selectOptionsHtml(LIFECYCLE_EVENT_OPTIONS, "")}
                            </select>
                        </label>
                        <label>
                            Event date
                            <input id="lifecycleDateInput" type="text" placeholder="YYYY, YYYY-MM, or YYYY-MM-DD">
                        </label>
                        <label>
                            Date precision
                            <select id="lifecycleDatePrecisionSelect">
                                ${selectOptionsHtml(DATE_PRECISION_OPTIONS, "year")}
                            </select>
                        </label>
                        <label>
                            Opening/closure/change note
                            <input id="lifecycleNoteInput" type="text" placeholder="e.g. source says shared Anglican/Methodist use began in 2024">
                        </label>
                    </div>
                </details>
                <label>
                    What kind of claim is this?
                    <select id="changeClassSelect">
                        ${selectOptionsHtml(CHANGE_CLASS_OPTIONS, "uncertain")}
                    </select>
                </label>
                <div class="copy-help">
                    A change in the world is dated history. A correction repairs the map record and leaves that history as it was. Each study states its own rule for when it counts a place as closed.
                </div>
                <div class="source-url-row">
                    <label>
                        Source URL or file reference
                        <input id="sourceUrlInput" type="text" placeholder="https:// link, Street View link, archive, or agreed storage path">
                    </label>
                    <div class="source-url-actions">
                        <button id="useStreetViewUrlButton" type="button" class="tertiary" title="Fill the URL field with the Google Street View link if you are citing Street View as your check">Use Street View URL</button>
                        <button id="useOsmUrlButton" type="button" class="tertiary" title="Fill the URL field with the OSM record link if your evidence is the OSM record itself">Use OSM URL</button>
                    </div>
                </div>
                <details class="skip-form optional-block" id="relatedIdsBlockDetails"${relatedOpen ? " open" : ""}>
                    <summary>Related ids or duplicate note (optional)</summary>
                    <label>
                        Related ids or duplicate note
                        <input id="relatedIdsInput" type="text" placeholder="Other master/OSM ids, if relevant">
                    </label>
                </details>
                <fieldset>
                    <legend>Denomination or tradition evidence</legend>
                    <div class="copy-help">
                        Starting source wording: <strong>${escapeHtml(props.source_denomination_label || props.denomination || "none recorded")}</strong>. Starting project taxonomy code: <strong>${escapeHtml(props.denomination_code || "none recorded")}</strong>. Preserve the exact wording you found; this proposal will not silently replace either starting value or enter the master database.
                    </div>
                    <label>
                        Exact label observed or reported (optional)
                        <input id="denominationRawInput" type="text" placeholder="Copy the wording exactly, including local language">
                    </label>
                    <label>
                        Who supplied this label?
                        <select id="denominationLabelBasisSelect">
                            ${selectOptionsHtml(DENOMINATION_LABEL_BASIS_OPTIONS, "unknown")}
                        </select>
                    </label>
                    <label>
                        How does it relate to the project record?
                        <select id="denominationRelationSelect">
                            ${selectOptionsHtml(DENOMINATION_RELATION_OPTIONS, "uncertain")}
                        </select>
                    </label>
                </fieldset>
                <label>
                    What did you directly observe or read in the source? <span class="req-chip">required to submit</span>
                    <textarea id="decisionNote" data-question-id="direct_observation_v1" rows="3" maxlength="2000" placeholder="Record the direct observation. Copy names, denomination wording, dates, or notices exactly where relevant."></textarea>
                </label>
                <div class="copy-help" id="legacyNoteUpgradeHelp" hidden>
                    This draft contains an older generic evidence note. It remains a legacy note unless you review and rewrite this field as a direct observation; adding the new guided fields also requires that review.
                </div>
                <label>
                    What might this observation support? (optional)
                    <textarea id="interpretationNote" data-question-id="interpretation_v1" rows="2" maxlength="1000" placeholder="Keep your interpretation separate from what you directly observed."></textarea>
                </label>
                <label>
                    What remains uncertain or needs follow-up? (optional)
                    <textarea id="uncertaintyNote" data-question-id="uncertainty_v1" rows="2" maxlength="2000" placeholder="Record what this evidence cannot establish or what another source should check."></textarea>
                </label>
                <label>
                    Sensitivity and privacy
                    <select id="privacyFlagSelect">
                        ${selectOptionsHtml(PRIVACY_FLAG_OPTIONS, COUNTRY_CONFIG.countryCode === "VU" ? "needs_review" : "clear")}
                    </select>
                </label>
                <div class="copy-help">
                    Mark review or restricted if the account could identify a person or a restricted place; such evidence is withheld from external AI services.
                </div>
                <h3>4. Save or submit</h3>
                ${this.backend?.configured && this.backendUser ? `
                    ${readOnly
                        ? `<div class="copy-help">This saved work is visible for reference. Revisions create a new evidence version; they do not rewrite the submitted record.</div>`
                        : revisionMode
                            ? `<div class="copy-help">Save a revision draft while working. Submit the revision when the corrected or extended evidence is ready for review.</div>`
                            : ""}
                    <div id="guidedAttachmentsBlock" class="attachments-block" hidden></div>
                    ${readOnly ? `
                        ${canRevise ? `
                            <div class="button-row">
                                ${canAddHistory ? `<button id="addKnownHistoryFromRecordedButton" class="primary" type="button">Add known history</button>` : ""}
                                ${canAddHistory && this.taskCanAddOccupancy(taskId) ? `<button id="addOccupancyFromRecordedButton" class="secondary" type="button">Add where and when</button>` : ""}
                                <button id="reviseSubmissionButton" class="${canAddHistory ? "secondary" : "primary"}" type="button">Revise submission</button>
                            </div>
                        ` : `
                            <div class="disabled-panel">
                                Status: ${escapeHtml(presentTask(this.taskPresentationInput(taskId)).label || "Closed")}. ${DECIDED_STATUSES.has(backendTask?.status) ? "If new evidence changes the answer, reopen the task with a reason from the note above." : "Ask JB to reopen this task if new evidence changes the answer."}
                            </div>
                        `}
                    ` : `
                        <!-- one primary per row: submit filled, save outlined,
                             the unresolved note a text link -->
                        <div class="button-row">
                            <button id="submitReviewButton" class="primary" type="button">${revisionMode ? "Submit revision for review" : "Submit for review"}</button>
                            <button id="saveDraftButton" class="secondary" type="button">${revisionMode ? "Save revision draft" : "Save draft"}</button>
                            <button id="submitUnresolvedButton" class="link-button" type="button">${revisionMode ? "Submit revision as unresolved note" : "Submit unresolved note"}</button>
                        </div>
                    `}
                ` : ASSIGNMENT_MODE ? `
                    <div class="demo-warning" role="alert">
                        Sign in with Google at the top of this panel before recording this assignment.
                    </div>
                ` : `
                    <div class="copy-help">
                        <strong>Fallback:</strong> Copies one tab-separated row to your clipboard. Nothing is uploaded.
                        <details><summary>How to paste</summary>Switch to the working evidence spreadsheet, click column A in the next empty row under the unchanged header, and paste with <kbd>Cmd</kbd>+<kbd>V</kbd> (Mac) or <kbd>Ctrl</kbd>+<kbd>V</kbd> (Windows).</details>
                    </div>
                `}
                ${ASSIGNMENT_MODE ? "" : `
                    <div class="button-row">
                        <button id="copyEvidenceRowButton" class="secondary" type="button">Copy spreadsheet row</button>
                        <button id="copyDecisionButton" class="primary" type="button">Copy review JSON</button>
                    </div>
                    <textarea id="evidenceRowOutput" class="json-output wide-output" rows="4" readonly></textarea>
                    <textarea id="decisionJsonOutput" class="json-output" rows="5" readonly></textarea>
                `}
                <div id="copyStatus" class="copy-status" aria-live="polite"></div>
            </div>
        `;
    }

    // skip sits after the issue form in the panel: report a problem with the
    // place first, give up on the task last
    taskSkipControlHtml(props) {
        const taskId = props?.task_id || "";
        if (!INTAKE_ENABLED) return "";
        if (this.taskUsesRapidForm(props)) return "";
        if (!ASSIGNMENT_MODE) return this.skipFormHtml();
        const assignmentTaskAvailable = this.backend?.configured
            && this.backendUser
            && this.backendTasksById.has(taskId);
        const readOnly = taskId ? this.taskIsReadOnly(taskId) : false;
        const revisionMode = taskId ? this.taskIsRevisionMode(taskId) : false;
        return assignmentTaskAvailable && !readOnly && !revisionMode ? this.skipFormHtml() : "";
    }

    bindRaActionForm(props) {
        // the guided form is an entry: narrow the sidebar to it
        this.setEntryOpen(true);
        document.getElementById("correctObservationButton")?.addEventListener("click", () => this.startRapidCorrection(props));
        document.getElementById("withdrawDraftButton")?.addEventListener("click", () => this.withdrawRapidDraft(props));
        document.getElementById("addKnownHistoryFromRecordedButton")?.addEventListener("click", () => {
            const draft = this.latestDraftForTask(props.task_id);
            if (!draft) return;
            this.renderHistoricalClaimEntry(this.historicalClaimContext(props, draft));
        });
        document.getElementById("addOccupancyFromRecordedButton")?.addEventListener("click", () => this.openOccupancyFromRecord(props));
        if (document.getElementById("taskRapidCurrentForm")) {
            // a correction renders with the previous draft prefilled; pass that
            // prefill through so the device-draft restore cannot overwrite it
            const previousDraft = this.rapidCorrectionTaskIds.has(props?.task_id)
                ? this.latestDraftForTask(props.task_id)
                : null;
            this.bindRapidObservationForm("task", { props, prefill: previousDraft });
            document.getElementById("taskFormCancelButton")?.addEventListener("click", () => this.cancelRapidCorrection(props));
            // the rapid form renders its own attachments block; initialise it
            // here so photos can be added before submitting, as on the guided form
            this.initAttachmentsBlock(props, document.getElementById("taskAttachmentsBlock"));
            return;
        }
        // a submitted rapid record shows a summary rather than the form;
        // photos attach beside the record and leave it unchanged
        this.initAttachmentsBlock(props, document.getElementById("recordedAttachmentsBlock"));
        const actionSelect = document.getElementById("raActionSelect");
        const sourceUrl = document.getElementById("sourceUrlInput");
        const sourceTitle = document.getElementById("sourceTitleInput");
        const note = document.getElementById("decisionNote");

        // Source URL and title are intentionally NOT pre-filled. The OSM
        // record is the verification subject, not evidence; pre-filling it
        // produces tautological rows. The "Use OSM URL" button below lets
        // the RA explicitly opt in when their evidence really is OSM itself.

        const applyDefaults = () => {
            this.applyRaActionDefaults(props);
            this.updateClosureLifecycleHint();
            this.updateWorkflowSteps();
        };
        // any user edit marks the form dirty so rebuilds and unloads guard
        // it; the typed values reach the device shortly after, so a reload
        // mid-entry keeps them for the task's next opening (jb 2026-09-05)
        let snapshotTimer = 0;
        const markDirty = () => {
            this.markFormDirty(props.task_id);
            window.clearTimeout(snapshotTimer);
            snapshotTimer = window.setTimeout(() => this.snapshotFormForTask(props.task_id), 400);
        };
        actionSelect?.addEventListener("change", () => {
            markDirty();
            applyDefaults();
            this.syncGoneStatusPeriods(props.task_id, actionSelect.value === "no_building_present");
            // a duplicate claim needs its counterpart on record, so the
            // related-ids block opens the moment the action names one
            if (actionSelect.value === "possible_duplicate") {
                const related = document.getElementById("relatedIdsBlockDetails");
                if (related) related.open = true;
            }
        });
        applyDefaults();
        const latestDraft = this.latestDraftForTask(props.task_id);
        if (latestDraft) {
            this.applyDraftToForm(latestDraft);
        }
        // typed-but-unsaved values snapshotted before a programmatic rebuild
        // win over the saved draft and stay marked unsaved
        const snapshot = this.getFormSnapshot(props.task_id);
        if (snapshot) {
            this.deleteFormSnapshot(props.task_id);
            this.applyDraftToForm(snapshot);
            this.markFormDirty(props.task_id);
        }
        this.updateClosureLifecycleHint();

        const useOsmButton = document.getElementById("useOsmUrlButton");
        if (useOsmButton) {
            useOsmButton.addEventListener("click", () => {
                if (sourceUrl) {
                    sourceUrl.value = props.osm_object_url || props.osm_map_url || "";
                    sourceUrl.dispatchEvent(new Event("input", { bubbles: true }));
                }
                if (sourceTitle && !sourceTitle.value) {
                    sourceTitle.value = `OSM ${props.osm_type || ""} ${props.osm_id || ""}`.trim();
                    sourceTitle.dispatchEvent(new Event("input", { bubbles: true }));
                }
                const sourceProvider = document.getElementById("sourceProviderInput");
                if (sourceProvider && !sourceProvider.value) {
                    sourceProvider.value = "OpenStreetMap";
                    sourceProvider.dispatchEvent(new Event("input", { bubbles: true }));
                }
                const sourceTypeSelect = document.getElementById("sourceTypeSelect");
                if (sourceTypeSelect && !String(sourceTypeSelect.value || "").startsWith("osm_")) {
                    sourceTypeSelect.value = "osm_history";
                }
                this.updateWorkflowSteps();
            });
        }

        this.bindGuidedPeriods(props);

        const useStreetViewButton = document.getElementById("useStreetViewUrlButton");
        if (useStreetViewButton) {
            useStreetViewButton.addEventListener("click", () => {
                if (sourceUrl) {
                    sourceUrl.value = props.street_view_url || "";
                    sourceUrl.dispatchEvent(new Event("input", { bubbles: true }));
                }
                if (sourceTitle && !sourceTitle.value) {
                    sourceTitle.value = "Google Street View imagery";
                    sourceTitle.dispatchEvent(new Event("input", { bubbles: true }));
                }
                const sourceProvider = document.getElementById("sourceProviderInput");
                if (sourceProvider && !sourceProvider.value) {
                    sourceProvider.value = "Google Street View";
                    sourceProvider.dispatchEvent(new Event("input", { bubbles: true }));
                }
                const sourceTypeSelect = document.getElementById("sourceTypeSelect");
                if (sourceTypeSelect) {
                    sourceTypeSelect.value = "street_imagery";
                }
                const sourceDate = document.getElementById("sourceDateInput");
                if (sourceDate && !sourceDate.value) {
                    sourceDate.placeholder = "Enter the capture date shown in Street View, e.g. 2023-10";
                }
                this.updateWorkflowSteps();
            });
        }

        // Track touch state on the note so action changes never silently
        // overwrite RA-typed text.
        if (note) {
            note.addEventListener("input", () => {
                note.dataset.touched = "1";
                markDirty();
                this.updateWorkflowSteps();
            });
        }

        [
            "sourceProviderInput",
            "sourceUrlInput",
            "sourceTitleInput",
            "sourceDateInput",
            "addressRawInput",
            "localityRawInput",
            "addressNoteInput",
            "lifecycleEventSelect",
            "lifecycleDateInput",
            "lifecycleDatePrecisionSelect",
            "lifecycleNoteInput",
            "relatedIdsInput",
            "denominationRawInput",
            "denominationLabelBasisSelect",
            "denominationRelationSelect",
            "interpretationNote",
            "uncertaintyNote",
            "privacyFlagSelect",
            "sourceTypeSelect",
            "existenceStatusSelect",
            "worshipUseStatusSelect",
            "assessmentConfidenceSelect",
            "matchConfidenceSelect",
            "geocodingConfidenceSelect",
        ].forEach(id => {
            document.getElementById(id)?.addEventListener("input", () => {
                markDirty();
                this.updateWorkflowSteps();
            });
            document.getElementById(id)?.addEventListener("change", event => {
                if (id.endsWith("Select") && !id.startsWith("source")) {
                    event.target.dataset.touched = "1";
                }
                markDirty();
                this.updateWorkflowSteps();
            });
        });
        const lifecycleDate = document.getElementById("lifecycleDateInput");
        const lifecyclePrecision = document.getElementById("lifecycleDatePrecisionSelect");
        lifecycleDate?.addEventListener("input", () => {
            if (lifecyclePrecision && lifecyclePrecision.dataset.touched !== "1") {
                lifecyclePrecision.value = precisionForPartialDate(lifecycleDate.value);
            }
        });
        lifecyclePrecision?.addEventListener("change", () => {
            lifecyclePrecision.dataset.touched = "1";
        });
        TARGET_YEARS.forEach(year => {
            document.getElementById(`status${year}`)?.addEventListener("change", () => {
                markDirty();
                this.applyControlledAssessmentDefaults();
                this.updateWorkflowSteps();
            });
            document.getElementById(`confidence${year}`)?.addEventListener("change", () => {
                markDirty();
            });
        });

        document.getElementById("copyEvidenceRowButton")?.addEventListener("click", () => this.copyEvidenceRow(props));
        document.getElementById("copyDecisionButton")?.addEventListener("click", () => this.copyDecision(props));
        this.initAttachmentsBlock(props, document.getElementById("guidedAttachmentsBlock"));
        document.getElementById("saveDraftButton")?.addEventListener("click", () => this.saveEvidenceToBackend(props, { submit: false }));
        document.getElementById("submitUnresolvedButton")?.addEventListener("click", () => this.saveEvidenceToBackend(props, { unresolved: true }));
        document.getElementById("submitReviewButton")?.addEventListener("click", () => this.saveEvidenceToBackend(props, { submit: true }));
        document.getElementById("reviseSubmissionButton")?.addEventListener("click", () => this.startSubmissionRevision(props));
        document.getElementById("skipTaskButton")?.addEventListener("click", () => {
            const reason = (document.getElementById("skipReasonInput")?.value || "").trim();
            this.skipCurrentTask(props, reason);
        });
        // quick-reason chips fill the input; the two data-quality chips also
        // reveal the pointer at the issue pipeline
        document.querySelectorAll(".skip-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                const input = document.getElementById("skipReasonInput");
                if (input) input.value = chip.dataset.reason || "";
                const hint = document.getElementById("skipIssueHint");
                if (hint) hint.hidden = chip.dataset.issueHint !== "1";
            });
        });

        if (this.taskIsReadOnly(props.task_id)) {
            this.setReviewFormReadOnly();
        }
        this.updateWorkflowSteps();
    }

    setReviewFormReadOnly() {
        // the photos block stays usable: an attachment sits beside the
        // submitted record and does not rewrite it
        const keepsAttachmentControl = element => Boolean(element.closest?.(".attachments-block:not(.attachments-inline)"));
        document.querySelectorAll(".review-form select, .review-form input, .review-form textarea").forEach(element => {
            if (!keepsAttachmentControl(element)) element.disabled = true;
        });
        document.querySelectorAll(".review-form button").forEach(element => {
            if (element.id !== "reviseSubmissionButton" && !keepsAttachmentControl(element)) {
                element.disabled = true;
            }
        });
    }

    applyDraftToForm(draft) {
        const setValue = (id, value, markTouched = true) => {
            const element = document.getElementById(id);
            if (!element || value === undefined || value === null) return;
            element.value = String(value);
            if (markTouched) element.dataset.touched = "1";
        };

        setValue("raActionSelect", draft.action, false);
        // pr-e: the hand grid's reason, and the grid opens when a saved
        // draft assessed a year by hand
        setValue("yearGridReason", draft.target_year_entry_reason, false);
        const gridDetails = document.getElementById("yearGridDetails");
        if (gridDetails && (draft.target_year_entry_reason || Object.values(draft.target_year_statuses || {}).some(status => status && status !== "not_assessed"))) {
            gridDetails.open = true;
        }
        // pr-e: period cards saved with the draft come back with it, unless
        // the ra has already typed new ones here
        if (Array.isArray(draft.pending_occupancy_cards) && draft.pending_occupancy_cards.length && this.currentTaskIdForForm()) {
            const taskId = this.currentTaskIdForForm();
            const state = this.guidedPeriodsState(taskId);
            if (!window.PowOccupancy?.cardsTouched(state.segments)) {
                this.adoptGuidedPeriods(taskId, draft.pending_occupancy_cards, draft.pending_occupancy_provenance || null, draft.target_year_entry_reason);
                this.rerenderGuidedPeriods(taskId);
            }
        }
        TARGET_YEARS.forEach(year => {
            setValue(`status${year}`, draft.target_year_statuses?.[year], false);
            setValue(`confidence${year}`, draft.target_year_confidence?.[year], false);
        });
        setValue("sourceTypeSelect", draft.source_type);
        setValue("existenceStatusSelect", draft.existence_status);
        setValue(
            "worshipUseStatusSelect",
            draft.action === "no_building_present" ? "no_building_present" : draft.worship_use_status,
        );
        setValue("assessmentConfidenceSelect", draft.assessment_confidence);
        setValue("matchConfidenceSelect", draft.match_confidence);
        setValue("geocodingConfidenceSelect", draft.geocoding_confidence);
        setValue("sourceProviderInput", draft.provider, false);
        setValue("sourceTitleInput", draft.source_title, false);
        setValue("sourceDateInput", draft.source_date_or_capture_date, false);
        setValue("addressRawInput", draft.address_raw, false);
        setValue("localityRawInput", draft.locality_raw, false);
        setValue("addressNoteInput", draft.address_change_note, false);
        setValue("lifecycleEventSelect", draft.lifecycle_event);
        setValue("lifecycleDateInput", draft.lifecycle_date, false);
        setValue("lifecycleDatePrecisionSelect", draft.lifecycle_date_precision);
        setValue("lifecycleNoteInput", draft.lifecycle_note, false);
        setValue("changeClassSelect", draft.change_class);
        setValue("sourceUrlInput", draft.source_url_or_file, false);
        setValue("relatedIdsInput", draft.related_ids_or_note, false);
        setValue("denominationRawInput", draft.denomination_or_tradition_raw, false);
        setValue("denominationLabelBasisSelect", draft.denomination_label_basis);
        setValue("denominationRelationSelect", draft.denomination_relation);
        setValue("decisionNote", draft.evidence_note, true);
        const note = document.getElementById("decisionNote");
        if (note) {
            note.dataset.loadedObservationContract = draft.observation_contract_version || (draft.evidence_note ? "legacy" : "guided_observation_v1");
            note.dataset.loadedEvidenceNote = draft.evidence_note || "";
        }
        const legacyHelp = document.getElementById("legacyNoteUpgradeHelp");
        if (legacyHelp) legacyHelp.hidden = note?.dataset.loadedObservationContract !== "legacy";
        setValue("interpretationNote", draft.interpretation_note, false);
        setValue("uncertaintyNote", draft.uncertainty_note, false);
        setValue("privacyFlagSelect", draft.privacy_flag);
        // the form now mirrors a known baseline; snapshot reapply re-marks
        // it dirty afterwards because those values are still unsaved
        this.clearFormDirty();
        this.updateWorkflowSteps();
    }

    applyRaActionDefaults(props) {
        const action = document.getElementById("raActionSelect")?.value || "needs_review";
        // pr-e (ruling r-e1): census-year states come from the periods; the
        // action prefills the hand grid only while the ra has it open, but
        // the current-observation defaults still follow the action's
        // implied statuses whether or not the grid is visible
        const impliedStatuses = statusDefaultsForAction(action, this.targetYear, props);
        if (document.getElementById("yearGridDetails")?.open) {
            TARGET_YEARS.forEach(year => {
                const select = document.getElementById(`status${year}`);
                if (select) select.value = impliedStatuses[year] || "not_assessed";
            });
        }

        // Only suggest a note if the RA has not typed anything. Touching the
        // textarea sets dataset.touched and locks it from auto-rewrite, so
        // RA-typed text is never silently overwritten by action changes.
        const note = document.getElementById("decisionNote");
        if (note && note.dataset.touched !== "1" && !note.value.trim()) {
            note.placeholder = reviewNoteForAction(action);
        }

        this.applyControlledAssessmentDefaults(document.getElementById("yearGridDetails")?.open ? undefined : impliedStatuses);
    }

    // statusesOverride: the action's implied statuses when the hand grid is
    // closed (pr-e), else the grid's own values
    applyControlledAssessmentDefaults(statusesOverride) {
        const action = document.getElementById("raActionSelect")?.value || "needs_review";
        const statuses = statusesOverride || Object.fromEntries(TARGET_YEARS.map(year => [
            year,
            document.getElementById(`status${year}`)?.value || "not_assessed",
        ]));
        const defaults = assessmentDefaultsForAction(action, statuses);
        [
            ["existenceStatusSelect", defaults.existenceStatus],
            ["worshipUseStatusSelect", defaults.worshipUseStatus],
            ["assessmentConfidenceSelect", defaults.assessmentConfidence],
            ["matchConfidenceSelect", defaults.matchConfidence],
            ["geocodingConfidenceSelect", defaults.geocodingConfidence],
        ].forEach(([id, value]) => {
            const select = document.getElementById(id);
            if (select && select.dataset.touched !== "1") {
                select.value = value;
            }
        });
    }

    currentFormValues() {
        const targetYearStatuses = Object.fromEntries(TARGET_YEARS.map(year => [
            year,
            document.getElementById(`status${year}`)?.value || "not_assessed",
        ]));
        // per-year confidence rides beside each assessed status; unset
        // years are simply omitted from the map
        const targetYearConfidence = Object.fromEntries(TARGET_YEARS
            .map(year => [year, document.getElementById(`confidence${year}`)?.value || ""])
            .filter(([, confidence]) => confidence));
        const action = document.getElementById("raActionSelect")?.value || "needs_review";
        const rawWorshipUseStatus = document.getElementById("worshipUseStatusSelect")?.value || "uncertain";
        const noBuilding = action === "no_building_present" || rawWorshipUseStatus === "no_building_present";
        return {
            action,
            targetYearStatuses,
            targetYearConfidence,
            sourceType: document.getElementById("sourceTypeSelect")?.value || "other",
            existenceStatus: noBuilding ? "absent" : document.getElementById("existenceStatusSelect")?.value || "uncertain",
            worshipUseStatus: noBuilding ? "not_worship" : rawWorshipUseStatus,
            rawWorshipUseStatus,
            assessmentConfidence: document.getElementById("assessmentConfidenceSelect")?.value || "",
            matchConfidence: document.getElementById("matchConfidenceSelect")?.value || "medium",
            geocodingConfidence: document.getElementById("geocodingConfidenceSelect")?.value || "medium",
            sourceProvider: document.getElementById("sourceProviderInput")?.value || "",
            sourceTitle: document.getElementById("sourceTitleInput")?.value || "",
            sourceDate: document.getElementById("sourceDateInput")?.value || "",
            addressRaw: document.getElementById("addressRawInput")?.value || "",
            localityRaw: document.getElementById("localityRawInput")?.value || "",
            addressNote: document.getElementById("addressNoteInput")?.value || "",
            lifecycleEvent: document.getElementById("lifecycleEventSelect")?.value || "",
            lifecycleDate: document.getElementById("lifecycleDateInput")?.value || "",
            lifecycleDatePrecision: document.getElementById("lifecycleDatePrecisionSelect")?.value || "unknown",
            lifecycleNote: document.getElementById("lifecycleNoteInput")?.value || "",
            changeClass: document.getElementById("changeClassSelect")?.value || "uncertain",
            sourceUrl: document.getElementById("sourceUrlInput")?.value || "",
            relatedIds: document.getElementById("relatedIdsInput")?.value || "",
            denominationRaw: document.getElementById("denominationRawInput")?.value || "",
            denominationLabelBasis: document.getElementById("denominationLabelBasisSelect")?.value || "unknown",
            denominationRelation: document.getElementById("denominationRelationSelect")?.value || "uncertain",
            note: document.getElementById("decisionNote")?.value || "",
            yearGridReason: document.getElementById("yearGridReason")?.value || "",
            interpretationNote: document.getElementById("interpretationNote")?.value || "",
            uncertaintyNote: document.getElementById("uncertaintyNote")?.value || "",
            privacyFlag: document.getElementById("privacyFlagSelect")?.value || (COUNTRY_CONFIG.countryCode === "VU" ? "needs_review" : "clear"),
        };
    }

    evidenceInputError(values, options = {}) {
        const unresolved = Boolean(options.unresolved);
        const submit = !unresolved && options.submit !== false;
        if (!submit && !unresolved) return "";
        const hasNewGuidedContent = values.denominationRaw.trim()
            || values.denominationLabelBasis !== "unknown"
            || values.denominationRelation !== "uncertain"
            || values.interpretationNote.trim()
            || values.uncertaintyNote.trim();
        if (!this.observationContractVersionFor(values) && hasNewGuidedContent) {
            return "Review and rewrite the legacy evidence note as a direct observation before adding the new guided fields.";
        }
        for (const [year, confidence] of Object.entries(values.targetYearConfidence || {})) {
            if (confidence && (values.targetYearStatuses[year] || "not_assessed") === "not_assessed") {
                return `Set the ${year} status, or clear its confidence: confidence describes an assessed year.`;
            }
        }
        if (unresolved) {
            if (values.sourceTitle.trim() && isPlaceholderText(values.sourceTitle)) {
                return "Do not use NA or N/A as a source title. Add the actual source title, or leave it blank and explain what you checked in “What did you directly observe or read in the source?”.";
            }
            if (`${values.note} ${values.uncertaintyNote}`.trim().length < 12) {
                return "Add a short unresolved-note explanation: what you checked, what remains unclear, or why the case needs review.";
            }
            if (values.sourceDate.trim() && !isValidPartialDateText(values.sourceDate)) {
                return "Use YYYY, YYYY-MM, or YYYY-MM-DD for source and capture dates. Preserve prose dates in the note.";
            }
            const hasLifecycleDetail = values.lifecycleEvent || values.lifecycleDate.trim() || values.lifecycleNote.trim();
            if (hasLifecycleDetail && !values.lifecycleEvent) {
                return "Choose an opening/closure/change event type, or leave the optional date fields blank.";
            }
            if (values.lifecycleEvent && !values.lifecycleDate.trim()) {
                return "Add an opening/closure/change date, or leave the optional date fields blank.";
            }
            if (values.lifecycleDate.trim() && !isValidPartialDateText(values.lifecycleDate)) {
                return "Use YYYY, YYYY-MM, or YYYY-MM-DD for opening/closure/change dates. Preserve prose dates in the note.";
            }
            if (values.sourceType === "field_observation" && !values.sourceDate.trim()) {
                return "Add the field observation date.";
            }
            if (values.sourceType === "field_observation") {
                const observationYear = values.sourceDate.slice(0, 4);
                const unsupportedYears = Object.entries(values.targetYearStatuses)
                    .filter(([, status]) => status !== "not_assessed")
                    .map(([year]) => year)
                    .filter(year => year !== observationYear);
                if (unsupportedYears.length) {
                    return `A field observation supports its observation year only. Mark ${unsupportedYears.join(", ")} not assessed, or add a separate historical source.`;
                }
            }
            return "";
        }
        if (!values.sourceTitle.trim()) return "Add a source title.";
        if (isPlaceholderText(values.sourceTitle)) {
            return "Do not use NA or N/A as a source title. Add the actual source title, or save a draft until you have it.";
        }
        if (values.note.trim().length < 5) return "Add a short evidence note.";
        if (values.denominationLabelBasis !== "unknown" && !values.denominationRaw.trim()) {
            return "Copy the exact denomination or tradition label, or choose unknown when the wording is not available.";
        }
        if (values.denominationRelation !== "uncertain" && !values.denominationRaw.trim()) {
            return "Copy the exact denomination or tradition label before describing how it relates to the project record.";
        }
        if (values.action === "denomination_or_shared_use" && !values.denominationRaw.trim() && !values.uncertaintyNote.trim()) {
            return "Add the exact denomination or tradition label, or explain what remains uncertain.";
        }
        if (values.action === "possible_duplicate" && !values.relatedIds.trim()) {
            return "Name the duplicate: put the other record's id or a short note in “Related ids or duplicate note”.";
        }
        if (values.denominationRelation === "record_correction" && values.changeClass === "genuine_change") {
            return "Choose map correction or can't tell yet: a denomination record correction is not a genuine change.";
        }
        if (values.denominationRelation === "historical_change" && values.changeClass === "map_correction") {
            return "Choose genuine change or can't tell yet: a possible historical denomination change is not a map correction.";
        }
        if (
            hasNewGuidedContent
            && ["label_only", "shared_or_concurrent_use", "uncertain"].includes(values.denominationRelation)
            && values.changeClass !== "uncertain"
        ) {
            return "Choose can't tell yet for change class: this denomination relation is provisional rather than a classified change.";
        }
        if (values.sourceDate.trim() && !isValidPartialDateText(values.sourceDate)) {
            return "Use YYYY, YYYY-MM, or YYYY-MM-DD for source and capture dates. If the date is unknown, leave it blank and explain in “What did you directly observe or read in the source?”.";
        }
        const hasLifecycleDetail = values.lifecycleEvent || values.lifecycleDate.trim() || values.lifecycleNote.trim();
        if (hasLifecycleDetail && !values.lifecycleEvent) {
            return "Choose an opening/closure/change event type, or leave the optional date fields blank.";
        }
        if (values.lifecycleEvent && !values.lifecycleDate.trim()) {
            return "Add an opening/closure/change date, or leave the optional date fields blank.";
        }
        if (values.lifecycleDate.trim() && !isValidPartialDateText(values.lifecycleDate)) {
            return "Use YYYY, YYYY-MM, or YYYY-MM-DD for opening/closure/change dates. Preserve prose dates in the note.";
        }
        if (values.sourceType === "field_observation" && !values.sourceDate.trim()) {
            return "Add the field observation date.";
        }
        if (values.sourceType === "field_observation") {
            const observationYear = values.sourceDate.slice(0, 4);
            const unsupportedYears = Object.entries(values.targetYearStatuses)
                .filter(([, status]) => status !== "not_assessed")
                .map(([year]) => year)
                .filter(year => year !== observationYear);
            if (unsupportedYears.length) {
                return `A field observation supports its observation year only. Mark ${unsupportedYears.join(", ")} not assessed, or add a separate historical source.`;
            }
        }
        if (values.sourceType !== "field_observation" && !values.sourceUrl.trim()) {
            return "Add a source URL or agreed file reference. Use the OSM button only when OSM itself is the evidence.";
        }
        return "";
    }

    visualVerificationSource(sourceType) {
        if (sourceType === "street_imagery") return "street_imagery";
        if (sourceType === "aerial_imagery") return "aerial_imagery";
        if (sourceType === "field_observation") return "field_observation";
        if (sourceType === "osm_date_tags" || sourceType === "osm_history") return "osm_cartography";
        return "none";
    }

    buildWideEvidenceRow(props) {
        const values = this.currentFormValues();
        const row = Object.fromEntries(WIDE_EVIDENCE_FIELDS.map(field => [field, ""]));
        const coordinates = this.selectedTask?.geometry?.coordinates || [];
        const [lng, lat] = coordinates;
        const sourceSlug = slug(values.sourceUrl || values.sourceTitle || values.note || "source", 32);
        const statusSlug = TARGET_YEARS.map(year => values.targetYearStatuses[year] || "not_assessed").join("-");
        const evidenceSlug = slug([
            props.task_id || props.master_site_id || "candidate",
            values.action,
            statusSlug,
            sourceSlug,
        ].join("-"), 96);
        const sourceRecordId = props.task_id || props.master_site_id || props.osm_id || "";
        const lifecycle = lifecycleDateSummary(props);
        const targetEvidence = values.note || deriveTargetYearStatus(props, this.targetYear).note;
        const isMissing = values.action === "missing_current_site";
        const isDuplicate = values.action === "possible_duplicate";
        const addressRaw = values.addressRaw.trim() || props.address || "";
        const localityRaw = values.localityRaw.trim() || props.locality || "";

        row.evidence_row_id = `map-${evidenceSlug || slug(`${values.action}-${todayIsoDate()}`)}`;
        row.collection_batch = ASSIGNMENT_BATCH_ID || COUNTRY_CONFIG.collectionBatch;
        row.country_code = COUNTRY_CONFIG.countryCode;
        row.source_dataset_id = COUNTRY_CONFIG.sourceDatasetId;
        row.source_type = values.sourceType;
        row.provider = values.sourceProvider || "unspecified";
        row.source_title = values.sourceTitle || `${COUNTRY_CONFIG.countryName} map verification task`;
        row.source_url_or_file = values.sourceUrl;
        row.source_record_id = sourceRecordId;
        row.retrieval_date = todayIsoDate();
        row.licence = "needs_review";
        row.access_limits = "public_or_project_review";
        row.redistribution_limits = "needs_review";
        const raInitials = this.getRaInitials();
        row.source_notes = `Generated from the ${ASSIGNMENT_MODE ? "assigned web workpack" : "static RA workbench"}${raInitials ? ` by ${raInitials}` : ""}. Action: ${actionLabelForRa(values.action)}.${values.sourceDate ? ` Source/capture date: ${values.sourceDate}.` : ""}`;
        row.name_raw = props.name || "";
        row.name_standardised = props.name || "";
        row.denomination_or_tradition_raw = values.denominationRaw.trim();
        row.site_type = normaliseSiteType(props.site_type || props.name || "");
        row.address_raw = addressRaw;
        row.modern_address_candidate = addressRaw;
        row.address_standardised = addressRaw;
        row.locality_raw = localityRaw;
        row.address_change_note = values.addressNote
            || (values.addressRaw.trim() || values.localityRaw.trim() ? "RA supplied source-backed address or locality." : "");
        // an approximate-area nomination must not export as an exact,
        // manually matched point: carry the honest basis and radius
        const wideAssertion = props.initial_location_assertion
            || this.backendTasksById.get(props.task_id)?.initial_location_assertion;
        const wideApproximate = wideAssertion?.mode === "approximate_area"
            && Number.isFinite(wideAssertion.uncertainty_radius_m);
        row.geocoding_basis = isMissing
            ? (wideApproximate
                ? (wideAssertion.uncertainty_radius_m > 2000 ? "regional_only" : "described_locality")
                : "manual_match")
            : values.addressRaw.trim() || values.localityRaw.trim()
                ? "source_address"
                : "existing_osm_site";
        row.geocoding_confidence = values.geocodingConfidence;
        if (wideApproximate) {
            row.source_notes += ` Location is an approximate-area centre with an uncertainty radius of ${wideAssertion.uncertainty_radius_m} m${wideAssertion.source_wording ? `; source wording: ${wideAssertion.source_wording}` : ""}.`;
        }
        row.latitude = lat ?? "";
        row.longitude = lng ?? "";
        row.matched_osm_id = props.osm_id || "";
        row.osm_object_type = props.osm_type || "";
        row.osm_tags_raw = props.osm_tags_summary || (props.osm_tags_raw ? JSON.stringify(props.osm_tags_raw) : "");
        row.osm_start_date = props.osm_start_date || "";
        row.osm_old_start_date = props.osm_old_start_date || "";
        row.osm_end_date = props.osm_end_date || "";
        row.osm_lifecycle_date_notes = lifecycle
            ? `${lifecycle}. Treat OSM date tags as evidence to check, not final truth.`
            : "No OSM date tags visible in the verification task.";
        row.matched_current_site_id = isMissing ? "" : (props.master_site_id || "");
        row.candidate_site_id = isMissing ? `candidate-${evidenceSlug || slug(`${values.action}-${todayIsoDate()}`)}` : "";
        row.match_method = isMissing ? "unmatched" : isDuplicate ? "manual_review" : "osm_id";
        row.match_confidence = values.matchConfidence;
        row.candidate_match_notes = values.relatedIds || "";
        row.visual_verification_source = this.visualVerificationSource(values.sourceType);
        row.visual_verification_url_or_file = ["street_imagery", "aerial_imagery"].includes(values.sourceType)
            ? values.sourceUrl
            : values.sourceType === "osm_date_tags"
                ? values.sourceUrl
                : "";
        row.visual_verification_capture_date = ["street_imagery", "aerial_imagery", "field_observation"].includes(values.sourceType)
            ? values.sourceDate
            : "";
        row.visual_verification_summary = ["street_imagery", "aerial_imagery", "field_observation"].includes(values.sourceType)
            ? values.note
            : "Static map task selected by RA; source evidence still requires review.";
        const lifecycleLabel = optionLabel(LIFECYCLE_EVENT_OPTIONS, values.lifecycleEvent);
        const lifecycleEvidence = values.lifecycleEvent
            ? [
                `opening/closure/change event: ${lifecycleLabel}`,
                `date: ${values.lifecycleDate}`,
                `precision: ${values.lifecycleDatePrecision}`,
                values.lifecycleNote ? `note: ${values.lifecycleNote}` : "",
            ].filter(Boolean).join("; ")
            : "";
        if (values.lifecycleEvent) {
            const lifecycleFields = LIFECYCLE_FIELD_BY_EVENT[values.lifecycleEvent];
            if (lifecycleFields) {
                row[lifecycleFields[0]] = values.lifecycleDate;
                row[lifecycleFields[1]] = values.lifecycleDatePrecision;
            }
        }
        row.date_evidence_raw = [
            values.sourceDate ? `source/capture date: ${values.sourceDate}` : "",
            lifecycle,
            lifecycleEvidence,
        ].filter(Boolean).join("; ");
        row.date_evidence_summary = [targetEvidence, values.lifecycleNote].filter(Boolean).join(" ");
        row.existence_status = values.existenceStatus;
        row.worship_use_status = values.worshipUseStatus;
        row.public_access_status = "unknown";
        TARGET_YEARS.forEach(year => {
            const status = values.targetYearStatuses[year] || "not_assessed";
            row[`target_year_${year}_status`] = status;
            row[`target_year_${year}_probability`] = status === "not_assessed" ? "" : values.assessmentConfidence;
            row[`target_year_${year}_evidence`] = status === "not_assessed" ? "" : targetEvidence;
        });
        row.quality_flag = ["street_imagery", "aerial_imagery", "field_observation"].includes(values.sourceType)
            ? "visual_confirmation"
            : values.action === "confirm_current_record"
                ? "directory_confirmed"
                : "needs_review";
        row.review_status = values.action === "confirm_current_record" ? "unreviewed" : "needs_review";
        row.privacy_flag = values.privacyFlag;
        row.licence_flag = "needs_review";
        row.retrieved_by = raInitials || "ra";
        row.extracted_by = raInitials || "ra";
        row.extracted_at = nowIso();
        row.review_note = [
            reviewNoteForAction(values.action),
            values.denominationRaw ? `Denomination label (${values.denominationLabelBasis}; ${values.denominationRelation}): ${values.denominationRaw}.` : "",
            values.interpretationNote ? `Interpretation: ${values.interpretationNote}` : "",
            values.uncertaintyNote ? `Uncertainty or follow-up: ${values.uncertaintyNote}` : "",
            values.relatedIds ? `Related ids: ${values.relatedIds}.` : "",
        ].filter(Boolean).join(" ").trim();

        return row;
    }

    observationContractVersionFor(values) {
        const note = document.getElementById("decisionNote");
        const loadedLegacy = note?.dataset.loadedObservationContract === "legacy";
        const legacyNoteUnchanged = loadedLegacy && values.note === (note?.dataset.loadedEvidenceNote || "");
        return legacyNoteUnchanged ? undefined : "guided_observation_v1";
    }

    buildEvidenceDraft(props, row, options = {}) {
        const values = this.currentFormValues();
        const observationContractVersion = this.observationContractVersionFor(values);
        const targetEvidence = values.note || deriveTargetYearStatus(props, this.targetYear).note;
        const targetYearEvidence = Object.fromEntries(TARGET_YEARS.map(year => [
            year,
            (values.targetYearStatuses[year] || "not_assessed") === "not_assessed" ? "" : targetEvidence,
        ]));
        const submitError = this.evidenceInputError(values, { submit: true });
        const unresolved = Boolean(options.unresolved);
        const unresolvedError = unresolved ? this.evidenceInputError(values, { unresolved: true }) : "";
        const validationMessages = [];
        if (unresolvedError) {
            validationMessages.push(unresolvedError);
        } else if (unresolved && submitError) {
            validationMessages.push(`Full submission still needs: ${submitError}`);
        } else if (submitError) {
            validationMessages.push(submitError);
        }
        return {
            observation_contract_version: observationContractVersion,
            source_type: values.sourceType,
            provider: values.sourceProvider || undefined,
            source_title: values.sourceTitle,
            source_url_or_file: values.sourceUrl || undefined,
            source_date_or_capture_date: values.sourceDate || undefined,
            address_raw: values.addressRaw || undefined,
            locality_raw: values.localityRaw || undefined,
            address_change_note: values.addressNote || undefined,
            source_notes: row.source_notes || undefined,
            action: values.action,
            target_year_statuses: values.targetYearStatuses,
            // always sent, so clearing every confidence select overwrites a
            // previously stored map instead of leaving it behind on the draft
            target_year_confidence: values.targetYearConfidence || {},
            target_year_evidence: targetYearEvidence,
            existence_status: values.existenceStatus,
            worship_use_status: values.worshipUseStatus,
            assessment_confidence: values.assessmentConfidence || undefined,
            match_confidence: values.matchConfidence,
            geocoding_confidence: values.geocodingConfidence,
            lifecycle_event: values.lifecycleEvent || undefined,
            lifecycle_date: values.lifecycleDate || undefined,
            lifecycle_date_precision: values.lifecycleEvent ? values.lifecycleDatePrecision : undefined,
            lifecycle_note: values.lifecycleNote || undefined,
            change_class: values.changeClass || "uncertain",
            related_ids_or_note: values.relatedIds || undefined,
            denomination_or_tradition_raw: values.denominationRaw,
            denomination_label_basis: values.denominationLabelBasis,
            denomination_relation: values.denominationRelation,
            evidence_note: values.note,
            interpretation_note: values.interpretationNote,
            uncertainty_note: values.uncertaintyNote,
            generated_wide_row: {
                fields: WIDE_EVIDENCE_FIELDS,
                row,
                tsv: tsvRowFromObject(row),
                guided_evidence: observationContractVersion ? {
                    direct_observation: values.note,
                    interpretation: values.interpretationNote,
                    uncertainty_or_follow_up: values.uncertaintyNote,
                    denomination_or_tradition_raw: values.denominationRaw,
                    denomination_label_basis: values.denominationLabelBasis,
                    denomination_relation: values.denominationRelation,
                } : undefined,
            },
            privacy_flag: values.privacyFlag,
            licence_flag: "needs_review",
            validation_summary: {
                status: unresolved ? "unresolved_note" : submitError ? "draft_needs_more_detail" : "client_checked",
                checked_at: nowIso(),
                messages: validationMessages,
            },
        };
    }

    // --- evidence attachments: photo/document citations on the task.
    // review-tier by ruling (2026-08-31): visible only through the signed-in
    // portal; every view uses a fresh short-lived url minted by the backend

    async initAttachmentsBlock(props, block, { prominent = false } = {}) {
        if (!block || !this.backend?.configured || !this.backendUser) return;
        if (prominent) {
            // show the step immediately rather than popping in after the
            // enablement round-trip; collapse again only if storage is off
            block.hidden = false;
            block.textContent = "Checking attachment storage...";
        }
        if (this.attachmentsEnabledCache === undefined) {
            try {
                this.attachmentsEnabledCache = await this.backend.attachmentsEnabled();
            } catch (error) {
                this.attachmentsEnabledCache = false;
            }
        }
        if (!this.attachmentsEnabledCache) {
            block.hidden = true;
            block.textContent = "";
            return;
        }
        block.hidden = false;
        block.innerHTML = `
            ${prominent
                ? `<h3>Step 2 of 2 — attach photos &amp; documents</h3>`
                : `<strong>Photos &amp; documents (optional)</strong>`}
            <div class="copy-help">Photos or PDFs, under 10&nbsp;MB each. Review-only, never public.</div>
            <label class="file-pick">
                <input class="attachment-file-input" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf">
                <span class="file-pick-button">Take photo or add files</span>
                <span class="file-pick-count" aria-live="polite"></span>
            </label>
            <input class="attachment-caption-input" type="text" maxlength="500" placeholder="Caption — what do these show? (optional)">
            <div class="button-row">
                <button class="attachment-upload-button secondary" type="button">Add file(s)</button>
            </div>
            <div class="attachment-status copy-status"></div>
            <div class="attachment-list"></div>
        `;
        block.querySelector(".attachment-upload-button")?.addEventListener("click", () => this.uploadAttachment(props.task_id, block));
        this.refreshAttachmentList(props.task_id, block);
    }

    async refreshAttachmentList(taskId, block) {
        const list = block?.querySelector(".attachment-list");
        if (!list) return;
        let rows = [];
        // counted while it loads, so a map-pin link waits for the list
        this.attachmentUploadsQueued = (this.attachmentUploadsQueued || 0) + 1;
        try {
            rows = await this.backend.listTaskAttachments({ taskId });
        } catch (error) {
            list.textContent = "";
            return;
        } finally {
            this.attachmentUploadsQueued = Math.max((this.attachmentUploadsQueued || 1) - 1, 0);
        }
        if (!rows.length) {
            list.textContent = "";
            return;
        }
        list.innerHTML = rows.map(row => {
            const sizeKb = Math.max(1, Math.round(row.byte_size / 1024));
            const kind = row.content_type === "application/pdf" ? "PDF" : "Photo";
            return `
                <div class="attachment-row" data-attachment-id="${escapeHtml(row.attachment_id)}">
                    <span class="attachment-label">${kind} · ${sizeKb} KB${row.caption ? ` — ${escapeHtml(row.caption)}` : ""}</span>
                    <span class="attachment-actions">
                        <button type="button" class="tertiary attachment-view">View</button>
                        ${row.author_is_me ? `<button type="button" class="tertiary attachment-remove">Remove</button>` : ""}
                    </span>
                </div>
            `;
        }).join("");
        list.querySelectorAll(".attachment-row").forEach(rowEl => {
            const attachmentId = rowEl.dataset.attachmentId;
            rowEl.querySelector(".attachment-view")?.addEventListener("click", async () => {
                // counted, so a map-pin link waits for its outcome
                this.attachmentUploadsQueued = (this.attachmentUploadsQueued || 0) + 1;
                try {
                    const grant = await this.backend.requestAttachmentView({ attachmentId });
                    // open only an http or https url from the server
                    const viewUrl = safeHttpUrl(grant.view_url);
                    if (viewUrl) window.open(viewUrl, "_blank", "noopener");
                } catch (error) {
                    const status = block.querySelector(".attachment-status");
                    if (status) status.textContent = error.message || "Could not open the file.";
                } finally {
                    this.attachmentUploadsQueued = Math.max((this.attachmentUploadsQueued || 1) - 1, 0);
                }
            });
            rowEl.querySelector(".attachment-remove")?.addEventListener("click", async () => {
                this.attachmentRemovalsInFlight = (this.attachmentRemovalsInFlight || 0) + 1;
                try {
                    await this.backend.removeAttachment({ attachmentId });
                    this.refreshAttachmentList(taskId, block);
                } catch (error) {
                    const status = block.querySelector(".attachment-status");
                    if (status) status.textContent = error.message || "Could not remove the file.";
                } finally {
                    this.attachmentRemovalsInFlight = Math.max((this.attachmentRemovalsInFlight || 1) - 1, 0);
                }
            });
        });
    }

    async uploadAttachment(taskId, block) {
        const input = block?.querySelector(".attachment-file-input");
        const status = block?.querySelector(".attachment-status");
        const files = [...(input?.files || [])];
        if (!files.length) {
            if (status) status.textContent = "Choose a file first.";
            return;
        }
        const caption = (block?.querySelector(".attachment-caption-input")?.value || "").trim();
        await this.uploadFiles(taskId, block, files, caption);
    }

    // uploads the given files against a task, reporting into the block's
    // status line; used by the block's own button and by the files chosen
    // in the add / revise form before the save
    async uploadFiles(taskId, block, files, caption) {
        const input = block?.querySelector(".attachment-file-input");
        const status = block?.querySelector(".attachment-status");
        const button = block?.querySelector(".attachment-upload-button");
        if (!files.length) return;
        if (button) button.disabled = true;
        // counted, so a second upload started elsewhere keeps the flag set
        // until the last one settles
        this.attachmentUploadsActive = (this.attachmentUploadsActive || 0) + 1;
        this.attachmentUploadInFlight = true;
        let added = 0;
        try {
            for (const file of files) {
                if (status) {
                    status.textContent = files.length > 1
                        ? `Uploading ${file.name} (${added + 1} of ${files.length})...`
                        : "Uploading...";
                }
                const grant = await this.backend.requestAttachmentUpload({
                    taskId,
                    contentType: file.type,
                    byteSize: file.size,
                    caption: caption || undefined,
                });
                const put = await fetch(grant.upload_url, { method: "PUT", body: file });
                if (!put.ok) throw new Error(`Upload of ${file.name} failed (${put.status}). Try again.`);
                await this.backend.confirmAttachmentUpload({ attachmentId: grant.attachment_id });
                added += 1;
            }
            if (status) status.textContent = added === 1 ? "File added." : `${added} files added.`;
            if (input) {
                input.value = "";
                this.syncFilePickCount(input);
            }
            const captionInput = block?.querySelector(".attachment-caption-input");
            if (captionInput) captionInput.value = "";
        } catch (error) {
            const base = error.message || "Upload failed.";
            if (status) status.textContent = added > 0 ? `${base} ${added} file(s) were added before the failure.` : base;
        } finally {
            this.attachmentUploadsActive = Math.max((this.attachmentUploadsActive || 1) - 1, 0);
            this.attachmentUploadInFlight = this.attachmentUploadsActive > 0;
            // a successful upload settles the promised-files reminder
            if (added > 0 && this.pendingEvidenceAttachTaskId === taskId) {
                this.pendingEvidenceAttachTaskId = null;
            }
            if (button) button.disabled = false;
            this.refreshAttachmentList(taskId, block);
        }
    }

    async saveEvidenceToBackend(props, options = {}) {
        const status = document.getElementById("copyStatus");
        const values = this.currentFormValues();
        const unresolved = Boolean(options.unresolved);
        const submit = Boolean(options.submit);
        const inputError = this.evidenceInputError(values, unresolved ? { unresolved: true } : { submit })
            || (submit && !unresolved ? this.guidedPeriodsError(props.task_id, values) : "");
        // a refusal reads in red; the class clears on the next attempt
        const refuse = text => {
            if (!status) return;
            status.textContent = text;
            status.classList.add("error");
        };
        status?.classList.remove("error");
        if (inputError) {
            refuse(`${inputError} Nothing was saved.`);
            return;
        }
        if (!this.backend?.configured || !this.backend.signedIn) {
            refuse("Sign in to the shared backend before saving evidence.");
            return;
        }
        if (!this.backendTasksById.has(props.task_id)) {
            refuse("This task is not seeded in Convex yet. Ask JB to seed the current batch.");
            return;
        }

        const row = this.buildWideEvidenceRow(props);
        const draft = this.buildEvidenceDraft(props, row, { unresolved });
        const guidedSubmission = submit && !unresolved
            ? this.guidedPeriodsSubmission(props.task_id, values)
            : null;
        // prefer the tracked revision draft; otherwise continue the latest
        // editable draft. the fallback covers a reload after a server-side
        // revision start (task in_progress, clone loaded), where the default
        // draft id would collide with the immutable submitted draft.
        const latestKnownDraft = this.latestDraftsByTaskId.get(props.task_id);
        const revisionDraftId = this.revisionDraftIdsByTaskId.get(props.task_id)
            || (latestKnownDraft?.draft_status === "draft" ? latestKnownDraft.evidence_draft_id : undefined);
        // lock the write buttons for the flight so a slow save cannot double-fire
        const writeButtons = ["saveDraftButton", "submitUnresolvedButton", "submitReviewButton"]
            .map(id => document.getElementById(id))
            .filter(Boolean);
        writeButtons.forEach(button => { button.disabled = true; });
        this.setTransportBusy("saving");
        try {
            if (status) {
                status.textContent = unresolved
                    ? "Saving unresolved note..."
                    : submit
                        ? "Saving and submitting..."
                        : "Saving draft...";
            }
            const clientContext = {
                source: "static_verification_map",
                country_code: COUNTRY_CONFIG.countryCode,
                batch_id: ASSIGNMENT_BATCH_ID || undefined,
                selected_target_year: this.targetYear,
                page_path: window.location.pathname,
            };
            const saved = await this.backend.saveEvidenceDraft({
                taskId: props.task_id,
                evidenceDraftId: revisionDraftId || undefined,
                draft,
                clientContext,
            });
            let periods = null;
            if (unresolved) {
                await this.backend.submitUnresolvedNote({
                    evidenceDraftId: saved.evidence_draft_id,
                    note: values.note || undefined,
                });
            } else if (submit) {
                const result = await this.backend.submitEvidenceDraftWithOccupancies({
                    evidenceDraftId: saved.evidence_draft_id,
                    note: values.note || undefined,
                    clientSubmissionId: guidedSubmission.clientSubmissionId,
                    segments: guidedSubmission.segments,
                    ...(guidedSubmission.links?.length ? { links: guidedSubmission.links } : {}),
                    ...(guidedSubmission.chain ? { chain: guidedSubmission.chain } : {}),
                    clientContext: { ...clientContext, portal_version: "assigned-periods-atomic-v2" },
                });
                periods = result.period_count > 0 ? { ok: true, result, count: result.period_count } : null;
                this.clearGuidedPeriods(props.task_id);
            }
            this.latestDraftsByTaskId.set(props.task_id, {
                ...draft,
                task_id: props.task_id,
                evidence_draft_id: saved.evidence_draft_id,
                draft_status: unresolved ? "unresolved_note" : submit ? "submitted" : "draft",
            });
            // the typed values are persisted; drop the dirty guard and snapshot
            this.clearFormDirty();
            this.formSnapshotsByTaskId.delete(props.task_id);
            if ((unresolved || submit) && revisionDraftId) {
                this.revisionDraftIdsByTaskId.delete(props.task_id);
            }
            // the write added task events; drop the cached history
            this.taskHistoryByTaskId.delete(props.task_id);
            await this.refreshTaskRow(props.task_id);
            if (unresolved || submit) {
                // a recorded submission closes the task for this ra: mirror
                // the review portal's return-to-list by clearing the
                // selection, re-rendering the queue, and replacing the detail
                // pane with a confirmation. drafts stay open below so the ra
                // can keep editing.
                this.selectedTask = null;
                this.applyFilters();
                this.renderSubmissionRecordedDetail(props, {
                    unresolved,
                    periodsRecorded: periods?.ok ? periods : null,
                    knownHistory: HISTORICAL_CLAIM_ENTRY ? {
                        taskId: props.task_id,
                        parentEvidenceDraftId: saved.evidence_draft_id,
                        taskName: props.name || "Unnamed site",
                        referenceDate: values.sourceDate || window.PowRapidEntry.localIsoDate(),
                        referenceDateFromParent: Boolean(values.sourceDate),
                        nomination: false,
                    } : null,
                });
                this.focusDetailPanel();
                return;
            }
            if (ASSIGNMENT_MODE) {
                const refreshed = this.featureForTaskId(props.task_id);
                if (refreshed) this.selectedTask = refreshed;
            }
            this.applyFilters();
            const stepsEl = document.getElementById("workflowSteps");
            if (stepsEl) stepsEl.dataset.copied = "1";
            this.updateWorkflowSteps();
            if (status) {
                const submitError = this.evidenceInputError(values, { submit: true });
                status.textContent = submitError
                    ? `Draft saved to the shared backend. It still needs more detail before submission: ${submitError}`
                    : "Draft saved to the shared backend. Submit for review when the row is ready.";
            }
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            refuse(`${error.message || "Backend save failed."} Your entries remain in the form; any completed draft save remains editable. Correct the problem and try again.`);
        } finally {
            this.setTransportBusy("");
            writeButtons.forEach(button => { button.disabled = false; });
        }
    }

    buildDecisionPayload(props) {
        const values = this.currentFormValues();
        return {
            task_id: props.task_id,
            observation_contract_version: this.observationContractVersionFor(values),
            master_snapshot_id: props.master_snapshot_id,
            master_site_id: props.master_site_id,
            osm_id: props.osm_id,
            selected_target_year: this.targetYear,
            action: values.action,
            action_label: actionLabelForRa(values.action),
            target_year_statuses: values.targetYearStatuses,
            target_year_confidence: values.targetYearConfidence,
            lifecycle_event: values.lifecycleEvent,
            lifecycle_event_label: values.lifecycleEvent ? optionLabel(LIFECYCLE_EVENT_OPTIONS, values.lifecycleEvent) : "",
            lifecycle_date: values.lifecycleDate,
            lifecycle_date_precision: values.lifecycleEvent ? values.lifecycleDatePrecision : "",
            lifecycle_note: values.lifecycleNote,
            existence_status: values.existenceStatus,
            worship_use_status: values.worshipUseStatus,
            assessment_confidence: values.assessmentConfidence,
            match_confidence: values.matchConfidence,
            geocoding_confidence: values.geocodingConfidence,
            source_type: values.sourceType,
            source_provider: values.sourceProvider,
            source_title: values.sourceTitle,
            source_date_or_capture_date: values.sourceDate,
            address_raw: values.addressRaw,
            locality_raw: values.localityRaw,
            address_change_note: values.addressNote,
            source_url_or_file: values.sourceUrl,
            related_ids_or_note: values.relatedIds,
            denomination_or_tradition_raw: values.denominationRaw,
            denomination_label_basis: values.denominationLabelBasis,
            denomination_relation: values.denominationRelation,
            evidence_note: values.note,
            interpretation_note: values.interpretationNote,
            uncertainty_note: values.uncertaintyNote,
            target_year_entry_reason: values.yearGridReason || undefined,
            pending_occupancy_cards: this.guidedPeriodsSnapshot(props.task_id),
            privacy_flag: values.privacyFlag,
            source: COUNTRY_CONFIG.mapSource,
            saved_or_submitted: false,
        };
    }

    // jb 2026-09-03: choosing "used to exist here, but no longer does" (rapid)
    // or "no building here now" (guided) turns the periods block into the
    // record of when the place stood: the block opens, its heading asks when
    // the place existed, and the first card stops defaulting to "still in
    // use" so the ra gives the end (the preview then derives absent after a
    // stated closure). choosing another option restores the heading only
    syncGoneStatusPeriods(taskId, gone) {
        const heading = gone ? "When did this place exist and was it used for worship?" : "When was this place used for worship?";
        const title = document.getElementById("guidedPeriodsTitle");
        if (title) title.textContent = heading;
        const details = document.getElementById("pinPeriodsDetails");
        if (details && gone) {
            details.open = true;
            const summary = details.querySelector?.("summary");
            if (summary) summary.textContent = heading;
        }
        if (!gone || !window.PowOccupancy) return;
        const state = this.guidedPeriodsState(taskId);
        const first = state.segments[0];
        if (first && first.endMode === "still_active") {
            first.endMode = "known";
            first.stillActiveAsof = "";
            this.persistGuidedPeriods(taskId);
            this.rerenderGuidedPeriods(taskId);
        }
    }

    // the place the rapid cards belong to: the record being revised, or a
    // new place; "back to map" keeps the draft for the same place, and a
    // different place starts clean (review of pr #77, finding p2-3)
    rapidPinPlaceKey() {
        const revise = this.reviseContext;
        if (revise && Number.isFinite(revise.latitude) && Number.isFinite(revise.longitude)) {
            return `revise:${revise.latitude.toFixed(5)},${revise.longitude.toFixed(5)}`;
        }
        return "new-place";
    }

    reconcileRapidPeriodsPlace(placeKey) {
        const key = RAPID_PIN_PERIODS_KEY;
        const held = this.guidedPeriodsByTaskId.get(key)?.placeKey ?? this.readGuidedPeriodsStorage(key)?.placeKey;
        if (held && held !== placeKey) this.clearGuidedPeriods(key);
        const state = this.guidedPeriodsState(key);
        state.placeKey = placeKey;
        this.persistGuidedPeriods(key);
    }

    // the cards under a rapid form, validated before the observation goes so
    // a bad set never leaves half a submission; returns null when untouched,
    // { problem } when they cannot go, else the payload to record
    rapidPeriodsPlan(periodsKey, values) {
        if (!periodsKey || !window.PowOccupancy || !this.guidedPeriodsTouched(periodsKey)) return null;
        this.dateFloorTaskKey = periodsKey;
        this.readGuidedPeriods(periodsKey);
        const state = this.guidedPeriodsState(periodsKey);
        const referenceDate = values.observedOn || state.referenceDate || "";
        const prov = this.guidedPeriodsProvenance(periodsKey, this.rapidValuesForPeriods(values));
        if (prov.problem) return { problem: prov.problem };
        ensureLinkIds(state.segments);
        const segments = v2Segments(state.segments.map((segment, index) => ({ ...segment, ...prov.provenance, ...cardOwnProvenance(segment, prov.provenance), ...cardOwnSource(segment), segmentIndex: index })));
        const links = occupancyLinksOf(segments);
        const setError = window.PowOccupancy.validateSet(segments, referenceDate, this.occupancyTaskPoint(periodsKey), links)
            || definitionCardProblem(segments);
        if (setError) return { problem: setError };
        const chainTouched = this.guidedChainTouched(periodsKey);
        const chainToSend = chainTouched && window.PowFunctionChain ? this.chainWithDefaultStart(state.chain, state.segments) : null;
        if (chainToSend) {
            const chainProblem = window.PowFunctionChain.validateChain(chainToSend, referenceDate, chainContextOf(segments, links));
            if (chainProblem) return { problem: `Chain: ${chainProblem}` };
        }
        state.submissionId = state.submissionId || window.PowRapidEntry.secureSubmissionId();
        this.persistGuidedPeriods(periodsKey);
        return {
            submissionId: state.submissionId,
            segments,
            links,
            chain: chainToSend ? window.PowFunctionChain.payload(chainToSend) : undefined,
            count: segments.length,
            state,
        };
    }

    // the rapid observation as the periods' parent: a moderate confidence
    // (a rapid observation carries no assessment) and the direct
    // observation note as the source account — refused, never padded,
    // when it is short; unticking "same source" gives the cards their own
    rapidValuesForPeriods(values) {
        const basis = values.observationBasis || "";
        const named = basis === "named_public_source" || basis === "other";
        return {
            assessmentConfidence: "0.7",
            sourceType: named ? "named_public_source" : "field_observation",
            sourceTitle: named ? values.sourceTitle : (RAPID_BASIS_LABELS[basis] || basis),
            sourceUrl: named ? values.sourceReference : "",
            note: values.directObservation || "",
            uncertaintyNote: values.uncertaintyNote || "",
            privacyFlag: values.privacyFlag || "clear",
        };
    }

    // records the planned cards against the observation just submitted;
    // a failure keeps them for the pane's retry
    async recordRapidPeriods(plan, result, periodsKey) {
        if (!plan || plan.problem || !result?.task_id || !result?.evidence_draft_id) return {};
        try {
            const recorded = await this.backend.submitOccupancies({
                clientSubmissionId: plan.submissionId,
                taskId: result.task_id,
                parentEvidenceDraftId: result.evidence_draft_id,
                segments: plan.segments.map(values => window.PowOccupancy.payload(values)),
                links: plan.links,
                ...(plan.chain ? { chain: plan.chain } : {}),
                clientContext: { portal_version: "occupancy-v2-with-observation" },
            });
            this.clearGuidedPeriods(periodsKey);
            this.taskHistoryByTaskId.delete(result.task_id);
            return { periodsRecorded: { result: recorded, count: plan.count } };
        } catch (error) {
            const state = plan.state;
            this.occupancyDraft = {
                taskId: result.task_id,
                context: { taskId: result.task_id, parentEvidenceDraftId: result.evidence_draft_id },
                submissionId: plan.submissionId,
                segments: state.segments,
                provenance: state.sameSource ? plan.segments[0] : state.provenance,
                gapAnswer: state.gapAnswer,
                gapNote: state.gapNote,
                chain: state.chain,
                referenceDate: state.referenceDate,
            };
            // the cards now live on the pane's draft; the form's key must not
            // hand them to the next place the ra opens
            this.clearGuidedPeriods(periodsKey);
            return { periodsError: error.message || "Could not record the periods." };
        }
    }

    // pin-drop nomination: the assignment-mode refit of the nomination
    // panel. ordinary nominations preserve either a confirmed building point
    // or an approximate area; rapid Vanuatu nominations retain their stricter
    // building-level contract
    // through tasks:createManualCandidateTask and land in its detail panel
    // assignment-mode nomination panel: a single one-line helper. the
    // actionable entry point is the header "Add a place" button; the
    // transient cards render into #pinCardHost when pin mode is armed
    pinNominationHtml() {
        if (RAPID_NOMINATION_ENTRY) {
            return `
                <div class="copy-help">
                    Record a place by confirming its building location and what you can establish about its current worship use. Each observation is time-stamped and sent to human review; it does not update the public map directly.
                </div>
            `;
        }
        return "";
    }

    // the transient pin-drop cards, rendered into #pinCardHost while pin
    // mode is active (kept here, near the map, rather than buried in the
    // nomination panel). ids are unchanged so all pin logic still binds
    // search and coordinate placeholders for this country: a named example
    // where the config gives one, else the map centre (review of pr #77)
    pinPlaceholderExample() {
        const example = COUNTRY_CONFIG.pinExample;
        const centre = Array.isArray(COUNTRY_CONFIG.mapCentre) ? COUNTRY_CONFIG.mapCentre : [];
        const lat = Number(example?.lat ?? centre[0]);
        const lng = Number(example?.lng ?? centre[1]);
        return {
            place: example?.place || `a town or street in ${COUNTRY_CONFIG.countryName || "this country"}`,
            lat: Number.isFinite(lat) ? lat.toFixed(5) : "latitude",
            lng: Number.isFinite(lng) ? lng.toFixed(5) : "longitude",
        };
    }

    pinPeriodsBlockHtml(revise) {
        if (!window.PowOccupancy) return "";
        return `
            <details id="pinPeriodsDetails" class="optional-block pin-periods"${revise ? " open" : ""}>
                <summary>${revise ? "Dates, denomination, and changes for this place" : "Dates, denomination, and changes (optional now)"}</summary>
                <div class="copy-help">One card per period, with what it was and any changes underneath. They are recorded with this observation and the reviewer sees the census-year states they derive. You can also add or edit them after saving.</div>
                ${this.guidedPeriodsHtml(RAPID_PIN_PERIODS_KEY)}
            </details>
        `;
    }

    pinCardsHtml() {
        const formFields = RAPID_NOMINATION_ENTRY
            ? this.rapidObservationFieldsHtml("pin", {
                submitLabel: "Save and add another",
                submissionId: this.pinSubmissionId,
                showCancel: true,
                attachmentsHint: true,
                beforeButtons: this.pinPeriodsBlockHtml(Boolean(this.reviseContext)),
            })
            : `
                <fieldset>
                    <legend>Location evidence</legend>
                    <label>
                        How was the location established?
                        <select id="pinLocationBasis">
                            ${selectOptionsHtml(LOCATION_BASIS_OPTIONS, "map_placement")}
                        </select>
                    </label>
                    <label>
                        Location confidence
                        <select id="pinLocationConfidence">
                            ${selectOptionsHtml(LOCATION_CONFIDENCE_OPTIONS, "moderate")}
                        </select>
                    </label>
                    <label id="pinLocationWordingField">
                        What does the source or informant establish about the location? (optional for an identified building; required for an approximate area)
                        <textarea id="pinLocationWording" rows="2" maxlength="2000" placeholder="Preserve the wording, for example: somewhere in the northern part of the settlement."></textarea>
                    </label>
                    <div class="copy-help">If the evidence gives only a distance from an anchor, such as “roughly two kilometres from the town centre”, without enough direction to locate an area, do not invent a centre. Retain it as unresolved location evidence until the relative-location contract is available.</div>
                    <label class="checkbox-label">
                        <input id="pinLocationConfirmed" type="checkbox">
                        I confirm that this location description matches my evidence.
                    </label>
                    <div class="copy-help">This confirmation creates a provisional location claim for human review. It does not add a site to the public map.</div>
                </fieldset>
                <label>
                    Observed or source date (optional)
                    <input id="pinObservedDateInput" type="text" placeholder="e.g. 2026-07 or 'seen last month'">
                </label>
                <label>
                    How do you know this place? (source note)
                    <textarea id="pinSourceNoteInput" rows="3" placeholder="e.g. I attend services here; no URL exists."></textarea>
                </label>
                <label>
                    What kind of claim is this?
                    <select id="pinChangeClassSelect" title="This distinction drives the annual census: real change is counted, map corrections rewrite history.">
                        ${selectOptionsHtml(CHANGE_CLASS_OPTIONS, "uncertain")}
                    </select>
                </label>
                <div class="button-row">
                    <button id="pinSubmitButton" class="primary" type="button">Create candidate task</button>
                    <button id="pinFormCancelButton" type="button" class="secondary" title="Leaves the form; what you typed stays saved on this device">Back to map (keeps your draft)</button>
                </div>
            `;
        const revise = this.reviseContext;
        const occupancyPin = this.occupancyPinContext;
        const pinExample = this.pinPlaceholderExample();
        const hostTitle = occupancyPin
            ? `Place period ${occupancyPin.index + 1} on the map`
            : revise ? `Revise ${escapeHtml(revise.name || "this place")}` : "Add a place";
        // a revise or period pin is already down, so the options move it;
        // a new place drops it. the pin drags on the map either way
        const pinDown = Boolean(revise || occupancyPin);
        const verb = pinDown ? "Move pin" : "Drop pin";
        const locateHelp = occupancyPin
            ? "The pin starts on the task's point. Drag it to where the place stood in this period; choose an area if you only know the vicinity."
            : revise
                ? "The pin sits on the current record. Drag it if the record is misplaced, or confirm it as it stands."
                : "Once the pin is down, drag it onto the building.";
        return `
            <h2 class="pin-host-title">${hostTitle}</h2>
            <div id="pinCountryNote" class="pilot-note entry-country-note" aria-live="polite" hidden></div>
            <div id="pinLocateCard" class="pin-card">
                <div class="pin-locate-options">
                    ${this.geolocationAvailable() ? `<button id="pinLocateMeButton" type="button" class="locate-option">${verb} at my location</button>` : ""}
                    <button id="pinDropOnMapButton" type="button" class="locate-option">${verb} on map</button>
                    <button id="pinSearchToggleButton" type="button" class="locate-option" aria-expanded="false" aria-controls="pinSearchBlock">Search and ${pinDown ? "move" : "drop"}</button>
                </div>
                <div class="copy-help">${locateHelp}</div>
                <div id="pinSearchBlock" class="pin-search-block" hidden>
                    <div class="pin-locate-row">
                        <label>
                            Address or place name
                            <input id="pinSearchInput" type="search" placeholder="e.g. ${escapeHtml(pinExample.place)}" autocomplete="off">
                        </label>
                        <button id="pinSearchButton" type="button" class="secondary">Search</button>
                    </div>
                    <ul id="pinSearchResults" class="pin-search-results" hidden></ul>
                    <div class="pin-coord-row">
                        <label>
                            Latitude
                            <input id="pinLatInput" type="text" inputmode="decimal" placeholder="${escapeHtml(pinExample.lat)}" autocomplete="off">
                        </label>
                        <label>
                            Longitude
                            <input id="pinLngInput" type="text" inputmode="decimal" placeholder="${escapeHtml(pinExample.lng)}" autocomplete="off">
                        </label>
                    </div>
                    <div class="copy-help">Coordinates move the pin as you leave the box. Search results by Nominatim &copy; OpenStreetMap contributors.</div>
                </div>
                <div id="pinSearchStatus" class="copy-status" aria-live="polite"></div>
            </div>
            <div id="pinConfirmCard" class="pin-card" hidden>
                <div class="pin-coords">Pin: <span id="pinLat"></span>, <span id="pinLng"></span></div>
                <!-- look around the site before confirming (jb 2026-09-21):
                     google's street view at the pin, in a new tab; a phone
                     may hand it to the maps app -->
                <a id="pinStreetViewLink" class="pin-check-link" href="#" target="_blank" rel="noopener">Check Street View at the pin</a>
                <label>
                    How sure are you of this location?
                    <select id="pinLocationMode">
                        ${selectOptionsHtml(LOCATION_MODE_OPTIONS, "building_identified")}
                    </select>
                </label>
                <div id="pinLocationRadiusField" hidden>
                    <label>
                        How far could it be from the pin?
                        <select id="pinLocationRadius">
                            ${selectOptionsHtml(LOCATION_RADIUS_OPTIONS, "500")}
                        </select>
                    </label>
                    <label id="pinLocationRadiusCustomField" hidden>
                        Radius in metres (25 to 100000)
                        <input id="pinLocationRadiusCustom" type="number" inputmode="numeric" min="25" max="100000" step="1" placeholder="e.g. 750">
                    </label>
                    <div id="pinLocationGrade" class="copy-help" aria-live="polite"></div>
                    ${this.pinCardCarriesBasis() ? `
                        <label>
                            How was the area established?
                            <select id="pinLocationBasis">
                                ${selectOptionsHtml(LOCATION_BASIS_OPTIONS, "address_or_locality")}
                            </select>
                        </label>
                        <label>
                            What places it here? (required for an area)
                            <textarea id="pinLocationWording" rows="2" maxlength="2000" placeholder="e.g. the 1989 list gives only the village name; elders say it stood near the old wharf."></textarea>
                        </label>
                    ` : ""}
                </div>
                <div id="pinZoomGate" class="pin-zoom-gate">
                    Zoom in further to place the pin precisely — the recorded location must be building-accurate.
                </div>
                <div class="button-row">
                    <button id="pinConfirmButton" class="primary" type="button" disabled>Confirm location</button>
                    <button id="pinCancelButton" type="button" class="secondary">Cancel placement</button>
                </div>
            </div>
            <div id="pinProximityCard" class="pin-card" hidden></div>
            <div id="pinFormCard" class="pin-card" hidden>
                <div id="pinLinkedCard" class="pin-linked" hidden></div>
                <div id="pinPrecinctCard" class="pin-linked" hidden></div>
                ${revise ? `
                    <label>
                        What is wrong or new about this record?
                        <select id="pinIssueType">
                            ${selectOptionsHtml(REVISE_ISSUE_OPTIONS, "verify_existing_site")}
                        </select>
                    </label>
                ` : ""}
                <label>
                    Name (optional)
                    <input id="pinNameInput" type="text" placeholder="Unknown place of worship"${revise?.name ? ` value="${escapeHtml(revise.name)}"` : ""}>
                </label>
                <label>
                    Address (optional)
                    <input id="pinAddressInput" type="text">
                </label>
                <label>
                    Locality (optional)
                    <input id="pinLocalityInput" type="text">
                </label>
                ${formFields}
                <div class="button-row pin-discard-row">
                    <button id="pinDiscardButton" type="button" class="secondary" title="Deletes this entry from this device; nothing has been sent">Discard this entry (deletes it)</button>
                </div>
            </div>
            <div id="pinStatus" class="copy-status" aria-live="polite"></div>
        `;
    }

    // renders the transient cards into the host and wires their buttons.
    // called each time pin mode is armed, since the host is cleared on exit
    mountPinCards() {
        const host = document.getElementById("pinCardHost");
        if (!host) return;
        host.innerHTML = this.pinCardsHtml();
        host.hidden = false;
        if (this.quickPhotoCarry) this.syncFilePickCount(document.getElementById("pinEvidenceFiles"));
        document.getElementById("pinConfirmButton")?.addEventListener("click", () => this.confirmPinLocation());
        document.getElementById("pinCancelButton")?.addEventListener("click", () => this.exitPinMode());
        document.getElementById("pinFormCancelButton")?.addEventListener("click", () => this.exitPinMode());
        // cancel keeps the device draft to resume; discard wipes it and
        // returns the panel to rest (jb 2026-09-02)
        document.getElementById("pinDiscardButton")?.addEventListener("click", () => this.discardEntryAttempt());
        document.getElementById("pinSubmitButton")?.addEventListener("click", () => this.submitPinNomination());
        document.getElementById("pinLocationMode")?.addEventListener("change", () => this.updatePinConfirmCard());
        document.getElementById("pinLocationRadius")?.addEventListener("change", () => this.updatePinConfirmCard());
        document.getElementById("pinLocationRadiusCustom")?.addEventListener("input", () => this.updatePinConfirmCard());
        // locate card: search and typed coordinates feed the same pending pin
        document.getElementById("pinSearchButton")?.addEventListener("click", () => this.submitPinSearch());
        document.getElementById("pinSearchInput")?.addEventListener("keydown", event => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.submitPinSearch();
            }
        });
        document.getElementById("pinLocateMeButton")?.addEventListener("click", () => this.dropPinAtMyLocation());
        document.getElementById("pinDropOnMapButton")?.addEventListener("click", () => this.aimPinOnMap());
        document.getElementById("pinSearchToggleButton")?.addEventListener("click", () => this.togglePinSearch());
        // typed coordinates move the pin as the box is left or on enter;
        // there is no move button (jb 2026-09-20: "move pin should be
        // automatic")
        ["pinLatInput", "pinLngInput"].forEach(id => {
            const box = document.getElementById(id);
            box?.addEventListener("change", () => this.applyTypedCoordinates({ quiet: true }));
            box?.addEventListener("keydown", event => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    this.applyTypedCoordinates();
                }
            });
        });
        if (RAPID_NOMINATION_ENTRY) {
            ["pinNameInput", "pinAddressInput", "pinLocalityInput"].forEach(id => {
                document.getElementById(id)?.addEventListener("input", () => this.markFormDirty("rapid-pin"));
            });
            const reviseTarget = this.reviseContext;
            this.bindGuidedPeriods({ task_id: RAPID_PIN_PERIODS_KEY });
            this.bindRapidObservationForm("pin", {
                draftExtraIds: ["pinNameInput", "pinAddressInput", "pinLocalityInput"],
                periodsKey: RAPID_PIN_PERIODS_KEY,
                ...(reviseTarget ? { createTask: () => this.createRevisionTask(reviseTarget) } : {}),
                getCandidate: reviseTarget ? undefined : () => {
                    if (!this.pinConfirmed) return null;
                    const approximate = this.pinConfirmed.locationMode === "approximate_area";
                    // the location assertion rides on the task, outside the
                    // rapid draft contract; confirming the pin is the
                    // contributor's confirmation of the location description
                    const locationAssertion = window.PowLocationAssertion
                        ? window.PowLocationAssertion.payload({
                            mode: this.pinConfirmed.locationMode,
                            basis: approximate ? (this.pinConfirmed.basis || "address_or_locality") : "map_placement",
                            latitude: this.pinConfirmed.latitude,
                            longitude: this.pinConfirmed.longitude,
                            uncertaintyRadiusM: approximate ? this.pinConfirmed.uncertaintyRadiusM : undefined,
                            sourceWording: approximate ? this.pinConfirmed.sourceWording : "",
                            confidence: approximate ? "moderate" : "high",
                            contributorConfirmed: true,
                        })
                        : undefined;
                    return {
                        name: (document.getElementById("pinNameInput")?.value || "").trim() || "Unknown place of worship",
                        address: (document.getElementById("pinAddressInput")?.value || "").trim() || undefined,
                        locality: (document.getElementById("pinLocalityInput")?.value || "").trim() || undefined,
                        latitude: this.pinConfirmed.latitude,
                        longitude: this.pinConfirmed.longitude,
                        ...(locationAssertion ? { locationAssertion } : {}),
                        ...(this.probableSameAsPayload() ? { probableSameAs: this.probableSameAsPayload() } : {}),
                    };
                },
            });
        } else {
            [
                "pinNameInput",
                "pinAddressInput",
                "pinLocalityInput",
                "pinLocationBasis",
                "pinLocationConfidence",
                "pinLocationWording",
                "pinLocationConfirmed",
                "pinObservedDateInput",
                "pinSourceNoteInput",
                "pinChangeClassSelect",
            ].forEach(id => {
                document.getElementById(id)?.addEventListener("input", () => this.markFormDirty("location-pin"));
                document.getElementById(id)?.addEventListener("change", () => this.markFormDirty("location-pin"));
            });
        }
        // no scroll on entry: the armed button carries the instruction, and
        // the transient cards already sit at the top of the working column
    }

    // pull the pin-card host to the top of the sidebar scroll so the armed
    // flow is never left below the fold on a long signed-in sidebar.
    // instant (not smooth): a nested-scroll smooth animation was unreliable
    revealPinHost() {
        document.getElementById("pinCardHost")?.scrollIntoView({ block: "start" });
    }

    // wipes an unfinished entry attempt and returns the panel to its resting
    // state (jb 2026-09-02): the device draft is discarded, pin mode torn
    // down, and nothing is left behind to resume. asks first only when
    // there is something to lose
    discardEntryAttempt({ confirmFirst = true } = {}) {
        const somethingToLose = Boolean(this.formDirty || this.pinConfirmed || this.quickPhotoCarry);
        if (confirmFirst && somethingToLose && !window.confirm("Discard this entry? Nothing has been saved.")) return false;
        // the quick-entry draft belongs to the quick-entry lane alone
        if (RAPID_NOMINATION_ENTRY) {
            this.clearRapidDraft("rapid-pin");
            this.clearGuidedPeriods(RAPID_PIN_PERIODS_KEY);
        }
        this.clearFormDirty();
        if (this.pinMode) this.exitPinMode();
        this.reviseContext = null;
        this.issueFormOpenTaskId = null;
        this.selectedTask = null;
        this.map?.closePopup();
        this.renderInitialDetail();
        const status = document.getElementById("copyStatus");
        if (status) status.textContent = "Entry discarded. Nothing was saved.";
        return true;
    }

    // revise-with-evidence (jb 2026-09-02): the pin flow with the existing
    // record as prefill. the pin starts on the record's point; confirming
    // it (moved or not) records a location assertion, and the observation
    // form, attachments step, and known-history entry follow as for a
    // nomination. the task lands in the country's issue batch, claimed by
    // the ra, so the observation submits against it immediately
    enterReviseMode(context) {
        if (!this.map || !RAPID_NOMINATION_ENTRY) return;
        if (!Number.isFinite(context?.latitude) || !Number.isFinite(context?.longitude)) return;
        if (!this.ensureAddModeForRevise()) return;
        if (this.pinMode) this.exitPinMode();
        this.reviseContext = { ...context };
        this.enterPinMode();
        if (!this.pinMode) {
            this.reviseContext = null;
            return;
        }
        const latlng = L.latLng(context.latitude, context.longitude);
        this.map.setView(latlng, Math.max(this.map.getZoom(), 17));
        this.placePin(latlng);
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "The pin sits on the current record. Drag it, or click the map, if the place is really elsewhere; then confirm the location.";
    }

    // opens (or claims) the revision task for the record, carrying the
    // confirmed location; returns the task id the observation submits to
    async createRevisionTask(target) {
        const confirmed = this.pinConfirmed;
        if (!confirmed) throw new Error("Confirm the map location before recording this observation.");
        const approximate = confirmed.locationMode === "approximate_area";
        const locationAssertion = window.PowLocationAssertion
            ? window.PowLocationAssertion.payload({
                mode: confirmed.locationMode,
                basis: approximate ? (confirmed.basis || "address_or_locality") : "map_placement",
                latitude: confirmed.latitude,
                longitude: confirmed.longitude,
                uncertaintyRadiusM: approximate ? confirmed.uncertaintyRadiusM : undefined,
                sourceWording: approximate ? confirmed.sourceWording : "",
                confidence: approximate ? "moderate" : "high",
                contributorConfirmed: true,
            })
            : undefined;
        const name = (document.getElementById("pinNameInput")?.value || "").trim() || target.name || "Unnamed site";
        const moved = Math.abs(confirmed.latitude - target.latitude) > 1e-7
            || Math.abs(confirmed.longitude - target.longitude) > 1e-7;
        const note = moved
            ? `Revision with evidence: the pin was moved from the record's point ${target.latitude.toFixed(5)}, ${target.longitude.toFixed(5)}.`
            : "Revision with evidence recorded against the existing record.";
        const entryCountry = this.entryCountry();
        const result = await this.backend.createIssueTask({
            countryCode: entryCountry.code,
            name,
            issueType: document.getElementById("pinIssueType")?.value || "verify_existing_site",
            note,
            latitude: confirmed.latitude,
            longitude: confirmed.longitude,
            siteId: target.siteId || undefined,
            osmId: target.osmId || undefined,
            originalLatitude: target.latitude,
            originalLongitude: target.longitude,
            ...(locationAssertion ? { locationAssertion } : {}),
            ...(target.taskId ? { sourceTaskId: target.taskId } : {}),
            assignToReporter: true,
            targetYears: entryCountry.config.targetYears.map(Number),
            clientContext: {
                source: "portal_revise_place",
                country_code: entryCountry.code,
                page_path: window.location.pathname,
                placement_zoom: confirmed.zoom,
                location_mode: confirmed.locationMode,
            },
        });
        this.noteTaskCountry(result.task_id, entryCountry.code);
        return { task_id: result.task_id, name, deduped: Boolean(result.deduped) };
    }

    enterPinMode() {
        if (this.pinMode || !this.map) return;
        this.pinMode = true;
        this.loadEntryCountryOutlines();
        // a new entry starts from a clean slate: the previously selected task
        // is released and the sidebar narrows to the entry (jb 2026-09-03)
        this.selectedTask = null;
        this.dateFloorTaskKey = null;
        this.issueFormOpenTaskId = null;
        this.pinSearchRows = [];
        this.setEntryOpen(true);
        document.body?.classList?.add("pin-open");
        // cards saved with an earlier entry belong to that place only; the
        // quick-entry cards belong to the quick-entry lane alone
        if (RAPID_NOMINATION_ENTRY) this.reconcileRapidPeriodsPlace(this.rapidPinPlaceKey());
        this.pinConfirmed = null;
        this.pinNearbyCount = 0;
        this.pinLinkedRefs = [];
        this.pinSharedPrecinctRef = null;
        this.pinSubmissionId = RAPID_NOMINATION_ENTRY ? window.PowRapidEntry.secureSubmissionId() : null;
        this.mountPinCards();
        this.map.getContainer().classList.add("pin-placement");
        // the one control becomes the way out while the entry is open
        this.renderAddReviseControl();
        this.liftBasemapForPin();
        // recorded places stay on the map while aiming (jb 2026-09-20), so
        // a pin never lands on one without the offer to revise it instead
        if (this.pointsMode === "off" && this.contextDotSource() !== "none") {
            this.setPointsMode("all");
        }
        // aiming wants the map: on a phone the map takes most of the screen
        this.paneSnap("map");
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "Tap the building on the map to drop the pin, or choose an option above.";
        // every map click while armed lands the same pending pin: the first
        // click places it and later clicks move it, exactly as the sidebar
        // promises; the handler stays bound until exitPinMode
        this._pinClickHandler = (event) => {
            if (this.pinConfirmed) return;
            // an existing place under the first click: its popup offers
            // revise or add-here (handleTileDotClick); no pin drops yet
            if (this.pinArmedWithoutPin() && this.tileDotAt(event.containerPoint)) return;
            if (this.pinMarker) {
                this.setPendingPin(event.latlng.lat, event.latlng.lng, { zoom: this.map.getZoom() });
            } else {
                this.placePin(event.latlng);
            }
        };
        this.map.on("click", this._pinClickHandler);
        this._pinKeyHandler = (event) => {
            if (event.key === "Escape") {
                // with the pin's menu open, escape closes the menu alone
                if (this.closePinHoldMenu()) return;
                this.exitPinMode();
                return;
            }
            // cmd/ctrl+z steps the pin back through its placements; text
            // fields keep their own undo
            const undoCombo = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z";
            if (!undoCombo) return;
            const target = event.target;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
            event.preventDefault();
            this.undoPinMove();
        };
        document.addEventListener("keydown", this._pinKeyHandler);
    }

    placePin(latlng) {
        if (!this.pinMode || this.pinMarker) return;
        this.pinMarker = L.marker(latlng, {
            draggable: true,
            zIndexOffset: 1000,
            icon: L.divIcon({
                className: "",
                html: `<div class="pin-drop-marker"></div>`,
                iconSize: [18, 18],
                iconAnchor: [9, 9],
            }),
        }).addTo(this.map);
        this.pinHistory = [L.latLng(latlng)];
        this.pinAreaKey = "";
        this.notePinCountry(this.pinMarker.getLatLng());
        this.pinMarker.on("drag", () => this.updatePinConfirmCard());
        this.pinMarker.on("dragend", () => {
            this.recordPinPosition();
            this.notePinCountry(this.pinMarker.getLatLng());
        });
        // a held touch on the pin (a right click on a computer) opens the
        // pin's own menu (jb 2026-09-22: "once a pin is dropped, say by
        // accident, how can we remove it"), since the card's Cancel
        // placement can sit below the fold on a tall entry pane
        this.pinMarker.on("contextmenu", event => {
            if (event.originalEvent) L.DomEvent.stop(event.originalEvent);
            this.openPinHoldMenu();
        });
        // a mouse held still on the pin opens the same menu (jb 2026-09-23:
        // "if you hold the pin you should get the same remove pin options
        // as on the phone"); a drag, a release or leaving the pin cancels
        this.armPinHold(this.pinMarker);
        this._pinZoomHandler = () => this.updatePinConfirmCard();
        this.map.on("zoomend", this._pinZoomHandler);
        const card = document.getElementById("pinConfirmCard");
        if (card) card.hidden = false;
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = RAPID_NOMINATION_ENTRY
            ? "Drag the pin onto the building, zoom in, then confirm the location."
            : "Choose what the pin represents, place it on the building or at the centre of the supported area, then confirm.";
        this.updatePinConfirmCard();
        this.revealPinHost();
        // the pin and its confirm card together: half and half, with the
        // pin brought back into view if the smaller map lost it
        if (this.paneSnap("half")) {
            window.setTimeout(() => {
                if (!this.pinMarker || !this.map) return;
                const position = this.pinMarker.getLatLng();
                if (!this.map.getBounds().contains(position)) this.map.panTo(position);
                this.updatePinConfirmCard();
            }, 300);
        }
    }

    // the mouse's hold on the pin: the left button down and still for
    // PIN_HOLD_MS. a touch hold already arrives as contextmenu (leaflet's
    // tapHold on mobile safari, the native long press on android), and the
    // right button too, so both are left to that handler
    armPinHold(marker) {
        const clear = () => {
            if (!this._pinHoldTimer) return;
            window.clearTimeout(this._pinHoldTimer);
            this._pinHoldTimer = null;
        };
        marker.on("mousedown", event => {
            const original = event.originalEvent;
            if (!original || original.pointerType === "touch" || (original.button !== undefined && original.button !== 0)) return;
            clear();
            this._pinHoldTimer = window.setTimeout(() => {
                this._pinHoldTimer = null;
                if (this.pinMarker !== marker) return;
                this.openPinHoldMenu({ fromHold: true });
                this.swallowHoldRelease();
            }, PIN_HOLD_MS);
        });
        ["mouseup", "dragstart", "mouseout", "remove"].forEach(name => marker.on(name, clear));
    }

    // the release that ends a hold is not a click on the map (jb 2026-09-24:
    // "as you mouse up to hit it, it disappears"): the browser turns the
    // release into a click, on the pin or, if the mouse has moved, on the
    // map, and leaflet's preclick then closes the menu the hold has just
    // opened (on the map a click also moves the pin). that one click is held
    // back in the capture phase, and only that one: the catch ends
    // HOLD_RELEASE_CLICK_MS after the mouseup that ends the hold, whether a
    // click came or not, and a click on the menu itself always passes, so a
    // keyboard press on Remove pin or on a map control is never eaten.
    // closing the menu, a fresh press, lifting the pin and leaving the entry
    // all disarm it too
    swallowHoldRelease() {
        const container = this.map?.getContainer();
        this.disarmHoldRelease?.();
        const popup = this.pinHoldPopup;
        if (!container || !popup || !this.map.hasLayer(popup)) return;
        let expiry = null;
        const disarm = () => {
            window.removeEventListener("click", swallow, true);
            window.removeEventListener("mousedown", disarm, true);
            window.removeEventListener("mouseup", released, true);
            if (expiry) window.clearTimeout(expiry);
            expiry = null;
            if (this.disarmHoldRelease === disarm) this.disarmHoldRelease = null;
        };
        const released = () => {
            window.removeEventListener("mouseup", released, true);
            expiry = window.setTimeout(disarm, HOLD_RELEASE_CLICK_MS);
        };
        const swallow = event => {
            disarm();
            const target = event.target;
            if (!container.contains(target)) return;
            if (popup.getElement?.()?.contains(target)) return;
            event.stopPropagation();
            event.preventDefault();
        };
        window.addEventListener("click", swallow, true);
        window.addEventListener("mousedown", disarm, true);
        window.addEventListener("mouseup", released, true);
        this.disarmHoldRelease = disarm;
    }

    // the pin's own menu: before the location is confirmed, Remove pin
    // lifts it and the entry stays armed for another drop, and Cancel
    // placement leaves the entry as the card's button does; once confirmed
    // the location is part of the entry, so the menu offers the discard
    // that asks first
    pinHoldMenuHtml() {
        const confirmed = Boolean(this.pinConfirmed);
        const actions = confirmed
            ? `<button class="popup-report-issue popup-revise-primary" type="button" data-pin-discard="1">Discard this entry</button>`
            : `<button class="popup-report-issue popup-revise-primary" type="button" data-pin-remove="1">Remove pin</button>
               <button class="popup-report-issue" type="button" data-pin-cancel="1">Cancel placement</button>`;
        return `
            <strong>${confirmed ? "Location confirmed" : "Pin down"}</strong><br>
            <div class="popup-actions">${actions}</div>
        `;
    }

    openPinHoldMenu(options = {}) {
        if (!this.map || !this.pinMarker) return;
        // a menu already open closes first, so its thaw runs before this
        // one decides whether to freeze the pin
        this.closePinHoldMenu();
        const marker = this.pinMarker;
        // escape belongs to the portal's key handler, which closes this menu
        // before it would leave the entry
        const popup = L.popup({ minWidth: 200, maxWidth: 260, offset: [0, -6], closeOnEscapeKey: false }).setLatLng(marker.getLatLng()).setContent(this.pinHoldMenuHtml());
        // a mouse hold leaves the button down on the pin: while its menu is
        // open the pin does not follow the pointer up to the menu, and it
        // drags again once the menu closes (a confirmed pin stays frozen)
        const freeze = options.fromHold && marker.dragging?.enabled();
        if (freeze) marker.dragging.disable();
        popup.on("remove", () => {
            if (this.pinHoldPopup === popup) {
                this.pinHoldPopup = null;
                this.disarmHoldRelease?.();
            }
            if (freeze && this.pinMarker === marker && !this.pinConfirmed) marker.dragging.enable();
        });
        this.pinHoldPopup = popup;
        popup.openOn(this.map);
        const el = popup.getElement();
        if (!el) return;
        el.querySelector("[data-pin-remove]")?.addEventListener("click", () => this.removePendingPin());
        el.querySelector("[data-pin-cancel]")?.addEventListener("click", () => {
            this.map.closePopup();
            this.exitPinMode();
        });
        el.querySelector("[data-pin-discard]")?.addEventListener("click", () => {
            this.map.closePopup();
            this.discardEntryAttempt();
        });
    }

    // closes the pin's menu when it is open; true when it was
    closePinHoldMenu() {
        const popup = this.pinHoldPopup;
        if (!popup || !this.map || !this.map.hasLayer(popup)) return false;
        this.map.closePopup(popup);
        return true;
    }

    // lifts an unconfirmed pin and keeps the entry armed for another drop;
    // false once the location is confirmed, when the discard is the way
    removePendingPin() {
        if (!this.pinMode || !this.pinMarker || this.pinConfirmed) return false;
        this.liftPendingPin("Pin removed. Tap the building on the map to drop it again, or choose an option above.");
        // aiming again wants the map
        this.paneSnap("map");
        return true;
    }

    // takes the pending pin off the map with its circle and zoom handler;
    // placement stays armed
    liftPendingPin(statusText) {
        this.disarmHoldRelease?.();
        if (!this.pinMarker) return;
        this.map.closePopup();
        this.map.removeLayer(this.pinMarker);
        this.pinMarker = null;
        this.pinHistory = [];
        this.pinAreaKey = "";
        if (this.pinUncertaintyCircle) {
            this.map.removeLayer(this.pinUncertaintyCircle);
            this.pinUncertaintyCircle = null;
        }
        if (this._pinZoomHandler) {
            this.map.off("zoomend", this._pinZoomHandler);
            this._pinZoomHandler = null;
        }
        const card = document.getElementById("pinConfirmCard");
        if (card) card.hidden = true;
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = statusText;
    }

    // undo history for the pending pin: every placement, click-move, typed
    // move, and drag lands here so cmd/ctrl+z can step back through them
    recordPinPosition() {
        if (!this.pinMarker) return;
        const position = this.pinMarker.getLatLng();
        const last = this.pinHistory[this.pinHistory.length - 1];
        if (last && last.equals(position)) return;
        this.pinHistory.push(L.latLng(position.lat, position.lng));
    }

    undoPinMove() {
        if (!this.pinMode || this.pinConfirmed || !this.pinMarker) return;
        this.pinHistory.pop();
        const previous = this.pinHistory[this.pinHistory.length - 1];
        if (previous) {
            this.pinMarker.setLatLng(previous);
            if (!this.map.getBounds().contains(previous)) this.map.panTo(previous);
            this.updatePinConfirmCard();
            return;
        }
        // undoing the first drop removes the pin; placement stays armed
        this.liftPendingPin("Pin removed. Click the building on the map to drop it again.");
    }

    // search, typed coordinates, and the map click all land here: one
    // pending location, one draggable pin
    setPendingPin(lat, lng, { zoom = 18 } = {}) {
        if (!this.pinMode || !this.map) return;
        if (this.pinConfirmed) {
            const status = document.getElementById("pinSearchStatus") || document.getElementById("pinStatus");
            if (status) status.textContent = "The location is already confirmed. Discard this entry to place the pin again.";
            return;
        }
        const latlng = L.latLng(lat, lng);
        const maxZoom = this.basemap !== "streets" ? 20 : 19;
        this.map.setView(latlng, Math.min(Math.max(this.map.getZoom(), zoom), maxZoom));
        if (this.pinMarker) {
            this.pinMarker.setLatLng(latlng);
            this.recordPinPosition();
            this.notePinCountry(latlng);
            this.updatePinConfirmCard();
        } else {
            this.placePin(latlng);
        }
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "Drag the pin onto the building before confirming — searches and typed coordinates are rarely building-exact. If you know only the vicinity, choose \"I can only place an area\" instead.";
    }

    // one nominatim request per explicit submit, spaced out and biased to
    // this portal's country, per the osmf usage policy
    async submitPinSearch() {
        const status = document.getElementById("pinSearchStatus");
        const resultsEl = document.getElementById("pinSearchResults");
        const button = document.getElementById("pinSearchButton");
        const query = (document.getElementById("pinSearchInput")?.value || "").trim();
        if (!query) {
            if (status) status.textContent = "Type an address or place name first.";
            return;
        }
        if (Date.now() - this.lastNominatimRequestAt < NOMINATIM_MIN_INTERVAL_MS) {
            if (status) status.textContent = "One search at a time — try again in a moment.";
            return;
        }
        this.lastNominatimRequestAt = Date.now();
        if (button) button.disabled = true;
        if (status) status.textContent = "Searching…";
        if (resultsEl) {
            resultsEl.hidden = true;
            resultsEl.innerHTML = "";
        }
        try {
            const params = new URLSearchParams({
                format: "jsonv2",
                q: query,
                limit: "5",
                countrycodes: COUNTRY_CONFIG.countryCode.toLowerCase(),
            });
            const response = await fetch(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
                headers: { Accept: "application/json" },
            });
            if (!response.ok) throw new Error(`Search failed (${response.status}). Try again shortly or click the map instead.`);
            const rows = await response.json();
            if (!Array.isArray(rows) || rows.length === 0) {
                if (status) status.textContent = "No match found. Add the town or island to the search, or click the map instead.";
                return;
            }
            if (status) status.textContent = "";
            this.pinSearchRows = rows;
            if (status) status.textContent = "Choose a result to move the pin there, then drag it onto the building.";
            if (resultsEl) {
                resultsEl.hidden = false;
                resultsEl.innerHTML = rows.map((row, index) => `
                    <li><button type="button" data-result-index="${index}">${this.pinMarker ? "Move pin here" : "Drop pin here"}: ${escapeHtml(row.display_name || "Unnamed result")}</button></li>
                `).join("");
                resultsEl.querySelectorAll("button").forEach(resultButton => {
                    resultButton.addEventListener("click", () => {
                        const row = rows[Number(resultButton.dataset.resultIndex)];
                        const lat = Number(row?.lat);
                        const lng = Number(row?.lon);
                        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
                        resultsEl.hidden = true;
                        this.setPendingPin(lat, lng);
                    });
                });
            }
        } catch (error) {
            if (status) status.textContent = error.message || "Search failed — check the connection or click the map instead.";
        } finally {
            if (button) button.disabled = false;
        }
    }

    // typed coordinates move the pin, or, when both boxes are empty and
    // enter is pressed, the first search result still on screen (jb
    // 2026-09-03: searching an address and asking for a move did nothing).
    // quiet is the change event: it waits in silence until both boxes hold
    // a value, since the contributor is still typing the other
    applyTypedCoordinates({ quiet = false } = {}) {
        const status = document.getElementById("pinSearchStatus");
        const latText = (document.getElementById("pinLatInput")?.value || "").trim();
        const lngText = (document.getElementById("pinLngInput")?.value || "").trim();
        if (quiet && (!latText || !lngText)) return;
        if (!latText && !lngText) {
            const first = Array.isArray(this.pinSearchRows) ? this.pinSearchRows[0] : null;
            const rlat = Number(first?.lat);
            const rlng = Number(first?.lon);
            if (Number.isFinite(rlat) && Number.isFinite(rlng)) {
                if (status) status.textContent = `Pin moved to ${first.display_name || "the first search result"}. Drag it onto the building.`;
                const results = document.getElementById("pinSearchResults");
                if (results) results.hidden = true;
                this.setPendingPin(rlat, rlng);
                return;
            }
            if (status) status.textContent = "Type both coordinates, or search an address and choose a result.";
            return;
        }
        const lat = Number.parseFloat(latText);
        const lng = Number.parseFloat(lngText);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            if (status) status.textContent = "Enter decimal degrees: latitude between -90 and 90, longitude between -180 and 180.";
            return;
        }
        if (status) status.textContent = "";
        this.setPendingPin(lat, lng);
    }

    pinLocationMode() {
        return document.getElementById("pinLocationMode")?.value || "building_identified";
    }

    pinLocationRadius() {
        if (this.pinLocationMode() !== "approximate_area") return undefined;
        const preset = document.getElementById("pinLocationRadius")?.value || "500";
        if (preset !== "custom") return Number(preset);
        const custom = Number(document.getElementById("pinLocationRadiusCustom")?.value);
        return Number.isFinite(custom) && custom > 0 ? Math.round(custom) : NaN;
    }

    updatePinUncertaintyCircle(position) {
        if (this.pinUncertaintyCircle) {
            this.map.removeLayer(this.pinUncertaintyCircle);
            this.pinUncertaintyCircle = null;
        }
        const radius = this.pinLocationRadius();
        if (!position || !Number.isFinite(radius)) return;
        this.pinUncertaintyCircle = L.circle(position, {
            radius,
            color: "#9a6700",
            weight: 2,
            opacity: 0.9,
            fillColor: "#9a6700",
            fillOpacity: 0.18,
            interactive: false,
        }).addTo(this.map);
    }

    updatePinConfirmCard() {
        if (!this.pinMarker) return;
        const position = this.pinMarker.getLatLng();
        if (this.rapidFormOptions?.pin) this.renderRapidSourceLinks("pin", this.rapidFormOptions.pin);
        const latEl = document.getElementById("pinLat");
        const lngEl = document.getElementById("pinLng");
        if (latEl) latEl.textContent = position.lat.toFixed(5);
        if (lngEl) lngEl.textContent = position.lng.toFixed(5);
        const streetViewLink = document.getElementById("pinStreetViewLink");
        if (streetViewLink) streetViewLink.href = streetViewUrlForCoordinates([position.lng, position.lat]);
        // the typed-coordinate fields track the pin, unless being edited
        [["pinLatInput", position.lat], ["pinLngInput", position.lng]].forEach(([id, value]) => {
            const field = document.getElementById(id);
            if (field && document.activeElement !== field) field.value = value.toFixed(5);
        });
        const mode = this.pinLocationMode();
        const requiredZoom = mode === "approximate_area" ? PIN_MIN_APPROXIMATE_ZOOM : PIN_MIN_PLACEMENT_ZOOM;
        const zoomOk = this.map.getZoom() >= requiredZoom;
        // a pin the contributor cannot see must not be confirmable: a stray
        // early click can leave it far off-screen (even at sea)
        const inView = this.map.getBounds().contains(position);
        const confirmButton = document.getElementById("pinConfirmButton");
        if (confirmButton) confirmButton.disabled = !zoomOk || !inView;
        if (confirmButton) confirmButton.textContent = mode === "approximate_area"
            ? "Confirm approximate area"
            : "Confirm building location";
        const gate = document.getElementById("pinZoomGate");
        if (gate) {
            gate.hidden = false;
            gate.textContent = !inView
                ? "The pin is off screen — pan back to it, or click the map here to move it, before confirming."
                : zoomOk
                    ? (mode === "approximate_area"
                        ? "The shaded circle is an uncertainty area, not an accepted site boundary."
                        : "The pin will be recorded as the building location you identified.")
                    : (mode === "approximate_area"
                        ? "Zoom in far enough to place the centre of the supported area."
                        : "Zoom in further — a building-level point requires building-level placement.");
        }
        const radiusField = document.getElementById("pinLocationRadiusField");
        if (radiusField) radiusField.hidden = mode !== "approximate_area";
        const customField = document.getElementById("pinLocationRadiusCustomField");
        if (customField) customField.hidden = document.getElementById("pinLocationRadius")?.value !== "custom";
        const gradeEl = document.getElementById("pinLocationGrade");
        const radius = this.pinLocationRadius();
        if (gradeEl) {
            // the ra sees the grade the master data will carry, derived from
            // the radius exactly as the server derives it
            gradeEl.textContent = mode === "approximate_area" && Number.isFinite(radius) && window.PowLocationAssertion
                ? `Recorded as ${window.PowLocationAssertion.gradeLabel({ mode, uncertaintyRadiusM: radius })}, within ${radius >= 1000 ? `${radius / 1000} km` : `${radius} m`} of the pin.`
                : "";
        }
        this.updatePinUncertaintyCircle(position);
        // the area or its radius just chosen: the whole circle comes into
        // view, so the distance reads on the map (at building zoom a 500 m
        // circle is larger than the screen and shows nothing). a drag or a
        // zoom of the same area leaves the view alone
        const areaKey = mode === "approximate_area" && Number.isFinite(radius) ? String(radius) : "";
        if (areaKey !== this.pinAreaKey) {
            this.pinAreaKey = areaKey;
            if (areaKey) this.showPinUncertaintyCircle();
        }
    }

    showPinUncertaintyCircle() {
        if (!this.pinUncertaintyCircle || !this.map) return;
        this.map.fitBounds(this.pinUncertaintyCircle.getBounds(), { padding: [32, 32], animate: false });
        // never below the zoom an area needs to be confirmed
        if (this.map.getZoom() < PIN_MIN_APPROXIMATE_ZOOM) this.map.setZoom(PIN_MIN_APPROXIMATE_ZOOM);
        // on a phone the radius sits under the fold of the entry pane
        document.getElementById("pinLocationRadiusField")?.scrollIntoView?.({ block: "nearest" });
    }

    confirmPinLocation() {
        const mode = this.pinLocationMode();
        const requiredZoom = mode === "approximate_area" ? PIN_MIN_APPROXIMATE_ZOOM : PIN_MIN_PLACEMENT_ZOOM;
        if (!this.pinMarker || this.map.getZoom() < requiredZoom) return;
        if (!this.map.getBounds().contains(this.pinMarker.getLatLng())) return;
        const status = document.getElementById("pinStatus");
        const radius = this.pinLocationRadius();
        if (mode === "approximate_area" && (!Number.isInteger(radius) || radius < 25 || radius > 100000)) {
            if (status) status.textContent = "Enter a whole-metre radius from 25 to 100000 before confirming.";
            return;
        }
        // the rapid flow carries the area's basis and wording on the confirm
        // card (the detailed form asks for them later); the server refuses
        // an approximate area with no retained wording
        const rapidWording = (document.getElementById("pinLocationWording")?.value || "").trim();
        if (this.pinCardCarriesBasis() && mode === "approximate_area" && !rapidWording) {
            if (status) status.textContent = "Say what places this area here before confirming.";
            return;
        }
        if (status) status.textContent = "";
        const position = this.pinMarker.getLatLng();
        this.notePinCountry(position);
        this.pinConfirmed = {
            latitude: position.lat,
            longitude: position.lng,
            zoom: this.map.getZoom(),
            locationMode: mode,
            uncertaintyRadiusM: radius,
            ...(this.pinCardCarriesBasis() ? {
                basis: document.getElementById("pinLocationBasis")?.value || "map_placement",
                sourceWording: rapidWording,
            } : {}),
        };
        this.keepRapidPinOnDevice();
        // the pin is settled in the entry the map link started, so the link
        // has been used (brief 3.2, change 6). an older entry resumed while
        // the link waits leaves it in the notice
        if (this.mapPinRequest?.startedEntry) this.releaseMapPinRequest();
        if (this.rapidFormOptions?.pin) this.renderRapidSourceLinks("pin", this.rapidFormOptions.pin);
        // the confirmed position is what gets recorded; freeze the pin
        this.pinMarker.dragging.disable();
        if (this._pinZoomHandler) {
            this.map.off("zoomend", this._pinZoomHandler);
            this._pinZoomHandler = null;
        }
        const confirmCard = document.getElementById("pinConfirmCard");
        if (confirmCard) confirmCard.hidden = true;
        // the location is settled; the locate tools would now be misleading
        const locateCard = document.getElementById("pinLocateCard");
        if (locateCard) locateCard.hidden = true;
        if (this.occupancyPinContext) {
            // a period's location: freeze the assertion into its card and
            // return to the periods pane
            this.completeOccupancyPin();
            return;
        }
        if (this.reviseContext) {
            // the record itself would be the nearest match; the form opens directly
            this.pinNearbyCount = 0;
            this.showPinForm();
            return;
        }
        const nearby = this.nearbyTaskRows(position, this.pinConfirmed.uncertaintyRadiusM);
        this.pinNearbyCount = nearby.length;
        // an entry resumed with its links already chosen goes straight on
        if (nearby.length && !(this.pinLinkedRefs || []).length) {
            this.showPinProximity(nearby);
        } else {
            this.showPinForm();
        }
    }

    // existing task markers within the proximity radius, nearest first
    nearbyTaskRows(position, uncertaintyRadiusM) {
        const pin = L.latLng(position.lat, position.lng);
        const proximityMetres = Math.max(PIN_PROXIMITY_METRES, Number(uncertaintyRadiusM) || 0);
        return this.tasks
            .map(feature => {
                const coords = feature.geometry?.coordinates || [];
                if (coords.length < 2) return null;
                const distance = pin.distanceTo(L.latLng(coords[1], coords[0]));
                if (distance > proximityMetres) return null;
                const props = feature.properties || {};
                const backendStatus = this.backendTasksById.get(props.task_id)?.status || "not started";
                return {
                    taskId: props.task_id,
                    name: props.name || "Unnamed site",
                    distance: Math.round(distance),
                    status: backendStatus.replaceAll("_", " "),
                    siteId: props.master_site_id || "",
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.distance - b.distance);
    }

    showPinProximity(rows) {
        this.paneSnap("entry");
        const card = document.getElementById("pinProximityCard");
        if (!card) return;
        const shownRows = rows.slice(0, 20);
        card.hidden = false;
        card.innerHTML = `
            <div class="copy-help">
                Existing tasks in or near the supported location — is one of these the same place?
                <small class="label-help">Opening a task drops your pin. If the existing record is mislocated or unlocated, link it instead: your pin and details are kept as a separate entry and a reviewer decides whether to merge.</small>
            </div>
            ${rows.length > shownRows.length ? `<div class="pilot-note">Showing the nearest ${shownRows.length} of ${rows.length} tasks in this broad area. A reviewer must still assess duplicate risk.</div>` : ""}
            ${shownRows.map(row => `
                <div class="pin-nearby-row">
                    <span>${escapeHtml(row.name)} — ${row.distance} m, ${escapeHtml(row.status)}</span>
                    <div class="pin-nearby-actions">
                        <button type="button" class="tertiary pin-nearby-open" data-task-id="${escapeHtml(row.taskId)}">This is it — open that task instead</button>
                        <button type="button" class="tertiary pin-nearby-link" data-task-id="${escapeHtml(row.taskId)}">Probably this one — link it and keep my pin</button>
                    </div>
                </div>
            `).join("")}
            <button id="pinProximityContinue" type="button" class="secondary">None of these — continue</button>
        `;
        card.querySelectorAll(".pin-nearby-open").forEach(button => {
            button.addEventListener("click", () => {
                const taskId = button.dataset.taskId;
                this.exitPinMode();
                this.selectTaskById(taskId, { focusDetail: true });
            });
        });
        card.querySelectorAll(".pin-nearby-link").forEach(button => {
            button.addEventListener("click", () => {
                const row = rows.find(item => item.taskId === button.dataset.taskId);
                if (row) this.linkNearbyTask(row);
                card.hidden = true;
                this.showPinForm();
            });
        });
        document.getElementById("pinProximityContinue")?.addEventListener("click", () => {
            card.hidden = true;
            this.showPinForm();
        });
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "";
        this.revealPinHost();
    }

    // records a nearby task as probably this same place; the pin stays and
    // the entry is submitted as its own task carrying the link
    linkNearbyTask(row) {
        const refs = (this.pinLinkedRefs || []).filter(ref => ref.task_id !== row.taskId);
        if (refs.length >= PIN_LINK_MAX) return;
        refs.push({
            task_id: row.taskId,
            name: row.name,
            distance_m: Number.isFinite(row.distance) ? Math.round(row.distance) : undefined,
            ...(row.siteId ? { site_id: row.siteId } : {}),
        });
        this.pinLinkedRefs = refs;
        this.keepRapidPinOnDevice();
        this.markFormDirty(RAPID_NOMINATION_ENTRY ? "rapid-pin" : "location-pin");
    }

    unlinkNearbyTask(taskId) {
        this.pinLinkedRefs = (this.pinLinkedRefs || []).filter(ref => ref.task_id !== taskId);
        this.keepRapidPinOnDevice();
        this.renderPinLinkedCard();
        this.renderPinPrecinctCard();
    }

    // what the submission sends: absent when nothing is linked
    probableSameAsPayload() {
        const refs = (this.pinLinkedRefs || []).map(ref => ({
            task_id: ref.task_id,
            ...(ref.name ? { name: ref.name } : {}),
            ...(Number.isFinite(ref.distance_m) ? { distance_m: ref.distance_m } : {}),
        }));
        return refs.length ? refs : undefined;
    }

    renderPinLinkedCard() {
        const card = document.getElementById("pinLinkedCard");
        if (!card) return;
        const refs = this.pinLinkedRefs || [];
        if (!refs.length) {
            card.hidden = true;
            card.innerHTML = "";
            return;
        }
        card.hidden = false;
        card.innerHTML = `
            <strong>Linked as probably the same place</strong>
            ${refs.map(ref => `
                <div class="pin-linked-row">
                    <span>${escapeHtml(ref.name || "Unnamed record")}${Number.isFinite(ref.distance_m) ? ` — ${ref.distance_m} m from your pin` : ""}</span>
                    <button type="button" class="tertiary pin-linked-remove" data-task-id="${escapeHtml(ref.task_id)}">Unlink</button>
                </div>
            `).join("")}
            <small class="label-help">This entry stays separate: your pin and details are recorded as they are, and the linked record is noted for the reviewer, who decides whether to merge.</small>
        `;
        card.querySelectorAll(".pin-linked-remove").forEach(button => {
            button.addEventListener("click", () => this.unlinkNearbyTask(button.dataset.taskId));
        });
    }

    showPinForm() {
        this.paneSnap("entry");
        const card = document.getElementById("pinFormCard");
        if (card) card.hidden = false;
        this.renderPinLinkedCard();
        this.renderPinPrecinctCard();
        const status = document.getElementById("pinStatus");
        if (status) status.textContent = "";
        this.revealPinHost();
        document.getElementById("pinNameInput")?.focus({ preventScroll: true });
    }

    locationAssertionValues() {
        return {
            mode: this.pinConfirmed?.locationMode || "building_identified",
            basis: document.getElementById("pinLocationBasis")?.value || "map_placement",
            latitude: this.pinConfirmed?.latitude,
            longitude: this.pinConfirmed?.longitude,
            uncertaintyRadiusM: this.pinConfirmed?.uncertaintyRadiusM,
            sourceWording: document.getElementById("pinLocationWording")?.value || "",
            confidence: document.getElementById("pinLocationConfidence")?.value || "moderate",
            contributorConfirmed: document.getElementById("pinLocationConfirmed")?.checked === true,
        };
    }

    async submitPinNomination() {
        const status = document.getElementById("pinStatus");
        if (!this.pinConfirmed) {
            if (status) status.textContent = "Confirm the pin location first.";
            return;
        }
        if (!this.backend?.configured || !this.backend.signedIn) {
            if (status) status.textContent = "Sign in to the shared backend before nominating a place.";
            return;
        }
        if (!window.PowLocationAssertion) {
            if (status) status.textContent = "The location contract did not load. Reload the portal before submitting.";
            return;
        }
        const locationValues = this.locationAssertionValues();
        const locationError = window.PowLocationAssertion.validate(locationValues);
        if (locationError) {
            if (status) status.textContent = locationError;
            return;
        }
        const locationAssertion = window.PowLocationAssertion.payload(locationValues);
        const name = (document.getElementById("pinNameInput")?.value || "").trim() || "Unknown place of worship";
        const address = (document.getElementById("pinAddressInput")?.value || "").trim();
        const locality = (document.getElementById("pinLocalityInput")?.value || "").trim();
        const observedDate = (document.getElementById("pinObservedDateInput")?.value || "").trim();
        const noteText = (document.getElementById("pinSourceNoteInput")?.value || "").trim();
        // the mutation has no separate observation-date field, so the date
        // travels at the head of the source note
        const sourceNote = [this.sharedPrecinctNote(), observedDate ? `Observed/source date: ${observedDate}.` : "", noteText]
            .filter(Boolean)
            .join(" ") || undefined;
        const submitButton = document.getElementById("pinSubmitButton");
        if (submitButton) submitButton.disabled = true;
        this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;
        if (status) status.textContent = "Creating the candidate task...";
        try {
            const result = await this.backend.createManualCandidateTask({
                countryCode: COUNTRY_CONFIG.countryCode,
                name,
                address: address || undefined,
                locality: locality || undefined,
                latitude: this.pinConfirmed.latitude,
                longitude: this.pinConfirmed.longitude,
                targetYears: COUNTRY_CONFIG.targetYears.map(Number),
                sourceNote,
                locationAssertion,
                ...(this.probableSameAsPayload() ? { probableSameAs: this.probableSameAsPayload() } : {}),
                clientContext: {
                    source: "portal_pin_drop",
                    country_code: COUNTRY_CONFIG.countryCode,
                    page_path: window.location.pathname,
                    placement_zoom: this.pinConfirmed.zoom,
                    proximity_checked: true,
                    nearby_count: this.pinNearbyCount,
                    linked_task_ids: (this.pinLinkedRefs || []).map(ref => ref.task_id),
                    location_assertion_contract: "location_assertion_v1",
                    location_mode: locationAssertion.mode,
                },
            });
            // synthesise the backend-task shape locally so the detail panel
            // can land on the new task before any batch-scoped refresh
            const manualTask = {
                task_id: result.task_id,
                batch_id: `manual-${COUNTRY_CONFIG.countryCode.toLowerCase()}`,
                country_code: COUNTRY_CONFIG.countryCode,
                task_type: "missing_from_project_map",
                priority: "high",
                status: "in_progress",
                target_years: COUNTRY_CONFIG.targetYears.map(Number),
                candidate_site_id: result.candidate_site_id,
                name,
                address,
                locality,
                geometry: {
                    type: "Point",
                    coordinates: [this.pinConfirmed.longitude, this.pinConfirmed.latitude],
                },
                initial_location_assertion: locationAssertion,
                nearby_site_refs: (this.pinLinkedRefs || []).map(ref => ({ ...ref, relation: "probable_same_place" })),
                automated_checks: [{
                    check_id: "user_nomination",
                    severity: "info",
                    message: sourceNote || "Candidate was nominated from the task map.",
                    suggested_action: "review_identity",
                }],
                task_brief: "Review this user-nominated place of worship candidate. Check whether it is already on the project map or in OSM before accepting it for export.",
            };
            this.manualTasksById.set(result.task_id, manualTask);
            this.backendTasksById.set(result.task_id, manualTask);
            // a fresh task has no drafts; recording that skips the async
            // draft fetch whose re-render would wipe the success message
            this.latestDraftsByTaskId.set(result.task_id, null);
            const pinChangeClass = document.getElementById("pinChangeClassSelect")?.value || "uncertain";
            await this.refreshBackendTasks();
            this.applyFilters();
            this.exitPinMode();
            this.selectTaskById(result.task_id, { focusDetail: true });
            // client-side carry only: the pin form's change class prefills
            // the evidence form and persists once the ra saves evidence
            const changeClassSelect = document.getElementById("changeClassSelect");
            if (changeClassSelect) changeClassSelect.value = pinChangeClass;
            const copyStatus = document.getElementById("copyStatus");
            if (copyStatus) copyStatus.textContent = "Candidate task created. Record your evidence, then submit for review.";
        } catch (error) {
            if (error.authExpired) {
                this.backendUser = null;
                this.backendLastError = error.message;
                this.renderBackendPanel();
            }
            // stay in the form with the error visible; nothing is cleared
            if (submitButton) submitButton.disabled = false;
            if (status) status.textContent = `${error.message || "Could not create the candidate task."} Nothing was created — try again.`;
        } finally {
            this.entrySubmitsInFlight = Math.max((this.entrySubmitsInFlight || 1) - 1, 0);
        }
    }

    exitPinMode() {
        this.disarmHoldRelease?.();
        this.dateFloorTaskKey = null;
        if (this.formDirtyTaskId === "rapid-pin" || this.formDirtyTaskId === "location-pin") {
            this.clearFormDirty();
        }
        this.dropRapidPinFromDevice();
        // leaving the entry the map link started uses the link up
        if (this.mapPinRequest?.startedEntry) this.releaseMapPinRequest();
        this.paneSnap("rest");
        // a cancelled period placement returns to the pane with its cards
        const occupancyPin = this.occupancyPinContext;
        this.occupancyPinContext = null;
        const wasRevision = Boolean(this.reviseContext);
        this.pinMode = false;
        this.reviseContext = null;
        this.pinConfirmed = null;
        this.pinNearbyCount = 0;
        this.pinLinkedRefs = [];
        this.pinSharedPrecinctRef = null;
        this.pinSubmissionId = null;
        this.pinHistory = [];
        this.quickPhotoCarry = null;
        this.pinCountry = null;
        this.renderEntryCountryNote();
        if (this._pinClickHandler) {
            this.map.off("click", this._pinClickHandler);
            this._pinClickHandler = null;
        }
        if (this._pinZoomHandler) {
            this.map.off("zoomend", this._pinZoomHandler);
            this._pinZoomHandler = null;
        }
        if (this._pinKeyHandler) {
            document.removeEventListener("keydown", this._pinKeyHandler);
            this._pinKeyHandler = null;
        }
        if (this.pinMarker) {
            this.map.removeLayer(this.pinMarker);
            this.pinMarker = null;
        }
        if (this.pinUncertaintyCircle) {
            this.map.removeLayer(this.pinUncertaintyCircle);
            this.pinUncertaintyCircle = null;
        }
        this.map?.getContainer().classList.remove("pin-placement");
        document.body?.classList?.remove("pin-open");
        // tear down the transient cards entirely so the host leaves no
        // empty panel behind the working column
        const host = document.getElementById("pinCardHost");
        if (host) {
            host.innerHTML = "";
            host.hidden = true;
        }
        this.renderAddReviseControl();
        if (occupancyPin && this.occupancyDraft) {
            this.renderOccupancyEntry(occupancyPin.context, { restore: true, focusIndex: occupancyPin.index, markDirty: true });
        } else if (wasRevision) {
            // the revise pane would otherwise sit in the detail panel with
            // its two options as a dead end
            this.renderInitialDetail();
        } else {
            this.setEntryOpen(false);
        }
    }

    // the confirm card carries the area's basis and wording when the rapid
    // flow or a period placement needs them (the detailed form asks later)
    pinCardCarriesBasis() {
        return RAPID_NOMINATION_ENTRY || Boolean(this.occupancyPinContext);
    }

    nominationFormHtml() {
        return `
            <div class="demo-warning" role="alert">
                Demo only. These fields are not saved, submitted, or linked to the master database. Do not enter private or sensitive data.
            </div>
            <details id="nominationDetails" open>
                <summary>Draft nomination form: new, missing, or complicated site</summary>
                <div class="nomination-form">
                    <label>
                        Type
                        <select id="nominationType">
                            ${nominationTypeOptionsHtml()}
                        </select>
                    </label>
                    <label>
                        Name
                        <input id="nominationName" type="text" value="Demo missing worship site">
                    </label>
                    <label>
                        Address or locality
                        <input id="nominationAddress" type="text" value="Example locality only">
                    </label>
                    <label>
                        Location note
                        <input id="nominationLocation" type="text" value="Demo: nearest known site or approximate area">
                    </label>
                    <label>
                        Target years
                        <input id="nominationYears" type="text" value="${escapeHtml(targetYearListText())}">
                    </label>
                    <label>
                        Source URL
                        <input id="nominationSourceUrl" type="url" placeholder="Evidence link">
                    </label>
                    <label>
                        Evidence note
                        <textarea id="nominationNote" rows="3">Demo only: describe what source-backed evidence would go here.</textarea>
                    </label>
                    <button id="copyNominationButton" class="primary" type="button">Generate demo nomination JSON</button>
                    <div id="nominationCopyStatus" class="copy-status"></div>
                    <textarea id="nominationJsonOutput" class="json-output" rows="5" readonly></textarea>
                </div>
            </details>
        `;
    }

    disabledIntakeHtml() {
        return `
            <h3>Audit intake disabled</h3>
            <div class="disabled-panel">
                This pilot is read-only. Record the site name or master id when sending feedback.
            </div>
        `;
    }

    linkHtml(label, url, className = "") {
        if (!url) {
            return `<span></span>`;
        }
        // render a link only for http and https urls; any other scheme shows the text alone
        const href = safeHttpUrl(url);
        if (!href) {
            return `<span>${escapeHtml(label)}</span>`;
        }
        return `<a${className ? ` class="${escapeHtml(className)}"` : ""} href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
    }

    async copyEvidenceRow(props) {
        const values = this.currentFormValues();
        const status = document.getElementById("copyStatus");
        const inputError = this.evidenceInputError(values);
        if (inputError) {
            if (status) {
                status.textContent = `${inputError} Nothing was copied.`;
            }
            return;
        }
        const hasAssessedTargetYear = Object.values(values.targetYearStatuses).some((value) => value !== "not_assessed");
        if (TARGET_YEARS.length && !hasAssessedTargetYear) {
            if (status) {
                status.textContent = "No target year has been assessed. Use Copy review JSON instead; nothing was copied.";
            }
            return;
        }
        const row = this.buildWideEvidenceRow(props);
        const tsv = tsvRowFromObject(row);
        const output = document.getElementById("evidenceRowOutput");
        if (output) {
            output.value = tsv;
            output.textContent = tsv;
        }
        const stepsEl = document.getElementById("workflowSteps");
        try {
            await navigator.clipboard.writeText(tsv);
            if (stepsEl) stepsEl.dataset.copied = "1";
            if (status) {
                status.textContent =
                    "✓ Copied. This task is marked tentatively closed in this browser. Paste the row into the spreadsheet, then pick another task from the map or list.";
            }
            this.appendSessionEntry({
                type: "copied",
                copied_at: nowIso(),
                task_id: props.task_id || "",
                master_site_id: props.master_site_id || "",
                name: props.name || "Unnamed site",
                ra_initials: this.getRaInitials(),
                action: values.action,
                action_label: actionLabelForRa(values.action),
                target_year_statuses: values.targetYearStatuses,
                target_year_confidence: values.targetYearConfidence,
                lifecycle_event: values.lifecycleEvent,
                lifecycle_event_label: values.lifecycleEvent ? optionLabel(LIFECYCLE_EVENT_OPTIONS, values.lifecycleEvent) : "",
                lifecycle_date: values.lifecycleDate,
                lifecycle_date_precision: values.lifecycleEvent ? values.lifecycleDatePrecision : "",
                lifecycle_note: values.lifecycleNote,
                existence_status: values.existenceStatus,
                worship_use_status: values.worshipUseStatus,
                assessment_confidence: values.assessmentConfidence,
                match_confidence: values.matchConfidence,
                geocoding_confidence: values.geocodingConfidence,
                source_provider: values.sourceProvider,
                source_title: values.sourceTitle,
                source_date_or_capture_date: values.sourceDate,
                source_url_or_file: values.sourceUrl,
                tsv,
            });
        } catch (error) {
            if (status) {
                status.textContent =
                    "Could not access the clipboard. Select all text in the box below, copy it manually, and paste into your spreadsheet. This task has not been marked tentatively closed.";
            }
        }
        this.updateWorkflowSteps();
    }

    async skipCurrentTask(props, reason) {
        const status = document.getElementById("copyStatus");
        if (this.backend?.configured && this.backend.signedIn && this.backendTasksById.has(props.task_id)) {
            try {
                await this.backend.skipTask({
                    taskId: props.task_id,
                    reason: reason || undefined,
                });
                this.taskHistoryByTaskId.delete(props.task_id);
                // the skip intentionally discards any typed values for this task
                this.clearFormDirty();
                this.formSnapshotsByTaskId.delete(props.task_id);
                this.clearGuidedPeriods(props.task_id);
                await this.refreshTaskRow(props.task_id);
                // a recorded skip closes the task for this ra too: same
                // return-to-list as submit, with skip wording
                this.selectedTask = null;
                this.applyFilters();
                this.renderSubmissionRecordedDetail(props, { skipped: true });
                this.focusDetailPanel();
                return;
            } catch (error) {
                if (error.authExpired) {
                    this.backendUser = null;
                    this.backendLastError = error.message;
                    this.renderBackendPanel();
                }
                if (ASSIGNMENT_MODE) {
                    if (status) {
                        status.textContent = `${error.message || "Could not skip in the shared backend."} Nothing was saved. Tell JB which task you wanted to skip.`;
                    }
                    return;
                }
                if (status) {
                    status.textContent = `${error.message || "Could not skip in backend."} Falling back to local skip.`;
                }
            }
        }

        if (ASSIGNMENT_MODE) {
            if (status) {
                status.textContent = "Sign in to the shared backend before skipping this assignment.";
            }
            return;
        }

        this.appendSessionEntry({
            type: "skipped",
            skipped_at: nowIso(),
            task_id: props.task_id || "",
            master_site_id: props.master_site_id || "",
            name: props.name || "Unnamed site",
            ra_initials: this.getRaInitials(),
            reason: String(reason || "").slice(0, 240),
        });
        if (status) {
            status.textContent = `Skipped in this browser. Pick another task from the map or list.${this.filterActiveHint()}`;
        }
    }

    async copyDecision(props) {
        const payload = this.buildDecisionPayload(props);
        const status = document.getElementById("copyStatus");
        this.writeJsonOutput("decisionJsonOutput", payload);
        try {
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
            if (status) status.textContent = "Copied review JSON. Nothing was saved or submitted.";
        } catch (error) {
            if (status) status.textContent = "Review JSON is shown below. Nothing was saved or submitted.";
        }
    }

    async copyNomination() {
        const payload = {
            nomination_type: document.getElementById("nominationType")?.value || "",
            candidate_site_name: document.getElementById("nominationName")?.value || "",
            address_or_locality: document.getElementById("nominationAddress")?.value || "",
            coordinates_or_map_note: document.getElementById("nominationLocation")?.value || "",
            target_years: document.getElementById("nominationYears")?.value || "",
            evidence_source_url: document.getElementById("nominationSourceUrl")?.value || "",
            evidence_note: document.getElementById("nominationNote")?.value || "",
            linked_master_site_id: this.selectedTask?.properties?.master_site_id || "",
            linked_task_id: this.selectedTask?.properties?.task_id || "",
            source: COUNTRY_CONFIG.nominationSource,
        };

        const status = document.getElementById("nominationCopyStatus");
        this.writeJsonOutput("nominationJsonOutput", payload);
        try {
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
            if (status) status.textContent = "Copied demo JSON. Nothing was saved or submitted.";
        } catch (error) {
            if (status) status.textContent = "Demo JSON is shown below. Nothing was saved or submitted.";
        }
    }

    writeJsonOutput(elementId, payload) {
        const output = document.getElementById(elementId);
        if (output) {
            const json = JSON.stringify(payload, null, 2);
            output.value = json;
            output.textContent = json;
        }
    }
}

NzVerificationMap.deepLinkContextFromParams = deepLinkContextFromParams;
window.NzVerificationMap = NzVerificationMap;
if (!window.__POW_TEST_NO_BOOTSTRAP__) {
    window.nzVerificationMap = new NzVerificationMap();
}
