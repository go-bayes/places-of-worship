// the rule pow export verify applies to a published text (reads_as_personal_detail
// in crates/pow-cli/src/export.rs), mirrored: any at sign or spelt-out "at" or
// "dot", words about where a person lives or their number, or a telephone
// number. schemas/fixtures/source-claim-contact.v1.json holds the vectors both
// sides are tested against. no imports, so every module can share it

// a telephone number: a run of 7 to 15 digits joined only by spaces, dots,
// hyphens or brackets, starting with 0, + or a bracket that opens on 0 or +
// or holds a three-digit area code (so a bracketed year range such as
// "(1886-1890)" is not one), ending at a
// word's end, and not a plain decimal. c8 reads free text with it too
export function readsAsTelephone(text: string): boolean {
  const chars = [...text.toLowerCase()];
  const digit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
  let i = 0;
  while (i < chars.length) {
    const areaCode = chars[i + 4] === ")" && [1, 2, 3].every((k) => digit(chars[i + k]));
    const opens = chars[i] === "0" || chars[i] === "+" || (chars[i] === "(" && (chars[i + 1] === "0" || chars[i + 1] === "+" || areaCode));
    // a book's number is not a telephone number: "ISBN 0 19 852663 6"
    const isbn = chars.slice(0, i).join("").replace(/[\s:-]+$/, "").endsWith("isbn");
    const startOk = opens && !isbn && (i === 0 || !(digit(chars[i - 1]) || chars[i - 1] === "." || chars[i - 1] === ","));
    if (startOk) {
      let digits = 0;
      let j = i;
      while (j < chars.length && (digit(chars[j]) || " .-()+".includes(chars[j]))) {
        if (digit(chars[j])) digits += 1;
        j += 1;
      }
      const wholeNumber = j >= chars.length || !/^[a-z0-9]$/i.test(chars[j]);
      const run = chars.slice(i, j);
      const separators = run.filter((c) => !digit(c)).length;
      // a plain decimal such as 169.03500 has one dot and no other mark
      const decimal = run.filter((c) => c === ".").length === 1 && separators === 1;
      if (digits >= 7 && digits <= 15 && wholeNumber && !decimal) return true;
      i = Math.max(j, i + 1);
      continue;
    }
    i += 1;
  }
  return false;
}

const CONTACT_WORDS = ["lives at", "lives in", "home address", "phone number", "mobile number"];
export function readsAsContactDetail(text: string): boolean {
  const lower = text.toLowerCase();
  if (/[@\uFF20\uFE6B]/.test(lower) || lower.includes("[at]") || lower.includes("(at)") || lower.includes(" dot ")) return true;
  if (CONTACT_WORDS.some((w) => lower.includes(w))) return true;
  return readsAsTelephone(text);
}
