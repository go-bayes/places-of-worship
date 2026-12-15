// Exercise the shipped runtime with the real country products. Nothing
// outside the test server is needed, including accounts or paid imagery.
import assert from "node:assert/strict";
import test from "node:test";
import { LAPTOP, PHONE, TARGETS, guardedContext, launch } from "../lib/browser.mjs";
import { startServer } from "../lib/serve.mjs";

const engine = process.env.POW_KIT_BROWSER || "chromium";

async function withPage(size, signed, run) {
  const server = await startServer({ root: process.cwd(), port: 0, targets: TARGETS });
  const origin = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await launch(engine);
    const { context, record } = await guardedContext(browser, { ...size, serviceWorkers: "block", reducedMotion: "reduce" });
    await context.addInitScript((saved) => {
      localStorage.setItem("pow-au-onboard-dismissed", "1");
      localStorage.setItem("pow-us-onboard-dismissed", "1");
      if (saved) localStorage.setItem("powConvexAuth:v1", "test-only");
    }, signed);
    await context.route(/^https?:/, (route) => {
      const u = new URL(route.request().url());
      if (u.origin === origin) {
        if (u.pathname.endsWith("/panel/panel.js")) return route.fulfill({
          contentType: "application/javascript",
          body: 'export function start() { document.body.classList.add("pow-signed-in"); return null; }'
        });
        return route.continue();
      }
      if (u.hostname === "tiles.placemap.org") {
        return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
      }
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await run(page, origin);
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

async function withMap(size, signed, run) {
  await withPage(size, signed, async (page, origin) => {
    await page.goto(origin + "/apps/regions/au/");
    await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ && window.map.getLayer("nz-census-fill"));
    await page.keyboard.press("Shift");
    await page.waitForFunction(() => document.querySelector("#datamaps-go").getAttribute("aria-pressed") === "true");
    await page.evaluate(() => { window.originalMap = window.map; });
    await run(page);
  });
}

async function checkMexico(page) {
  await page.waitForFunction(() => location.pathname.endsWith("/mx/") &&
    window.map.getLayer("nz-census-fill") && window.map.loaded(), null, { timeout: 20000 });
  assert.match(await page.title(), /Mexico/);
  assert.equal(await page.locator("#census-panel-heading").textContent(), "Mexico");
  assert.match(await page.locator("#census-fold").getAttribute("title"), /2020 · Municipality/);
}

test("a desktop wheel zoom into Mexico switches the US census without a drag", async () => {
  await withPage(LAPTOP, false, async (page, origin) => {
    await page.goto(origin + "/apps/regions/us/#map=3.5/19.43/-99.13");
    await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ && window.map.getLayer("nz-census-fill"));
    await page.keyboard.press("Shift");
    assert.match(page.url(), /\/us\//);
    // a previous tap offers Belize until the visitor moves the map
    const offer = page.locator("#datamaps-go");
    await page.waitForFunction(() => document.getElementById("datamaps-go").href.includes("/mx/"));
    const point = await page.evaluate(() => window.map.project([-88.77, 17.25]));
    await page.mouse.click(point.x, point.y);
    assert.match(await offer.getAttribute("href"), /\/bz\//);
    // let the first isolated wheel tick take the delayed wheel path
    await page.waitForFunction(() => performance.now() > 500);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, -1000);
    await page.waitForFunction(() => window.map.getZoom() > 4 && !window.map.isMoving());
    await checkMexico(page);
  });
});

async function duringUSLoad(beforeRelease, afterRelease) {
  await withPage(LAPTOP, false, async (page, origin) => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/us/data/area_summary_county.columns.json", async route => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto(origin + "/apps/regions/us/#map=5/29.42/-98.49");
      await page.waitForFunction(() => window.map?.loaded() && document.querySelector("#census-follow")?.checked);
      await page.keyboard.press("Shift");
      await page.mouse.move(640, 650);
      await page.mouse.down();
      await page.mouse.move(669, 150, { steps: 12 });
      await page.waitForTimeout(200);
      await page.mouse.up();
      await page.waitForFunction(() => Math.abs(window.map.getCenter().lat - 19.43) < 0.5 && !window.map.isMoving());
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => Boolean(window.map.getLayer("nz-census-fill"))), false);
      await beforeRelease?.(page);
    } finally {
      release();
    }
    await afterRelease(page);
  });
}

