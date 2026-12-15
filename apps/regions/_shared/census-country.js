// Census products and controls used only by the country data maps.
(() => {
"use strict";

// Countries can override the base metrics.
const CENSUS_METRICS_BASE = {
  religious_affiliation_percent: {
    label: "Religious affiliation %",
    kind: "seq",
    format: (v) => `${v.toFixed(1)}%`,
    note: "share of the stated religion-response denominator"
  },
  no_religion_percent: {
    label: "No religion %",
    kind: "seq",
    format: (v) => `${v.toFixed(1)}%`,
    note: "share of the stated religion-response denominator"
  },
  places_per_10000_residents: {
    label: "Places per 10,000",
    kind: "seq",
    format: (v) => v.toFixed(1),
    note: "current place counts repeated across census years"
  },
  place_density_per_sq_km: {
    label: "Places per km²",
    kind: "seq",
    format: (v) => v.toFixed(2),
    note: "current place counts repeated across census years"
  },
  religious_change: {
    label: "Religious affiliation change",
    kind: "div",
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)} pt`,
    note: "percentage-point change since the previous census"
  },
  // denomination shares (opt-in: shown only for a country that lists them in
  // metricsAvailable, so countries without a denomination breakdown are
  // unaffected). Vanuatu carries all five back to the 1967 first census
  customary_beliefs_percent: {
    label: "Customary beliefs %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share reporting customary (kastom) beliefs"
  },
  presbyterian_percent: {
    label: "Presbyterian %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Presbyterian Church"
  },
  anglican_percent: {
    label: "Anglican %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Anglican Church"
  },
  catholic_percent: {
    label: "Catholic %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Roman Catholic Church"
  },
  seventh_day_adventist_percent: {
    label: "Seventh-day Adventist %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Seventh-day Adventist Church"
  },
  // Saint Vincent's division tables print eleven Christian-denomination
  // share columns; the seven below join the opt-in family for them.
  // Presbyterian/Congregational is the table's own combined category and
  // stays distinct from the plain presbyterian_percent above
  baptist_spiritual_percent: {
    label: "Baptist (Spiritual) %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Baptist (Spiritual) denomination"
  },
  evangelical_percent: {
    label: "Evangelical %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Evangelical churches"
  },
  jehovahs_witness_percent: {
    label: "Jehovah's Witness %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Jehovah's Witnesses"
  },
  methodist_percent: {
    label: "Methodist %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Methodist Church"
  },
  pentecostal_percent: {
    label: "Pentecostal %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Pentecostal churches"
  },
  presbyterian_congregational_percent: {
    label: "Presbyterian/Congregational %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Presbyterian or Congregational churches"
  },
  salvation_army_percent: {
    label: "Salvation Army %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Salvation Army"
  },
  other_christian_percent: {
    label: "Other Christian %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with other Christian denominations"
  },
  // count metrics (opt-in): for products whose source publishes counts with
  // no area denominator, so no share metric would be honest. The count is
  // the row's religious_affiliation_count; the change is a difference of
  // counts between consecutive years in the series, never percentage points
  religious_affiliation_count: {
    label: "Membership (count)", kind: "seq", optIn: true,
    format: (v) => Math.round(v).toLocaleString("en"),
    note: "administrative membership count; the source publishes no area population denominator"
  },
  religious_affiliation_count_change: {
    label: "Membership change (count)", kind: "div", optIn: true,
    format: (v) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString("en")}`,
    note: "change in the membership count since the previous year in the series"
  },
  // building-register count (opt-in): for products whose only indicator is a
  // register of places (Bhutan's dzongkhag institutions), where mapping the
  // count onto a membership field would misstate the construct. The value is
  // the row's place_count as published; no denominator exists, so no share
  place_count: {
    label: "Places (count)", kind: "seq", optIn: true,
    format: (v) => Math.round(v).toLocaleString("en"),
    note: "register count of places; the source publishes no population denominator"
  }
};
// @columnar-transport-begin
// derived columnar transport for large area summaries (schemas/
// area-summary-columns.v1.schema.json). a level opts in with summaryColumns in
// its REGION_CONFIG; the governed product (def.summary) stays canonical and is
// the fallback on any fetch, parse or shape failure, so a missing or damaged
// transport degrades to today's behaviour. configuration, not country logic.
// a deep copy of a value that came from JSON (primitives, arrays, plain objects)
function cloneJsonValue(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) copy[i] = cloneJsonValue(value[i]);
    return copy;
  }
  const copy = {};
  for (const key of Object.keys(value)) copy[key] = cloneJsonValue(value[key]);
  return copy;
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// the SHA-256 of fetched bytes as lower-case hex. needs a secure context
// (crypto.subtle); where it is missing this throws and the loader falls back.
async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// validate the whole payload before any row is built, so a payload that is
// damaged, from the wrong source or for the wrong product fails here (and
// the loader falls back) rather than altering what the map shows.
// expect: { sourceFile, sourceSha256, domain } from the level's configuration.
function expandSummaryColumns(packed, expect = {}) {
  if (!isPlainObject(packed) || packed.schema_version !== "area-summary-columns.v1") throw new Error("unsupported columnar schema_version");
  const { n, keys, constants, encoded, columns, header } = packed;
  if (typeof packed.source_file !== "string" || !packed.source_file) throw new Error("missing source_file");
  if (typeof packed.source_sha256 !== "string" || !SHA256_PATTERN.test(packed.source_sha256)) throw new Error("missing or malformed source_sha256");
  if (expect.sourceFile !== undefined && packed.source_file !== expect.sourceFile) throw new Error("source_file does not match the configured summary");
  if (expect.sourceSha256 !== undefined && packed.source_sha256 !== expect.sourceSha256) throw new Error("source_sha256 does not match the pinned summary");
  if (!Number.isInteger(n) || n < 1) throw new Error("malformed columnar summary: n");
  if (!isPlainObject(header) || Object.hasOwn(header, "rows")) throw new Error("malformed columnar summary: header");
  if (!isPlainObject(constants) || !isPlainObject(encoded) || !isPlainObject(columns)) throw new Error("malformed columnar summary: groups");
  if (!Array.isArray(keys) || keys.length < 1) throw new Error("malformed columnar summary: keys");
  const keySet = new Set();
  for (const key of keys) {
    if (typeof key !== "string" || !key || key === "__proto__") throw new Error("keys must be non-empty strings");
    if (keySet.has(key)) throw new Error(`duplicate key ${key}`);
    keySet.add(key);
  }
  // the three groups are disjoint and together are exactly the keys
  let grouped = 0;
  for (const group of [constants, encoded, columns]) {
    for (const key of Object.keys(group)) {
      if (!keySet.has(key)) throw new Error(`group key ${key} is not in keys`);
      grouped += 1;
    }
  }
  if (grouped !== keySet.size) throw new Error("keys, constants, encoded and columns disagree");
  for (const key of keys) {
    if (Number(Object.hasOwn(constants, key)) + Number(Object.hasOwn(encoded, key)) + Number(Object.hasOwn(columns, key)) !== 1) {
      throw new Error(`key ${key} is not in exactly one group`);
    }
  }
  // the runtime reads these two keys of every row, and a row is identified by
  // the pair, so the pair must be present and unique
  if (!keySet.has("area_code") || !keySet.has("year")) throw new Error("rows lack area_code or year");
  if (expect.domain !== undefined && (header.domain || "religion") !== expect.domain) throw new Error("overlay domain mismatch");
  const decoded = {};
  for (const key of keys) {
    if (Object.hasOwn(constants, key)) continue;
    let column;
    if (Object.hasOwn(encoded, key)) {
      const entry = encoded[key];
      if (!isPlainObject(entry) || !Array.isArray(entry.values) || !Array.isArray(entry.index) || entry.index.length !== n) throw new Error(`malformed encoded column ${key}`);
      const { values, index } = entry;
      column = index.map((position) => {
        if (!Number.isInteger(position) || position < 0 || position >= values.length) throw new Error(`bad position in column ${key}`);
        return values[position];
      });
    } else if (Array.isArray(columns[key]) && columns[key].length === n) {
      column = columns[key];
    } else {
      throw new Error(`missing or short column ${key}`);
    }
    decoded[key] = column;
  }
  const code = (i) => (Object.hasOwn(constants, "area_code") ? constants.area_code : decoded.area_code[i]);
  const year = (i) => (Object.hasOwn(constants, "year") ? constants.year : decoded.year[i]);
  const seen = new Set();
  for (let i = 0; i < n; i += 1) {
    const id = `${code(i)}|${year(i)}`;
    if (seen.has(id)) throw new Error(`duplicate area_code and year at row ${i}`);
    seen.add(id);
  }
  // per key: a constant, or a decoded column. arrays and objects that come from
  // a constant or a dictionary are shared by every row that holds them, so each
  // row gets its own copy and no two rows alias one value
  const nk = keys.length;
  const isConstant = keys.map((key) => Object.hasOwn(constants, key));
  const source = keys.map((key, k) => (isConstant[k] ? constants[key] : decoded[key]));
  const copies = keys.map((key, k) => isConstant[k] || Object.hasOwn(encoded, key));
  const rows = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const row = {};
    for (let k = 0; k < nk; k += 1) {
      const value = isConstant[k] ? source[k] : source[k][i];
      row[keys[k]] = copies[k] ? cloneJsonValue(value) : value;
    }
    rows[i] = row;
  }
  return { ...header, rows };
}

