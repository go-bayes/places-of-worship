// the rule pow export verify applies to a published text (reads_as_personal_detail
// in crates/pow-cli/src/export.rs), mirrored: any at sign or spelt-out "at" or
// "dot", words about where a person lives or their number, or a telephone
// number. schemas/fixtures/source-claim-contact.v1.json holds the vectors both
// sides are tested against. no imports, so every module can share it

// a telephone number: a run of 7 to 15 digits joined only by spaces, dots,
// hyphens or brackets, starting with 0, + or a bracket that opens on 0 or +
// or holds a one- to four-digit dialling code, wherever it stands in
// the text: the run ends at its last digit, and the character after that digit
// is not a letter or a digit. not a telephone number: a plain decimal
// ("169.03500"), a bracketed year range of two years from 1000 to 2099
// ("(1886-1890)", "(1886 to 1890)"), and a valid ISBN-10 or ISBN-13 after the
// word ISBN ("ISBN 0 19 852663 6", "ISBN 978-0-19-852663-6"). c8 reads free
// text with it too
const YEAR_RANGE = /^\((?:1\d{3}|20\d{2})\s*(?:-|\u2013|to)\s*(?:1\d{3}|20\d{2})\)/;
export function validIsbn(digits: number[]): boolean {
  if (digits.length === 10) return digits.reduce((sum, d, k) => sum + d * (10 - k), 0) % 11 === 0;
  if (digits.length === 13) return digits.reduce((sum, d, k) => sum + d * (k % 2 === 0 ? 1 : 3), 0) % 10 === 0;
  return false;
}
export function readsAsTelephone(text: string): boolean {
  const chars = [...text.toLowerCase()];
  const digit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === "(") {
      const range = YEAR_RANGE.exec(chars.slice(i).join(""));
      if (range) {
        i += [...range[0]].length;
        continue;
      }
    }
    // a book's number after the word ISBN is skipped whole, when its checksum holds
    if (digit(chars[i]) && chars.slice(0, i).join("").replace(/[\s:-]+$/, "").endsWith("isbn")) {
      let j = i;
      while (j < chars.length && (digit(chars[j]) || " -".includes(chars[j]))) j += 1;
      if (validIsbn(chars.slice(i, j).filter((c) => digit(c)).map(Number))) {
        i = j;
        continue;
      }
    }
    // a bracket opens a number when it opens on 0 or + ("(04)", "(+64)") or
    // holds a dialling or area code of one to four digits ("(4)", "(555)"); a
    // bracketed long number such as a timestamp, "(1796632638123)", does not
    let code = i + 1;
    while (digit(chars[code])) code += 1;
    const dialling = code - i - 1 >= 1 && code - i - 1 <= 4 && chars[code] === ")";
    // or holds digit groups joined by spaces, hyphens or dots that total a
    // telephone number's 7 to 15 digits, whatever the first digit ("(800-555-0199)");
    // a single unbroken run ("(1796632638123)") is not
    let inner = i + 1;
    let innerDigits = 0;
    let groups = 0;
    while (inner < chars.length && (digit(chars[inner]) || " -.".includes(chars[inner]))) {
      if (digit(chars[inner])) {
        innerDigits += 1;
        if (!digit(chars[inner - 1])) groups += 1;
      }
      inner += 1;
    }
    const grouped = groups >= 2 && innerDigits >= 7 && innerDigits <= 15 && chars[inner] === ")";
    const opens = chars[i] === "0" || chars[i] === "+" || (chars[i] === "(" && (chars[i + 1] === "0" || chars[i + 1] === "+" || dialling || grouped));
    const startOk = opens && (i === 0 || !(digit(chars[i - 1]) || chars[i - 1] === "." || chars[i - 1] === ","));
    if (startOk) {
      let j = i;
      while (j < chars.length && (digit(chars[j]) || " .-()+".includes(chars[j]))) j += 1;
      // the run ends at its last digit
      let end = j;
      while (end > i && !digit(chars[end - 1])) end -= 1;
      const run = chars.slice(i, end);
      const runDigits = run.filter((c) => digit(c)).map(Number);
      const wholeNumber = end >= chars.length || !/^[a-z0-9]$/i.test(chars[end]);
      const separators = run.length - runDigits.length;
      // a plain decimal such as 169.03500 has one dot and no other mark
      const decimal = run.filter((c) => c === ".").length === 1 && separators === 1;
      if (runDigits.length >= 7 && runDigits.length <= 15 && wholeNumber && !decimal) return true;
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
