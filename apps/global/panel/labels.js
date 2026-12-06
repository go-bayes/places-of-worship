// @ts-check
// the one table of words the signed-in panels show for the project's codes
// (portal climb, round 3). no vocabulary code reaches the screen: a
// tradition, a denomination, a worship use, a state or a lane is shown by
// its label here, and a code the table does not hold is turned into words
// rather than shown raw. the denominations are those of
// schemas/denomination-taxonomy.json (taxonomy 2026-06-12.1); the
// kit's tests/panel-labels test fails when that file holds a code this
// table does not.

/** @type {Record<string, string>} */
export const TRADITION_LABELS = {
  christian: "Christian",
  muslim: "Muslim",
  hindu: "Hindu",
  buddhist: "Buddhist",
  jewish: "Jewish",
  sikh: "Sikh",
  shinto: "Shinto",
  taoist: "Taoist",
  bahai: "Bahá'í",
  maori: "Māori",
  other: "Other",
  unknown: "Unknown",
};

/** @type {Record<string, string>} */
export const WORSHIP_USE_LABELS = { in_use: "In use", not_in_use: "Not in use", unknown: "Unknown" };

/** @type {Record<string, string>} */
export const DENOMINATION_LABELS = {
  "christian.anglican": "Anglican",
  "christian.catholic": "Catholic",
  "christian.presbyterian": "Presbyterian",
  "christian.methodist": "Methodist",
  "christian.wesleyan_methodist": "Wesleyan Methodist",
  "christian.primitive_methodist": "Primitive Methodist",
  "christian.baptist": "Baptist",
  "christian.pentecostal": "Pentecostal and charismatic",
  "christian.evangelical": "Evangelical",
  "christian.lutheran": "Lutheran",
  "christian.reformed": "Reformed",
  "christian.orthodox": "Orthodox (Eastern and Oriental)",
  "christian.salvation_army": "Salvation Army",
  "christian.brethren": "Brethren",
  "christian.congregational": "Congregational",
  "christian.church_of_christ": "Church of Christ",
  "christian.seventh_day_adventist": "Seventh-day Adventist",
  "christian.nazarene": "Church of the Nazarene",
  "christian.quaker": "Quaker (Religious Society of Friends)",
  "christian.uniting": "Uniting and Union parishes",
  "christian.nondenominational": "Non-denominational",
  "christian.latter_day_saints": "Latter-day Saints",
  "christian.jehovahs_witnesses": "Jehovah's Witnesses",
  "christian.christian_science": "Christian Science",
  "christian.iglesia_ni_cristo": "Iglesia ni Cristo",
  "muslim.sunni": "Sunni",
  "muslim.shia": "Shia",
  "muslim.ahmadiyya": "Ahmadiyya",
  "buddhist.theravada": "Theravada",
  "buddhist.mahayana": "Mahayana",
  "buddhist.vajrayana": "Vajrayana (Tibetan)",
  "buddhist.zen": "Zen",
  "buddhist.soka_gakkai": "Soka Gakkai",
  "hindu.vaishnava": "Vaishnavism",
  "hindu.swaminarayan": "Swaminarayan",
  "maori.ratana": "Rātana",
  "maori.ringatu": "Ringatū",
};