// the summary for one level: the columnar transport when the level opts in,
// pins both SHA-256 values, and the fetched bytes verify; otherwise the
// governed product. every transport failure (fetch, hash, parse, shape,
// source, domain) takes the fallback. throws only when the governed product
// itself cannot be read. expect.domain is the overlay domain the level loads
// into.
async function fetchColumnarSummary(def, fetchImpl, expect) {
  const pinned = def.summaryColumnsSha256;
  const source = def.summarySha256;
  if (!SHA256_PATTERN.test(pinned || "") || !SHA256_PATTERN.test(source || "")) throw new Error("columnar summary is not pinned");
  const res = await fetchImpl(def.summaryColumns);
  if (!res.ok) return { unavailable: res.status };
  const bytes = await res.arrayBuffer();
  if (await sha256Hex(bytes) !== pinned) throw new Error("columnar summary does not match its pinned SHA-256");
  const packed = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  return {
    summary: expandSummaryColumns(packed, {
      sourceFile: def.summary.split("/").pop(),
      sourceSha256: source,
      domain: expect.domain
    })
  };
}

async function fetchCensusSummary(def, fetchImpl = fetch, expect = {}) {
  if (def.summaryColumns) {
    try {
      const out = await fetchColumnarSummary(def, fetchImpl, expect);
      if (out.summary) return out.summary;
      console.warn(`columnar summary unavailable (${out.unavailable}); using ${def.summary}`);
    } catch (err) {
      console.warn(`columnar summary unreadable (${err && err.message}); using ${def.summary}`);
    }
  }
  const res = await fetchImpl(def.summary);
  if (!res.ok) throw new Error("census fetch failed");
  return res.json();
}
// @columnar-transport-end

