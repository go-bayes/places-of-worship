// exercise the actual launcher's choices without launching a browser or touching a user cache.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { engineInstalled, launch } from "../lib/browser.mjs";

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "kit-builds-"));
  const cache = join(home, "Library/Caches/ms-playwright");
  const saved = { HOME: process.env.HOME, CHROMIUM_PATH: process.env.CHROMIUM_PATH };
  process.env.HOME = home;
  delete process.env.CHROMIUM_PATH;
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(home, { recursive: true, force: true });
  });
  const install = (rel, mode = 0o755) => {
    const path = join(cache, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "path selection only", { mode });
    return path;
  };
  t.mock.method(chromium, "executablePath", () => join(cache, "chromium-100/unused/chrome"));
  t.mock.method(webkit, "executablePath", () => join(cache, "webkit-100/pw_run.sh"));
  for (const type of [chromium, webkit]) t.mock.method(type, "launch", async options => options?.executablePath);
  return { install, cache };
}

test("an empty cache does not advertise a browser", (t) => {
  fixture(t);
  assert.equal(engineInstalled("chromium"), false);
  assert.equal(engineInstalled("webkit"), false);
  assert.equal(engineInstalled("unrecognised"), false);
});

test("webkit honours its own build, then a usable cached build in numerical order", async (t) => {
  const { install } = fixture(t);
  install("webkit-900/pw_run.sh");
  const valid = install("webkit-1000/pw_run.sh");
  install("webkit-1001/pw_run.sh", 0o644);
  install("webkit-1002/unfinished");
  install("webkit-1003-old/pw_run.sh");
  assert.equal(await launch("webkit"), valid);
  install("webkit-100/pw_run.sh");
  assert.equal(await launch("webkit"), undefined);
});

test("a new chromium shell need not have one particular build number", { skip: process.platform !== "darwin" }, async (t) => {
  const { install } = fixture(t);
  const shell = "chrome-headless-shell-mac-" + process.arch + "/chrome-headless-shell";
  install("chromium_headless_shell-900/" + shell);
  const valid = install("chromium_headless_shell-1000/" + shell);
  install("chromium_headless_shell-1001/unfinished");
  assert.equal(await launch("chromium"), valid);
  assert.equal(engineInstalled("chromium"), true);
  install("chromium_headless_shell-100/" + shell);
  assert.equal(await launch("chromium"), undefined);
  process.env.CHROMIUM_PATH = install("manual/chrome");
  assert.equal(await launch("chromium"), process.env.CHROMIUM_PATH);
});

test("an explicit missing chromium path cannot silently switch to a cached binary", async (t) => {
  const { install, cache } = fixture(t);
  install("chromium-100/unused/chrome");
  assert.equal(engineInstalled("chromium"), true);
  process.env.CHROMIUM_PATH = join(cache, "missing");
  assert.equal(engineInstalled("chromium"), false);
  assert.equal(await launch("chromium"), process.env.CHROMIUM_PATH);
});
