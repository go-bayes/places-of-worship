# refuse to write a published data product whose text carries internal
# process wording (licence deliberation, internal rulings and approvals,
# outstanding requests to providers, task numbers, agent working notes).
#
# the patterns are shared with the ci check (scripts/check_public_text.mjs)
# through scripts/public-text-markers.json. area-summary builders run from the
# repository root, source this file, and call assert_public_text() on each
# product immediately before writing it, so a rebuild cannot restore wording
# that the published files no longer carry.

public_text_markers <- function(path = "scripts/public-text-markers.json") {
  jsonlite::fromJSON(path, simplifyVector = FALSE)$markers
}

assert_public_text <- function(x, label = "product", markers = public_text_markers()) {
  strings <- rapply(list(x), as.character, classes = c("character", "factor"), how = "unlist")
  strings <- unique(strings[!is.na(strings)])
  for (m in markers) {
    hit <- grepl(m$pattern, strings, perl = TRUE, ignore.case = grepl("i", m$flags, fixed = TRUE))
    if (any(hit)) {
      stop(sprintf(
        "%s carries internal process wording (%s): %s",
        label, m$name, substr(strings[hit][1], 1, 200)
      ), call. = FALSE)
    }
  }
  invisible(x)
}
