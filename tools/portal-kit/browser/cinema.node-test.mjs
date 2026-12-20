// Exercise the real map shell without requiring a platform video codec or remote tiles.
import assert from "node:assert/strict";
import test from "node:test";
import { guardedContext, launch, PHONE, SITE } from "../lib/browser.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

// deliver the final media event either during playback or between popstate and hashchange.
function endVideo(video, onBack) {
  function end() {
    Object.defineProperty(video, "ended", { configurable: true, value: true });
    try {
      video.dispatchEvent(new Event("ended"));
    } finally {
      delete video.ended;
    }
    if (onBack) window.endedBeforeChange = location.hash;
  }
  if (onBack) window.addEventListener("popstate", end, { once: true });
  else end();
}

test("cinema waits for a selection and can return from the destination", async () => {
  assertLocalBackend(SITE);
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, {
      ...PHONE, serviceWorkers: "block", reducedMotion: "reduce", timezoneId: "Asia/Kolkata"
    });
    const page = await context.newPage();
    let playerRequests = 0, programmeRequests = 0;
    await page.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(SITE).origin || url.pathname.endsWith(".mp4")) return route.abort();
      if ((url.pathname.endsWith("/cinema/player.js") && ++playerRequests === 1) ||
          (url.pathname.endsWith("/cinema/programme.js") && ++programmeRequests === 1)) {
        return route.fulfill({ status: 503, body: "Unavailable" });
      }
      return route.continue();
    });
    await page.goto(SITE + "/apps/global/#map=9/13.1629/75.8603");
    const cinema = page.getByRole("button", { name: "Cinema", exact: true });
    const camera = () => page.evaluate(() => [window.map.getCenter().lng, window.map.getCenter().lat, window.map.getZoom()]);
    assert.equal(await page.locator(".start-strip #cinema-start").innerText(), "Cinema");
    await cinema.click();
    const retry = page.locator('#cinema-start[aria-label="Retry Cinema"]:not([aria-busy])');
    await retry.click();
    await retry.click();
    const dialog = page.locator("#cinema");
    await dialog.waitFor();
    const before = await camera();
    assert.equal(await page.locator("[data-film]").count(), 48);
    const order = await page.locator("[data-film]").evaluateAll(els => els.map(el => el.dataset.film));
    assert.equal(new Set(order).size, 48);
    assert.deepEqual(order.slice(0, 7), ["world-01", "city-04", "al-noor", "kohekohe", "port-vila", "world-25", "world-02"]);
    assert.equal(await page.locator("#cinema-screen").isVisible(), false);
    await page.click("#cinema-credits");
    assert.ok(await page.locator("#cinema-list > details").evaluate(el => el.open));
    assert.match(await page.locator("#cinema-list > details").innerText(), /Sarah Rowlands Photography/);
    assert.equal(record.requests.some(r => r.url.endsWith(".mp4")), false);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await camera(), before);
    await page.click("#onboard-dismiss");
    await page.locator(".cinema-control #cinema-start").waitFor();
    await cinema.focus();
    for (const [viewport, parent] of [
      [{ width: 1280, height: 800 }, "#counts-bar"],
      [{ width: 667, height: 375 }, ".cinema-control"],
      [{ width: 568, height: 320 }, ".cinema-control"],
      [PHONE.viewport, ".cinema-control"]
    ]) {
      await page.setViewportSize(viewport);
      await page.locator(parent + " #cinema-start").waitFor();
      assert.equal(await cinema.innerText(), "Cinema");
      assert.ok(await cinema.evaluate(el => {
        const { left, right, top, bottom, height } = el.getBoundingClientRect();
        return document.activeElement === el && height >= 44 &&
          [left + 2, right - 2].every(x => [top + 2, bottom - 2].every(y =>
            el.contains(document.elementFromPoint(x, y))));
      }), "Cinema is focused and unobstructed at " + viewport.width);
    }
    await cinema.click();
    await page.click('[data-film="port-vila"]');
    await page.waitForSelector("#cinema-screen p:not(:empty)");
    await page.click("#cinema-skip");
    await dialog.waitFor({ state: "hidden" });
    const [lon, lat] = await camera();
    assert.ok(Math.abs(lon - 168.315158) < 0.00001);
    assert.ok(Math.abs(lat + 17.734645) < 0.00001);
    await page.click("#film-list");
    await page.click("#cinema-return");
    await dialog.waitFor({ state: "hidden" });
    const restored = await camera();
    assert.ok(restored.every((value, i) => Math.abs(value - before[i]) < 0.00001));
    await cinema.click();
    await page.click('[data-film="al-noor"]');
    assert.equal(await page.locator("#cinema-list").isVisible(), false);
    await page.click("#cinema-skip");
    await dialog.waitFor({ state: "hidden" });
    const city = await camera();
    assert.ok(Math.abs(city[0] - 172.63) < .00001 && Math.abs(city[1] + 43.53) < .00001);
    assert.equal(await page.locator(".film-pin.area").count(), 1);
    await page.evaluate(() => window.map.resize());
    assert.ok(await page.locator("#cinema-undo").isVisible());
    await page.click("#film-list");
    assert.ok(await page.locator("#cinema-return").isVisible());
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.click("#film-list");
    await page.click('[data-film="kohekohe"]');
    await page.click("#cinema-skip");
    await dialog.waitFor({ state: "hidden" });
    const peninsula = await camera();
    assert.ok(Math.abs(peninsula[0] - 174.63) < .00001 && Math.abs(peninsula[1] + 37.13) < .00001);
    await page.click("#film-list");
    await page.click("#cinema-return");
    await dialog.waitFor({ state: "hidden" });
    assert.ok((await camera()).every((v, i) => Math.abs(v - before[i]) < .00001));
    // A map move can happen before the browser dispatches the dialog close event.
    await cinema.click();
    await page.click('[data-film="knox"]');
    await dialog.evaluate(el => {
      const observer = new MutationObserver(() => {
        if (el.open) return;
        observer.disconnect();
        window.map.jumpTo({ center: [171, -44], zoom: 8 });
      });
      observer.observe(el, { attributes: true, attributeFilter: ["open"] });
    });
    await page.click("#cinema-skip");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(Math.abs((await camera())[0] - 171) < .00001);
    await page.click("#film-list");
    assert.ok(await page.locator("#cinema-return").isVisible());
    await page.click("#cinema-return");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(playerRequests, 3);
    assert.equal(programmeRequests, 2);
    assert.equal(await dialog.count(), 1);
    const videos = () => record.requests.filter(r => r.url.endsWith(".mp4")).length;
    const beforeExplore = videos();
    await cinema.click();
    const search = page.locator("#cinema-query");
    await search.fill("Ronchamp");
    assert.equal(await page.locator(".film:visible").getAttribute("data-place-id"), "FR-94-28-30341");
    await search.fill("");
    assert.match(await page.locator('[data-film="world-01"] img').getAttribute("src"), /20261218-e\/world-01-cover\.jpg$/);
    assert.match(await page.locator('[data-film="world-25"] img').getAttribute("src"), /20261218-g\/world-25-cover\.jpg$/);
    assert.match(await page.locator('[data-film="world-02"] img').getAttribute("src"), /20261218-d\/world-02-cover\.jpg$/);
    await search.fill("AQ-13-53-81217");
    assert.ok(await page.locator('[data-film="world-02"]').isVisible());
    for (const term of ["Sagrario", "91895", "MX-21-26-9189", "MX- Sagrario", "Mexico City Sagrario",
      "Mexico City Metropolitan", "Mexico City Cathedral", "Mexico Metropolitan", "Mexico Metropolitan Cath",
      "Mexico City Cath", "Mexico City 91895", "Mexico City MX-21-26-9189", "Mexico City Metropolitan Cathedral", "MX-21-26-9189 Mexico"]) {
      await search.fill(term);
      assert.equal(await page.locator('[data-film="mexico"]').evaluate(el => el.closest(".film").dataset.placeId), "MX-21-26-91895");
    }
    for (const term of ["the causeways", "festivals in the sacred precinct", "Mexico City Mayor", "Mexico City Templo", "Mexico City 57092", "Mexico City Templo Mayor", "MX-01-58-5709 Mexico City"]) {
      await search.fill(term);
      assert.equal(await page.locator('[data-film="mexico"]').evaluate(el => el.closest(".film").dataset.placeId), "MX-01-58-57092");
    }
    await search.fill("MX-01-58-57092");
    assert.equal(await page.locator(".film:visible").getAttribute("data-place-id"), "MX-01-58-57092");
    await search.fill("MX-21-26-91895");
    const sagrario = page.locator('.film[data-place-id="MX-21-26-91895"]');
    const detail = await sagrario.locator('[data-film] > small').first().textContent();
    assert.ok((await sagrario.locator(".read-history").getAttribute("aria-label")).endsWith(detail));
    assert.ok((await sagrario.locator(".explore").getAttribute("aria-label")).endsWith(detail));
    assert.equal(await page.locator(".film:visible").getAttribute("data-place-id"), "MX-21-26-91895");
    await page.click('[data-explore="mexico"]');
    assert.match(page.url(), /cinema=MX-21-26-91895/);
    await page.click("#cinema-undo");
    await cinema.click();
    for (const [number, film] of [["JM-56-94-62052", "pacific-357"], ["US-95-12-04868", "pacific-1005"]]) {
      await search.fill(number);
      assert.ok(await page.locator('[data-film="' + film + '"]').isVisible());
    }
    await search.fill("Wellington");
    for (const id of ["city-04","wellington-01","wellington-02","wellington-03","wellington-04"]) {
      assert.ok(await page.locator('[data-film="' + id + '"]').isVisible());
    }
    await search.fill("Georgia");
    assert.ok(await page.locator('[data-film="pacific-560"]').isVisible());
    await search.fill("GE-");
    assert.equal(await page.locator('[data-film="pacific-560"]').count(), 0);
    await search.fill("Paraparaumu");
    assert.equal(await page.locator(".film:visible").count(), 1);
    await page.click('[data-explore="city-04"]');
    assert.match(page.url(), /cinema=NZ-33-64-58611/);
    await page.click(".film-history");
    assert.match(await page.innerText("#film-reader"), /Paraparaumu/);
    await page.click("#film-reader button");
    await page.click("#cinema-undo");
    await cinema.click();
    await search.fill("TH-47-06-08470");
    assert.ok(await page.locator('[data-film="bangkok"]').isVisible());
    await search.fill("Kohekohe Church");
    assert.equal(await page.locator(".film:visible").count(), 1);
    await search.fill("");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state:"hidden" });
    const ids = new Set();
    for (const [film, way] of Object.entries({
      knox: "632074828", belur: "365150042", "port-vila": "319762684",
      kohekohe: null, "al-noor": null, linwood: null
    })) {
      await cinema.click();
      if (film === "knox") {
        await page.evaluate(() => history.replaceState(null, "", "#place=way/632074828&pl%61ce=way/42"));
      }
      await page.click('[data-explore="' + film + '"]');
      assert.ok(!new URLSearchParams(new URL(page.url()).hash.slice(1)).has("place"));
      const credit = page.locator(".maplibregl-ctrl-attrib-button");
      assert.ok(await credit.isVisible(), "Map credits visible over " + film);
      if (film === "knox") {
        if (await credit.getAttribute("aria-expanded") === "true") await credit.click();
        await credit.click({ timeout: 4000 });
        const credits = page.locator(".maplibregl-ctrl-attrib-inner");
        await credits.waitFor();
        assert.ok(await page.locator("#film-area").isHidden());
        await credit.click({ timeout: 4000 });
        await credits.waitFor({ state: "hidden" });
        assert.ok(await page.locator("#film-area").isVisible());
        await page.setViewportSize({ width: 320, height: 400 });
        await credit.click({ trial: true, timeout: 4000 });
        assert.ok(await page.locator("#film-area h2").evaluate(el => el.clientWidth > 100));
        await page.click(".film-history");
        await page.setViewportSize({ width: 812, height: 375 });
        assert.match(await page.innerText("#film-reader"), /21 December 2014/);
        await page.keyboard.press("Escape");
        await page.waitForSelector("#film-reader", { state: "hidden" });
        await page.setViewportSize(PHONE.viewport);
      }
      const key = await page.locator(".film-pin").getAttribute("data-place-id");
      assert.match(key, /^[A-Z]{2}-[0-9]{2}-[0-9]{2}-[0-9]{5}$/);
      ids.add(key);
      assert.ok(page.url().includes("cinema=" + key));
      assert.equal(await page.locator(".film-pin.area").count(), way ? 0 : 1);
      assert.equal(await page.locator(".film-record").count(), way ? 1 : 0);
      if (way) assert.ok((await page.locator(".film-record").getAttribute("href")).endsWith("&place=way/" + way));
      if (!way) {
        await page.evaluate(() => window.map.jumpTo({ zoom: 17 }));
        assert.equal(await page.locator(".film-pin").isVisible(), false);
        await page.evaluate(() => window.map.jumpTo({ zoom: 9 }));
      }
      await page.click("#film-area > button:first-child");
      await page.click(".film-pin");
      await page.locator("#film-area").waitFor();
      assert.equal(await page.locator("[data-watch]").getAttribute("data-watch"), film);
      assert.equal(await page.locator(".film-actions a").getAttribute("href"), "/apps/global/#cinema=" + key);
      if (film === "kohekohe") {
        await page.click("#film-area > button:last-child");
        const copy = page.locator("#film-evidence [readonly]");
        assert.equal(await copy.isVisible(), false);
        await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
        await page.fill("#film-evidence textarea:not([readonly])", "Test note");
        await page.click('#film-evidence [type="button"]');
        assert.ok((await copy.inputValue()).includes(key));
        assert.ok((await copy.inputValue()).endsWith("Test note"));
        await page.keyboard.press("Escape");
      }
      if (film === "linwood") {
        await page.reload();
        await page.locator("#film-area").waitFor();
        assert.equal(await page.locator("[data-watch]").getAttribute("data-watch"), film);
      }
      await page.click("#cinema-undo");
      assert.ok(!page.url().includes("cinema="));
    }
    assert.equal(ids.size, 6);
    assert.equal(videos(), beforeExplore);
    for (const [film, key, precision] of [
      ["mexico", "MX-01-58-57092", "place"], ["istanbul", "TR-66-71-81216", "place"],
      ["ise", "JP-58-69-07498", "area"], ["osogbo", "NG-93-67-45105", "area"],
      ["salvador", "BR-66-76-47161", "area"]
    ]) {
      await cinema.click();
      await search.fill(key);
      await page.click('[data-explore="' + film + '"]');
      await page.waitForSelector('.film-pin.' + precision + '[data-place-id="' + key + '"]');
      assert.equal(await page.locator(".film-record").count(), 0);
      assert.equal((await page.innerText("#film-area")).includes("Area only"), precision === "area");
      await page.click("#film-area > .film-history");
      assert.ok(await page.locator("#film-reader a").count() >= 3);
      await page.keyboard.press("Escape");
      await page.click("#cinema-undo");
    }
    assert.equal(videos(), beforeExplore);
    await cinema.click();
    await search.fill("");
    await page.click('[data-explore="mexico"]');
    await page.click(".film-actions .film-history");
    const cathedral = '.film-pin[data-place-id="MX-21-26-91895"]';
    await page.waitForSelector(cathedral);
    await page.reload();
    await page.waitForSelector(cathedral);
    await page.click("#film-area > .film-history");
    assert.match(await page.innerText("#film-reader"), /prayers for rain/);
    await page.keyboard.press("Escape");
    await page.click('[data-watch="mexico"]');
    assert.match(await page.locator("#cinema video").getAttribute("src"), /20261216-b\/mexico-small\.mp4$/);
    await page.click("#cinema-skip");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForSelector(cathedral);
    await page.click(".film-actions .film-history");
    await page.waitForSelector('.film-pin[data-place-id="MX-01-58-57092"]');
    await page.click("#cinema-undo");
    // A neighbouring way or a node bearing the same number must never inherit a film.
    for (const ref of ["way/632074829", "node/632074828", "way/632074828"]) {
      await page.evaluate(value => {
        const card = document.createElement("div");
        card.className = "place-card-popup";
        card.innerHTML = '<div class="card-scroll"><button data-share-place="' + value + '">Share</button></div>';
        window.map.getContainer().append(card);
      }, ref);
      assert.equal(await page.locator(".cinema-from-dot").count(), ref === "way/632074828" ? 1 : 0);
      await page.locator(".place-card-popup").evaluate(el => el.remove());
    }
    // neither history entry has a cinema link. traversal must still beat a stale ending.
    await page.evaluate(() => {
      history.replaceState(history.state, "", "#map=7/13/75");
      history.pushState(history.state, "", "#map=8/14/76");
    });
    await cinema.click();
    await page.click('[data-film="belur"]');
    await page.locator("#cinema video").evaluate(endVideo, true);
    await page.goBack();
    const earlierMap = await page.evaluate(() => window.endedBeforeChange);
    assert.equal(new URLSearchParams(earlierMap.slice(1)).get("map"), "7/13/75");
    assert.ok(!earlierMap.includes("cinema="));
    await dialog.waitFor({ state: "hidden", timeout: 4000 });
    assert.equal(await page.locator("#cinema video").getAttribute("src"), null);
    assert.equal(await page.locator(".film-pin").count(), 0);
    // back after the notes have opened must also dismiss the completed arrival.
    const start = page.url();
    assert.ok(!start.includes("cinema="));
    await page.evaluate(() => { location.hash = "cinema=IN-71-39-44297"; });
    const belurPin = page.locator('.film-pin[data-place-id="IN-71-39-44297"]');
    await belurPin.waitFor({ state: "attached" });
    await page.locator("#film-area").waitFor();
    const belurDraft = page.locator("#film-evidence textarea:not([readonly])");
    await page.click("#film-area > button:last-child");
    await belurDraft.fill("Belur evidence");
    await page.goBack();
    await page.locator("#film-area").waitFor({ state: "hidden", timeout: 4000 });
    assert.equal(await page.locator(".film-pin").count(), 0);
    assert.equal(await page.locator("#film-nav").isVisible(), false);
    assert.equal(await page.locator("#cinema-return").getAttribute("hidden"), "");
    assert.ok(!new URLSearchParams(new URL(page.url()).hash.slice(1)).has("cinema"));
    assert.equal(await belurDraft.isVisible(), false);
    assert.ok(await page.evaluate(() => document.activeElement !== document.body), "focus fell out of the map");
    await page.goForward();
    await belurPin.waitFor({ state: "attached" });
    await page.locator("#film-area").waitFor();
    await page.click("#film-area > button:last-child");
    assert.equal(await belurDraft.inputValue(), "Belur evidence");
    await page.keyboard.press("Escape");
    // going back during playback must also cancel an ending already in the event queue.
    await page.click('[data-watch="belur"]');
    const playing = page.locator("#cinema video");
    assert.ok(await playing.getAttribute("src"));
    await playing.evaluate(endVideo, true);
    await page.goBack();
    assert.ok(await page.evaluate(() => typeof window.endedBeforeChange === "string" && !window.endedBeforeChange.includes("cinema=")));
    await page.locator("#film-area").waitFor({ state: "hidden", timeout: 4000 });
    assert.equal(await playing.getAttribute("src"), null);
    assert.equal(await dialog.isVisible(), false);
    await playing.evaluate(endVideo);
    assert.equal(await page.locator(".film-pin").count(), 0);
    assert.ok(!page.url().includes("cinema="));
    // a delayed map callback from the old film must leave a reopened player alone.
    await page.goForward();
    await belurPin.waitFor({ state: "attached" });
    await page.click('[data-watch="belur"]');
    await page.evaluate(() => {
      const map = window.map;
      const { loaded, on } = map;
      // hold the matching fallback callback as well, even on slow runners.
      const schedule = window.setTimeout;
      window.setTimeout = function (fn, ms, ...args) {
        if (ms !== 1800) return schedule(fn, ms, ...args);
        window.arrivalTimeout = fn;
        return 0;
      };
      map.loaded = () => false;
      map.on = function (event, ...args) {
        if (event !== "idle") return on.call(this, event, ...args);
        window.releaseArrival = args[0];
        return this;
      };
      try {
        document.getElementById("cinema-skip").click();
      } finally {
        window.setTimeout = schedule;
        map.loaded = loaded;
        map.on = on;
      }
    });
    assert.equal(await page.evaluate(() => typeof window.releaseArrival), "function");
    assert.ok(await page.evaluate(() => window.releaseArrival === window.arrivalTimeout));
    await page.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 4000 });
    await cinema.click();
    await page.click('[data-film="knox"]');
    const reopened = await playing.getAttribute("src");
    assert.ok(reopened);
    await page.evaluate(() => {
      window.releaseArrival();
      delete window.releaseArrival;
      delete window.arrivalTimeout;
    });
    assert.ok(await dialog.isVisible(), "late map readiness closed the next film");
    assert.equal(await playing.getAttribute("src"), reopened);
    assert.equal(await page.locator(".film-pin").count(), 0);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    // pause the real fade to exercise back while the animation is still running.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goForward();
    await belurPin.waitFor({ state: "attached" });
    await page.click('[data-watch="belur"]');
    await dialog.evaluate(el => {
      const { map } = window;
      const loaded = map.loaded;
      map.loaded = () => true;
      try {
        document.getElementById("cinema-skip").click();
        window.arrivalFade = el.getAnimations().find(a => a.effect.getKeyframes().some(k => k.opacity === "0"));
        window.arrivalFade.pause();
      } finally {
        map.loaded = loaded;
      }
    });
    await page.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 4000 });
    assert.equal(await page.evaluate(() => {
      const state = window.arrivalFade.playState;
      delete window.arrivalFade;
      return state;
    }), "idle");
    assert.equal(await page.locator(".film-pin").count(), 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // a map control can replace the address without dispatching a hashchange.
    await page.goForward();
    await belurPin.waitFor({ state: "attached" });
    await page.click('[data-watch="belur"]');
    for (const action of ["ended", "skip"]) {
      await page.evaluate(() => history.replaceState(history.state, "", "#map=7/13/75"));
      if (action === "ended") await playing.evaluate(endVideo);
      else await page.click("#cinema-skip");
      await dialog.waitFor({ state: "hidden", timeout: 4500 });
      await belurPin.waitFor({ state: "attached" });
      assert.ok(page.url().includes("cinema="));
      if (action === "ended") await page.click('[data-watch="belur"]');
    }
    await page.click("#cinema-undo");
    // back or a competing card during the wait for tiles must win over the film.
    for (const action of ["back", "card"]) {
      await cinema.click();
      await page.click('[data-film="knox"]');
      await page.evaluate(action => {
        const map = window.map;
        const loaded = map.loaded;
        map.loaded = () => false;
        document.getElementById("cinema-skip").click();
        map.loaded = loaded;
        if (action === "back") history.replaceState(null, "", "#map=7/13/75");
        else {
          const card = document.createElement("div");
          card.className = "place-card-popup";
          map.getContainer().append(card);
        }
      }, action);
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.locator(".film-pin").count(), 0);
      assert.equal(await page.locator("#film-area").isVisible(), false);
      assert.ok(!page.url().includes("cinema="));
      await page.locator(".place-card-popup").evaluateAll(els => els.forEach(el => el.remove()));
      await page.click("#cinema-undo");
    }
    // A returning visitor can have old cached HTML and a fresh player module.
    await page.route(url => url.pathname === "/apps/global/" && url.origin === new URL(SITE).origin, async route => {
      const response = await route.fetch();
      const html = await response.text();
      const old = html.replace(/; media-src [^"]+/, "");
      assert.notEqual(old, html);
      await route.fulfill({ response, body: old });
    }, { times: 1 });
    await page.reload();
    await cinema.click();
    await dialog.waitFor();
    assert.deepEqual(await page.locator("[data-film]").evaluateAll(els => els.map(el => el.dataset.film)), ["belur", "port-vila"]);
    assert.match(await dialog.innerText(), /Reload the map/);
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    await page.evaluate(() => { location.hash = "cinema=MX-21-26-91895"; });
    await page.waitForSelector(cathedral);
    assert.equal(await page.locator("[data-watch]").count(), 0);
    assert.match(await page.innerText("#film-area"), /Reload the map/);
    await page.click("#cinema-undo");
    await page.reload();
    await cinema.click();
    await dialog.waitFor();
    assert.equal(await page.locator("[data-film]").count(), 48);
    // Navigating away during a delayed import must cancel the pending destination.
    const key = [...ids][0];
    for (const action of ["card", "replace", "hash", "manual"]) {
      let resume;
      const gate = new Promise(resolve => { resume = resolve; });
      await page.route("**/cinema/player.js*", async route => {
        await gate;
        await route.continue();
      }, { times: 1 });
      const request = page.waitForRequest("**/cinema/player.js*");
      const target = action === "manual" ? "" : "#cinema=" + key;
      await page.goto(SITE + "/apps/global/?" + action + target);
      if (action === "manual") await cinema.click();
      await request;
      if (action === "card" || action === "manual") await page.evaluate(() => {
        const card = document.createElement("div");
        card.className = "place-card-popup";
        window.map.getContainer().append(card);
      });
      else if (action === "replace") await page.evaluate(() => history.replaceState(null, "", "#map=7/13/75"));
      else await page.evaluate(() => new Promise(resolve => {
        window.addEventListener("hashchange", () => resolve(true), { once: true });
        location.hash = "map=7/13/75";
      }));
      resume();
      await page.waitForSelector("#cinema-start:not([aria-busy])");
      assert.equal(await page.locator(".film-pin").count(), 0);
      assert.equal(await dialog.isVisible(), false);
    }
    // A failed arrival must not disable the next visit.
    await cinema.click();
    await page.evaluate(() => {
      const jump = window.map.jumpTo;
      window.map.jumpTo = function () {
        this.jumpTo = jump;
        throw new Error("Interrupted map change");
      };
    });
    await page.click('[data-explore="knox"]');
    await page.click("#film-list");
    await page.click('[data-explore="belur"]');
    await page.locator("#film-area").waitFor();
    await page.click("#cinema-undo");
    // An older launcher cannot recognise the link until the visitor opens
    // Cinema. Serve that launcher's place table and version, then let the
    // actual button load the new player with its separate, current controller.
    await page.route(url => url.origin === new URL(SITE).origin && url.pathname === "/apps/global/cinema/control.js", async route => {
      const response = await route.fetch();
      const source = await response.text();
      const previous = source.split("\n").filter(line => !line.includes('"films": ["world-')).join("\n")
        .replace(/return !params\.has\("place"\) && key && .+/, 'return !params.has("place") && key && Object.hasOwn(places, key) ? key : null;')
        .replace(/player\.js\?v=\w+/, "player.js?v=20261217cc")
        .replace(/button\.dataset\.placeLinks = "\w+"/, 'button.dataset.placeLinks = "20261217cc"');
      assert.ok(!previous.includes("FR-94-28-30341"));
      await route.fulfill({ response, body: previous });
    }, { times: 1 });
    await page.route(url => url.origin === new URL(SITE).origin && url.pathname === "/apps/global/cinema/player.js" &&
      url.search === "?v=20261217cc", async route => {
      const response = await route.fetch();
      const source = await response.text();
      // Keep the fresh controller out of the cached controller's module slot.
      await route.fulfill({ response, body: source.replace("./control.js?v=", "./control.js?current&v=") });
    }, { times: 1 });
    await page.goto(SITE + "/apps/global/?cities#cinema=FR-94-28-30341");
    await page.locator('#cinema-start[data-place-links="20261217cc"]').waitFor();
    assert.equal(await page.locator("#cinema").count(), 0);
    await page.click("#cinema-start");
    await page.locator('.film-pin[data-place-id="FR-94-28-30341"]').waitFor({ state: "attached" });
    assert.equal(await dialog.isVisible(), false);
    // A cached launcher can install the button before it requests a current player.
    await page.addInitScript(() => {
      window.addEventListener("DOMContentLoaded", () => {
        if (document.getElementById("cinema-start")) return;
        const button = document.createElement("button");
        button.id = "cinema-start";
        document.body.append(button);
      });
    });
    await page.goto(SITE + "/apps/global/?legacy#cinema=" + key);
    await page.evaluate(async () => {
      const player = await import("./cinema/player.js?v=old");
      player.openCinema();
    });
    await page.locator("#film-area").waitFor();
    assert.equal(await page.locator("#cinema-start").count(), 1);
    assert.equal(await page.locator(".film-pin").getAttribute("data-place-id"), key);
    // A December launcher cannot recognise the new IDs until the visitor opens Cinema.
    await page.goto(SITE + "/apps/global/?world#cinema=NZ-33-64-58611~wellington-03");
    await page.evaluate(async () => {
      document.getElementById("cinema-start").dataset.placeLinks = "20261218ga";
      const player = await import("./cinema/player.js?v=20261218ga");
      player.openCinema();
    });
    await page.locator('.film-pin[data-place-id="NZ-33-64-58611"]').waitFor({state:"attached"});
    assert.match(await page.innerText("#film-area"), /Abraham Hort/);
    await page.evaluate(() => { location.hash = "cinema=US-49-56-59528"; });
    await page.locator('.film-pin[data-place-id="US-49-56-59528"]').waitFor({state:"attached"});
    assert.equal(await dialog.isVisible(), false);
    // The previous launcher already claimed the old links.
    await page.addInitScript(() => {
      window.addEventListener("DOMContentLoaded", () => {
        const button = document.getElementById("cinema-start") || document.createElement("button");
        button.id = "cinema-start";
        button.dataset.placeLinks = "true";
        if (!button.isConnected) document.body.append(button);
      });
    });
    await page.goto(SITE + "/apps/global/?upgrade#cinema=MX-21-26-91895");
    await page.evaluate(async () => {
      const player = await import("./cinema/player.js?v=upgrade");
      player.openCinema();
    });
    await page.waitForSelector(cathedral);
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(record.errors.filter(e => e.kind === "page"), []);
  } finally {
    await browser.close();
  }
});

