# Auto testing architecture

This document describes the implemented unit-testing path and the points where the remaining test layers can attach.

## Scope

Implemented:

- multi-project settings in the sidebar: local projects and optional GitHub repositories;
- reading the current conversation workspace (session header `cwd`) and registering a local project when the user asks for tests;
- a `auto_testing` Agent tool with `unit`, `verify`, `status`, `configure`, `check_prs`;
- serial run queue;
- generation runs that create a new DSH conversation and validate its result;
- direct unit-test command verification;
- PR polling per watched GitHub project, per-head deduplication and detached worktrees;
- per-project runs, test assets and test logs, readable through the sidebar API.

Not implemented: combination, API e2e, session snapshot, browser e2e or performance suites. The PR trigger currently enqueues only the unit suite.

## Components

| File | Responsibility |
|---|---|
| `index.js` | Cordis plugin `apply`: resolves Host config, owns the service, registers the tool, registers `/auto-testing/api/*`, starts/stops the service. |
| `src/core.js` | Pure helpers, including input normalization, local-project detection, legacy state migration, command discovery, result validation, test count parsing and PR tracking. |
| `src/store.js` | Atomic `state.json` persistence, migration and corrupt-file recovery. |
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
5. A PR poll timer starts when at least one GitHub project has PR watch enabled. A startup check runs shortly after boot for every watched project.

## Sidebar API

All routes are under `/auto-testing` and require:

- `x-auto-testing-request: 1`;
- a loopback host matching `ctx.webServer.getOrigin()`;
- when present, an `Origin` equal to that origin.

| Method and path | Operation |
|---|---|
| `GET /auto-testing/api/state` | Projects, selected project, per-project watcher state, queue/active run, recent run summaries. |
| `PUT /auto-testing/api/project` | Create or update a project (optional `id`), validate and save settings. On first GitHub watch enable, wait for the PR baseline check. |
| `POST /auto-testing/api/project/select` | Select one registered project for the sidebar. |
| `POST /auto-testing/api/run` | Queue `generate` or `verify` for the selected or specified `projectId`. |
| `POST /auto-testing/api/pr/check` | Run one PR check immediately for a GitHub project. |
| `GET /auto-testing/api/runs/:id` | Read one run summary. |
| `GET /auto-testing/api/runs/:id/asset?path=...` | Read a text asset recorded for that run (test file, test document, report, result, stdout/stderr log), capped at 512 KiB. |

The browser calls relative paths, so it uses the same authenticated DSH Web session as the rest of the UI. The Host route itself is only a same-origin management API.

## Tool

`ctx.tools.register` registers `auto_testing` for the Agent. It uses the same `AutoTesting` methods as the sidebar. It refuses calls made from an auto-testing worker conversation to avoid recursive runs.

| Action | Implementation |
|---|---|
| `unit` | Resolve/create the target project from explicit `projectId`/`directory`, containing project for the session `cwd`, a project-like `cwd`, or the selected project; `queueGenerate`, then optionally `waitForRun`. |
| `verify` | Same target resolution; `queueVerify`, then optionally `waitForRun`. |
| `status` | `getState`/`getRun`. |
| `configure` | Resolve/create/update a project; repo is optional, directory/projectId identifies the target. |
| `check_prs` | `checkPrs('tool', projectId)` for a GitHub project. |

`unit` returns immediately after creating the conversation by default (`wait: false`), so the initiating conversation stays interactive; `wait: true` blocks for up to `maxWaitSeconds` (default 600, accepted range 5–600). `verify` waits by default. The tool call itself has an 11-minute timeout, enough for the maximum wait plus overhead. If the wait ends while the run is still in progress, the run continues; later `status` calls can read it.

Target resolution for chat actions (highest priority first):

1. explicit `projectId`;
2. explicit absolute `directory`, registered if new;
3. a registered project whose directory contains the session's `header.cwd`;
4. if no such project exists, a session `cwd` that looks like a project (project marker files, including common ecosystem manifests and `.sln`/`.csproj` files) is registered as a local project;
5. otherwise the sidebar's selected project only when its directory lies inside the session `cwd`;
6. if the session `cwd` is unrelated to every registered/selected project, the action fails with an instruction to pass `directory` or `projectId` instead of silently testing the selected project.

The resolved project is selected in the sidebar. New local projects need only a directory and have no GitHub repository or PR watch.

## Run state

Persisted state in `<stateDir>/state.json`:

```text
{
  version: 2,
  projectRevision: 2,
  selectedProjectId: "<project-id>" | null,
  projects: [
    {
      id, name, repo, repoUrl, directory, testCommand,
      prWatch: { enabled, intervalSeconds },
      pr: { repo, initialized, seen: { "<pr-number>": "<head-sha>" }, lastCheckAt, lastError, lastOpenCount },
      createdAt, updatedAt
    }
  ],
  runs: [ { ..., projectId: "<project-id>", ... } ],
  activeRunId: "<run-id>" | null
}
```

Legacy v1 state (`project` + `pr`) is migrated on load. Projects are derived from the legacy selected project plus distinct run project snapshots, and runs receive their `projectId` by directory. `projectRevision` increases on project saves and selection; the sidebar uses it to pull changes made by another caller (such as the chat `configure` action) into a clean form, without overwriting unsaved local edits. The selected project is exposed as a compatibility `project` property and its watcher as `watcher` in `getState()`.

A run summary contains its `projectId`, project name/directory/local flag, mode (`generate`/`verify`), trigger (`sidebar`/`chat`/`pr`), status, optional repository, trigger PR, conversation ID (generate only), focus, test command, counts, test files, unit doc, code flow, report/result paths, stdout/stderr log paths and log tails. It never contains a GitHub token.

Run assets are the recorded `testFiles`, `unitDocPath`, `reportPath`, `resultPath`, `stdoutLogPath` and `stderrLogPath`. `getRunAsset` only reads one of those recorded paths (test files must resolve inside the run's project directory) and returns text capped at 512 KiB.

`getState()` returns all retained run summaries (up to the shared `runLimit`, currently 60); the client filters them by project, so the selected project's history and assets are not hidden behind another project's recent runs.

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
6. Rename the conversation to the run title: plugin name, project name and short run id, or a PR number. The run history separately shows the requested focus, so generated runs with the same project remain distinguishable.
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

`checkPrs(trigger, projectId)` is single-flight per project; the timer calls `checkDuePrs`, which checks each GitHub project with watch enabled when its interval is due. A successful check:

1. lists open PRs (drafts included) via `gh pr list`;
2. calls `stepPrTracking`:
   - first successful check records every current head as baseline and starts nothing;
   - later checks queue PRs whose head SHA changed or that are new;
   - PR numbers absent from the current open set are dropped, so reopening a PR triggers again;
3. creates queued verify runs and saves once;
4. starts the queue if idle.

A failed `gh` call stores `lastError` without changing the seen set. The next successful check compares against the last successful heads, so a transient failure does not lose changes.

When project settings are saved:

- changing a project's repository or local directory resets that project's PR tracking and baselines on the next successful check;
- changing only the command or watch switch preserves tracking;
- creating a new project, including one registered from a chat `cwd` or directory, leaves other projects' tracking untouched;
- a local project has empty repository and no PR checking;
- the save waits for an in-flight check before changing settings, so an old repository's result cannot be applied to the new project.

## Client panel

`client.js` registers:

- a `sidebar.panellist` entry with id `auto-testing`, order 11;
- a keyed `main` panel with key `auto-testing`.

It uses only React from the module table and no Harness Client component package. The panel:

- polls `GET /state` every 2.5 seconds (slower while the page is hidden);
- lists projects, switches the selected project through `POST /project/select`, and creates/edits projects with an optional GitHub repository;
- can pick a directory through `ctx.uiWorkspace.pickDirectory()`;
- starts generation/verification runs;
- checks PRs manually;
- opens the generated conversation through the Client Session catalog and `ctx.uiWorkspace.openSession`;
- shows active progress and only the selected project's recent runs, test counts, errors, document paths and PR links;
- lists the selected project's generated test files/test documents/reports and reads them through `GET /runs/:id/asset`; run details also open full stdout/stderr logs and report contents;
- uses theme tokens (`--dsw-alias-*`) and has Chinese and English strings.

The visual layout follows the host's management-panel patterns, but remains an independent component.

## Adding the other test layers

The natural extension point is the run's `type` (currently always `unit`) and mode:

- add suite descriptors to the project settings or a new run request;
- map a suite descriptor to one of the existing executors (an Agent conversation or a direct command);
- widen the PR trigger to enqueue the matrix, while keeping per-`(suite, headSha)` dedup;
- store one result per suite or define a parent run that owns child suite runs.

The current state schema has a single `activeRunId`; a matrix will either keep the single concurrency slot or introduce suite-level child records. The unit path deliberately keeps generation and verification separate: generation may edit test files and documents, while verification executes an existing command in a clean worktree and never edits the checkout.
