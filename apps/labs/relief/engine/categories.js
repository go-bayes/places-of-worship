// live regional map countLabels order and colours, with an added Other category
export const religionCategories = Object.freeze([
  { key: "christian", label: "Christian", color: "#fd4c63" },
  { key: "muslim", label: "Muslim", color: "#3f9f72" },
  { key: "hindu", label: "Hindu", color: "#e48509" },
  { key: "buddhist", label: "Buddhist", color: "#dcce36" },
  { key: "jewish", label: "Jewish", color: "#5992fd" },
  { key: "sikh", label: "Sikh", color: "#c4b1ff" },
  { key: "shinto", label: "Shinto", color: "#de5ac3" },
  { key: "taoist", label: "Taoist", color: "#64e0df" },
  { key: "unknown", label: "Unknown", color: "#9ca3af" },
  { key: "other", label: "Other", color: "#64748b" }
].map(Object.freeze));

const keys = new Set(religionCategories.map(({ key }) => key));

export function categoriseReligion(religion) {
  if (religion == null) return "unknown";
  const key = String(religion).trim().toLowerCase();
  if (key === "") return "unknown";
  return keys.has(key) ? key : "other";
}