test("a drag into Mexico while the US census loads takes effect when it finishes", async () => {
  await duringUSLoad(null, checkMexico);
});

test("an automatic move cancels a drag made while the census was loading", async () => {
  // stay in Mexico so a stale gesture would still switch the country
  await duringUSLoad(page => move(page, [-99.2, 19.4, 6], false), async page => {
    await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ && window.map.getLayer("nz-census-fill"));
    await page.waitForTimeout(1100);
    assert.match(page.url(), /\/us\//);
    assert.equal(await page.locator("#census-panel-heading").textContent(), "United States");
  });
});

const islands = [167.9, -16.3, 6];
const vila = [168.32, -17.74, 9];
const sydney = [151.2, -33.86, 9];
async function move(page, view, gesture = true) {
  await page.evaluate(({ view: [lng, lat, zoom], gesture }) => {
    window.map.jumpTo({ center: [lng, lat], zoom }, gesture ? { originalEvent: new Event("wheel") } : {});
  }, { view, gesture });
}

async function checkCountry(page, code, year, level) {
  await page.waitForFunction(({ code, year, level }) => {
    return location.pathname.endsWith("/" + code + "/") &&
      document.querySelector("#census-fold").title.includes(year + " · " + level) &&
      document.querySelector("#datamaps-go").getAttribute("aria-pressed") === "true" &&
      window.map.getLayer("nz-census-fill") && window.map.loaded();
  }, { code, year, level }, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.map === window.originalMap), true);
  assert.equal(await page.locator(".dm-cell-label").textContent(), code.toUpperCase() + " Data");
  assert.match(page.url(), new RegExp("d=religious_affiliation_percent:" + year));
}

for (const [profile, size, signed] of [["phone", PHONE, true], ["desktop", LAPTOP, false]]) {
  test("census follows the islands and returns in place on " + profile, { timeout: 90000 }, async () => {
    await withMap(size, signed, async page => {
      if (signed) await page.waitForSelector("body.pow-signed-in");
      await move(page, islands);
      await checkCountry(page, "vu", 2020, "Province");
      assert.match(await page.locator("#census-evidence-body").innerHTML(), /Vanuatu Bureau/);
      assert.equal(await page.evaluate(() => window.REGION_CONFIG.countryCode), "AU");
      assert.deepEqual(await page.evaluate(() => window.map.getCenter().toArray().map(v => +v.toFixed(3))), islands.slice(0, 2));
      await move(page, sydney);
      await checkCountry(page, "au", 2021, "SA2");
      await page.evaluate(() => document.getElementById("census-follow").click());
      await move(page, vila);
      await page.waitForTimeout(1000);
      assert.match(page.url(), /\/au\//);
      assert.match(await page.locator(".dm-cell-label").textContent(), /VU/);
      await page.evaluate(() => document.getElementById("census-follow").click());
      await checkCountry(page, "vu", 2020, "Province");
      await page.reload();
      await page.waitForFunction(() => window.REGION_CONFIG?.countryCode === "VU" && window.map?.getLayer?.("nz-census-fill"));
      assert.match(await page.locator("#census-fold").getAttribute("title"), /2020 · Province/);
    });
  });
}

test("programmatic moves, contributor work, failed loads and late responses leave the active census intact", { timeout: 90000 }, async () => {
  await withMap(LAPTOP, true, async page => {
    let count = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/vu/data/area_summary_adm1.json", async route => {
      count++;
      if (count === 1) return route.fulfill({ status: 503, body: "unavailable" });
      await gate;
      await route.continue().catch(() => {});
    });
    try {
      await move(page, vila, false);
      await page.waitForTimeout(900);
      await page.evaluate(() => Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true }));
      await move(page, islands);
      await page.waitForTimeout(950);
      await checkCountryAtHome(page);
      await page.evaluate(() => {
        delete navigator.connection;
        document.body.classList.add("br-open");
      });
      await move(page, sydney);
      await move(page, islands);
      await page.waitForTimeout(900);
      assert.equal(count, 0);
      await page.evaluate(() => document.body.classList.remove("br-open"));
      const failed = page.waitForResponse(r => r.status() === 503);
      await move(page, vila);
      await failed;
      await page.waitForTimeout(850);
      assert.equal(count, 1);
      await checkCountryAtHome(page);
      const waiting = page.waitForRequest("**/vu/data/area_summary_adm1.json");
      await move(page, islands);
      await waiting;
      await move(page, sydney);
      release();
      await page.waitForTimeout(1000);
      await checkCountry(page, "au", 2021, "SA2");
    } finally { release(); }
  });
});