// A centre over the sea can still be an island country's natural view.
// Sample a disc in screen coordinates so bearing, pitch and wrapped maps
// use the same land test as the country links. A split border stays manual.
function destination(map, regions, current, resolver) {
  if (map.getZoom() < 3 || !regions?.length) return null;
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const step = Math.min(w, h) / 24;
  if (!step) return null;
  const counts = new Map();
  let total = 0, centre;
  for (let i = -6; i <= 6; i++) {
    for (let j = -6; j <= 6; j++) {
      if (i * i + j * j > 36) continue;
      const { lng, lat } = map.unproject([w / 2 + i * step, h / 2 + j * step]);
      const land = resolver.resolveAt(regions, resolver.normaliseLng(lng), lat);
      if (!land || !land.rings?.length) continue;
      if (!i && !j) centre = land;
      counts.set(land, (counts.get(land) || 0) + 1);
      total++;
    }
  }
  const [best, votes] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
  if (!best || best.code === current || (centre && centre !== best)) return null;
  if (votes < 3 || votes < total * 0.8) return null;
  return best;
}

let definitions;
async function definition(code) {
  if (!definitions) {
    const integrity = "__CENSUS_INTEGRITY__";
    const url = "../../shared/data/census-maps.json?v=" + encodeURIComponent(integrity.slice(7, 21));
    const response = await fetch(url, { integrity, signal: AbortSignal.timeout?.(15000) });
    if (!response.ok) throw new Error("country configuration unavailable");
    definitions = await response.json();
  }
  const config = definitions[code];
  if (!config || config.countryCode.toLowerCase() !== code) throw new Error("unknown country");
  return config;
}

