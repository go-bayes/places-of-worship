// the public map's data-layer toggles, the comparison's way in and the
// pulotu panel away from its cultures, at laptop and phone size, signed out.
// the census switch in the top bar and the data maps pill's toggle at the
// bottom light their whole pill while the layer is on, carry a check and a
// pressed state, and stay in step; "Compare and more" opens with the
// comparison named for what it does; a view without pulotu cultures shows
// no counts and a button to the place's own data map; on a laptop the census
// switch keeps its place through a press and stays on the screen; the lit
// switch names the source on screen, Pulotu or the census. the basemap is the kit's
// stand-in; screenshots go to out/map-controls/
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LAPTOP, PHONE, SITE, guardedContext, launch } from "../lib/browser.mjs";

const OUT = join(process.env.POW_KIT_ROOT || process.cwd(), "tools/portal-kit/out/map-controls");
mkdirSync(OUT, { recursive: true });

async function openCountry(page, code, camera = "") {
  await page.goto(`${SITE}/apps/regions/${code}/${camera}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 30000, polling: 50 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  // a country page arms the data maps pill on the visitor's first press
  await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await page.waitForTimeout(600);
}

// the switch's state as a person and a screen reader meet it
function toggleState(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const cs = getComputedStyle(el);
    const fg = lum(rgb(cs.color));
    const bg = lum(rgb(cs.backgroundColor));
    const check = [...el.querySelectorAll("span")].find((s) => s.textContent === "✓");
    const box = el.getBoundingClientRect();
    return {
      pressed: el.getAttribute("aria-pressed"),
      visible: box.width > 0 && box.height > 0 && cs.display !== "none" && cs.visibility !== "hidden",
      background: cs.backgroundColor,
      contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
      checkShown: Boolean(check && !check.hidden && getComputedStyle(check).display !== "none"),
      height: box.height
    };
  }, selector);
}

function boxes(page, selectors) {
  return page.evaluate((sels) => sels.map((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || cs.display === "none" || cs.visibility === "hidden" || el.closest("[hidden]")) return null;
    return { sel, x: r.x, y: r.y, w: r.width, h: r.height };
  }).filter(Boolean), selectors);
}
const overlaps = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
function assertNoOverlap(list) {
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      assert.ok(!overlaps(list[i], list[j]), `${list[i].sel} overlaps ${list[j].sel}`);
    }
  }
}

for (const [size, options] of [["laptop", LAPTOP], ["phone", PHONE]]) {
  test(`map controls (${size}): the census switch at the top and the data pill's toggle light their whole pill while on, and stay in step`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      await openCountry(page, "nz");
      const top = "#census-switch";
      // a phone folds the data maps pill into one cell that opens the country
      // list, whose first row is the pill's own toggle
      const phone = Boolean(options.isMobile);
      const bottom = phone ? "#dm-lead" : "#datamaps-go";
      const openBottom = async () => {
        if (!phone) return;
        await page.locator("#datamaps-caret").click();
        await page.locator("#dm-lead").waitFor({ state: "visible", timeout: 5000 });
      };
      const closeBottom = async () => {
        if (phone && await page.locator("#dm-lead").isVisible().catch(() => false)) await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      };
      const bottomState = async () => {
        await openBottom();
        const s = await toggleState(page, bottom);
        if (phone) await page.screenshot({ path: join(OUT, `${size}-list-${s.pressed === "true" ? "on" : "off"}.png`) });
        await closeBottom();
        return s;
      };
      await page.waitForFunction(() => document.querySelector("#datamaps-go")?.getAttribute("aria-pressed") === "true", null, { timeout: 15000 });
      for (const sel of [top, bottom]) {
        const on = sel === bottom ? await bottomState() : await toggleState(page, sel);
        assert.ok(on && on.visible, `${sel} is not shown`);
        assert.equal(on.pressed, "true", `${sel} is not pressed while the layer is on`);
        assert.ok(on.checkShown, `${sel} carries no check while on`);
        assert.ok(on.contrast >= 4.5, `${sel} words on its lit face: ${on.contrast.toFixed(2)}:1`);
        assert.ok(on.height >= 44, `${sel} is ${on.height} px tall`);
      }
      // the switch sits at the top of the screen, above the map's middle
      const [topBox] = await boxes(page, [top]);
      assert.ok(topBox && topBox.y < 200, "the census switch is not in the top bar");
      await page.screenshot({ path: join(OUT, `${size}-on.png`) });
      const onFaces = [(await toggleState(page, top)).background, (await bottomState()).background];
      // the top switch turns the layer off: both pills go quiet together
      await page.locator(top).click();
      await page.waitForFunction(() => document.querySelector("#datamaps-go")?.getAttribute("aria-pressed") === "false", null, { timeout: 10000 });
      for (const [i, sel] of [top, bottom].entries()) {
        const off = sel === bottom ? await bottomState() : await toggleState(page, sel);
        assert.equal(off.pressed, "false", `${sel} still pressed after the layer went off`);
        assert.ok(!off.checkShown, `${sel} keeps its check while off`);
        assert.notEqual(off.background, onFaces[i], `${sel} stays lit while off`);
      }
      await page.screenshot({ path: join(OUT, `${size}-off.png`) });
      // the bottom toggle turns it on again: both light together
      await openBottom();
      await page.locator(bottom).click();
      await page.waitForFunction(() => document.querySelector("#census-switch")?.getAttribute("aria-pressed") === "true", null, { timeout: 10000 });
      assert.equal((await bottomState()).pressed, "true");
      // nothing in the top row or the bar overlaps
      const tops = await boxes(page, ["#global-back", "#counts-toggle", "#census-switch", "#census-select-area", "#census-fold", "#data-pill", "#wordmark", "#corner-reset"]);
      assertNoOverlap(tops);
      const bar = await boxes(page, ["#bottom-actions"]);
      for (const t of tops) for (const b of bar) assert.ok(!overlaps(t, b), `${t.sel} overlaps the bottom bar`);
      assert.deepEqual(record.errors, []);
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await browser.close();
    }
  });

  test(`map controls (${size}): the comparison is named for what it does, and "Compare and more" opens on a desktop`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      await openCountry(page, "nz", "#map=15/-41.2865/174.7762");
      // a desktop opens it; a phone keeps it folded, because open it takes the
      // summary sheet to its full height over the map
      const phone = Boolean(options.isMobile);
      assert.equal(await page.evaluate(() => document.getElementById("counts-more").open), !phone, "Compare and more's first state");
      await page.locator("#counts-toggle").click();
      await page.locator("#counts-more > summary").waitFor({ state: "visible", timeout: 15000 });
      await page.waitForTimeout(800);
      // how much of the screen the open summary takes, folded and open
      const share = () => page.evaluate(() => {
        const r = document.getElementById("counts").getBoundingClientRect();
        return Math.round(100 * (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / innerHeight);
      });
      if (phone) {
        const folded = await share();
        await page.screenshot({ path: join(OUT, `${size}-compare-folded.png`) });
        await page.locator("#counts-more > summary").click();
        const open = await share();
        console.log(`# ${size}: the summary takes ${folded} per cent of the screen's height with Compare and more folded, ${open} per cent open`);
        assert.ok(open > folded, "opening Compare and more does not change the sheet");
      } else {
        console.log(`# ${size}: the summary with Compare and more open takes ${await share()} per cent of the screen's height`);
      }
      const compare = page.locator('#countsPin [data-pin="pin"]');
      await compare.scrollIntoViewIfNeeded();
      await compare.waitFor({ state: "visible", timeout: 15000 });
      assert.equal((await compare.innerText()).trim(), "Compare this view with another");
      assert.equal(await page.locator("text=Pin this view").count(), 0);
      await page.screenshot({ path: join(OUT, `${size}-compare.png`) });
      const close = page.getByRole("button", { name: "Close places summary" });
      const pill = page.locator("#counts-toggle");
      const box = await close.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44);
      assert.ok(await close.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), "the close button stays reachable after scrolling");
      await close.click();
      assert.equal(await page.locator("#counts").isVisible(), false);
      assert.equal(await pill.getAttribute("aria-expanded"), "false");
      assert.equal(await page.evaluate(() => document.activeElement.id), "counts-toggle");
      await pill.click();
      assert.equal(await page.locator("#counts").isVisible(), true);
      assert.equal(await page.evaluate(() => document.activeElement.id), "counts-heading");
      await page.keyboard.press("Escape");
      assert.equal(await pill.getAttribute("aria-expanded"), "false");
      assert.equal(await page.evaluate(() => document.activeElement.id), "counts-toggle");
      assert.deepEqual(record.errors, []);
    } finally {
      await browser.close();
    }
  });

  test(`map controls (${size}): the pulotu panel shows no figures for a view without its cultures, and returns with the person's measure and time`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      await openCountry(page, "vu", "#map=7/-16.0/167.5");
      await page.evaluate(() => {
        const select = document.getElementById("censusSource");
        select.value = "pulotu";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForFunction(() => /Pulotu cultures:/.test(document.getElementById("census-legend-scale")?.textContent || ""), null, { timeout: 15000 });
      // the person moves to the post-contact time point
      await page.evaluate(() => {
        const slider = document.getElementById("census-slider");
        slider.value = "1";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const legend = () => page.evaluate(() => {
        const el = document.getElementById("census-legend-scale");
        return { text: el.textContent, counts: el.querySelectorAll(".pulotu-legend-count").length, notes: [...el.querySelectorAll(".census-legend-note")].map((n) => n.textContent) };
      });
      let now = await legend();
      assert.match(now.text, /Adoption of a world religion \(Post-contact\)/);
      assert.ok(now.counts > 0, "no counts over the cultures");
      // the time point's note is one complete sentence
      assert.match(now.notes[0], /^[A-Z][^.]*\.$/, `note: ${now.notes[0]}`);
      assert.doesNotMatch(now.text, /processes spanning/);
      // to wellington, where vanuatu has no cultures
      await page.evaluate(() => window.map.jumpTo({ center: [174.7762, -41.2865], zoom: 14 }));
      await page.waitForFunction(() => /No Pulotu cultures in this view/.test(document.getElementById("census-legend-scale")?.textContent || ""), null, { timeout: 10000 });
      await page.waitForTimeout(1500);
      now = await legend();
      assert.equal(now.counts, 0, "counts shown for a view without cultures");
      assert.doesNotMatch(now.text, /Present and/);
      // the data maps pill offers new zealand, and the panel points to it
      await page.waitForFunction(() => document.getElementById("datamaps-pill")?.classList.contains("offering"), null, { timeout: 10000 });
      await page.waitForFunction(() => /Open the New Zealand data map/.test(document.querySelector("#census-legend-scale .pulotu-empty-go")?.textContent || ""), null, { timeout: 10000 });
      now = await legend();
      assert.equal(now.counts, 0);
      // the panel names the place, not a control a phone does not show
      assert.match(now.text, /This view is in New Zealand, which has its own data map\./);
      assert.doesNotMatch(now.text, /at the bottom of the map/);
      await page.evaluate(() => { const fold = document.getElementById("census-fold"); if (fold && !fold.hidden) fold.click(); });
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(OUT, `${size}-pulotu-away.png`) });
      // back to vanuatu: pulotu with the same measure and time
      await page.evaluate(() => window.map.jumpTo({ center: [167.5, -16.0], zoom: 7 }));
      await page.waitForFunction(() => document.querySelectorAll("#census-legend-scale .pulotu-legend-count").length > 0, null, { timeout: 10000 });
      now = await legend();
      assert.match(now.text, /Adoption of a world religion \(Post-contact\)/);
      assert.equal(await page.evaluate(() => document.getElementById("censusSource").value), "pulotu");
      // away again: the panel's button opens new zealand's data map, on a
      // phone as on a laptop
      await page.evaluate(() => window.map.jumpTo({ center: [174.7762, -41.2865], zoom: 14 }));
      const go = page.locator("#census-legend-scale .pulotu-empty-go");
      await go.waitFor({ state: "attached", timeout: 10000 });
      if (!(await go.isVisible())) await page.evaluate(() => { const fold = document.getElementById("census-fold"); if (fold && !fold.hidden) fold.click(); });
      await go.scrollIntoViewIfNeeded();
      await go.waitFor({ state: "visible", timeout: 5000 });
      const goBox = await go.boundingBox();
      const width = await page.evaluate(() => innerWidth);
      assert.ok(goBox.x >= 0 && goBox.x + goBox.width <= width, "the button runs off the screen");
      assert.ok(goBox.height >= 44, `the button is ${goBox.height} px tall`);
      assert.deepEqual(record.errors, []);
      await go.click();
      await page.waitForURL(/\/apps\/regions\/nz\//, { timeout: 15000 });
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await browser.close();
    }
  });
  test(`map controls (${size}): the lit switch names the source on screen, Pulotu or the census, and its accessible name matches`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      const phone = Boolean(options.isMobile);
      // what the switch, the data pill and the data maps pill's toggle say,
      // to a person and to a screen reader
      const names = async () => {
        const read = await page.evaluate(() => {
          const sw = document.getElementById("census-switch");
          const go = document.getElementById("datamaps-go");
          return {
            text: sw.querySelector(".census-switch-text").textContent,
            swLabel: sw.getAttribute("aria-label"),
            pressed: sw.getAttribute("aria-pressed"),
            pill: document.querySelector("#census-toggle .census-label-long")?.textContent || "",
            go: go ? go.getAttribute("aria-label") : null
          };
        });
        read.accessible = await page.locator("#census-switch").ariaSnapshot();
        if (phone) {
          await page.locator("#datamaps-caret").click();
          await page.locator("#dm-lead").waitFor({ state: "visible", timeout: 5000 });
          read.lead = await page.locator("#dm-lead").ariaSnapshot();
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);
        }
        return read;
      };
      const expectSource = (read, code, source) => {
        assert.equal(read.text, `${source} data`, "the switch's words");
        // the switch's name comes from its words, with the check hidden
        assert.equal(read.swLabel, null);
        assert.match(read.accessible, new RegExp(`button "${source} data"`), `the switch's accessible name: ${read.accessible}`);
        assert.equal(read.pill, `Show ${source} Data`, "the data pill's words");
        const noun = source === "Pulotu" ? "Pulotu" : source.toLowerCase();
        assert.equal(read.go, `${code} Data: ${noun} data on the map`, "the data maps pill's toggle");
        if (phone) assert.match(read.lead, new RegExp(`${code} Data: ${noun} data on the map`), `the country list's first row: ${read.lead}`);
      };
      const setSource = (value) => page.evaluate((v) => {
        const select = document.getElementById("censusSource");
        select.value = v;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
      await openCountry(page, "vu", "#map=7/-16.0/167.5");
      await page.waitForFunction(() => document.querySelector("#datamaps-go")?.getAttribute("aria-pressed") === "true", null, { timeout: 15000 });
      expectSource(await names(), "VU", "Census");
      // pulotu chosen: the lit switch reads pulotu over pulotu's cultures
      await setSource("pulotu");
      await page.waitForFunction(() => /Pulotu cultures:/.test(document.getElementById("census-legend-scale")?.textContent || ""), null, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector("#census-switch .census-switch-text")?.textContent === "Pulotu data", null, { timeout: 5000 });
      const lit = await names();
      assert.equal(lit.pressed, "true");
      expectSource(lit, "VU", "Pulotu");
      await page.screenshot({ path: join(OUT, `${size}-switch-pulotu.png`) });
      // off and on again, it still names pulotu
      await page.locator("#census-switch").click();
      await page.waitForFunction(() => document.getElementById("census-switch")?.getAttribute("aria-pressed") === "false", null, { timeout: 10000 });
      assert.equal((await names()).text, "Pulotu data");
      await page.locator("#census-switch").click();
      await page.waitForFunction(() => document.getElementById("census-switch")?.getAttribute("aria-pressed") === "true", null, { timeout: 10000 });
      expectSource(await names(), "VU", "Pulotu");
      // back to the census: the switch names the census again
      await setSource("census");
      await page.waitForFunction(() => document.querySelector("#census-switch .census-switch-text")?.textContent === "Census data", null, { timeout: 10000 });
      expectSource(await names(), "VU", "Census");
      await page.screenshot({ path: join(OUT, `${size}-switch-census.png`) });
      // new zealand offers no pulotu source: the switch names the census
      await openCountry(page, "nz");
      await page.waitForFunction(() => document.querySelector("#datamaps-go")?.getAttribute("aria-pressed") === "true", null, { timeout: 15000 });
      expectSource(await names(), "NZ", "Census");
      assert.deepEqual(record.errors, []);
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await browser.close();
    }
  });
}

