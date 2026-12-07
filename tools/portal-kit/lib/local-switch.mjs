// the kit's local switch. the committed pages and convex-config.js name the
// hosted backend; the kit's server rewrites the served copy so that every
// backend address, including each page's content-security-policy, names the
// loopback backend instead. nothing in the repository is edited.

// any hosted convex deployment, cloud (functions) or site (http actions)
export const HOSTED_BACKEND = /https:\/\/[a-z0-9-]+\.convex\.(cloud|site)/g;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

// true when a url points at this machine
export function isLoopback(url) {
  try {
    return LOOPBACK_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

// refuses any backend that is not on this machine
export function assertLocalBackend(url, label = "backend") {
  if (!isLoopback(url)) {
    throw new Error(`portal kit: the ${label} must be a loopback address, not ${url}`);
  }
  return url;
}

// the cloud and site addresses of the local backend
export function localTargets({ cloudPort = 3260, sitePort = 3261 } = {}) {
  return {
    cloud: assertLocalBackend(`http://127.0.0.1:${cloudPort}`),
    site: assertLocalBackend(`http://127.0.0.1:${sitePort}`, "site"),
  };
}

// the served copy of a text file: every hosted backend address becomes the
// local one. in a page's policy the websocket form is added beside it, so a
// later client that syncs over a socket is allowed to reach the local
// backend and nothing else
export function rewriteServed(text, targets) {
  if (!text.includes(".convex.")) return text;
  const wsCloud = targets.cloud.replace(/^http/, "ws");
  return text
    .replace(/(connect-src[^;"]*?)https:\/\/[a-z0-9-]+\.convex\.cloud/g, `$1${targets.cloud} ${wsCloud}`)
    .replace(HOSTED_BACKEND, (match, kind) => (kind === "site" ? targets.site : targets.cloud));
}

// every hosted backend address left in a text; the switch's tests and the
// server's own check read this
export function hostedBackendsIn(text) {
  return [...text.matchAll(HOSTED_BACKEND)].map((m) => m[0]);
}

// a browser request that calls a convex backend: the http api, the sync
// socket, or an http action on the site port
export function isBackendCall(url, targets) {
  const u = new URL(url);
  if (/\.convex\.(cloud|site)$/.test(u.hostname)) return true;
  if (/^\/api\/(query|mutation|action|run\/|\d+\.\d+\/sync)/.test(u.pathname)) return true;
  const origin = u.origin.replace(/^ws/, "http");
  return origin === targets.cloud || origin === targets.site;
}

// a backend call is allowed only when it goes to the local backend
export function backendCallAllowed(url, targets) {
  const origin = new URL(url).origin.replace(/^ws/, "http");
  return origin === targets.cloud || origin === targets.site;
}
