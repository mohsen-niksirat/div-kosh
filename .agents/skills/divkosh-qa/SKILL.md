---
name: divkosh-qa
description: QA workflow for the div-kosh (rostam-vs-divs) repository. Use before and after fixing bugs or changing gameplay/web code to check git state, reproduce regressions red-first, run npm test, bump and verify sw.js, test mobile and desktop viewports in a browser, and report verified evidence separately from untested items.
---

# div-kosh QA Workflow (`divkosh-qa`)

Run these steps in order on local `rostam-vs-divs` work. Leave commits, pushes, deploys, `tgcloud/`, `.tgcloud/`, and secrets untouched unless the user explicitly asks.

## 1. Check Git State & Context
Run `git status --short` and `git rev-parse --short HEAD` (plus `git log -n 3 --oneline`). Read `AGENTS.md`, `AGENT_GUIDE.md`, `README.md`, and the source files in scope. Record any drift from the requested baseline commit and preserve existing user files (such as `graphify-out/`).
- **Done when:** Current `HEAD`, dirty/untracked files, and scope boundaries are recorded.

## 2. Capture Baseline & Write a Failing (Red) Regression Test
Run `npm test` and `npm run sw:check` before editing to establish the baseline. Write a focused regression test reproducing the exact reported bug and run it so it fails for the expected reason before changing production code.
- **Done when:** Baseline results are recorded and the new regression test exits non-zero on the unpatched code with the expected failure message.

## 3. Apply Minimal Fix & Wire Regression Test Into `npm test`
Edit only the files required for the defect. Keep legacy test/simulation contracts intact. Ensure the new regression test is executed by `package.json` `scripts.test` with zero new runtime dependencies.
- **Done when:** The failing test passes and `git diff` contains only targeted changes within scope.

## 4. Run Full Suite & Service Worker Checks
Run `npm test`. Whenever any file under `web/` changes, run `npm run sw:bump` followed by `npm run sw:check` so cache hashes stay deterministic and current.
- **Done when:** `npm test` exits 0 and (for `web/` edits) both `sw:bump` and `sw:check` exit 0.

## 5. Verify Mobile & Desktop in a Browser
Serve locally with `node tests/serve.mjs` and test on `360x640`, `390x844`, and desktop (e.g. `1280x720`) via headless browser automation or built-in browser tooling (if neither is available and Playwright is absent, install only a pinned official `playwright` + Chromium in an isolated test folder outside the repo, or report the limitation). Close the server cleanly after testing. Check console errors, exceptions, failed requests, and real interactive flows.
- **Done when:** Viewport checks complete with exact observed outputs and the temporary server port is closed.

## 6. Report Evidence & Separate Untested Items
Include:
- Git `HEAD`, modified/untracked files, and any baseline mismatch
- Before/after test outputs and exact reproducible commands
- Browser simulation findings clearly separated from real physical phone testing
- A short manual checklist for the user on a real device
- Honest list of untested/unverified items (e.g. real touch hardware, GPU frame times, live deploy)
- **Done when:** Every claim maps to a command output or browser observation recorded in this run.