async function checkCountryAtHome(page) {
  assert.match(page.url(), /\/au\//);
  assert.match(await page.locator("#census-fold").getAttribute("title"), /2021 · SA2/);
  assert.ok(await page.evaluate(() => Boolean(window.map.getLayer("nz-census-fill"))));
}

test("a slow style and background location fixes respect the chosen country and its history", { timeout: 90000 }, async () => {
  await withMap(PHONE, true, async page => {
    const dated = [];
    page.on("request", r => {
      if (r.url().endsWith("dated_places.geojson")) dated.push(new URL(r.url()).pathname);
    });
    let finish;
    const waiting = new Promise(resolve => { finish = resolve; });
    await page.route("**/local-style.json", async route => {
      await waiting;
      await route.fulfill({ json: { version: 8, sources: {}, layers: [] } });
    });
    try {
      const pair = page.waitForResponse("**/vu/data/area_summary_adm1.json");
      const style = page.waitForRequest("**/local-style.json");
      await page.evaluate(([lng, lat, zoom]) => {
        // Disarm the opening style's four-second fallback before holding
        // a separate test style open, even on a slow renderer.
        const select = document.getElementById("basemapSelect");
        select.value = "carto-light";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        window.map.jumpTo({ center: [lng, lat], zoom }, { originalEvent: new Event("wheel") });
        window.map.setStyle("/local-style.json", { diff: false });
      }, islands);
      await Promise.all([style, pair]);
      await page.waitForTimeout(850);
      assert.match(page.url(), /\/au\//);
    } finally { finish(); }
    await checkCountry(page, "vu", 2020, "Province");
    await page.evaluate(() => {
      const watch = window.map._controls.find(c => c instanceof window.maplibregl.GeolocateControl);
      watch._watchState = "BACKGROUND";
      watch.fire("geolocate", { coords: { longitude: 151.2, latitude: -33.86, accuracy: 50 } });
      watch._watchState = "OFF";
    });
    await checkCountry(page, "vu", 2020, "Province");
    await page.evaluate(() => {
      const slider = document.getElementById("census-slider");
      slider.value = Number(slider.max) - 1;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await checkCountry(page, "vu", 2009, "Province");
    assert.deepEqual(dated, []);
    await move(page, sydney);
    await checkCountry(page, "au", 2016, "SA2");
    await page.evaluate(() => {
      const points = document.getElementById("censusPoints");
      points.value = "period";
      points.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => window.map.getLayer("pow-dated-points"));
    assert.deepEqual(dated, ["/apps/regions/au/data/dated_places.geojson"]);
  });
});

test("country and layer names follow the committed view and restore a missing layer", { timeout: 90000 }, async () => {
  await withMap(PHONE, true, async page => {
    const toggle = page.locator("#census-switch");
    const fold = page.locator("#census-fold");
    const label = fold.locator(".layer-country");
    const choose = async id => {
      await fold.click();
      await page.selectOption("#censusSource", id);
      await page.locator("#census-close").click();
    };
    const waitName = name => page.waitForFunction(value =>
      document.querySelector(".layer-country")?.textContent === value, name);
    assert.equal(await label.innerText(), "Australia");
    await toggle.click();
    await move(page, islands);
    await waitName("Vanuatu");
    assert.match(page.url(), /\/au\//);
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    await toggle.click();
    await checkCountry(page, "vu", 2020, "Province");
    await choose("pulotu");
    await page.waitForFunction(() => document.querySelector("#census-fold").title.includes("Traditional"));
    await move(page, sydney);
    await waitName("Australia");
    assert.match(await fold.innerText(), /Pulotu.*Unavailable/);
    assert.doesNotMatch(page.url(), /[&#]d=/);
    assert.equal(await page.evaluate(() => window.map.getLayoutProperty("nz-census-fill", "visibility")), "none");
    await move(page, islands);
    await waitName("Vanuatu");
    assert.match(await fold.innerText(), /Pulotu.*Traditional/);
    await choose("census");
    await checkCountry(page, "vu", 2020, "Province");
  });
});

test("area maps load on demand and keep their own frame when the view changes", { timeout: 90000 }, async () => {
  await withMap(LAPTOP, false, async page => {
    const fold = page.locator("#census-fold");
    const tile = id => page.waitForFunction(key => performance.getEntriesByType("resource")
      .some(r => r.name.includes("/_shared/layers/" + key + "/") && r.decodedBodySize > 512), id);
    const drawn = () => page.evaluate(() => window.map.getLayer("area-overlay")?.source || null);
    const choose = async (id, words) => {
      await fold.click();
      await page.selectOption("#censusSource", id);
      await page.locator("#census-close").click();
      await tile(id);
      assert.equal(await drawn(), "area-overlay-" + id);
      assert.match(await fold.innerText(), words);
      assert.doesNotMatch(page.url(), /[&#]d=/);
    };
    await move(page, sydney);
    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
      .some(r => r.name.includes("/_shared/layers/"))), false);
    await page.evaluate(() => {
      window.layerErrors = [];
      document.addEventListener("securitypolicyviolation", event => {
        if (event.blockedURI.startsWith("data")) window.layerErrors.push(event.violatedDirective);
      });
      window.map.on("error", event => {
        if (event.sourceId?.startsWith("area-overlay")) window.layerErrors.push(event.error.message);
      });
    });
    await choose("disadvantage", /Disadvantage.*2021.*SA2/);
    // A pan offshore must replace the coastal image with a transparent tile.
    await move(page, [157, -31, 8], false);
    await page.waitForFunction(() => window.map.loaded() && performance.getEntriesByType("resource")
      .some(r => r.name.endsWith("/layers/empty.png")));
    assert.deepEqual(await page.evaluate(() => window.layerErrors), []);
    await page.selectOption("#censusPoints", "off");
    await move(page, [174.776, -41.28, 10]);
    await page.waitForFunction(() => location.pathname.endsWith("/nz/"));
    assert.equal(await drawn(), null);
    assert.match(await fold.innerText(), /Disadvantage.*Unavailable/);
    await choose("household", /Household income.*2023.*SA2/);
    assert.match(page.url(), /[&#]layer=household/);
    await choose("personal", /Personal income.*2023.*SA2/);
    await choose("unemployment", /Unemployment.*2023.*SA2/);
    assert.equal(await page.locator("#censusPoints").inputValue(), "off");
    await page.locator("#census-switch").click();
    assert.equal(await drawn(), null);
    await page.locator("#census-switch").click();
    await page.waitForFunction(() => window.map.getLayer("area-overlay"));
    assert.equal(await drawn(), "area-overlay-unemployment");
    await page.reload();
    await page.waitForFunction(() => window.map?.getLayer?.("area-overlay"));
    assert.equal(await drawn(), "area-overlay-unemployment");
  });
});

test("hiding layers during a deliberate crossing preserves the arrival", { timeout: 90000 }, async () => {
  await withMap(PHONE, false, async page => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const toggle = page.locator("#census-switch");
    const request = page.waitForRequest("**/vu/data/area_summary_adm1.json");
    await page.route("**/vu/data/area_summary_adm1.json", async route => {
      await gate;
      await route.continue().catch(() => {});
    }, { times: 1 });
    try {
      await move(page, islands);
      await request;
      await toggle.click();
      await page.waitForFunction(() => document.querySelector(".layer-country")?.textContent === "Vanuatu");
      assert.equal(await toggle.getAttribute("aria-pressed"), "false");
      assert.match(page.url(), /\/au\//);
    } finally {
      release();
    }
    await toggle.click();
    await checkCountry(page, "vu", 2020, "Province");
  });
});
