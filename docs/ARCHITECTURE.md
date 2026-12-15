# Auto testing architecture

This document describes the implemented unit-testing path and the points where the remaining test layers can attach.

## Scope

Implemented:

- project settings from the sidebar;
- a `auto_testing` Agent tool with `unit`, `verify`, `status`, `configure`, `check_prs`;
- serial run queue;
- generation runs that create a new DSH conversation and validate its result;
- direct unit-test command verification;
- PR polling, per-head deduplication and detached worktrees.

Not implemented: combination, API e2e, session snapshot, browser e2e or performance suites. The PR trigger currently enqueues only the unit suite.

## Components

| File | Responsibility |
|---|---|
| `index.js` | Cordis plugin `apply`: resolves Host config, owns the service, registers the tool, registers `/auto-testing/api/*`, starts/stops the service. |
| `src/core.js` | Pure helpers, including input normalization, command discovery, result validation, test count parsing and PR tracking. |
| `src/store.js` | Atomic `state.json` persistence and corrupt-file recovery. |
| `src/runner.js` | `AutoTesting`: state, queue, DSH session orchestration, shell execution, PR polling, reports. |
| `src/gh.js` | Finds the GitHub CLI, reads PR rows and normalizes them. |
| `src/git.js` | Fetches a PR head, creates and removes a detached worktree. |
| `client.js` | DSH browser panel and sidebar icon; calls the Host API with same-origin requests. |

## Host startup

1. `apply(ctx, config)` normalizes Host config and creates the state directory.
2. `StateStore` loads `state.json`; malformed JSON is copied to `state.json.corrupt-<timestamp>.json` and the service starts empty.
3. `AutoTesting` resolves the `gh` executable once and installs listeners for `session/event` (`turn/end`) and `agent/error`.
4. It resumes the one active run persisted by `state.activeRunId`:
   - queued runs are simply eligible for the next `pump()`;
   - an interrupted verify run becomes `error` because its subprocess is gone;
   - an interrupted generate run is reattached to its DSH conversation if that conversation can be resolved.
5. The PR poll timer starts if a project exists and PR watch is enabled. A startup check runs shortly after boot.

## Sidebar API

All routes are under `/auto-testing` and require:

- `x-auto-testing-request: 1`;
- a loopback host matching `ctx.webServer.getOrigin()`;
- when present, an `Origin` equal to that origin.

| Method and path | Operation |
|---|---|
| `GET /auto-testing/api/state` | Public project, watcher state, queue/active run, recent run summaries. |
| `PUT /auto-testing/api/project` | Validate/save project settings. On first enable, wait for the PR baseline check. |
| `POST /auto-testing/api/run` | Queue `generate` or `verify` from the sidebar. |
| `POST /auto-testing/api/pr/check` | Run one PR check immediately. |
| `GET /auto-testing/api/runs/:id` | Read one run summary. |

The browser calls relative paths, so it uses the same authenticated DSH Web session as the rest of the UI. The Host route itself is only a same-origin management API.

## Tool

`ctx.tools.register` registers `auto_testing` for the Agent. It uses the same `AutoTesting` methods as the sidebar. It refuses calls made from an auto-testing worker conversation to avoid recursive runs.

| Action | Implementation |
|---|---|
| `unit` | `queueGenerate`, then optionally `waitForRun`. |
| `verify` | `queueVerify`, then optionally `waitForRun`. |
| `status` | `getState`/`getRun`. |
| `configure` | `saveProject` with repo, directory, optional command and watch switch. |
| `check_prs` | `checkPrs('tool')`. |

`unit` returns immediately after creating the conversation by default (`wait: false`), so the initiating conversation stays interactive; `wait: true` blocks for up to `maxWaitSeconds` (default 600, accepted range 5–600). `verify` waits by default. The tool call itself has an 11-minute timeout, enough for the maximum wait plus overhead. If the wait ends while the run is still in progress, the run continues; later `status` calls can read it.

## Run state

Persisted state in `<stateDir>/state.json`:

```text
{
  version: 1,
  projectRevision: 2,
  project: { repo, directory, testCommand, prWatch: { enabled, intervalSeconds } },
  pr: { repo, initialized, seen: { "<pr-number>": "<head-sha>" }, lastCheckAt, lastError, lastOpenCount },
  runs: [ ... newest first ... ],
  activeRunId: "<run-id>" | null
}
```

`projectRevision` increases on every project save. The sidebar uses it to pull changes made by another caller (such as the chat `configure` action) into a clean form, without overwriting unsaved local edits.

A run summary contains the mode (`generate`/`verify`), trigger (`sidebar`/`chat`/`pr`), status, repository, trigger PR, conversation ID (generate only), focus, test command, counts, test files, unit doc, code flow, report/result paths and log tails. It never contains a GitHub token.

Run status:

```text
queued ─▶ running ─┬─▶ passed
                  ├─▶ failed
                  └─▶ error
```

`cancelled` is reserved in the data model but not currently produced by any path.

## Queue

- Only one run is active. `pump()` picks the oldest queued run, sets `activeRunId`, marks it `running`, and launches its executor asynchronously.
- `finishRun` clears the active slot, writes `report.md`, persists state, wakes waiters, then calls `pump()` for the next run.
- The queue is in-memory plus durable statuses. After a DSH restart, the active run is resumed or marked error, then the next queued run can start.
- Run history is capped at 60; active and queued runs are preserved when old terminal runs are trimmed.

