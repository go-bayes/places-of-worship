// public sign-in capability check for live deployments: returns the configured
// public WorkOS AuthKit client ID only while POW_AUTH_WORKOS=1 is set on the
// deployment. never exposes any secret or private deployment metadata.
import { query } from "./_generated/server";

declare const process: { env: Record<string, string | undefined> };

export const publicConfig = query({
  args: {},
  handler: async () => {
    const workosClientId =
      process.env.POW_AUTH_WORKOS === "1" && process.env.WORKOS_CLIENT_ID
        ? process.env.WORKOS_CLIENT_ID
        : null;
    return { workos_client_id: workosClientId };
  },
});