// The existing country transport, including columnar verification, is used
// for both the opening country and a destination. A rejected pair leaves
// the current map intact. Partial geographies can have unmatched areas.
function validatePair(config, def, summary, geojson) {
  if (summary.country_code !== config.countryCode || !Array.isArray(summary.rows) ||
      !summary.rows.length || !summary.rows.every(r => r.area_code != null && Number.isInteger(r.year)) ||
      geojson.type !== "FeatureCollection" || !Array.isArray(geojson.features)) throw new Error("invalid census");
  const codes = new Set();
  for (const feature of geojson.features) {
    const id = feature.properties?.[def.codeProp];
    if (id == null || codes.has(id)) throw new Error("invalid geography");
    // Non-spatial census areas can have a null geometry.
    if (feature.geometry === null) continue;
    if (!["Polygon", "MultiPolygon"].includes(feature.geometry?.type) ||
        !feature.geometry.coordinates?.length) throw new Error("invalid boundary");
    codes.add(id);
  }
  if (!summary.rows.some(r => codes.has(r.area_code))) throw new Error("no matching census areas");
}

function canLoad() {
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return !document.hidden && !document.prerendering && !c?.saveData && !["slow-2g", "2g"].includes(c?.effectiveType);
}

function locked() {
  return Boolean(document.querySelector(".br-open, .pow-queue, .pow-pin, .pow-pin-bar, .census-card-popup, .pow-panel, #dm-panel:not([hidden]), #census-compare:not([hidden])")) ||
    Boolean(document.activeElement?.closest("input:not([type=checkbox]), textarea, select, [contenteditable=true]"));
}