## Generation run (`unit`)

1. Check the project directory still exists.
2. Build a prompt from project settings, focus, Host runtime paths and the result file path; persist it in `runs/<id>/prompt.md`.
3. `ctx.workspaceRegistry.create(projectDir)` obtains or creates the DSH workspace.
4. `ctx.sessionController.create` creates a new conversation with `agentPreset: 'standard'` and a deterministic id prefix `auto-testing-`.
5. `permissionPresets.set(..., 'danger-full-access')` allows unattended file edits and shell execution.
6. Rename the conversation to the run title: plugin name, repository and short run id, or a PR number. The run history separately shows the requested focus, so generated runs with the same repository remain distinguishable.
7. Record the session's current last event sequence and submit the prompt through `ctx.sessionController.prompt`.
8. A watcher polls for `turn/end` and `agent/error`; the `session/event` listener also schedules finalization immediately when the turn ends.
9. Finalization reads `runs/<id>/result.json` and validates it:
   - status must be `passed` or `failed`;
   - command must be present;
   - counts must be non-negative and internally consistent;
   - a passing run needs at least one test and zero failures;
   - a failed run needs a failed test or an explicit error;
   - `unitDoc` is required and must resolve to a file inside the project.
10. The run record receives the count, files, document path and code-flow strings; `report.md` is written; waiters are notified.

The agent may only add tests/test support/docs. The prompt forbids commits, pushes, PR creation and production-code changes made solely to make tests pass. If the run times out, the conversation is cancelled and the run becomes `error`. If the conversation ends without a valid result, the run also becomes `error`, with the last assistant message attached to the error for diagnosis.

## Direct verification run (`verify` and PR checks)

1. For a PR run, fetch `refs/pull/<n>/head` from the configured GitHub repository into `refs/auto-testing/pr/<n>`, verify the fetched SHA equals the tracked head SHA, and add a detached worktree under `<stateDir>/worktrees/<run-id>`.
2. The project directory may be a subdirectory of the repository; the test cwd inside the worktree mirrors that relative path.
3. Resolve the command: configured `testCommand`, or `detectTestCommand(cwd)`.
4. Build the shell environment:
   - prepend `<cwd>/node_modules/.bin`;
   - prepend directories of Node/Python runtimes shipped with DSH.
5. Run the command via the platform shell with bounded output (last 4 MiB per stream), a hard timeout, and a process-tree kill on timeout or service shutdown.
6. Write `stdout.log` and `stderr.log`.
7. Parse test counts; exit code 0 with no parsed failures is `passed`, otherwise `failed`/`error` as appropriate.
8. Write `result.json`, `report.md`; remove the worktree; persist the run.

The PR head's fetch uses the local `gh` token only as an HTTPS `Authorization` header for `github.com`. The token is not stored in state or run artifacts. The fetch environment strips `GIT_CONFIG_*` settings injected by other tools, uses the repository's git binary and configures TLS (OpenSSL, with a Schannel retry for Windows).

## PR polling

`checkPrs()` is single-flight. A successful check:

1. lists open PRs (drafts included) via `gh pr list`;
2. calls `stepPrTracking`:
   - first successful check records every current head as baseline and starts nothing;
   - later checks queue PRs whose head SHA changed or that are new;
   - PR numbers absent from the current open set are dropped, so reopening a PR triggers again;
3. creates queued verify runs and saves once;
4. starts the queue if idle.

A failed `gh` call stores `lastError` without changing the seen set. The next successful check compares against the last successful heads, so a transient failure does not lose changes.

When project settings are saved:

- changing the repository or local directory resets PR tracking and baselines on the next successful check;
- changing only the command or watch switch preserves tracking;
- the save waits for an in-flight check before changing settings, so an old repository's result cannot be applied to the new project.

## Client panel

`client.js` registers:

- a `sidebar.panellist` entry with id `auto-testing`, order 11;
- a keyed `main` panel with key `auto-testing`.

It uses only React from the module table and no Harness Client component package. The panel:

- polls `GET /state` every 2.5 seconds (slower while the page is hidden);
- edits and saves project settings;
- can pick a directory through `ctx.uiWorkspace.pickDirectory()`;
- starts generation/verification runs;
- checks PRs manually;
- opens the generated conversation through the Client Session catalog and `ctx.uiWorkspace.openSession`;
- shows active progress, recent runs, test counts, errors, document paths and PR links;
- uses theme tokens (`--dsw-alias-*`) and has Chinese and English strings.

The visual layout follows the host's management-panel patterns, but remains an independent component.

## Adding the other test layers

The natural extension point is the run's `type` (currently always `unit`) and mode:

- add suite descriptors to the project settings or a new run request;
- map a suite descriptor to one of the existing executors (an Agent conversation or a direct command);
- widen the PR trigger to enqueue the matrix, while keeping per-`(suite, headSha)` dedup;
- store one result per suite or define a parent run that owns child suite runs.

The current state schema has a single `activeRunId`; a matrix will either keep the single concurrency slot or introduce suite-level child records. The unit path deliberately keeps generation and verification separate: generation may edit test files and documents, while verification executes an existing command in a clean worktree and never edits the checkout.
