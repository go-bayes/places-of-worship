// the reasons to take one more step and the plain words that go with them:
// the decade bars and "List the places started in the 1880s", a long place
// name kept whole with its comma, a census measure cut at whole words, the
// report pin's next step, a census area opened from a link, the zoom
// "Look wider" moves to, the note when the census year moves, and the
// definition guide's sentence on what the map counts
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
function constant(name) {
  const start = source.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`no constant ${name}`);
  return source.slice(start, source.indexOf(";\n", start) + 2);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(["LOOK_WIDER_MIN_ZOOM"].map(constant).join("") +
  ["escText", "decadeTally", "nameWithPunctHtml", "wholeWordsPrefixes", "reportNextWords", "parseAreaAddress", "lookWiderZoom", "censusYearMovedWords"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// one bar per decade of the control's range; years outside it are left out
assert.deepEqual(call("decadeTally", [1885, 1889, 1901, 1700, 2031], [1880, 1890, 1900]),
  [{ decade: 1880, count: 2 }, { decade: 1890, count: 0 }, { decade: 1900, count: 1 }]);
assert.match(source, /<div id="time-bars" class="time-bars" aria-hidden="true"><\/div>/, "the bars repeat the list for sight only");
assert.match(lift("renderTimeControl"), /List the \$\{/);
assert.match(source, /Back to recorded starts/);
checks += 4;

// a long name wraps before its last word, never between the word and its comma
assert.equal(call("nameWithPunctHtml", "St Mary's Catholic Church", ","),
  '<span dir="auto">St Mary&#39;s Catholic <span class="nowrap">Church,</span></span>');
assert.equal(call("nameWithPunctHtml", "<b>", ""), '<span dir="auto">&lt;b&gt;</span>', "escaped");
checks += 2;

// a census measure that does not fit is cut at a whole word
assert.deepEqual(call("wholeWordsPrefixes", "Religious affiliation, 2023"), ["Religious affiliation, 2023", "Religious affiliation,", "Religious"]);
assert.deepEqual(call("wholeWordsPrefixes", ""), []);
checks += 2;

// after the report pin drops, the banner says the next step, by keys too
assert.match(call("reportNextWords", false), /arrow keys/);
assert.doesNotMatch(call("reportNextWords", true), /arrow keys/, "no keys on a touch screen");
assert.match(call("reportNextWords", true), /Sign in to report a place here/);
checks += 3;

// a census area from a link: "#area=<level>:<code>"
assert.deepEqual(call("parseAreaAddress", "ta:047"), { level: "ta", code: "047" });
assert.equal(call("parseAreaAddress", "TA:047"), null);
assert.equal(call("parseAreaAddress", ""), null);
checks += 3;

// "Look wider" steps out two whole zooms, never past a city's width
assert.equal(call("lookWiderZoom", 14.6), 12);
assert.equal(call("lookWiderZoom", 11), 10);
assert.equal(call("lookWiderZoom", 8), 10);
checks += 3;

// the first census has none before it: the note says why the year moved
assert.equal(call("censusYearMovedWords", { year: 2023, from: 2018 }), "Showing 2023: 2018 is the first census here, with none before it to compare.");
checks += 1;

// About these counts sits in the summary, not in its last line, and Escape
// closes the summary back to its button
assert.match(source, /<p id="countsAbout" class="counts-about"><a class="counts-link" href="\$\{escText\(COUNTS_ABOUT_HREF\)\}">About these counts<\/a><\/p>/);
assert.match(source, /#map-counts/, "the link opens the guide's sentence on the map's counts");
checks += 2;

// the guide says what the map's counts are
const guide = fs.readFileSync(path.join(__dirname, "..", "..", "guides", "definition.html"), "utf8");
assert.match(guide, /<p class="purpose" id="map-counts">The map's dots and counts are OpenStreetMap records that the project has not reviewed/);
checks += 1;

console.log(`next-steps.test.cjs ok (${checks} checks)`);
