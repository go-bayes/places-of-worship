// live regional map countLabels order and colours, with an added Other category
export const religionCategories = Object.freeze([
  { key: "christian", label: "Christian", color: "#b4193f" },
  { key: "muslim", label: "Muslim", color: "#0b6641" },
  { key: "hindu", label: "Hindu", color: "#a25f14" },
  { key: "buddhist", label: "Buddhist", color: "#aa8703" },
  { key: "jewish", label: "Jewish", color: "#1f58ab" },
  { key: "sikh", label: "Sikh", color: "#6b40fe" },
  { key: "shinto", label: "Shinto", color: "#874d7b" },
  { key: "taoist", label: "Taoist", color: "#1685a4" },
  { key: "unknown", label: "Unknown", color: "#636363" },
  { key: "other", label: "Other", color: "#64748b" }
].map(Object.freeze));

const keys = new Set(religionCategories.map(({ key }) => key));

export function categoriseReligion(religion) {
  if (religion == null) return "unknown";
  const key = String(religion).trim().toLowerCase();
  if (key === "") return "unknown";
  return keys.has(key) ? key : "other";
}
