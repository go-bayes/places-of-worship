// density uses the same filters and sources across a style change.
import assert from "node:assert/strict";
import test from "node:test";
import { ENGINES, LAPTOP, PHONE, SITE, guardedContext, launch } from "../lib/browser.mjs";

for (const engine of ENGINES) {
  test(`world density follows the point tiles (${engine})`, async () => {
    const browser = await launch(engine);
    try {
      for (const device of [PHONE, LAPTOP]) {
        const { context, record } = await guardedContext(browser, { ...device, serviceWorkers: "block" });
        let requests = 0;
        await context.route("https://tiles.placemap.org/**", (route) => {
          requests++;
          return route.fulfill({ status: 204, body: "" });
        });
        const p = await context.newPage();
        const ready = () =>
          p.waitForFunction(() => window.map?.getLayer("pow-places-points") && map.loaded());
        const toggle = p.locator("#world-density");
        const rendererRequests = () => record.requests.filter((r) => r.url.endsWith("/world-density.js"));
        await p.goto(`${SITE}/apps/global/`);
        await ready();
        assert.equal(await p.locator("#basemapSelect").inputValue(), "backdrop");
        assert.equal(await toggle.getAttribute("aria-pressed"), "false");
        assert.equal(rendererRequests().length, 0);
        await p.goto(`${SITE}/apps/global/?density=0#map=10/51.5/-0.12&f=muslim`);
        await ready();
        assert.equal(await toggle.getAttribute("aria-pressed"), "false");
        assert.equal(await p.evaluate(() => !!map.getLayer("density-places")), false);
        await p.waitForFunction(() => !!map.getFilter("pow-places-points"));
        const streetFill = () =>
          p.evaluate(() => map.getPaintProperty("pow-places-points", "circle-opacity").at(-1));
        const fill = await streetFill();
        assert.equal(fill[0], "case");
        const before = requests;
        await toggle.click();
        await p.waitForFunction(() => !!map.getLayer("density-places"));
        await ready();
        assert.equal(rendererRequests().length, 1);
        assert.equal(await toggle.getAttribute("aria-pressed"), "true");
        assert.equal(new URL(p.url()).searchParams.get("density"), "1");
        assert.equal(await p.locator("#world-density-key").isVisible(), true);
        assert.ok(before > 0);
        assert.equal(requests, before);
        const check = async () =>
          assert.ok(
            await p.evaluate(() =>
              ["overview", "places"].every((t) => {
                const id = "density-" + t,
                  dots = "pow-" + t + "-points";
                const layer = map.getLayer(id);
                return (
                  layer?.type === "heatmap" &&
                  layer.source === map.getLayer(dots).source &&
                  JSON.stringify(map.getFilter(id)) === JSON.stringify(map.getFilter(dots))
                );
              }),
            ),
          );
        await check();
        const checkSparse = async () =>
          assert.ok(await p.evaluate(() => {
            const sparse = map.getLayer("density-sparse");
            return sparse?.source === map.getLayer("density-overview").source &&
              JSON.stringify(map.getFilter("density-sparse")) === JSON.stringify(map.getFilter("density-overview"));
          }));
        await checkSparse();
        assert.deepEqual(await streetFill(), fill);
        const [intensity, opacity] = await p.evaluate(() => [
          map.getPaintProperty("density-overview", "heatmap-intensity"),
          map.getPaintProperty("density-places", "heatmap-opacity"),
        ]);
        // the kernel radius for one place uses sqrt(-2 * log(threshold / intensity)).
        const threshold = 1 / 255 / 16 / Math.sqrt(1 / (2 * Math.PI));
        assert.ok(intensity.slice(4).every((value, i) => i % 2 || value > threshold));
        assert.deepEqual(opacity.slice(-2), [14, 0]);
        await p.selectOption("#basemapSelect", "toner");
        await ready();
        await check();
        await checkSparse();
        await toggle.click();
        await ready();
        assert.equal(
          await p.evaluate(() => ["density-places", "density-overview", "density-sparse"].some((id) => map.getLayer(id))),
          false,
        );
        assert.equal(new URL(p.url()).searchParams.has("density"), false);
        assert.equal(await p.locator("#world-density-key").isVisible(), false);
        assert.deepEqual(await streetFill(), fill);
        await p.goto(`${SITE}/apps/global/?density=1`);
        await p.waitForFunction(() => !!window.map?.getLayer("density-overview"));
        await ready();
        assert.equal(await toggle.getAttribute("aria-pressed"), "true");
        assert.ok(await p.evaluate(() => map.getZoom() < 3));
        await check();
        await checkSparse();
        const key = await p.locator("#world-density-key").boundingBox();
        const menu = await p.locator("#onboard").boundingBox();
        assert.ok(key && menu);
        assert.ok(key.y + key.height <= menu.y || menu.x + menu.width <= key.x);
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.errors, []);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  });
}
