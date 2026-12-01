// the ruling register tools: tags are read from the definition as they
// stand, a copy-edited sentence keeps its id with a warning, a new tag
// without an entry fails, a removed id fails, and the generated copies are
// current
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { listDefinitionTags, splitSentences, summariseTags, tagsInSentence } from "./list_definition_tags.mjs";
import {
  GENERATED_JS,
  GENERATED_TS,
  REGISTER_PATH,
  checkRegister,
  matchRegister,
  nextRulingId,
  removedOrChanged,
  renderGeneratedJs,
  renderGeneratedTs,
  seedRegister,
  validateRegister,
} from "./check_ruling_register.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TEXT = [
  "# Operational definition of a place of worship",
  "",
  "Current version: 0.1.7. Adopted: 2026-11-16; revised 2026-12-02.",
  "",
  "## Purpose and entity",
  "",
  "A place is in use in a year when one link is (ruling, 2026-12-01). With no link in use, the year is *not in use* if a source shows it (proposed, 2026-12-02). See Bulbulia et al., 2013, p. 382 for more.",
  "",
  "## Worked examples",
  "",
  "- **St. John's.** The parish made the site available (see *Purpose and entity*; proposed, 2026-12-02). Version history (2026-09-22) is not a tag.",
  "",
  "These examples are proposed (2026-12-02).",
  "",
  "Two tags in one sentence: one continues (proposed, 2026-12-02) or succeeds (rulings, 2026-12-01 and 2026-12-02).",
  "",
].join("\n");

test("tags are read in each of their written forms, and dates alone are not tags", () => {
  const tags = listDefinitionTags(TEXT);
  assert.deepEqual(tags.map((t) => [t.status, t.date, t.section]), [
    ["ruled", "2026-12-01", "Purpose and entity"],
    ["proposed", "2026-12-02", "Purpose and entity"],
    ["proposed", "2026-12-02", "Worked examples"],
    ["proposed", "2026-12-02", "Worked examples"],
    ["proposed", "2026-12-02", "Worked examples"],
    ["ruled", "2026-12-02", "Worked examples"],
  ]);
  assert.deepEqual(tags.slice(-2).map((t) => t.ordinal), [0, 1]);
  assert.equal(tags[2].first_words, "St. John's. The parish made the site available");
  const summary = summariseTags(TEXT, tags);
  assert.equal(summary.definition_version, "0.1.7");
  assert.equal(summary.proposed_count, 4);
  assert.equal(summary.literal_proposed_occurrences, 3);
  assert.equal(summary.latest_tag_date, "2026-12-02");
});

test("sentences split at full stops, never inside parentheses or after short forms", () => {
  assert.deepEqual(splitSentences("One (see p. 3. Two). Three, e.g. four. Five."), ["One (see p. 3. Two).", "Three, e.g. four.", "Five."]);
  assert.deepEqual(tagsInSentence("Text (for how, see Smith, 2013, p. 382; ruling, 2026-12-02).").map((t) => t.word), ["ruling"]);
  assert.deepEqual(tagsInSentence("Text (2026-09-22) here."), []);
});

test("seeding gives each tag an id, numbered per date in document order", () => {
  const register = seedRegister(TEXT, "abc123");
  assert.deepEqual(validateRegister(register), []);
  assert.deepEqual(register.entries.map((e) => e.ruling_id), [
    "R-2026-12-01-01", "R-2026-12-02-01", "R-2026-12-02-02", "R-2026-12-02-03", "R-2026-12-02-04", "R-2026-12-02-05",
  ]);
  assert.equal(nextRulingId(register.entries, "2026-12-02"), "R-2026-12-02-06");
  assert.equal(register.definition.revision, "2026-12-02");
  const { errors, warnings } = checkRegister({ register, text: TEXT, baseRegister: register });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test("a copy-edited sentence keeps its id, with a warning", () => {
  const register = seedRegister(TEXT, "abc123");
  const edited = TEXT.replace("if a source shows it", "if a source shows that it was not");
  const result = matchRegister(register.entries, listDefinitionTags(edited));
  assert.equal(result.missing.length, 0);
  const copyEdited = result.matched.filter((m) => m.copyEdited).map((m) => m.entry.ruling_id);
  assert.deepEqual(copyEdited, ["R-2026-12-02-01"]);
  const { errors, warnings } = checkRegister({ register, text: edited });
  assert.ok(warnings.some((w) => w.startsWith("R-2026-12-02-01")), warnings.join("\n"));
  // the text changed, so the stamp must be refreshed
  assert.ok(errors.some((e) => /definition text changed/.test(e)));
});

test("a sentence whose opening words were copy-edited still keeps its id", () => {
  const register = seedRegister(TEXT, "abc123");
  const edited = TEXT.replace("With no link in use, the year", "With no link in use, that year");
  const result = matchRegister(register.entries, listDefinitionTags(edited));
  assert.equal(result.missing.length, 0);
  assert.equal(result.unmatched.length, 0);
});

test("a new tag with no entry fails; a ruling replacing a proposal needs a new entry", () => {
  const register = seedRegister(TEXT, "abc123");
  const ruled = TEXT.replace("if a source shows it (proposed, 2026-12-02)", "if a source shows it (ruling, 2026-12-05)");
  const { errors, warnings } = checkRegister({ register, text: ruled });
  assert.ok(errors.some((e) => /has no register entry/.test(e)), errors.join("\n"));
  assert.ok(warnings.some((w) => /R-2026-12-02-01 matches no tag/.test(w)), warnings.join("\n"));
});

test("removing an id, or changing its date or status, fails", () => {
  const base = seedRegister(TEXT, "abc123");
  const removed = { ...base, entries: base.entries.slice(1) };
  assert.deepEqual(removedOrChanged(base.entries, removed.entries), ["R-2026-12-01-01 was removed; the register is append-only"]);
  const changed = { ...base, entries: base.entries.map((e, i) => (i === 1 ? { ...e, status: "ruled" } : e)) };
  assert.match(removedOrChanged(base.entries, changed.entries)[0], /changed its date or status/);
});

test("an older definition in the tree is reported, not failed; a newer one fails", () => {
  const register = seedRegister(TEXT, "abc123");
  const older = checkRegister({ register, text: TEXT.replace("Current version: 0.1.7", "Current version: 0.1.6") });
  assert.deepEqual(older.errors, []);
  assert.match(older.warnings[0], /checked once that text is merged/);
  const newer = checkRegister({ register, text: TEXT.replace("Current version: 0.1.7", "Current version: 0.1.8") });
  assert.match(newer.errors[0], /extend the register/);
});

test("the committed register is valid and its generated copies are current", () => {
  const register = JSON.parse(fs.readFileSync(path.join(repoRoot, REGISTER_PATH), "utf8"));
  assert.deepEqual(validateRegister(register), []);
  assert.equal(fs.readFileSync(path.join(repoRoot, GENERATED_TS), "utf8"), renderGeneratedTs(register));
  assert.equal(fs.readFileSync(path.join(repoRoot, GENERATED_JS), "utf8"), renderGeneratedJs(register));
});
