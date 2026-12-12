// unit tests for contributor batch-nomination validation rules
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|mjs|js|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  MAX_BATCH_NOMINATION_BYTES,
  sanitiseFileName,
  validateBatchNominationText,
  validateUploadedBatchFile,
} = await import("./batchNominations.ts");

test("validateUploadedBatchFile accepts PDF, CSV, XLSX and XLS within size cap", () => {
  assert.deepEqual(
    validateUploadedBatchFile({ fileName: "C:\\fakepath\\vanuatu-1967.pdf", contentType: "application/pdf", byteSize: 4096 }),
    { ok: true, fileName: "vanuatu-1967.pdf", contentType: "application/pdf" },
  );
  assert.deepEqual(
    validateUploadedBatchFile({ fileName: "parishes.csv", contentType: "text/csv; charset=utf-8", byteSize: 1024 }),
    { ok: true, fileName: "parishes.csv", contentType: "text/csv" },
  );
  assert.deepEqual(
    validateUploadedBatchFile({ fileName: "survey.xlsx", contentType: "", byteSize: 2048 }),
    { ok: true, fileName: "survey.xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  );
  assert.deepEqual(
    validateUploadedBatchFile({ fileName: "legacy.xls", contentType: "application/vnd.ms-excel", byteSize: 512 }),
    { ok: true, fileName: "legacy.xls", contentType: "application/vnd.ms-excel" },
  );
});

test("validateUploadedBatchFile rejects unsupported extensions, MIME mismatches, oversize/empty blobs and personal details in filenames", () => {
  assert.equal(validateUploadedBatchFile({ fileName: "script.html", contentType: "text/html", byteSize: 100 }).ok, false);
  assert.equal(validateUploadedBatchFile({ fileName: "archive.zip", contentType: "application/zip", byteSize: 100 }).ok, false);
  assert.equal(validateUploadedBatchFile({ fileName: "report.pdf", contentType: "text/html", byteSize: 100 }).ok, false);
  assert.equal(validateUploadedBatchFile({ fileName: "empty.pdf", contentType: "application/pdf", byteSize: 0 }).ok, false);
  assert.equal(validateUploadedBatchFile({ fileName: "huge.pdf", contentType: "application/pdf", byteSize: MAX_BATCH_NOMINATION_BYTES + 1 }).ok, false);
  assert.equal(validateUploadedBatchFile({ fileName: "contact-021-555-1234.pdf", contentType: "application/pdf", byteSize: 500 }).ok, false);
  assert.equal(sanitiseFileName("../dir/file\u0000name.csv"), "filename.csv");
});

test("validateBatchNominationText validates lengths, country code and personal details", () => {
  const ok = validateBatchNominationText({
    title: "Vanuatu parish list 1967",
    countryCode: "vu",
    sourceName: "Archival mission yearbook",
    licenceNote: "Permission granted by compiler for research use",
    notes: "Pages 12 to 44; coordinates absent.",
  });
  assert.deepEqual(ok, {
    ok: true,
    title: "Vanuatu parish list 1967",
    countryCode: "VU",
    sourceName: "Archival mission yearbook",
    licenceNote: "Permission granted by compiler for research use",
    notes: "Pages 12 to 44; coordinates absent.",
  });

  assert.equal(validateBatchNominationText({ title: "ab", sourceName: "Valid", licenceNote: "Public domain" }).ok, false);
  assert.equal(validateBatchNominationText({ title: "Valid title", countryCode: "NZL", sourceName: "Valid", licenceNote: "Public domain" }).ok, false);
  assert.equal(validateBatchNominationText({ title: "Valid title", sourceName: "Email warden@example.org", licenceNote: "Public domain" }).ok, false);
  assert.equal(validateBatchNominationText({ title: "Valid title", sourceName: "Valid source", licenceNote: "Call 021 555 1234 for reuse" }).ok, false);
});