// the desktop census switch stays put through a press and on the screen, at
// laptop widths with new zealand's longest measure and geography in the row
for (const width of [1024, 1151, 1205, 1280, 1920]) {
  test(`map controls (laptop ${width} px): the census switch stays at one place through a press and on the screen with the longest labels`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, { ...LAPTOP, viewport: { width, height: 800 } });
      const page = await context.newPage();
      await openCountry(page, "nz");
      // the longest measure, then the longest geography it offers
      for (const id of ["censusMetric", "censusLevel"]) {
        await page.evaluate((sel) => {
          const select = document.getElementById(sel);
          const longest = [...select.options].filter((o) => !o.disabled).sort((a, b) => b.text.length - a.text.length)[0];
          select.value = longest.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }, id);
        await page.waitForTimeout(800);
      }
      const label = await page.evaluate(() => document.querySelector("#census-fold .census-fold-text")?.textContent || "");
      const place = () => page.evaluate(() => {
        const r = document.getElementById("census-switch").getBoundingClientRect();
        const w = document.getElementById("wordmark")?.getBoundingClientRect();
        return { x: r.x, right: r.right, y: r.y, w: r.width, h: r.height, screen: innerWidth, wordmark: w && w.width ? { x: w.x, y: w.y, bottom: w.bottom } : null };
      });
      const onScreen = (b, what) => {
        assert.ok(b.w > 0 && b.h >= 44, `${what}: the switch is not shown`);
        assert.ok(b.x >= 0 && b.right <= b.screen, `${what}: the switch runs off the screen (${Math.round(b.x)} to ${Math.round(b.right)} of ${b.screen}) with "${label}"`);
        if (b.wordmark && b.y < b.wordmark.bottom) assert.ok(b.right <= b.wordmark.x + 0.5, `${what}: the switch runs under the wordmark`);
      };
      const on = await place();
      onScreen(on, "on");
      await page.screenshot({ path: join(OUT, `laptop-${width}-switch-on.png`) });
      await page.locator("#census-switch").click();
      await page.waitForFunction(() => document.getElementById("census-switch")?.getAttribute("aria-pressed") === "false", null, { timeout: 10000 });
      await page.waitForTimeout(300);
      const off = await place();
      onScreen(off, "off");
      await page.screenshot({ path: join(OUT, `laptop-${width}-switch-off.png`) });
      // the pointer that pressed it is still over it
      assert.ok(Math.abs(off.x - on.x) <= 1 && Math.abs(off.right - on.right) <= 1 && Math.abs(off.y - on.y) <= 1, `the switch moved from x ${Math.round(on.x)} to x ${Math.round(off.x)}`);
      await page.locator("#census-switch").click();
      await page.waitForFunction(() => document.getElementById("census-switch")?.getAttribute("aria-pressed") === "true", null, { timeout: 10000 });
      await page.waitForTimeout(300);
      const again = await place();
      assert.ok(Math.abs(again.x - on.x) <= 1 && Math.abs(again.y - on.y) <= 1, `the switch moved back from x ${Math.round(off.x)} to x ${Math.round(again.x)}`);
      assert.deepEqual(record.errors, []);
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await browser.close();
    }
  });
}
