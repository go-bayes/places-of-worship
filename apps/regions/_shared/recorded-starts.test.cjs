// "Recorded starts": the decade control over the start dates the drawn places
// carry in openstreetmap. its year rule matches the map's paint expression,
// its decades run from the earliest recorded start to this year's, and it is
// off by default, never plays by itself and has one control to leave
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
vm.runInContext(["TIME_UNDATED_OPACITY", "TIME_LATER_OPACITY", "TIME_LATER_RING", "TILE_START_YEAR"].map(constant).join("") +
  ["tileStartYear", "timeOpacityFactor", "timeLaterCondition", "decadeRange", "decadeEndYear", "timeTwoFigures", "timeFiguresLine", "timeCountLine", "startedBy", "noneMappedLine", "absenceLine", "nextDecadeWithStarts", "timeAtPresent", "busiestDecade", "busiestDecadeSentence", "startedInDecade"].map(lift).join("\n") +
  "\nthis.api = { tileStartYear, timeOpacityFactor, timeLaterCondition, decadeRange, decadeEndYear, timeTwoFigures, timeFiguresLine, timeCountLine, startedBy, noneMappedLine, absenceLine, nextDecadeWithStarts, timeAtPresent, busiestDecade, busiestDecadeSentence, startedInDecade, TILE_START_YEAR, TIME_LATER_RING };", sandbox);
const { api } = sandbox;
const plain = (v) => JSON.parse(JSON.stringify(v));
let checks = 0;

// the year rule: the first four characters as a number, as the paint reads it
// (maplibre's to-number on a slice of the tag), so the summary and the dots agree
assert.equal(api.tileStartYear("1890"), 1890);
assert.equal(api.tileStartYear("1890-05-01"), 1890);
assert.equal(api.tileStartYear("1890s"), 1890);
assert.equal(api.tileStartYear("c. 1890"), null, "a circa date has no year by this rule");
assert.equal(api.tileStartYear(""), null);
assert.equal(api.tileStartYear(undefined), null);
assert.equal(api.tileStartYear(1905), 1905, "a number tag reads as itself");
assert.deepEqual(plain(api.TILE_START_YEAR), ["to-number", ["slice", ["to-string", ["coalesce", ["get", "start_date"], ""]], 0, 4], 0]);
checks += 8;

// undated muted, started by the decade's end as drawn, later a hollow
// outline: no fill, its ring kept in full
assert.deepEqual(plain(api.timeOpacityFactor(1909)), ["case",
  ["<=", plain(api.TILE_START_YEAR), 0], 0.35,
  ["<=", plain(api.TILE_START_YEAR), 1909], 1,
  0]);