// Only the latest completed gesture may commit. Cancellation includes
// programmatic moves, new location fixes and changes in the controls.
function follow({ map, home, current, regions, hold, active, levels, offer, stage, commit, failed, hidden }) {
  let timer, controller, generation = 0;
  let enabled = true;
  function layerReady() {
    return active()?.geojson && !Object.values(levels()).some(store => store.loading);
  }
  function cancel() {
    generation++;
    clearTimeout(timer);
    timer = null;
    controller?.abort();
    controller = null;
  }
  function moved() {
    cancel();
    const ticket = generation;
    timer = setTimeout(async () => {
      const list = await regions().catch(() => null);
      if (ticket !== generation) return;
      // wait on the existing load. a later move or control change cancels
      // this gesture even if the new view is over the same country.
      const layer = active();
      if (layer?.loading && enabled && !hold() && !locked() && canLoad()) {
        await layer.promise;
        if (ticket !== generation) return;
      }
      timer = null;
      if (map.isMoving() || !list || hold() || !layerReady()) return;
      const target = destination(map, list, current(), window.RegionResolve);
      // A hidden layer follows a deliberate pan by name only. No area data
      // are requested until the visitor shows the layer again.
      if (hidden?.()) {
        if (enabled && !locked()) {
          sources.preview(target);
          if (target) offer(target);
        }
        return;
      }
      if (!target) return;
      offer(target);
      const allowed = () => ticket === generation && enabled && canLoad() && !locked() && !hold() && layerReady() && !map.isMoving();
      if (!allowed()) return;
      const operation = controller = new AbortController();
      const timeout = setTimeout(() => operation.abort(), 20000);
      // Small destinations can load while the view settles. One request
      // supplies both the warm-up and the swap, even without an HTTP cache.
      const settled = new Promise(resolve => setTimeout(resolve, 550));
      try {
        const early = await Promise.race([window.datamapsReserveCensus?.(target.code), settled]);
        if (!early) await settled;
        if (!allowed() || operation.signal.aborted) return;
        const config = target.code === home.countryCode.toLowerCase() ? home : await definition(target.code);
        if (!allowed() || operation.signal.aborted) return;
        const store = await stage(config, operation.signal);
        await settled;
        if (!allowed()) return;
        if (!store || operation.signal.aborted) throw new Error("census unavailable");
        // Automatic basemaps can still be replacing the style after a
        // zoom. Wait before changing any country state or link.
        while (!map.style || map.style._loaded === false) {
          await new Promise(resolve => {
            const ready = () => {
              map.off("style.load", ready);
              operation.signal.removeEventListener("abort", ready);
              resolve();
            };
            map.on("style.load", ready);
            operation.signal.addEventListener("abort", ready, { once: true });
          });
          if (!allowed()) return;
          if (operation.signal.aborted) throw new Error("style unavailable");
        }
        commit(config, store, target, list);
      } catch {
        if (allowed()) failed(target);
      } finally {
        clearTimeout(timeout);
        if (controller === operation) controller = null;
      }
    }, 120);
  }
  map.on("movestart", () => {
    cancel();
    if (sources.pending) sources.preview(null);
  });
  document.addEventListener("visibilitychange", cancel);
  document.getElementById("census-wrap")?.addEventListener("change", cancel, true);
  const panel = document.getElementById("census-panel");
  const label = document.createElement("label");
  label.className = "census-area-label";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = true;
  input.id = "census-follow";
  input.addEventListener("change", () => {
    cancel();
    enabled = input.checked;
    if (enabled) moved();
  });
  label.append(input, " Follow map");
  label.classList.add("follow-map");
  panel.insertBefore(label, document.getElementById("census-area-row"));
  function resume() {
    if (!sources.pending) return;
    sources.preview(null);
    moved();
  }
  function hide() {
    // Only repeat a deliberate move that was still resolving when the
    // layer was hidden. A location fix or programmatic move cancels it.
    if (timer != null || controller) moved();
    else cancel();
  }
  return { moved, cancel, resume, hide };
}

// Rebuild only the controls that describe this census. Page-specific
// historical layers stay available on their original map.
function syncControls(rc, home, level, select) {
  select.replaceChildren(...Object.entries(rc.censusLevels).map(([key, def]) => new Option(def.label, key)));
  select.value = level;
  const noun = rc.dataNoun || "Census";
  const set = (selector, text) => {
    const el = document.querySelector(selector);
    if (el) el.textContent = text;
  };
  set(".census-label-long", "Show " + noun + " Data");
  set(".census-label-short", noun);
  set("#census-panel-heading", noun + " data");
  document.getElementById("censusMetric").setAttribute("aria-label", noun + " metric");
  select.setAttribute("aria-label", noun + " geography");
  const input = document.getElementById("census-area-input");
  input.value = "";
  input.dispatchEvent(new Event("input"));

  const period = document.querySelector('#censusPoints option[value="period"]');
  if (period) period.disabled = period.hidden = rc !== home;
}

