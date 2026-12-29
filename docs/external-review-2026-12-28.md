# CMSP external review, 2026-12-28

> **Dated review snapshot.** This is a read-only review of commit
> `c60bb2d483738840587ca0fba80877f580516742` (2026-12-18, "Verify complete
> numbered histories before live event playback"). It changes no code, workflow,
> lock, or living document. The living status stays in [STATUS](STATUS.md).

Scope: this repository only. It is the third of four read-only reviews the
project owner requested, in the order Aether, SEF, CMSP, OPB. Each review is
published as one write-up in its own repository, and nothing else was changed.
This repository was previously reviewed as `Composable-Game-Platform` at commit
`35e0611` (2026-11-21); that review found two issues, and this one re-checked both.

## Verdict

The platform's own code is in strong shape: the type check is clean, the full
Node suite and every browser gate I could run pass, and the source has no
TODO markers or type-system escapes. Both findings from the November review are
**still open** at this commit, and the first of them is the most important item
in this report: the local console API checks the `Host` header on writes but not
on its read routes.

## Method and governing law

- WPAI Constitution frozen at `6c4995cc6e5c786c3df5f0835832c4bac46f7868`
  (accepted `main`, skill and pack 7.19.0), verified byte-exact with the
  canonical `check-frozen-load.py`.
- Reviewed from a clean clone. Installs, builds and tests ran in a separate
  scratch copy, so no `node_modules`, `dist` or test output touched the
  repository. The reviewed commit was still the remote `main` head at the end of
  the review.
- Compared the code, CI, documentation and tests against `AGENTS.md`, `docs/STATUS.md`
  and `package.json`.

## Verification results

Node 22.24.0 on Linux, with a matching-protocol Chromium (version 159) supplied
from the sandbox so that the browser gates could run.

| Check | Result |
|---|---|
| `npm ci` | PASS (installed with browser download skipped) |
| `tsc -p tsconfig.foundations.json --noEmit` | PASS, no diagnostics |
| `verify-wasm.ts`, `check-wasm-module.ts`, `check-module-package.ts` (Wasm and JavaScript examples) | PASS |
| Every test file named in `npm test` (45 files) | PASS: 410 tests, 0 failed, 0 skipped |
| Test list completeness | PASS: all 45 tracked `*.test.ts` files are in the `npm test` list |
| `console:check`, `console:lantern`, `console:studio`, `console:world` | PASS (exit 0; world prints no success line) |
| Local Markdown links (94 files, 163 links) | 0 broken |
| Source scan | 0 TODO/FIXME/HACK; 0 `@ts-ignore`, `@ts-expect-error`, or `any` |
| Re-check of F1 with a probe against the real console server | Still reproduces (F1) |
| Re-check of F2 by reading `scripts/browser-wasm.ts` | Still present (F2) |

### Verification limits

- The Windows-only jobs were not run: desktop packaging (Electron), the player
  build, `qualify-windows-release`, and the CI `studio` matrix on Windows. The
  `package.json` test list includes `window-exercise.test.ts` and
  `qualify-windows-release.test.ts`; they passed here as listed, but the
  Windows behavior they model was not exercised on Windows.
- `wit-prototype.yml` (Rust 1.99, wasm32 target, Chromium and Firefox) and
  `aether-cgp-rebuild.yml` (needs Aether at a pinned commit) were not run.
- The Chromium used was 159, not the revision the project's Playwright
  (1.64.0) downloads, so the browser gates were exercised on a near-current
  build but not the exact CI one.
- `npm audit` was not run, GitHub Actions status was not read, and the 10-minute
  hang described in F2 was not re-created, because a working browser was available.

## Findings

Severity is the reviewer's judgment: Medium means fix soon, Low means fix when
touching the area, Info means no action required.

### F1 (Medium, carried over from 2026-11-21, still open): Host validation covers writes but not reads

In `scripts/console-api.ts`, `requireLoopback` (a `Host` allow-list of
`127.0.0.1`, `localhost`, `::1`) is called only from the stored-session artifact,
resource and release routes, the desktop bind route, and, through
`requireLocalSameOrigin`, from the generic POST path. The other read routes
never check `Host`: `/api/status`, `/api/store/catalog`, `/api/store/verify`,
`/api/store/staging`, `/api/providers`, `/api/project`, `/api/project/game-save`,
`/api/project/scene`, `/api/project/leases` and `/api/project/resolve`. The static
file handler in `scripts/serve-console.ts` has no `Host` check either.

I probed a real `createConsoleServer` instance bound to `127.0.0.1` with a
temporary store. A request with `Host: evil.example:80` received **HTTP 200** on
`/api/status` (which returns the absolute store directory path), `/api/store/catalog`,
`/api/store/verify`, `/api/providers` and `/api/project/leases`, while the same
`Host` on `POST /api/project/composition` was refused with 403. The probe store
had no project configured; by reading the code, `/api/project` returns the project
profile once one is configured, with the same missing check.

Why it matters: a loopback bind is not authentication. A web page the user
visits can use DNS rebinding to make the browser send requests to the local
server under an attacker-controlled hostname, and the `Origin`-equals-`Host`
check on writes does not help for reads. The attacker learns local paths, the
installed-module inventory and the project profile. Stored-session bytes and
all writes stay protected, so the exposure is read-only metadata.

Recommendation: add one guard before routing, in `createConsoleServer`, that
validates `Host` on every request, static files included, and add a test that
sends a non-loopback `Host` to every route and requires refusal. The same
gap exists one level up: the Constitution's security law has no rule that requires
`Host` validation on a loopback service.

### F2 (Medium, carried over from 2026-11-21, still open): a browser launch failure leaks the test server and hangs the process

`scripts/browser-wasm.ts` starts a server with `listen(server)` and then
calls `chromium.launch(...)` before entering the `try` block whose `finally`
closes the server. This happens in three functions, at lines 65 to 66, 166 to 167 and
335 to 336. If Chromium cannot launch, the launch error propagates, the HTTP
server keeps the event loop alive and `npm test` never exits. In November this
turned a missing browser into a 10-minute timeout of the whole suite instead of
a fast failure.

Recommendation: move `chromium.launch` inside the `try`, or close the server in
a `finally` that wraps both steps, and add a test that forces a launch error.

### F3 (Low): CI hardening gaps

None of the three workflows declares `permissions:`, so the default token
scope applies. Actions are pinned to tags, not commit SHAs, and the tags are
inconsistent between files (`checkout@v4` and `@v6`, `setup-node@v4` and `@v6`,
`setup-python@v5`). `wit-prototype.yml` installs Rust with
`curl ... https://sh.rustup.rs | sh`. Every `npm ci` runs with `--no-audit`,
and `playwright install --with-deps` runs a system package installation. The
sibling repository SEF shows the target state: commit-SHA pins, read-only
permissions and `persist-credentials: false`.

### F4 (Low): the Constitution pointer is not enforced and is not the current accepted commit

`AGENTS.md` records "Accepted source commit: `087717b0f06d01fc41cdf01b18490817964e24f2`".
The current accepted canonical `main` is `6c4995cc6e5c`. No workflow in this repository
checks the pin or the law, so the line is documentation only. The Constitution
says each top-level call freezes the then-accepted `main`, so the recorded
commit should be read as history, not as the governing revision. Aether, by contrast, pins
a revision that CI verifies byte for byte.

### F5 (Low): errors are mapped to status codes by message text

`scripts/console-api.ts` (lines 805 to 806) chooses 403, 409 or 400 by testing whether
the error message contains words such as "loopback", "same-origin", "already exists"
or "not configured". Rewording a message silently changes a security-relevant
status code. Typed error classes or a code field would remove the coupling.

### F6 (Info): cross-repository pins are behind

Aether's CI pins CMSP at `0deefa50d658` (2026-12-06), which is 46 commits behind
this review's commit. CMSP's `aether-cgp-rebuild.yml` pins Aether at
`90d18661502e`, while Aether `main` was at `4090171abb8c` when reviewed. These pins
look deliberate, but the combined state that OPB claims has not been proved at
the heads of all three repositories.

### F7 (Info): size

`src/packages/local-store.ts` is 2,226 lines, `scripts/browser-compose-entry.ts`
1,712, `src/foundations/host.ts` 1,608 and `src/foundations/wasm-build.ts` 1,594.
`docs/STATUS.md` is a stack of very long single-line paragraphs, one per
release step, which makes the current state hard to scan.

## What is working well

- The `npm test` list is complete: 45 listed files equals 45 tracked test files,
  so no test is silently left out.
- Strict typing with no escapes, zero TODO markers, and clean docs links.
- Closed, bounded request parsing: a 16 KiB body limit, a 1 MiB limit for scene
  and export routes, strict JSON that rejects duplicate keys, and a path check
  for session resources.
- Stored session bytes stay unread until trusted-development authorization, and
  writes require a same-origin browser request.
- Windows and Linux are both mandatory in the platform policy, with the
  decision recorded in ADR 0028 and `GATE-CHANGES.json`.

## Suggested order of work

1. F1: one pre-routing `Host` guard plus a test over every route.
2. F2: make the browser tests close their servers on a failed launch.
3. F3 and F4: add `permissions:`, pin actions by SHA, and either verify or remove
   the Constitution pointer line.
4. F5 and F6: typed errors, and a planned refresh of the cross-repo pins.

Review run under the WPAI Constitution frozen at `6c4995cc6e5c`; none of the
items above has been applied.

## Follow-up, 2026-12-29

**Correction to F2.** The finding said a launch failure leaked the test server
in three functions of `scripts/browser-wasm.ts`. That was wrong for two of
them: `runBrowserCompositionCheck` and `runBrowserSimulationCheck` already close
the server in an outer `finally`. Only `runBrowserWasmCheck` leaked. It is
fixed, and a regression test now fails against the old code. A smaller related
problem in the other two is also fixed: a failure before `listen()` made
`server.close` reject, which hid the original error and skipped removal of the
temporary directory.

**Status of the other findings.** F1 (Host check on every route), F3 (workflow
permissions and commit-pinned actions) and F4 (Constitution pointer) are
addressed in the commit that adds this note. Still open: the `curl | sh` rustup
install and `npm ci --no-audit` under F3, and F5.
