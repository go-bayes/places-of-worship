# contact rule shared by scripts/normalize_global_places.R and
# scripts/build_global_review_queue.R; run those scripts from the repository
# root so that they can source this file.
#
# contact details copied from openstreetmap stay out of every product built
# here, because the outputs can be published and some of the numbers are
# personal mobiles. a tag is dropped when its key is a contact key (telephone,
# mobile, fax, email, any contact:* key, a social-media handle), or when a
# free-text tag (note, description, comment, fixme and their subkeys) gives an
# email address, a telephone number, or the name of an office holder such as
# an imam or a pastor. the cases in scripts/tests/fixtures/contact-tag-cases.json
# pin the rule; scripts/tests/test_contact_tags.R checks them.

contact_key_pattern <- paste0(
  "^(?:contact:.+",
  "|(?:phone|mobile|fax|e-?mail)(?:_\\d+|:.+)?",
  "|(?:facebook|instagram|twitter)(?::.+)?",
  "|.+:(?:phone|mobile|fax|e-?mail))$"
)
contact_free_text_tags <- c("note", "description", "comment", "fixme")
contact_value_pattern <- paste(
  # email address
  "[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+",
  # international number: + country code, then at least six more digits
  "\\+\\d{1,3}[ .-]?\\(?\\d{1,4}\\)?(?:[ .-]?\\d){5,}",
  # domestic number with a leading 0 area or mobile prefix
  "(?<![\\d.])\\(?0\\d{1,3}\\)?[ .-]?\\d{3}[ .-]?\\d{3,4}(?![\\d.])",
  # local seven-digit number
  "(?<![\\d.])\\d{3}[ .-]\\d{4}(?![\\d.])",
  # a named office holder
  "\\b(?i:imam|iman|pastor|priest|vicar|reverend|revd|rev|father|fr|rabbi|sheikh|shaykh|swami|elder)\\b\\.?\\s+(?:(?i:is)\\s+)?[A-Z][a-z]",
  sep = "|"
)

drop_contact_tags <- function(tags) {
  if (length(tags) == 0) {
    return(tags)
  }
  keys <- names(tags)
  by_key <- grepl(contact_key_pattern, keys, perl = TRUE, ignore.case = TRUE)
  in_free_text <- tolower(sub(":.*$", "", keys)) %in% contact_free_text_tags
  by_value <- in_free_text & vapply(tags, function(value) {
    is.character(value) && length(value) == 1 && grepl(contact_value_pattern, value, perl = TRUE)
  }, logical(1))
  tags[!(by_key | by_value)]
}