// The map requests only the shaded images for the selected measure.
const incomes = ["#e1f5ed", "#a1dfcf", "#56bfb4", "#278e99", "#215c79", "#19314e"];
const areaMaps = {
  AU: [
    { id: "disadvantage", label: "Disadvantage", year: 2021,
      credit: "ABS · Relative disadvantage (IRSD)", geography: "SA2",
      colours: ["#54274b", "#a44054", "#dc7752", "#efa965", "#f9deb0"],
      bins: ["1–2 · most disadvantaged", "3–4", "5–6", "7–8", "9–10 · least disadvantaged"],
      note: "National deciles for areas in Australia. A rank describes an area as a whole." }
  ],
  NZ: [
    { id: "household", label: "Household income", year: 2023,
      credit: "Stats NZ · Median household income (NZD)", geography: "SA2",
      colours: incomes, bins: ["Under $50k", "$50k to under $75k", "$75k to under $100k", "$100k to under $125k", "$125k to under $150k", "$150k or more"],
      note: "Total income of households in occupied private dwellings." },
    { id: "personal", label: "Personal income", year: 2023,
      credit: "Stats NZ · Median personal income (15+, NZD)", geography: "SA2",
      colours: incomes, bins: ["Under $25k", "$25k to under $35k", "$35k to under $45k", "$45k to under $55k", "$55k to under $65k", "$65k or more"],
      note: "Total income of usual residents aged 15 and over." },
    { id: "unemployment", label: "Unemployment", year: 2023,
      credit: "Stats NZ · Unemployment rate (15+)", geography: "SA2",
      colours: incomes, bins: ["Under 2%", "2% to under 4%", "4% to under 6%", "6% to under 8%", "8% to under 10%", "10% or more"],
      note: "Calculated from census counts of usual residents aged 15 and over. The rate is the percentage of the labour force who were unemployed. Rounding can affect small areas." }
  ]
};
function areaCredit(key, layer, country) {
  const details = document.createElement("details");
  const heading = document.createElement("summary");
  heading.textContent = "About these data";
  details.append(heading, layer.note + " ");
  const nz = country === "NZ";
  const link = (text, href) => {
    const a = document.createElement("a");
    a.textContent = text;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  };
  if (nz) {
    details.append("This work is based on Stats NZ’s data which are licensed by Stats NZ for reuse under the ",
      link("Creative Commons Attribution 4.0 International licence", "https://creativecommons.org/licenses/by/4.0/"), ". ",
      link("2023 Census", "https://www.stats.govt.nz/2023-census/"));
  } else {
    details.append("Adapted from Australian Bureau of Statistics, © Commonwealth of Australia, ",
      link("SEIFA 2021", "https://www.abs.gov.au/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/2021"),
      " and ASGS Edition 3. ", link("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"));
  }
  details.append(". Shading groups statistical areas (SA2) into bands.");
  key.append(details);
}

// Ranges of non-empty tile numbers, generated from the image paths. A
// same-origin transparent image covers empty ocean and can be cached.
const coverage = /* area coverage */ {};
function areaRequest(url, type) {
  if (type !== "Tile" || !url.includes("/_shared/layers/")) return { url };
  const parts = /\/_shared\/layers\/([a-z]+)\/(\d+)\/(\d+)-(\d+)\.png$/.exec(url);
  if (!parts) return { url };
  const [, name, z, x, y] = parts;
  const ranges = coverage[name]?.[z];
  if (!ranges) return { url };
  const index = Number(x) * (2 ** Number(z)) + Number(y);
  for (let i = 0; i < ranges.length; i += 2) {
    if (index < ranges[i]) break;
    if (index <= ranges[i + 1]) return { url };
  }
  return { url: new URL("../_shared/layers/empty.png", location.href).href };
}

