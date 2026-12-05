// live regional map countLabels order and colours, with an added Other category
export const religionCategories = Object.freeze([
  { key: "christian", label: "Christian", color: "#c8143a" },
  { key: "muslim", label: "Muslim", color: "#12a361" },
  { key: "hindu", label: "Hindu", color: "#f0900a" },
  { key: "buddhist", label: "Buddhist", color: "#fbe36a" },
  { key: "jewish", label: "Jewish", color: "#1f3fef" },
  { key: "sikh", label: "Sikh", color: "#8f7df7" },
  { key: "shinto", label: "Shinto", color: "#b4467f" },
  { key: "taoist", label: "Taoist", color: "#45c8e8" },
  { key: "unknown", label: "Unknown", color: "#a4a6aa" },
  { key: "other", label: "Other", color: "#64748b" }
].map(Object.freeze));

const keys = new Set(religionCategories.map(({ key }) => key));

export function categoriseReligion(religion) {
  if (religion == null) return "unknown";
  const key = String(religion).trim().toLowerCase();
  if (key === "") return "unknown";
  return keys.has(key) ? key : "other";
}