test("the world programme loads only on demand and sends each film to its own notes", async () => {
  assertLocalBackend(SITE);
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, {
      ...PHONE, serviceWorkers: "block", reducedMotion: "reduce"
    });
    const page = await context.newPage();
    let retry = true;
    let failCatalogue = false;
    await page.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(SITE).origin || url.pathname.endsWith(".mp4")) return route.abort();
      if (failCatalogue && url.pathname.endsWith("/index.json") && url.pathname.includes("/cinema/library/"))
        return route.fulfill({status:503, body:"Unavailable"});
      if (retry && /\/library\/[^/]+\/credits-\d+\.json$/.test(url.pathname)) {
        retry = false;
        return route.fulfill({status:503, body:"Unavailable"});
      }
      return route.continue();
    });
    const films = () => record.requests.filter(r => r.url.endsWith(".mp4"));
    const library = () => record.requests.filter(r => r.url.includes("/cinema/library/"));
    const open = page.locator("#cinema-start");
    const query = page.locator("#cinema-query");
    await page.goto(SITE + "/apps/global/");
    await open.waitFor();
    assert.deepEqual(library(), []);
    const catalogue = page.waitForResponse(r => /\/cinema\/library\/[^/]+\/index\.json$/.test(new URL(r.url()).pathname));
    await open.click();
    await query.waitFor();
    assert.equal(library().length, 1);
    const rows = new Map((await (await catalogue).json()).map(row => [row.key, row]));
    // this temple shares a wall with the next one. rounding would select the wrong site.
    const martial = rows.get("TW-44-98-58530");
    assert.equal(martial.asset, "pacific-2239-b");
    assert.deepEqual(martial.center, [120.20209, 22.99674]);
    // the first photograph can show a previous address.
    for (const [key, address] of [
      ["TW-04-86-77871", "Jianjun Road"], ["TW-24-47-35305", "Dadun South Road"],
      ["WS-64-23-05716", "Tiʻapapata"], ["US-27-27-97879", "Ford Road"]
    ]) assert.ok(rows.get(key).lead.includes(address), key);
    for (const key of ["TW-04-86-77871", "TW-24-47-35305"]) {
      assert.doesNotMatch(rows.get(key).scenes[0][1], /this address/);
    }
    assert.match(rows.get("TW-12-02-27336").lead, /Kobe.*Taomi/);
    assert.match(rows.get("DE-09-06-44878").lead, /1968.*2017/);
    // a rounded area can cover an entire neighbourhood.
    for (const { id, precision, center } of rows.values()) {
      if (precision === "place") assert.ok(center.some(x => x !== Number(x.toFixed(2))), id);
    }
    // large temple groups can have separate sites kilometres apart.
    for (const [id, lon, lat] of [
      ["MN-10-52-28884", 106.9206, 47.92753],
      ["IN-04-22-47628", 85.44453, 25.00452],
      ["CN-26-18-94896", 105.794066, 29.75437],
      ["IN-57-31-23302", 74.867414, 31.627224],
      ["BR-93-42-93514", -48.504773, -1.456096],
      ["UA-40-15-23663", 24.034657, 49.841457]
    ]) {
      const { center, precision } = rows.get(id);
      assert.equal(precision, "place");
      assert.ok(Math.abs(center[0] - lon) < .001 && Math.abs(center[1] - lat) < .001);
    }
    for (const id of ["ER-67-92-82902", "PW-44-33-79380", "PS-25-48-26097"]) {
      assert.equal(rows.get(id).precision, "area");
    }
    assert.equal(new URL(library()[0].url).pathname, "/apps/global/cinema/library/20261221hd/index.json");
    assert.equal(Number((await page.innerText("#cinema-title small")).replace(/\D/g,"")), 2752);
    assert.equal(await page.locator(".film").count(), 48);
    const pagers = page.locator(".film-pages");
    assert.equal(await pagers.count(), 2);
    await query.focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Next");
    const viewport = page.viewportSize();
    await page.setViewportSize({width:320,height:362});
    await page.keyboard.press("Enter");
    assert.ok(await page.evaluate(() => {
      const watch = document.activeElement.querySelector(".watch")?.getBoundingClientRect();
      return watch && watch.top >= 0 && watch.bottom <= innerHeight + 1;
    }));
    await page.setViewportSize(viewport);
    for (const pager of await pagers.all()) assert.match(await pager.innerText(), /49–96/);
    await pagers.last().getByText("Previous").click();
    assert.match(await pagers.first().innerText(), /1–48/);
    assert.equal(await page.locator(".film").count(), 48);
    for (const [term, country] of [["China","CN"],["中国","CN"],["RU-","RU"],["Россия","RU"]]) {
      await query.fill(term);
      const keys = await page.locator(".film").evaluateAll(rows => rows.map(r => r.dataset.placeId));
      assert.ok(keys.length > 10 && keys.every(k => k.startsWith(country + "-")));
    }
    // Check all pages. For example, an Oman search must not match "woman" or "Ottoman".
    const allResults = async value => {
      await query.fill(value);
      return page.evaluate(() => {
        const found = [];
        const next = document.querySelector(".film-pages button:last-child");
        for (;;) {
          found.push(...Array.from(document.querySelectorAll(".film"), row => row.dataset.placeId));
          if (next.disabled) return found;
          if (found.length > 5000) throw new Error("Results did not end");
          next.click();
        }
      });
    };
    for (const [name, prefix] of [["Oman","OM-"],["USA","US-"],["Republic of the Congo","CG-"]]) {
      const byCode = await allResults(prefix);
      assert.ok(byCode.length > 0);
      assert.deepEqual(await allResults(name), byCode);
    }
    // keep the glottal stop on screen and accept an ordinary keyboard spelling.
    for (const [term, place] of [["Tiapapata","WS-64-23-05716"], ["Matuu","AS-17-81-03334"]]) {
      const variants = term === "Tiapapata" ? ["Tiʻapapata","Ti'apapata","Ti’apapata"] : ["Matuʻu"];
      const plain = await allResults(term);
      assert.ok(plain.includes(place));
      for (const alternative of variants) assert.deepEqual(await allResults(alternative), plain);
      assert.ok(rows.get(place).label.includes(variants[0]));
    }
    const islands = await allResults("ST-");
    assert.ok(islands.length);
    for (const name of ["São Tomé & Príncipe", "Sao Tome and Principe"]) {
      assert.deepEqual((await allResults(name)).slice(0, islands.length), islands);
    }
    for (const value of ["Wellington 1860", "Reginald Mantell"]) {
      await query.fill(value);
      assert.equal(await page.locator('.film[data-place-id="NZ-86-01-11429"] [data-film="wellington-01"]').count(), 1);
    }
    const pretoria = await allResults("Pretoria");
    assert.ok(pretoria.includes("ZA-15-60-87572"));
    const cabo = await allResults("CV-");
    assert.ok(cabo.length);
    for (const term of ["Cape Verde", "Cabo Verde"]) {
      assert.deepEqual((await allResults(term)).slice(0, cabo.length), cabo);
    }
    const domestic = await allResults("GE-");
    const allGeorgia = await allResults("Georgia");
    assert.ok(domestic.length && allGeorgia.length > domestic.length);
    assert.deepEqual(allGeorgia.slice(0, domestic.length), domestic);
    assert.ok(allGeorgia.includes("US-90-55-45510"));
    assert.match(await page.innerText(".catalogue-search output"), /other mention/);
    await query.fill("Thorndike");
    await page.click('[data-explore="pacific-95"]');
    await page.locator('.film-pin.area[data-place-id="US-49-56-59528"]').waitFor({state:"attached"});
    assert.match(await page.innerText("#film-area"), /Area only/);
    assert.equal(await page.locator(".film-record").count(), 0);
    assert.equal(library().length, 1);
    await page.click("#film-area > .film-history");
    await page.getByRole("button", {name:"Try again", exact:true}).click();
    await page.locator("#film-reader ol").waitFor();
    assert.equal(await page.locator("#film-reader ol li").count(), 4);
    const credits = await page.locator("#film-reader ol li a:first-child").evaluateAll(links => links.map(a => a.getAttribute("aria-label")));
    for (const [i, label] of credits.entries()) assert.match(label, new RegExp("Image " + (i + 1) + ", .+"));
    assert.equal(await page.locator('#film-reader [aria-busy]').getAttribute("aria-busy"), "false");
    await page.waitForFunction(() => document.querySelector('#film-reader [role="status"]')?.textContent === "History and sources loaded.");
    assert.equal(await page.locator('#film-reader [role="status"] ol').count(), 0);
    assert.ok(await page.locator("#film-reader > button").evaluate(b => document.activeElement === b));
    assert.match(await page.innerText("#film-reader"), /neighbourhood/);
    assert.ok(await page.locator("#film-reader a").evaluateAll(links => links.every(a =>
      a.href.startsWith("https://") && a.rel.includes("noopener"))));
    await page.keyboard.press("Escape");
    await page.click("#cinema-undo");
    await open.click();
    await query.fill("Granada Charterhouse");
    await page.locator('.film:has([data-film="pacific-1144"]) .read-history').click();
    await page.locator("#film-reader ol").waitFor();
    assert.match(await page.innerText("#film-reader"), /Carthusian monks/);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#film-reader", {state:"hidden"});
    await query.fill("NZ-86-01-11429");
    assert.equal(await page.locator(".film").count(), 2);
    const reader = page.locator('.film:has([data-film="wellington-01"]) .read-history');
    await reader.click();
    await page.locator("#film-reader ol").waitFor();
    assert.match(await page.innerText("#film-reader"), /Walter Mantell/);
    assert.match(await page.innerText("#film-reader"), /Wellington City Council Archives, 00138-12060/);
    assert.match(await page.innerText("#film-reader"), /No known copyright/);
    assert.ok(await page.locator('#film-reader a[href="https://archivesonline.wcc.govt.nz/nodes/view/14089"]').count() > 0);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#film-reader", {state:"hidden"});
    assert.equal(await query.inputValue(), "NZ-86-01-11429");
    assert.equal(films().length, 0);
    await page.click('[data-explore="wellington-02"]');
    assert.match(page.url(), /cinema=NZ-86-01-11429~wellington-02/);
    await page.reload();
    await page.locator("#film-area").waitFor();
    assert.match(await page.innerText("#film-area-title"), /Sacred Heart/);
    assert.equal(await page.locator("[data-watch]").count(), 2);
    // Two churches occupied the same site. A private draft belongs to just one history.
    const input = page.locator("#film-evidence textarea:not([readonly])");
    const editNote = async (name, prior, note) => {
      await page.click("#film-area > button:last-child");
      assert.match(await page.innerText("#film-evidence .about"), name);
      assert.equal(await input.inputValue(), prior);
      await input.fill(note);
      await page.keyboard.press("Escape");
      await page.locator("#film-evidence").waitFor({state:"hidden"});
    };
    await editNote(/Sacred Heart/, "", "1901");
    await page.click(".film-actions .film-history");
    await editNote(/St Mary/, "", "1851");
    await page.click(".film-actions .film-history");
    await editNote(/Sacred Heart/, "1901", "1901");
    await page.click(".film-actions .film-history");
    await editNote(/St Mary/, "1851", "1851");
    await page.getByRole("heading",{name:"St Mary’s Cathedral",exact:true}).waitFor();
    await page.click("#film-area > .film-history");
    await page.locator("#film-reader ol").waitFor();
    assert.match(await page.innerText("#film-reader"), /Walter Mantell/);
    const originalSite = new URLSearchParams(new URL(page.url()).hash.slice(1));
    assert.equal(originalSite.get("cinema"), "NZ-86-01-11429");
    assert.ok(!originalSite.has("film"));
    await page.keyboard.press("Escape");
    failCatalogue = true;
    for (const link of ["NZ-86-01-11429~wellington-02", "NZ-33-64-58611~wellington-03"]) {
      await page.goto(SITE + "/apps/global/?shared=" + link.slice(0,5) + "#cinema=" + link);
      await page.getByRole("heading", {name:"Film unavailable"}).waitFor();
      assert.match(await page.innerText("#film-reader"), /reload the map/);
      assert.equal(new URL(page.url()).hash, "#cinema=" + link);
      assert.equal(await page.isVisible("#film-area"), false);
      assert.deepEqual(films(), []);
    }
    failCatalogue = false;
    await page.reload();
    await page.locator("#film-area").waitFor();
    await page.click("#film-area > .film-history");
    await page.locator("#film-reader ol").waitFor();
    assert.match(await page.innerText("#film-reader"), /Levin/);
    const shared = await page.locator(".film-actions a").getAttribute("href");
    assert.equal(shared, "/apps/global/#cinema=NZ-33-64-58611~wellington-03");
    // The previous launcher looked up the entire value as a place key.
    assert.notEqual(new URLSearchParams(shared.split("#")[1]).get("cinema"), "NZ-33-64-58611");
    await page.keyboard.press("Escape");
    // Older shared links should open the revised cut, without starting a download.
    for (const [number, film, place] of [
      ["JM-56-94-62052", "pacific-357", "Kingston Parish Church"],
      ["US-95-12-04868", "pacific-1005", "Makawao Union Church"],
      ["NZ-86-01-11429", "wellington-01", "St Mary’s Cathedral"],
      ["RO-57-86-14251", "pacific-115", "Stavropoleos Monastery"]
    ]) {
      await page.goto(SITE + "/apps/global/?saved=" + number + "#cinema=" + number);
      await page.locator('[data-watch="' + film + '"]').waitFor();
      assert.equal(await page.innerText("#film-area-title"), place);
      assert.deepEqual(films(), []);
    }
    await page.goto(SITE + "/apps/global/?new#cinema=RU-05-64-43038");
    await page.locator('[data-watch="stories-28"]').waitFor();
    assert.deepEqual(films(), []);
    await page.click('[data-watch="stories-28"]');
    assert.match(await page.locator("#cinema video").getAttribute("src"), /stories-28-b-small\.mp4$/);
    await page.click("#cinema-back");
    await query.fill("Christchurch");
    for (const id of ["al-noor","linwood"]) {
      const button = page.locator('[data-film="' + id + '"]');
      assert.ok((await button.locator("img").getAttribute("src")).endsWith("20261220-h/" + id + "-cover.jpg"));
      await button.click();
      assert.ok((await page.locator("#cinema video").getAttribute("src")).endsWith("20261220-h/" + id + "-small.mp4"));
      await page.click("#cinema-back");
    }
    await page.goto(SITE + "/apps/global/?square#cinema=ZA-15-60-87572");
    await page.locator('[data-watch="stories-1001"]').waitFor();
    assert.match(await page.innerText("#film-area"), /Area only/);
    assert.equal(await page.locator(".film-record").count(), 0);
    await page.click("#film-area > .film-history");
    await page.locator("#film-reader ol").waitFor();
    assert.match(await page.innerText("#film-reader"), /Hermanus Bosman/);
    assert.match(await page.innerText("#film-reader"), /H. W. Wilson/);
    await page.keyboard.press("Escape");
    await page.goto(SITE + "/apps/global/?edition#cinema=NZ-86-01-11429");
    // both cathedrals share a site. the earlier film must win on back.
    const mary = page.getByRole("heading", { name: "St Mary’s Cathedral", exact: true });
    await mary.waitFor();
    await page.evaluate(() => { location.hash = "cinema=NZ-86-01-11429~wellington-02"; });
    await page.getByRole("heading", { name: /Sacred Heart/ }).waitFor();
    await page.click('[data-watch="wellington-02"]');
    await page.locator("#cinema video").evaluate(endVideo, true);
    await page.goBack();
    const duringBack = await page.evaluate(() => window.endedBeforeChange);
    assert.equal(new URLSearchParams(duringBack.slice(1)).get("cinema"), "NZ-86-01-11429");
    await mary.waitFor({ timeout: 4500 });
    await page.locator("#cinema").waitFor({ state: "hidden" });
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get("cinema"), "NZ-86-01-11429");
    await page.click('[data-watch="wellington-01"]');
    assert.ok((await page.locator("#cinema video").getAttribute("src")).endsWith("/wellington-01-b-small.mp4"));
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(record.errors.filter(e => e.kind === "page"), []);
  } finally {
    await browser.close();
  }
});
