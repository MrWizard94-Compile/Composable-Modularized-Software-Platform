import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runBrowserCompositionCheck, runBrowserWasmCheck } from "../../scripts/browser-wasm.ts";

describe("chromium isolate", () => {
  it("runs the shared guest runtime in a real browser worker", { timeout: 60_000 }, async () => {
    await runBrowserWasmCheck();
  });

  it("composes a guest with createBrowserWasmBackend in Chromium", { timeout: 60_000 }, async () => {
    await runBrowserCompositionCheck();
  });

  it("exits instead of hanging when Chromium cannot launch", { timeout: 60_000 }, () => {
    // A child process, because Playwright reads the browser path at import time. The child
    // catches the failure as the test runner does, so a leaked server keeps it alive.
    const emptyBrowsers = mkdtempSync(join(tmpdir(), "cgp-no-browser-"));
    try {
      const script = `const gate = await import(${JSON.stringify(new URL("../../scripts/browser-wasm.ts", import.meta.url).href)});
try { await gate.runBrowserWasmCheck(); } catch (error) { console.error(String(error)); process.exitCode = 1; }`;
      const child = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
        env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: emptyBrowsers },
        encoding: "utf8",
        timeout: 30_000,
      });
      assert.equal(child.signal, null, "the gate hung and had to be killed");
      assert.notEqual(child.status, 0);
      assert.match(child.stderr, /Executable doesn't exist/);
    } finally {
      rmSync(emptyBrowsers, { recursive: true, force: true });
    }
  });
});
