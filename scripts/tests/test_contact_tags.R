# checks the contact rule in scripts/contact_tags.R against the shared cases.
# run from the repository root: Rscript scripts/tests/test_contact_tags.R
suppressPackageStartupMessages(library(jsonlite))
source(file.path("scripts", "contact_tags.R"))

cases <- fromJSON(file.path("scripts", "tests", "fixtures", "contact-tag-cases.json"), simplifyVector = FALSE)$cases
failures <- 0
for (case in cases) {
  tags <- setNames(list(case$value), case$key)
  dropped <- length(drop_contact_tags(tags)) == 0
  if (!identical(dropped, isTRUE(case$drop))) {
    failures <- failures + 1
    message(sprintf("FAIL %s = %s: expected drop %s", case$key, case$value, case$drop))
  }
}
if (failures > 0) {
  stop(sprintf("%d of %d contact-tag cases failed", failures, length(cases)))
}
cat(sprintf("contact-tag cases pass: %d\n", length(cases)))
