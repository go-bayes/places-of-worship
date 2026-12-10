// synthetic sentinels for the leak guard (round 1, p3). a Brazilian card
// made up for the tests, carrying the sentinel position in every field a
// position or a map link could travel in. no real place: the name, the
// municipality and the numbers are invented, and the numbers sit in the
// Brazil box so the guard must catch them.
// synthetic source ids: the excluded sentinel the guard always refuses,
// and a source whose coordinates are withheld
// (the excluded sentinel is guard.mjs's EXCLUDED_SENTINEL)
export const WITHHELD_SOURCE = "syn-withheld-source";
export const SENTINEL = Object.freeze({ lat: -11.111117, lon: -55.555553 });
export const SENTINEL_STRINGS = Object.freeze(["11.111117", "55.555553"]);
const pair = `${SENTINEL.lat}, ${SENTINEL.lon}`;

// the fields the import strips, each with the sentinel: location, claims'
// values, origin and source wording, match.point, excerpts, evidence with a
// map link, map, Street View and OpenStreetMap links
export function sentinelCard() {
  return {
    source_id: WITHHELD_SOURCE,
    batch_id: "syn-withheld-source-batch-synthetic",
    coordinates_withheld: true,
    candidate_ref: "synthetic-br-0001",
    name: "Capela Sintetica de Teste",
    municipality: "Municipio Sintetico",
    location: { lat: SENTINEL.lat, lon: SENTINEL.lon },
    claims: [
      { field: "location", value: pair },
      { field: "position", value: [SENTINEL.lon, SENTINEL.lat] },
      { field: "name", value: "Capela Sintetica de Teste" },
    ],
    origin: `surveyed at ${pair}`,
    source_wording: `address point ${SENTINEL.lat} ${SENTINEL.lon}`,
    match: { point: { lat: SENTINEL.lat, lon: SENTINEL.lon }, method: "synthetic" },
    excerpts: [`the chapel stands at ${pair} beside the square`],
    evidence: `see https://www.google.com/maps/@${SENTINEL.lat},${SENTINEL.lon},18z`,
    map_url: `https://www.google.com/maps/search/?api=1&query=${SENTINEL.lat},${SENTINEL.lon}`,
    street_view_url: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${SENTINEL.lat},${SENTINEL.lon}`,
    osm_url: `https://www.openstreetmap.org/?mlat=${SENTINEL.lat}&mlon=${SENTINEL.lon}#map=18/${SENTINEL.lat}/${SENTINEL.lon}`,
  };
}

// each listed field alone on an otherwise clean card, so a test can show the
// guard catches every one of them separately
export const SENTINEL_FIELDS = Object.freeze(["location", "claims", "origin", "source_wording", "match", "excerpts", "evidence", "map_url", "street_view_url", "osm_url"]);
export function sentinelVariants() {
  const full = sentinelCard();
  return SENTINEL_FIELDS.map((field) => ({ field, card: { ...strippedCard(), [field]: full[field] } }));
}

// a map link with no number in it, on a Brazilian card
export function bareLinkCard() {
  return { ...strippedCard(), evidence: "checked on https://www.openstreetmap.org/way/1 and the street view" };
}

// the card with the position and links taken out: name and municipality
// only, as the import is to leave it
export function strippedCard() {
  const c = sentinelCard();
  return { source_id: c.source_id, batch_id: c.batch_id, coordinates_withheld: true, candidate_ref: c.candidate_ref, name: c.name, municipality: c.municipality, claims: [c.claims[2]] };
}

// the same leaks shaped as the preview's import takes them
// (docs/development/batch-review.md): one single-card Brazilian batch for
// each place a position or a map link could hide in a card that passes the
// argument validator, one batch of the excluded source, and a clean
// name-only control. the leaks must be refused by the import's own check,
// whose message names a path and never a value
const guides = (extra = {}) => ({ status: "draft", why: ["Synthetic card for the leak guard."], how: [{ id: "check-name", text: "Search the name." }], dont: ["Synthetic text."], ...extra });
const nameOnly = (extra = {}) => ({ kind: "name_only", name: "Capela Sintetica de Teste", municipality: "Municipio Sintetico", guides: guides(), details: [{ label: "Source", value: "synthetic" }], links: [], ...extra });
export function sentinelImportCards() {
  const full = sentinelCard();
  return [
    ["a standard card with a location", { ...nameOnly(), kind: "standard", location: { lat: SENTINEL.lat, lon: SENTINEL.lon }, tiles: "allowed" }],
    ["the name", nameOnly({ name: `Capela ${pair}` })],
    ["the municipality", nameOnly({ municipality: full.source_wording })],
    ["a why line", nameOnly({ guides: guides({ why: [full.origin] }) })],
    ["a check", nameOnly({ guides: guides({ how: [{ id: "check-map", text: full.excerpts[0] }] }) })],
    ["a don't line", nameOnly({ guides: guides({ dont: [`the point ${SENTINEL.lon} ${SENTINEL.lat} is approximate`] }) })],
    ["a detail", nameOnly({ details: [{ label: "Match point", value: JSON.stringify(full.match.point) }] })],
    ["a detail in degrees", nameOnly({ details: [{ label: "Position", value: "11°06′40″S 55°33′20″W" }] })],
    ["a map link", nameOnly({ links: [{ label: "Map", url: full.map_url }] })],
    ["a Street View link", nameOnly({ links: [{ label: "Street View", url: full.street_view_url }] })],
    ["an OpenStreetMap link", nameOnly({ links: [{ label: "Map", url: full.osm_url }] })],
    ["a map link with no number", nameOnly({ links: [{ label: "Map", url: "https://www.openstreetmap.org/way/1" }] })],
  ];
}
export const cleanNameOnlyCard = () => nameOnly();
