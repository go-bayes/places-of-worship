// the place registry (definition 0.1.7, line 107): site_id is the
// place-of-worship identifier. resolveOrMintPlace runs inside
// recordAcceptance when the outcome is accepted: it reuses the task's
// place, or the one active place its duplicate or same-site link names,
// or mints one. a task's own map ref with no place yet becomes the
// site_id, so published ids stay stable; otherwise the id is "pow:" and 26
// random base32 characters. nothing is deleted or reused.
import type { ResolveOrMintPlaceFn } from "./portalContracts.ts";

// signature fixed here; the body follows. nothing calls it yet
export const resolveOrMintPlace: ResolveOrMintPlaceFn = async () => {
  throw new Error("resolveOrMintPlace is not implemented yet");
};