assert.deepEqual(plain(api.timeOpacityFactor(1909, api.TIME_LATER_RING)).slice(-1), [1]);
assert.deepEqual(plain(api.timeLaterCondition(1909)), [">", plain(api.TILE_START_YEAR), 1909]);
const dotRing = source.slice(source.indexOf("function dotRingWidthExpression("), source.indexOf("\n}\n", source.indexOf("function dotRingWidthExpression(")));
assert.match(dotRing, /later \? \["case", later, Math\.max\(2,/, "a later place's ring is at least 2 px");
const era = source.slice(source.indexOf("function syncPlaceDotEra("), source.indexOf("\n}\n", source.indexOf("function syncPlaceDotEra(")));
assert.match(era, /"circle-stroke-color", factor \? \["case", timeLaterCondition\(end\), dotColourExpression\(\), dotRingColour\(\)\]/, "the ring takes the tradition's colour");
assert.match(era, /if \(factor \|\| syncPlaceDotEra\.hollow\)/, "the plain ring comes back when recorded starts close");
checks += 5;

// when play ends: the decade with the most recorded starts in view, every
// tied decade named; undated and future years are left out
assert.deepEqual(plain(api.busiestDecade([1905, 1911, 1912, 1913, 1921, 1922, 1923, 0, 2999], 2026)), { decade: 1910, count: 3, tied: [1910, 1920] });
assert.deepEqual(plain(api.busiestDecade([1905, 1911, 1912], 2026)), { decade: 1910, count: 2, tied: [1910] });
assert.equal(api.busiestDecade([], 2026), null);
assert.equal(api.busiestDecadeSentence({ decade: 1960, count: 1234, tied: [1960] }), "The 1960s added the most recorded starts here (1,234).");
assert.equal(api.busiestDecadeSentence({ decade: 1910, count: 3, tied: [1910, 1920] }, 6, 2), "The 1910s and 1920s tie for the most recorded starts here (3 each). Of 8 places, 6 have a recorded start and 2 have none.");
assert.equal(api.busiestDecadeSentence(null), "");
assert.equal(api.busiestDecadeSentence({ decade: 2000, count: 3, tied: [2000] }, 17, 11), "The 2000s added the most recorded starts here (3). Of 28 places, 17 have a recorded start and 11 have none.");
assert.equal(api.busiestDecadeSentence({ decade: 1850, count: 1, tied: [1850] }, 1, 0), "The 1850s added the most recorded starts here (1). Of 1 place, 1 has a recorded start and 0 have none.");
assert.equal(api.startedInDecade({ start_date: "1964-05" }, 1960), true);
assert.equal(api.startedInDecade({ start_date: "1970" }, 1960), false);
assert.equal(api.startedInDecade({}, 1960), false);
checks += 7;

// decades from the earliest recorded start to this year's; a later date is
// left out of the range rather than stretching it
assert.deepEqual(plain(api.decadeRange([1905, 1868, 1999, 2031], 2026)), [1860, 1870, 1880, 1890, 1900, 1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020]);
assert.deepEqual(plain(api.decadeRange([], 2026)), []);
assert.equal(api.decadeEndYear(1900, 2026), 1909);
assert.equal(api.decadeEndYear(2020, 2026), 2026, "the current decade ends this year");
checks += 4;

assert.equal(api.timeCountLine(412, 530), "412 of 530 places in view have no recorded start");
assert.equal(api.timeCountLine(1, 1), "1 of 1 place in view has no recorded start");
assert.equal(api.startedBy({ start_date: "1909" }, 1909), true);
assert.equal(api.startedBy({ start_date: "1910" }, 1909), false);
assert.equal(api.startedBy({}, 1909), false, "an undated place is not counted as started");
checks += 5;

// the source: off by default, the control from city zoom, no play by itself,
// one button leaves it, labelled as recorded start dates, and the summary and
// list follow the decade
assert.match(source, /const timeState = \{ on: false, decade: null, playing: false, timer: null, decades: \[\], ended: null, only: null, onlySpan: 10 \};/);
assert.match(source, /const TIME_MIN_ZOOM = 11;/);
assert.match(source, /<button type="button" id="time-close" class="panel-close" aria-label="Leave recorded starts">/);
assert.match(source, /Start dates as recorded in OpenStreetMap, not a history of the places/);
assert.doesNotMatch(lift("setTimeOn"), /setTimePlaying\(true\)/, "opening never plays");
assert.match(lift("setTimePlaying"), /timeState\.playing = Boolean\(playing\) && timeState\.on/);
assert.match(lift("measureSummary"), /const time = timeSummaryPart\(features, mode, zoom\);/);
assert.match(lift("collectPlaceRows"), /if \(timeState\.on && feature\.layer && feature\.layer\.id === LAYERS\.places && !timeAtPresent\(timeEndYear\(\)\) && !startedBy\(props, timeEndYear\(\)\)\) return;/);
assert.match(lift("placesNarrowing"), /recorded start by \$\{timeEndYear\(\)\}/);
assert.match(lift("summaryCollapsedText"), /const places = s\.timeEnd \? timeFiguresLine\(s, total\)/);
assert.match(lift("summaryCollapsedText"), /if \(s\.timeEnd\) return places;/, "the pill gives the two figures alone");
// no pill waits on the map: the control opens from the summary or the
// places menu, and leaving it (its close button or Escape) returns focus to
// what opened it
assert.match(lift("syncTimeAvailable"), /root\.querySelector\("#time-open"\)\.hidden = true;/);
assert.match(source, /<button type="button" class="counts-link" id="countsStartsGo">See places by recorded start<\/button>/);
assert.match(source, /\["starts", "Places: recorded starts by decade"\]/);
assert.match(lift("setTimeOn"), /const back = timeOpener && document\.contains\(timeOpener\)/);
assert.match(lift("timeRoot"), /if \(event\.key !== "Escape"\) return;[\s\S]*setTimeOn\(false\);/);
// one dated-place control at a time
assert.match(lift("setTimeOn"), /if \(placesDotState\.mode === "period"\) \{\n\s*placesDotState\.mode = "all";/);
checks += 2;
assert.match(lift("syncTimeAvailable"), /map\.getZoom\(\) < TIME_MIN_ZOOM - 0\.5\) setTimeOn\(false\)/, "zooming out leaves it");
checks += 11;
// the count in two figures, and no absence claimed for a tradition that is
// only faded
assert.equal(api.timeTwoFigures(3, 44, 1909), "3 started by 1909 · 41 later or undated");
assert.equal(api.timeTwoFigures(0, 0, 1909), "0 started by 1909 · 0 later or undated");
assert.equal(api.timeTwoFigures(1200, 1450, 2026), "1,200 started by 2026 · 250 later or undated");
const labels = [{ key: "christian", label: "Christian" }, { key: "muslim", label: "Muslim" }, { key: "hindu", label: "Hindu" }];
const faded = { state: "ready", total: 3, counts: { christian: 3 }, timeEnd: 1909, drawnCounts: { christian: 30, muslim: 2 } };
assert.equal(api.absenceLine(faded, labels), "None mapped in view: Hindu", "Muslim places are drawn, only faded");
assert.equal(api.absenceLine({ state: "ready", total: 3, counts: { christian: 3 } }, labels), "None mapped in view: Muslim, Hindu", "off the control, the counts decide");
checks += 5;
// at present every place is listed, with the count that has no start
assert.equal(api.timeAtPresent(2026, 2026), true);
assert.equal(api.timeAtPresent(1909, 2026), false);
assert.equal(api.timeAtPresent(null, 2026), false);
assert.equal(api.timeFiguresLine({ timePresent: true, timeDrawn: 42, timeUndated: 20, timeEnd: 2026 }, 42), "42 places · 20 with no recorded start");
assert.equal(api.timeFiguresLine({ timeStarted: 15, timeDrawn: 42, timeEnd: 1989 }, 42), "15 started by 1989 · 27 later or undated");
// "Next decade with new places" skips the decades where nothing started
assert.equal(api.nextDecadeWithStarts([1868, 1905, 1999], 1870, [1860, 1870, 1880, 1890, 1900, 1910, 1990]), 1900);
assert.equal(api.nextDecadeWithStarts([1868, 1905], 1900, [1860, 1900, 1910]), null);
checks += 7;
console.log(`recorded-starts.test.cjs ok (${checks} checks)`);
