// convex-config.js: the live backend on the production site only (closure b8)
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const SOURCE = readFileSync(join(__dirname, "convex-config.js"), "utf8");

function load(hostname, source = SOURCE) {
  const links = [];
  const window = {};
  const document = { head: { appendChild: (l) => links.push(l) }, createElement: () => ({}) };
  vm.runInNewContext(source, { window, document, location: { hostname } });
  return { config: window.POW_CONVEX_CONFIG, links };
}

test("the production site keeps the live backend and its early connection", () => {
  for (const host of ["religionmap.org", "www.religionmap.org"]) {
    const { config, links } = load(host);
    assert.equal(config.enabled, true);
    assert.match(config.url, /^https:\/\/[a-z0-9-]+\.convex\.cloud$/);
    assert.equal(links.length, 1);
    assert.equal(links[0].rel, "preconnect");
    assert.equal(links[0].href, config.url);
  }
});

test("any other origin refuses the live backend and opens no connection to it", () => {
  for (const host of ["climb.places-of-worship.pages.dev", "0123abcd.places-of-worship.pages.dev", "localhost", "go-bayes.github.io", "religionmap.org.example.net"]) {
    const { config, links } = load(host);
    assert.equal(config.enabled, false, host);
    assert.equal(config.url, "", host);
    assert.equal(links.length, 0, host);
  }
});

test("a copy whose address names a loopback backend (the portal kit's) is left alone", () => {
  const local = SOURCE.replace(/https:\/\/[a-z0-9-]+\.convex\.cloud/, "http://127.0.0.1:3260");
  const { config, links } = load("localhost", local);
  assert.equal(config.enabled, true);
  assert.equal(config.url, "http://127.0.0.1:3260");
  assert.equal(links.length, 0);
});
