// prefer the build playwright expects. a partly installed cache can contain
// several revisions, including empty directories and non-executable files.
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function runnable(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function shellPath() {
  if (process.platform === "darwin") return "chrome-headless-shell-mac-" + process.arch + "/chrome-headless-shell";
  if (process.platform === "linux") return process.arch === "arm64" ? "chrome-linux/headless_shell" : "chrome-headless-shell-linux64/chrome-headless-shell";
  if (process.platform === "win32") return "chrome-headless-shell-win64/chrome-headless-shell.exe";
}

// resolve relative to the package's own cache, including PLAYWRIGHT_BROWSERS_PATH.
// no executablePath override means playwright will launch its default build.
export function browserBuild(type) {
  const engine = type.name();
  if (engine === "chromium" && process.env.CHROMIUM_PATH) {
    const path = process.env.CHROMIUM_PATH;
    return { installed: runnable(path), executablePath: path };
  }
  const preferred = type.executablePath();
  const match = /^(.*)[/\\](chromium|webkit|firefox)-(\d+)[/\\](.+)$/.exec(preferred);
  if (!match || match[2] !== engine) return { installed: runnable(preferred) };
  const [, cache, , revision, normal] = match;
  const prefix = engine === "chromium" ? "chromium_headless_shell" : engine;
  const tail = engine === "chromium" ? shellPath() : normal;
  if (tail && runnable(join(cache, prefix + "-" + revision, tail))) return { installed: true };
  if (runnable(preferred)) return { installed: true, executablePath: preferred };
  if (!tail) return { installed: false };
  let dirs;
  try {
    dirs = readdirSync(cache);
  } catch (error) {
    if (error.code === "ENOENT") return { installed: false };
    throw error;
  }
  const pattern = new RegExp("^" + prefix + "-[0-9]+$");
  const build = (dir) => Number(dir.slice(prefix.length + 1));
  for (const dir of dirs.filter(d => pattern.test(d)).sort((a, b) => build(b) - build(a))) {
    const path = join(cache, dir, tail);
    if (runnable(path)) return { installed: true, executablePath: path };
  }
  return { installed: false };
}
