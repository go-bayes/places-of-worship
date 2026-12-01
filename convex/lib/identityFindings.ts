// identity findings (definition 0.1.7): the passages of a record that a
// review_v2 acceptance must answer with one finding each, matched by
// passage_key. a passage is a resumption (a gap derived not in use or
// unknown, followed by a worship segment), a move (a relocated end or a
// moved_from link), or a change of community (one link ending and another
// beginning across one date, or a denomination_changed change). a record
// with no passage needs no finding.
import type { ListIdentityPassagesFn } from "./portalContracts.ts";

// signature fixed here; the body follows. nothing calls it yet
export const listIdentityPassages: ListIdentityPassagesFn = () => {
  throw new Error("listIdentityPassages is not implemented yet");
};