// the raw strings openstreetmap carries for a denomination
/** @type {Record<string, string>} */
const DENOMINATION_ALIASES = {
  "anglican": "Anglican",
  "anglo_catholic": "Anglican",
  "catholic": "Catholic",
  "roman_catholic": "Catholic",
  "marist": "Catholic",
  "presbyterian": "Presbyterian",
  "methodist": "Methodist",
  "wesleyan": "Methodist",
  "baptist": "Baptist",
  "southern_baptist": "Baptist",
  "reformed_baptist": "Baptist",
  "independent_baptist": "Baptist",
  "pentecostal": "Pentecostal and charismatic",
  "assemblies_of_god": "Pentecostal and charismatic",
  "apostolic": "Pentecostal and charismatic",
  "charismatic": "Pentecostal and charismatic",
  "neocharismatic_evangelical": "Pentecostal and charismatic",
  "c3": "Pentecostal and charismatic",
  "vineyard": "Pentecostal and charismatic",
  "evangelical": "Evangelical",
  "lutheran": "Lutheran",
  "reformed": "Reformed",
  "orthodox": "Orthodox (Eastern and Oriental)",
  "greek_orthodox": "Orthodox (Eastern and Oriental)",
  "russian_orthodox": "Orthodox (Eastern and Oriental)",
  "serbian_orthodox": "Orthodox (Eastern and Oriental)",
  "romanian_orthodox": "Orthodox (Eastern and Oriental)",
  "coptic_orthodox": "Orthodox (Eastern and Oriental)",
  "indian_orthodox": "Orthodox (Eastern and Oriental)",
  "salvation_army": "Salvation Army",
  "salvation army": "Salvation Army",
  "brethren": "Brethren",
  "exclusive_brethren": "Brethren",
  "plymouth_brethren": "Brethren",
  "congregational": "Congregational",
  "church_of_christ": "Church of Christ",
  "seventh_day_adventist": "Seventh-day Adventist",
  "nazarene": "Church of the Nazarene",
  "quaker": "Quaker (Religious Society of Friends)",
  "united church": "Uniting and Union parishes",
  "uniting": "Uniting and Union parishes",
  "nondenominational": "Non-denominational",
  "interdenominational": "Non-denominational",
  "evangelical_non-denominational": "Non-denominational",
  "mormon": "Latter-day Saints",
  "latter-day_saints": "Latter-day Saints",
  "latter-day saints": "Latter-day Saints",
  "latter_day_saints": "Latter-day Saints",
  "jehovahs_witness": "Jehovah's Witnesses",
  "jehovah's witnesses": "Jehovah's Witnesses",
  "christian_science": "Christian Science",
  "christ_scientist": "Christian Science",
  "iglesia_ni_cristo": "Iglesia ni Cristo",
  "sunni": "Sunni",
  "shia": "Shia",
  "ahmadiyya": "Ahmadiyya",
  "theravada": "Theravada",
  "mahayana": "Mahayana",
  "tibetan": "Vajrayana (Tibetan)",
  "gelug": "Vajrayana (Tibetan)",
  "rinzai": "Zen",
  "soka_gakkai": "Soka Gakkai",
  "vaishnavism": "Vaishnavism",
  "swaminarayan": "Swaminarayan",
  "ratana": "Rātana",
  "ringatu": "Ringatū",
};

/** @type {Record<string, string>} */
export const STATE_LABELS = { open: "Open", accepted: "Accepted", released: "Released", declined: "Declined", withdrawn: "Withdrawn" };

/** @type {Record<string, string>} */
export const RESULT_LABELS = { pass: "passed", fail: "failed", flag: "flagged", not_checked: "not checked" };

/** @param {unknown} code a code the table does not hold, in words */
export function words(code) {
  const raw = String(code ?? "").trim();
  if (!raw) return "";
  // "christian.anglican" names the last part; "in_use" reads as two words
  const last = raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw;
  const spaced = last.replace(/[_-]+/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : raw;
}

/** @param {string} facet @param {unknown} value the value shown for one claim */
export function labelOf(facet, value) {
  const v = String(value ?? "").trim();
  if (!v) return "";
  const key = v.toLowerCase();
  if (facet === "tradition") return TRADITION_LABELS[key] || words(v);
  if (facet === "worship_use") return WORSHIP_USE_LABELS[key] || words(v);
  if (facet === "denomination") return DENOMINATION_LABELS[key] || DENOMINATION_ALIASES[key] || (/^[a-z0-9_.-]+$/.test(v) ? words(v) : v);
  if (facet === "state") return STATE_LABELS[key] || words(v);
  if (facet === "result") return RESULT_LABELS[key] || words(v);
  return v;
}
