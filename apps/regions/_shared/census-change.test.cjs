// census change measures: the year pair a change compares, the area card's
// lines, the slider's stops (only years with an earlier census) and the year
// a change measure moves to when chosen at the first census
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end + 3);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(["isChangeMetric", "changeYearWords", "changeBaseMetric", "censusChangeLines", "changeSliderYears", "changeYearFor"].map(lift).join("\n"), sandbox);
const { isChangeMetric, changeYearWords, censusChangeLines, changeSliderYears, changeYearFor } = sandbox;
let checks = 0;

assert.equal(isChangeMetric("religious_change"), true);
assert.equal(isChangeMetric("no_religion_pct"), false);
assert.equal(isChangeMetric(null), false);
checks += 3;

assert.equal(changeYearWords([2013, 2018, 2023], 2018), "2013 to 2018");
assert.equal(changeYearWords([2013, 2018, 2023], 2013), null, "the first census has no earlier one");
checks += 2;

const years = [2013, 2018, 2023];
assert.deepEqual([...changeSliderYears(years, "religious_change", 2023)], [2018, 2023], "a change measure drops the first census");
assert.deepEqual([...changeSliderYears(years, "religious_change", 2013)], [2018, 2023], "even while the first census is the year shown");
assert.equal(changeYearFor(years, "religious_change", 2013), 2018, "a change measure at the first census moves to the next");
assert.equal(changeYearFor([2023, 2013, 2018], "religious_change", 2013), 2018, "in census order, whatever the order given");
assert.equal(changeYearFor(years, "religious_change", 2023), 2023, "a later year stays");
assert.equal(changeYearFor(years, "no_religion_pct", 2013), 2013, "a level measure keeps the first census");
assert.equal(changeYearFor([2023], "religious_change", 2023), 2023, "a single census stays");
checks += 5;
assert.deepEqual([...changeSliderYears(years, "no_religion_pct", 2023)], years, "a level measure keeps every year");
assert.deepEqual([...changeSliderYears([2023], "religious_change", 2023)], [2023], "a single census is left alone");
checks += 4;

// a level measure: the change between each pair is worked out here
const level = censusChangeLines([[2018, 43.8], [2013, 50], [2023, 43.8]], { percent: true }).map((l) => l.words);
assert.deepEqual([...level], ["2013 to 2018: down 6.2 points", "2018 to 2023: no change"], "one line per pair, in census order");
// a change measure: each later value is already the change since the census before
const change = censusChangeLines([[2013, null], [2018, 2.5], [2023, null]], { change: true, percent: true }).map((l) => l.words);
assert.deepEqual([...change], ["2013 to 2018: up 2.5 points", "2018 to 2023: not compared"]);
const counts = censusChangeLines([[2013, 120], [2018, 150]], { format: (v) => `${v} people` }).map((l) => l.words);
assert.deepEqual([...counts], ["2013 to 2018: up 30 people"]);
checks += 3;
console.log(`census-change.test.cjs ok (${checks} checks)`);
