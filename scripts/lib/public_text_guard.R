# refuse to write a published data product whose text carries internal
# process wording (licence deliberation, internal rulings and approvals,
# outstanding requests to providers, task numbers, agent working notes).
#
# the patterns are shared with the ci check (scripts/check_public_text.mjs)
# and the python guard (scripts/lib/public_text_guard.py) through
# scripts/public-text-markers.json. area-summary builders source this file and
# call assert_public_text() on each product before writing it, so a rebuild
# cannot restore wording that the published files no longer carry. values and
# names are both read: character and factor values anywhere in nested lists,
# data frames and sf objects, and every list, column and element name; runs of
# white space, line breaks included, are read as one space.

public_text_markers <- function(path = "scripts/public-text-markers.json") {
  jsonlite::fromJSON(path, simplifyVector = FALSE)$markers
}

public_text_strings <- function(x) {
  # collect into a list of chunks and flatten once, so large products stay linear
  chunks <- list()
  walk <- function(v) {
    nm <- names(v)
    if (!is.null(nm)) chunks[[length(chunks) + 1L]] <<- nm
    if (is.list(v)) {
      for (el in v) walk(el)
    } else if (is.character(v) || is.factor(v)) {
      chunks[[length(chunks) + 1L]] <<- unique(as.character(v))
    }
  }
  walk(x)
  out <- unique(unlist(chunks, use.names = FALSE))
  out <- out[!is.na(out) & nzchar(out)]
  gsub("[[:space:]]+", " ", out, perl = TRUE)
}

assert_public_text <- function(x, label = "product", markers = public_text_markers()) {
  strings <- public_text_strings(x)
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
