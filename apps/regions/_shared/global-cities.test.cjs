// the global map's built-in cities: the capital and the largest city of
// every country in the Countries menu, each spelt out, so search answers
// them on this device at any zoom
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const page = fs.readFileSync(path.join(__dirname, "..", "..", "global", "index.html"), "utf8");
const labels = [...page.slice(page.indexOf("cityPresets: ["), page.indexOf("\n      ]", page.indexOf("searchCities: ["))).matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
let checks = 0;

// a capital and a largest city for a sample of the countries the menu lists,
// Port Vila among them
const expected = ["Port Vila", "Canberra", "Sydney", "Washington", "New York", "Ottawa", "Toronto", "Brasília", "São Paulo", "Wellington", "Auckland",
  "Islamabad", "Karachi", "Pretoria", "Johannesburg", "Bern", "Zürich", "Naypyidaw", "Yangon", "Astana", "Almaty", "Taipei", "New Taipei",
  "Yamoussoukro", "Abidjan", "Belmopan", "Belize City", "Sri Jayawardenepura Kotte", "Colombo", "Palikir", "Funafuti", "Majuro", "Ngerulmud", "Koror"];
expected.forEach((name) => assert.ok(labels.includes(name), `${name} is a built-in city`));
checks += expected.length;
// names spelt out; the short forms are only the chips' labels
assert.ok(!labels.includes("LA") && !labels.includes("NYC"));
assert.match(page, /label: "Los Angeles", shortLabel: "LA"/);
assert.match(page, /label: "New York", shortLabel: "NYC"/);
assert.equal(new Set(labels).size, labels.length, "each city once");
checks += 4;

// every country page in the menu has its own first city among them, or the
// country's capital under the name the built-in list spells out
const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "shared", "data", "country-registry.json"), "utf8"));
const pages = catalogue.countries.filter((c) => c.page);
const spelt = { "Praha": "Prague", "Lisboa": "Lisbon", "București": "Bucharest", "Prishtinë": "Pristina", "Chişinău": "Chișinău", "Downtown Core": "Singapore",
  "Nay Pyi Taw": "Naypyidaw", "Palikir (Pohnpei)": "Palikir", "Colonia (Yap)": "Palikir", "New York City": "New York", "Nuku'alofa": "Nukuʻalofa" };
pages.forEach((c) => {
  const html = fs.readFileSync(path.join(__dirname, "..", c.code, "index.html"), "utf8");
  const first = /cityPresets: \[\s*\{ label: "([^"]+)"/.exec(html);
  if (!first) return;
  const name = spelt[first[1]] || first[1];
  assert.ok(labels.includes(name), `${c.name}: ${name} is a built-in city`);
  checks += 1;
});

console.log(`global-cities: ${checks} checks passed`);