// The chosen layer can outlive a country's coverage. Keep it selected
// across gaps without drawing a substitute or changing the place dots.
const sources = {
  id: "census",
  label: "",
  extra: null,
  gap: false,
  get other() { return this.id !== "census"; },
  get custom() { return this.gap || Boolean(this.extra); },
  restore(rc, id) {
    // Resolve a shared image layer only against this country's catalogue.
    const choice = areaMaps[rc.countryCode]?.find(entry => entry.id === id);
    this.options(rc, choice?.id || "census");
  },
  options(rc, id = this.id) {
    const select = document.getElementById("censusSource");
    const entries = [{ id: "census", label: "Religion" }];
    if (rc.pulotuCultures) entries.push({ id: "pulotu", label: "Pulotu" });
    entries.push(...(areaMaps[rc.countryCode] || []));
    const chosen = entries.find(entry => entry.id === id);
    this.id = id;
    this.gap = !chosen;
    if (chosen) this.label = chosen.label;
    else entries.push({ id, label: this.label + " · unavailable" });
    this.extra = chosen?.colours ? chosen : null;
    select.replaceChildren(...entries.map(entry => new Option(entry.label, entry.id)));
    select.value = id;
    select.hidden = entries.length === 1;
    select.setAttribute("aria-label", "Map layer");
    const panel = document.getElementById("census-panel");
    panel.classList.toggle("alternate", this.custom);
    panel.classList.toggle("pulotu-mode", id === "pulotu" && !this.gap);
    document.getElementById("census-wrap").classList.toggle("other-source", this.other);
    let key = document.getElementById("layer-key");
    if (!key) {
      key = document.createElement("div");
      key.id = "layer-key";
      document.getElementById("census-options").after(key);
    }
    key.hidden = !this.custom;
    key.replaceChildren();
    if (this.gap) {
      key.textContent = this.label + " is unavailable here.";
    } else if (this.extra) {
      const { credit, year, bins, colours, geography } = this.extra;
      key.textContent = [credit, year, geography].filter(Boolean).join(" · ");
      for (const [i, bin] of bins.entries()) {
        const line = document.createElement("div");
        const chip = document.createElement("span");
        chip.style.background = colours[i];
        line.append(chip, bin);
        key.append(line);
      }
      key.append("Clear areas · no data");
      areaCredit(key, this.extra, rc.countryCode);
    }
    return id === "pulotu" && !this.gap;
  },
  paint(map, enabled, before) {
    const id = "area-overlay";
    const active = enabled && this.extra;
    const key = active ? id + "-" + active.id : null;
    const old = map.getLayer(id)?.source;
    if (old === key) return;
    if (old) {
      map.removeLayer(id);
      map.removeSource(old);
    }
    if (!key || !map.getLayer(before)) return;
    if (!map.getSource(key)) map.addSource(key, {
      type: "raster", tileSize: 1024, maxzoom: 9,
      tiles: [new URL("../_shared/layers/", location.href).href + active.id + "/{z}/{x}-{y}.png"],
      attribution: active.credit
    });
    map.addLayer({ id, source: key, type: "raster",
      paint: { "raster-opacity": 0.8, "raster-fade-duration": 0 } }, before);
  },
  preview(target) {
    const fold = document.getElementById("census-fold");
    this.pending = target;
    fold.classList.toggle("preview-country", Boolean(target));
    fold.querySelector(".layer-country").textContent = target?.name || this.name;
    fold.title = target ? target.name + " · Layers off" : this.title;
  },
  caption(rc, fold) {
    const name = rc.title.split(" · ").at(-1);
    let country = fold.querySelector(".layer-country");
    if (!country) {
      country = document.createElement("span");
      country.className = "layer-country";
      fold.querySelector(".census-fold-text").prepend(country);
    }
    const prev = country.textContent;
    if (prev !== name) {
      country.textContent = name;
      if (prev && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        country.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 320 });
      }
    }
    const heading = document.getElementById("census-panel-heading");
    heading.classList.remove("sr-only");
    heading.textContent = name;
    fold.title = name + " · " + fold.title;
    this.name = name;
    this.title = fold.title;
    if (this.pending) this.preview(this.pending);
  }
};

window.PowCensus = { sources, areaRequest, metrics: CENSUS_METRICS_BASE, fetchCensusSummary, destination, validatePair, follow, syncControls };
})();
