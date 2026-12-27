// webkit's message for a load cancelled by leaving the page is passed over for
// the site's own files, and for nothing else
import assert from "node:assert/strict";
import test from "node:test";
import { isCancelledLoad } from "../lib/browser.mjs";

const SITE = "http://localhost:8000";
const is = (text) => isCancelledLoad(text, SITE);

test("a cancelled load of the site's own file is known by webkit's message", () => {
  assert.ok(is("Fetch API cannot load http: /localhost:8000/apps/shared/data/tz-index.json due to access control checks."));
  assert.ok(is("Cannot load http: /localhost:8000/apps/map-sw.js due to access control checks."));
  assert.ok(is("Fetch API cannot load http://localhost:8000/apps/shared/data/world-outlines.json due to access control checks."));
});

test("another host's refusal and every other error still count", () => {
  assert.ok(!is("Fetch API cannot load https: /example.org/data.json due to access control checks."));
  assert.ok(!is("Fetch API cannot load http: /localhost:3260/api/query due to access control checks."));
  assert.ok(!is("Fetch API cannot load http: /localhost:8000.example.org/x due to access control checks."));
  assert.ok(!is("TypeError: undefined is not an object"));
  assert.ok(!is('Unhandled Promise Rejection: Error: Could not load "util".'));
});
