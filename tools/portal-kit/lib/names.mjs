// the reviewer's name confirmation (round 5, b1) for kit tests whose subject
// is something else. a decision refused only because a typed name is not yet
// confirmed names those names; the test's reviewer confirms them as the panel
// does (its own step), and the decision is made again. tests of the name
// route itself (integration/round-5-b) call confirmName directly
export function namesToConfirm(path, args, error) {
  if (path !== "placeChanges:decide" || args?.outcome !== "accepted") return null;
  const m = /Confirm the name first: "(.*)"\. A reviewer confirms/.exec(String(error?.message ?? error));
  return m ? m[1].split('", "') : null;
}

export function confirmingCall(callOnce) {
  return async (who, kind, path, args) => {
    try {
      return await callOnce(who, kind, path, args);
    } catch (error) {
      const names = namesToConfirm(path, args, error);
      if (!names) throw error;
      await callOnce(who, "mutation", "placeChanges:confirmName", { serial: args.serial, names });
      return callOnce(who, kind, path, args);
    }
  };
}
