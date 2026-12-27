// optional test point for offline portal runs. the actual map must decode the
// vector tile, render the place, recognise a tap and open the ordinary card.
// the identifier and properties are fixture values, never a published pin.
export const PLACE_HOST = "tiles.placemap.org";
const EXTENT = 4096;
const PROPS = {
  id: "n990000000001", osm_type: "node", osm_id: "990000000001",
  name: "Wellington Cathedral of Saint Paul", religion: "christian",
  denomination: "anglican", country: "nz", amenity: "place_of_worship",
};
const LON = 174.7790;
const LAT = -41.2780;

// a single point layer needs only unsigned integers and length-delimited fields.
function uint(n) {
  const bytes = [];
  while (n > 127) {
    bytes.push((n & 127) + 128);
    n >>>= 7;
  }
  return [...bytes, n];
}

function field(id, value) {
  if (typeof value === "number") return [id << 3, ...uint(value)];
  const bytes = typeof value === "string" ? Buffer.from(value) : value;
  return [(id << 3) + 2, ...uint(bytes.length), ...bytes];
}

function point(x, y) {
  const props = Object.entries(PROPS);
  const tags = props.flatMap((_, i) => [i, i]);
  // command 9 means one move. the offsets from the tile origin are positive.
  const geometry = [9, ...uint(2 * x), ...uint(2 * y)];
  const feature = [...field(2, tags), ...field(3, 1), ...field(4, geometry)];
  const layer = [
    ...field(15, 2), ...field(1, "places"), ...field(2, feature),
    ...props.flatMap(([key]) => field(3, key)),
    ...props.flatMap(([, value]) => field(4, field(1, value))),
    ...field(5, EXTENT),
  ];
  return Buffer.from(field(3, layer));
}

export function tileBody(url) {
  const target = new URL(url);
  if (target.hostname !== PLACE_HOST) throw new Error("unexpected tile host");
  const match = /^\/places-v2-\d{8}-grid\/(\d+)\/(\d+)\/(\d+)$/.exec(target.pathname);
  if (!match) return Buffer.alloc(0);
  const [z, tileX, tileY] = match.slice(1).map(Number);
  if (z < 7 || z > 18) return Buffer.alloc(0);
  const scale = 2 ** z;
  const x = (LON + 180) / 360 * scale;
  const y = (1 - Math.asinh(Math.tan(LAT * Math.PI / 180)) / Math.PI) / 2 * scale;
  if (tileX !== Math.floor(x) || tileY !== Math.floor(y)) return Buffer.alloc(0);
  return point(Math.round((x - tileX) * EXTENT), Math.round((y - tileY) * EXTENT));
}

export async function servePlaceTile(route) {
  return route.fulfill({
    status: 200,
    contentType: "application/vnd.mapbox-vector-tile",
    headers: { "access-control-allow-origin": "*", "x-portal-kit-place": "fixture" },
    body: tileBody(route.request().url()),
  });
}
