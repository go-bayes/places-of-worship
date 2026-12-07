// helpers for kit tests whose subject is something else (round 5, lane b).
//
// the reviewer's name confirmation (b1): a decision refused only because a
// typed name is not yet confirmed names those names; the test's reviewer
// confirms them as the panel does (its own step), and the decision is made
// again. tests of the name route itself (integration/round-5-b) call
// confirmName directly.
//
// a batch released in steps (b2): releaseBatch answers "releasing" for a
// batch of more than forty changes; the lead's panel reads batchRelease until
// it is released or refused, and so do these tests. a refusal is thrown with
// the backend's reason, as the one-step release throws it
// a fixture's label without digits: an import's label with a digit goes to
// lane 2 for a reviewer's Confirm (round 5 repair), so a label meant to ride
// the rules spells its numbers as consonants (0 b, 1 c, 2 d … 9 m)
export const noDigits = (text) => String(text).replace(/\d/g, (d) => "bcdfghjklm"[Number(d)]);

export function namesToConfirm(path, args, error) {
  if (path !== "placeChanges:decide" || args?.outcome !== "accepted") return null;
  const m = /Confirm the name first: "(.*)"\. A reviewer confirms/.exec(String(error?.message ?? error));
  return m ? m[1].split('", "') : null;
}

export async function untilReleased(callOnce, who, first, { timeoutMs = 600000 } = {}) {
  if (!first || first.status !== "releasing") return first;
  const until = Date.now() + timeoutMs;
  for (;;) {
    const now = await callOnce(who, "query", "placeChanges:batchRelease", { batchId: first.batch_id });
    if (now.status === "released") return { ...now, repeated: false };
    if (now.status === "refused") throw new Error(now.refused);
    if (Date.now() > until) throw new Error(`batch ${first.batch_id} still ${now.status} after ${timeoutMs} ms (${now.message})`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function awaitingRelease(callOnce) {
  return async (who, kind, path, args) => {
    const out = await callOnce(who, kind, path, args);
    return path === "placeChanges:releaseBatch" ? untilReleased(callOnce, who, out) : out;
  };
}

export function confirmingCall(callOnce) {
  const released = awaitingRelease(callOnce);
  return async (who, kind, path, args) => {
    try {
      return await released(who, kind, path, args);
    } catch (error) {
      const names = namesToConfirm(path, args, error);
      if (!names) throw error;
      await callOnce(who, "mutation", "placeChanges:confirmName", { serial: args.serial, names });
      return released(who, kind, path, args);
    }
  };
}
