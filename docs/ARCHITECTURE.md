# Auto testing architecture

This document describes the implemented unit, integration, API e2e, browser e2e, benchmark and regression testing paths and the points where the remaining test layers can attach.

## Scope

Implemented:

- multi-project settings in the sidebar: local projects and optional GitHub repositories;
- reading the current conversation workspace (session header `cwd`) and registering a local project when the user asks for tests;
- a `auto_testing` Agent tool with `unit`, `integration`, `api_e2e`, `browser_e2e`, `benchmark`, `test_cases`, `project_map`, `verify`, `regression`, `bootstrap`, `status`, `configure`, `check_prs`;
- serial run queue;
- generation runs that continue a chat request in the current conversation or create a new DSH conversation (sidebar generation and detected local code changes), validating the result;
- optional local source-change watching with filesystem snapshots and prompt diffs;
- direct suite command verification (`unit`, `integration`, `api_e2e`, `browser_e2e` or `benchmark`);
- integration-test plan generation, validation, production-source comparison and independent Host rerun;
- API e2e and browser e2e plan generation, scenario validation, production-source protection, API credential preflight and independent Host rerun;
- performance benchmark generation with fixed workload, explicit metric budgets and Host rerun;
- regression suite discovery, read-only replay, explicit record/refresh, write auditing and PR impact selection;
- optional structured coverage measurement and line-coverage thresholds (total or per file) from project-provided machine-readable reports;
- PR polling per watched GitHub project, per-head deduplication, detached worktrees and the enabled unit/regression suites;
- per-project test-case catalogs grouped by suite/module with descriptions, code locations and logic, scoped prompt-driven case generation/modification, runs, test assets and test logs, readable through the sidebar API.
- per-project code/function maps at `docs/testing/project-map.json`, built from source, tests and docs by a validated AI run, with stable module ids/names, a state cache, load-time refresh, gap reporting and sidebar module selection.

Not implemented: combination or session-snapshot suites. Regression runs use project-provided replay/record/refresh commands. The PR trigger enqueues unit verification and enabled regression replay, not integration, API e2e, browser e2e or benchmark runs. Browser snapshot record/refresh is left to project commands.

## Components

| File | Responsibility |
|---|---|
| `index.js` | Cordis plugin `apply`: resolves Host config, owns the service, registers the tool, registers `/auto-testing/api/*`, starts/stops the service. |
| `src/core.js` | Pure helpers, including input normalization, local-project detection, legacy state migration, command discovery, result validation, generation prompts for all suites, test count parsing (including skipped counts) and PR tracking. |
| `src/integration.js` | Plan/result contracts shared by integration, API e2e and browser e2e; scenario validation, plan coverage and Host verification metadata. |
| `src/benchmark.js` | Benchmark plan/result validation, workload and metric-budget checks, coverage and report-merge helpers. |
| `src/test-cases.js` | Test-case catalog schema and validation, static test-declaration discovery, catalog/discovery merge, code-location resolution, state cache helpers, scope/preservation audits and catalog prompt instructions. |
| `src/project-map.js` | Project-map schema and validation, stable module preservation, source/test/docs fingerprints, structure seeds, map prompts, state cache helpers and map/test gap views. |
| `src/bootstrap.js` | Project-loader result validation, script-path and login-field contracts, credential environment mapping, marker and state sanitization, and secret redaction. |
| `src/coverage.js` | Finds and parses Istanbul, coverage.py and LCOV coverage reports, computes per-file metrics and bounded uncovered locations, and evaluates the configured total/per-file line threshold. |
| `src/regression.js` | Regression command discovery, settings validation, closed impact manifests, glob and selector matching, fail-closed PR selection and selected-command rendering. |
| `src/code-watch.js` | Scans watched source files, stores content-addressed snapshots and builds bounded diff briefs for code-change conversations. |
| `src/store.js` | Atomic `state.json` persistence, migration and corrupt-file recovery. |
| `src/runner.js` | `AutoTesting`: state, queue, DSH session orchestration, shell execution, plan/budget validation and Host reruns, regression write audits, PR polling, reports. |
| `src/gh.js` | Finds the GitHub CLI, reads PR rows and changed-file lists, and normalizes them. |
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
5. A PR poll timer starts when at least one GitHub project has PR watch enabled, and a local code-watch timer starts when at least one project has code watch enabled. Startup checks run shortly after boot for every watched project.

## Sidebar API

All routes are under `/auto-testing` and require:

- `x-auto-testing-request: 1`;
- a loopback host matching `ctx.webServer.getOrigin()`;
- when present, an `Origin` equal to that origin.

| Method and path | Operation |
|---|---|
| `GET /auto-testing/api/state` | Projects, selected project, per-project watcher state, queue/active run, recent run summaries. |
| `PUT /auto-testing/api/project` | Create or update a project (optional `id`), validate and save settings. On first GitHub PR-watch enable it waits for the PR baseline check; enabling or changing local code watch resets/establishes its local baseline. |
| `POST /auto-testing/api/project/select` | Select one registered project for the sidebar. |
| `POST /auto-testing/api/run` | Queue `generate`/`verify` for the selected or specified `projectId`; `type` selects `unit`, `integration`, `api_e2e`, `browser_e2e` or `benchmark`; `type: "regression"` additionally accepts `record`/`refresh` with `confirm: true`. |
| `GET /auto-testing/api/test-cases` | Return the selected project's merged test-case view: catalog metadata, discovered tests, suite/module information, code-location status, summary and catalog error. The Host also writes the parsed view to the state cache. |
| `POST /auto-testing/api/test-cases/run` | Queue a scoped test-case task with `suite`, `prompt`, and either an optional `module` (generate/enrich; when omitted the model resolves one) or `caseIds` (modify); `projectId` is optional. The task runs through the normal suite generation and validation path. |
| `GET /auto-testing/api/project-map` | Return the selected project's map view: provenance, areas, functional modules with case counts, module options and gap lists. |
| `POST /auto-testing/api/project-map/run` | Queue a focused project-map run with `projectId` and optional `focus`; opens a separate conversation and returns immediately. |
| `POST /auto-testing/api/pr/check` | Run one PR check immediately for a GitHub project. |
| `GET /auto-testing/api/runs/:id` | Read one run summary. |
| `GET /auto-testing/api/runs/:id/asset?path=...` | Read a text asset recorded for that run (test file, test document, report, result, stdout/stderr log), capped at 512 KiB. |

The browser calls relative paths, so it uses the same authenticated DSH Web session as the rest of the UI. The Host route itself is only a same-origin management API.

## Tool

`ctx.tools.register` registers `auto_testing` for the Agent. It uses the same `AutoTesting` methods as the sidebar. It refuses calls made from an auto-testing worker conversation to avoid recursive runs, and it blocks non-`status` auto-testing calls while a queued inline run is active in the caller's conversation.

| Action | Implementation |
|---|---|
| `unit` | Resolve/create the target project from explicit `projectId`/`directory`, containing project for the session `cwd`, a project-like `cwd`, or the selected project; queue an inline generation task in the caller's current conversation. |
| `integration` | Same target resolution; queue an inline generation task with `type: "integration"`. |
| `api_e2e` | Same target resolution; queue an inline generation task with `type: "api_e2e"`. The Host preflights configured API environment names. |
| `browser_e2e` | Same target resolution; queue an inline generation task with `type: "browser_e2e"`. |
| `benchmark` | Same target resolution; queue an inline generation task with `type: "benchmark"`. |
| `test_cases` | Same target resolution; pass `suite`, `focus`, and optional `module` or `caseIds`; queue an inline generation task whose `testCaseTask` records the scope and whose prompt requires tests, docs and `docs/testing/test-cases.json` to be updated. Without `module`, the model chooses one from the source and catalog; the Host infers and records it. |
| `project_map` | Same target resolution; queue a separate project-map generation run with optional `focus`; the run returns immediately. |
| `verify` | Same target resolution; `queueVerify` with optional `type` (default `unit`), then optionally `waitForRun`. |
| `regression` | Same target resolution; `mode: generate` queues an inline test-suite conversation, `verify` queues replay, and `record`/`refresh` require explicit confirmation. Omitted mode selects `verify` when a replay command exists, otherwise `generate`. |
| `status` | `getState`/`getRun`. |
| `configure` | Resolve/create/update a project; repo is optional, directory/projectId identifies the target. `testCommand`, `integrationCommand`, `apiE2eCommand`, `apiE2eRequiredEnv`, `browserE2eCommand` and `benchmarkCommand` configure the suites. `coverage` configures the structured coverage gate for unit runs, `regression` configures the deterministic suite, and `codeWatch`/`codeIntervalMinutes` configure optional local source watching. |
| `check_prs` | `checkPrs('tool', projectId)` for a GitHub project. |

`unit`, `integration`, `api_e2e`, `browser_e2e`, `benchmark`, `test_cases` and regression `generate` queue a follow-up through DSH's `Agent.followup` in the caller's current conversation and return immediately; `wait` is ignored for them. The follow-up uses a stable message id (`auto-testing:<run-id>`) and the plugin's message source with `form: "relay"`; the agent does not create, fork, or open another conversation. The current conversation resumes the test task in the next turn after the tool call's turn finishes. Bootstrap, project-map and sidebar generation open a separate conversation; bootstrap verify waits by default.

`verify` waits by default; pass `wait: false` to return after queueing. The tool call itself has an 11-minute timeout, enough for the maximum wait plus overhead. If a wait ends while the run is still in progress, the run continues; later `status` calls can read it.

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
  version: 3,
  projectRevision: 2,
  selectedProjectId: "<project-id>" | null,
  projects: [
    {
      id, name, repo, repoUrl, directory, testCommand, integrationCommand,
      apiE2eCommand, apiE2eRequiredEnv, browserE2eCommand, benchmarkCommand,
      coverage: { enabled, command, report, threshold, perFile },
      regression: { enabled, replayCommand, recordCommand, refreshCommand, selectCommand, fixtureDirs, manifest, runOnPr },
      regressionState: { verifiedAt, verifiedCommand, lastRunId, lastStatus, lastRunAt, lastMode },
      prWatch: { enabled, intervalSeconds },
      pr: { repo, initialized, seen: { "<pr-number>": "<head-sha>" }, lastCheckAt, lastError, lastOpenCount },
      codeWatch: { enabled, intervalSeconds, initialized, lastCheckAt, lastError, lastChangeAt },
      projectMap: { status, path, hash, generatedAt, sourceStamp, moduleCount, areaCount, gapCount, lastRunId, lastError, auto },
      createdAt, updatedAt
    }
  ],
  runs: [ { ..., projectId: "<project-id>", ... } ],
  activeRunId: "<run-id>" | null
}
```

Legacy v1 state (`project` + `pr`) is migrated on load. Projects are derived from the legacy selected project plus distinct run project snapshots, and runs receive their `projectId` by directory. `projectRevision` increases on project saves and selection; the sidebar uses it to pull changes made by another caller (such as the chat `configure` action) into a clean form, without overwriting unsaved local edits. The selected project is exposed as a compatibility `project` property and its watcher as `watcher` in `getState()`.

A run summary contains its `projectId`, project name/directory/local flag, type (`unit`/`integration`/`api_e2e`/`browser_e2e`/`benchmark`/`regression`/`bootstrap`/`project_map`), mode (`generate`/`verify`/`record`/`refresh`), trigger (`sidebar`/`chat`/`pr`/`change`/`load`), status, `inline` marker, optional repository, trigger PR, conversation ID (generate only), focus, changed-file list for code-change runs, test command, counts, test files, unit/integration/suite documents, plan/coverage/scenarios, benchmark metrics/environment, Host verification marker, code flow, report/result/coverage paths, structured coverage, regression scope/audit evidence, test-case task scope (`testCaseTask`), the validated catalog summary (`testCaseCatalog`), project-map metadata (`projectMap`), stdout/stderr log paths and log tails. It never contains a GitHub token or API key value.

Run assets are the recorded `testFiles`, `unitDocPath`, `integrationDocPath`, `suiteDocPath`, `planPath`, `planArtifactPath`, `harnessFiles`, `reportPath`, `resultPath`, `coveragePath`, `stdoutLogPath`, `stderrLogPath`, the test-case catalog snapshot `testCaseCatalog.artifactPath` and the project-map snapshot `projectMap.artifactPath`. `getRunAsset` only reads one of those recorded paths (test files must resolve inside the run's project directory) and returns text capped at 512 KiB.

`getState()` returns all retained run summaries (up to the shared `runLimit`, currently 60); the client filters them by project, so the selected project's history and assets are not hidden behind another project's recent runs.

Run status:

```text
queued ─▶ running ─┬─▶ passed
                  ├─▶ failed
                  ├─▶ skipped
                  └─▶ error
```

`skipped` is produced only by a code-change generation conversation whose assistant decides the changed source does not need new tests. `cancelled` is reserved in the data model but not currently produced by any path.

## Test-case catalog

The long-lived test-case catalog is `docs/testing/test-cases.json` (version 1). `src/test-cases.js` validates each case's stable unique id, suite, module, title, description, project-relative file, stable `testName`, `expected` result, optional line/preconditions/steps/tags/source/notes, and length/safety limits.

`buildTestCaseView(projectDir)` reads the catalog, then scans supported test declarations across the project: JavaScript/TypeScript `test`/`it` names, pytest `test_*` functions, Go `Test*`/`Benchmark*`/`Fuzz*` functions, and Rust `#[test]` functions. Known test files from retained runs are always scanned even when their names are not conventional. Catalog entries are matched one-to-one by relative file plus `testName`; matched entries take the current line number from the source file. An entry whose file is missing is marked `missing`; an existing file whose declaration cannot be matched is marked `unverified`. Tests absent from the catalog are returned as discovered cases with a deterministic `discovered:<hash>` id and `metadataMissing: true`. Test suites for discovered cases are inferred from retained run types, then path conventions (unit/integration/API e2e/browser e2e/benchmark/regression); a best-effort module comes from the directory path. `getTestCases` writes the merged view to `<stateDir>/test-cases/<project-id>.json` as a cache, and can fall back to that cache when the project directory is unavailable.

Scoped AI test-case tasks reuse the ordinary generation queue with `run.testCaseTask`:

- `generate` has a target suite and an optional module and no selected ids;
- `modify` has selected ids and resolved targets marking whether each id came from the catalog or was discovered.

Every test-generation prompt appends catalog instructions; bootstrap and project-map prompts have their own contracts and return before that step. Scoped tasks additionally include the user prompt, target suite/module (when supplied), selected cases and strict preservation rules. When the module is omitted, the prompt instructs the model to inspect the relevant production code, test layout and existing catalog, choose one functional module, and put all added or updated cases under it. Host finalization snapshots any valid catalog before the run (`test-cases-before.json`), validates the catalog afterwards, and requires the run asset snapshot (`test-cases.json`). Existing cases from other suites must remain on standard generation. On scoped tasks, all existing catalog cases must remain, selected catalog ids must remain, selected discovered cases must gain matching catalog entries, and a generated module must have at least one case after a passing run. For a module-less generation, the Host infers the module from cases whose catalog content was added or changed (ignoring line-only updates), requires all of them to share one module, and records the resolved module and `moduleAuto` on the run task. The catalog may be created by a standard generation from a project that had none; once a catalog exists, removing it or deleting unrelated suites fails the run.

## Project map

`docs/testing/project-map.json` (version 1) is the per-project code/function index. `src/project-map.js` validates the `project`, `areas` and `modules` fields, unique lowercase ids, unique names, 1–3 parent levels without cycles, allowed suite names, limits, and exact project-relative paths that exist and are not inside dependency/build/cache trees or secret files. Each module must reference at least one path. The Host owns `source.stamp` and `source.generatedAt`; the AI output is the semantic map. Module ids and names are stable: a refresh must keep every existing id/name and may add modules or update metadata/paths/docs/suites, but may not remove or rename an existing module. New module ids must be lowercase ASCII slugs; the prompt prefers adding test paths to existing modules over creating one module per discovered test directory.

`projectSourceStamp(projectDir)` fingerprints the files classified as source, tests, docs, manifests or config while skipping the map itself, hidden paths, ignored directories, secrets, lockfiles and minified files; it hashes files up to 1 MiB and uses size above that. The scanner is bounded and reports truncation. The stamp marks a map stale and is compared before and after a map run so a concurrent source/test/docs change fails the run instead of publishing a stale map.

A project-map generation run has `type: "project_map"`, `mode: "generate"` and the ordinary conversation watcher. The prompt is built from a bounded structure seed (top-level/directory counts and source/test/docs/manifest lists), existing map module ids/names, the test modules represented by the test-case view (catalog and discovered, with counts) and optional focus. It asks the model to include associated test directories/files in module `paths`. It does not append test-case generation instructions. `startGenerate` snapshots the existing map (repository first, state cache if the repository file is absent) and the source stamp. The custom finalizer:

- requires a valid map at the canonical path, validates paths and parent relationships, and writes it only after preserving existing module ids/names;
- fails if the source/test/docs fingerprint changed during the run;
- writes `source` metadata, copies the map to the run artifact, writes the state map cache, updates `project.projectMap` and computes gap counts;
- records `run.projectMap` and writes a generated `result.json`; it never runs a test command.

On validation, stability or source failure the Host restores the previous map (or removes an invalid new one), records a failed project-map state and finishes the run with an actionable error. A missing map file is retried before failing, consistent with the other generation types. `finalizeGenerate` dispatches `project_map` before the generic result-file path, and `getRunAsset` allows `projectMap.artifactPath`.

`getTestCases` adds `projectMap` and `modules` to the test-case view. The map view joins map modules with catalog and discovered test modules, yields `moduleOptions` (map modules first, then case-only modules) for the sidebar, and reports modules without catalog cases, modules with no discoverable tests, case modules absent from the map, uncovered code areas, discovered tests, missing metadata and unverified/missing files. Catalog cases match map modules only by exact module name, so explicit catalog module names are not reassigned. Discovered cases match by exact module name, then by the longest module path containing the test file, then by the longest map module name that is a hierarchical prefix of the test module name. Assigned test-case entries receive `mapModule`/`mapModuleId`; the sidebar groups, filters and displays the functional map module for them while the original `module` field remains in the case data. The map gap count covers modules without catalog cases, unmatched case modules and uncovered areas; the discovered-test count is reported separately and is not part of that count. The state cache at `<stateDir>/project-map/<project-id>.json` lets the sidebar show the last map after the source directory disappears. The cache is used only when the repository map is absent; an invalid repository map is an error until refreshed. A current cache can restore the repository map on load without an AI call; otherwise `maybeQueueProjectMapAfterLoad` queues a `trigger: "load"` run after a successful bootstrap verification. Auto-generation can be disabled with `config.projectMapAuto: false` (the test helper uses this default) or per-project `projectMap.auto: false`.

The sidebar map card shows status, module/area/gap counts, the module hierarchy and code areas, and a focused refresh form. The test-case module filter groups map modules before case-only modules, and the AI composer options use the same union, including modules with zero cases. The map is an index and gap hint, not a coverage claim. `GET /auto-testing/api/project-map`, `POST /auto-testing/api/project-map/run` and the `project_map` tool action use the same queue and validation. `getState`/`publicProject` expose sanitized `projectMap` metadata, and run summaries expose `projectMap`.

## Queue

- Only one run is active. `pump()` picks the oldest queued run, sets `activeRunId`, marks it `running`, and launches its executor asynchronously.
- `finishRun` clears the active slot, writes `report.md`, persists state, wakes waiters, then calls `pump()` for the next run.
- The queue is in-memory plus durable statuses. After a DSH restart, the active run is resumed or marked error, then the next queued run can start.
- Run history is capped at 60; active and queued runs are preserved when old terminal runs are trimmed.

## Generation run (all suites)

### New-conversation path (sidebar and local code changes)

1. Check the project directory still exists and create `runs/<id>/`.
2. Build the suite-specific prompt (unit, integration, API/browser e2e, benchmark or regression) from project settings, focus, Host runtime paths, the result file path and, for a code-change run, the bounded diff brief; append the test-case catalog instructions, plus scoped task details when `run.testCaseTask` is set; persist it in `runs/<id>/prompt.md`.
3. `ctx.workspaceRegistry.create(projectDir)` obtains or creates the DSH workspace.
4. `ctx.sessionController.create` creates a new conversation with `agentPreset: 'standard'` and a deterministic id prefix `auto-testing-`.
5. `permissionPresets.set(..., 'danger-full-access')` allows unattended file edits and shell execution.
6. Rename the conversation to the run title: plugin name, project name and short run id; PR runs use a PR title.
7. Record the session's current last event sequence and submit the prompt through `ctx.sessionController.prompt`.

### Inline chat path

Any inline generation action (`unit`, `integration`, `api_e2e`, `browser_e2e`, `benchmark`, regression) passes the caller's `exec.agent.id` and `inline: true` to `queueGenerate`. `startGenerate` then:

1. Resolves the current conversation's live Agent (or resumes it) and never calls `sessionController.create`, `workspaceRegistry.create`, `sessionController.rename` or `permissionPresets.set`. The conversation's existing permissions and model stay in place.
2. Places the result handoff at `<session-header-cwd>/.auto-testing/<run-id>/result.json`, inside the current conversation workspace, and writes the prompt to the plugin run directory.
3. Calls `Agent.followup` with a `user` message whose stable id is `auto-testing:<run-id>` and whose source is `{ kind: "auto-testing", form: "relay" }`. The message is a plugin-sourced context relay in the same conversation and wakes the next turn; no new conversation window is created.
4. Watches for that specific marker message in session events. The `turn/end` of the turn that queued the task is ignored; finalization is scheduled only after the marker appeared and a later turn ended. This prevents the main conversation's current turn from being mistaken for the test task.
5. On timeout, the run becomes `error` and the watcher stops, but the user's conversation is **not cancelled**. The workspace result file is left in place because the conversation may still be running.

### Shared finalization

The watcher polls for `turn/end` and `agent/error`; the `session/event` listener also schedules finalization immediately after the task turn ends.

1. Read the result from `run.resultSourceFile` (inline) or `runs/<id>/result.json` (new conversation).
2. Validate it:
   - status must be `passed` or `failed`; a `change`-triggered code-change run may also end as `skipped`;
   - command must be present for passed/failed runs;
   - counts must be non-negative and internally consistent;
   - a passing run needs at least one test and zero failures;
   - a failed run needs a failed test or an explicit error;
   - `unitDoc` is required and must resolve to a file inside the project for passed/failed runs;
   - a `skipped` result needs only a summary and may omit command, tests, unitDoc, testFiles and codeFlow.
3. For an inline result, copy the workspace result into the plugin run directory as `result.json`, then remove the temporary result file and its empty run directory. Invalid inline results may leave an `invalid-result.json` diagnostic in the run directory.
4. Before coverage, validate the test-case catalog update when a catalog existed before the run, was created by the run, or the run is a scoped test-case task; preserve required cases, copy the validated catalog to `runs/<id>/test-cases.json`, and record `testCaseCatalog`. A missing/invalid catalog, a removed unrelated suite or a scoped target that was not satisfied fails the run.
5. For unit runs with coverage enabled and a non-`skipped` result, find the configured or auto-discovered coverage report, parse it with `src/coverage.js`, apply the line threshold, write the normalized coverage to `coverage.json`, and include it in `result.json`. A passing result becomes `failed` when the threshold is missed or when an enabled coverage report is missing or unreadable. Regression and the advanced suites do not enter this generic path; they do not apply the unit coverage gate.
6. Record counts, files, document path, code-flow strings, coverage and catalog summary; write `report.md`; notify waiters.

The agent may only add tests/test support/docs. The prompt forbids commits, pushes, PR creation and production-code changes made solely to make tests pass. New-conversation runs use `danger-full-access`; inline runs use the current conversation's permissions and workspace rules. Writing outside the workspace or running a command that needs a wider sandbox (for example Node's test runner spawning child processes) can raise the conversation's normal approval prompt in that same conversation, and the plugin does not bypass it. If a run times out, a new-conversation run's conversation is cancelled; an inline run's conversation is left alone. If a conversation ends without a valid result, the run becomes `error`, with the last assistant message attached for diagnosis.

### Integration finalization

Integration generation uses the same conversation watcher and result handoff, then branches on `run.type`:

1. Validate `result.json` with `validateIntegrationResult`: command, integration document, plan path, at least one scenario with status and evidence; a passing result must account for every planned scenario. Test counts are optional for integration runners.
2. Resolve the plan and integration document inside the project. Validate the plan shape (version, suite, real public entry, boundaries, harness, scenarios with oracle/evidence), compute its SHA-256 and copy it to `runs/<id>/integration-plan.json`. Compare the reported scenarios with the planned scenario ids.
3. `startGenerate` records hashes of production source files (test files, test configuration, manifests and ignored trees are excluded) under `runs/<id>/source-before.json`. Before rerunning, the Host compares existing production source files and fails when one was modified or deleted during generation. The guard is best-effort and skips the snapshot when the bounded scan cannot run.
4. Resolve the command as the configured `integrationCommand`, otherwise the plan command, otherwise the result command, then independently rerun it in the project directory. The Host captures stdout/stderr, exit code, duration, parsed test counts and the result.
5. The run is `passed` only when both the generated result and the Host rerun pass; a Host failure overrides a claimed pass. `hostVerified` means the Host executed the independent rerun and its details are stored in `result.json`.
6. Integration runs do not use coverage measurement. Plan coverage, scenarios, Host rerun logs and evidence remain separate from the unit line-coverage gate.

After the source guard and before the Host rerun, the integration finalizer runs the same test-case catalog audit as unit/regression generation and stores the validated catalog snapshot and summary.

### API and browser e2e finalization

API e2e and browser e2e generation use the same plan/result/source-guard/host-rerun protocol as integration, with these differences:

1. `validateSuiteResult(..., { suite, docField: 'suiteDoc' })` validates `suiteDoc`, `plan` and at least one scenario. Plans are validated by `validateSuitePlan` with the suite key `api_e2e` or `browser_e2e`; scenario coverage uses `validateSuitePlanCoverage`.
2. A browser e2e plan must declare `entry.kind: "browser"`. An API e2e plan must not declare a browser entry. This prevents a browser suite from silently degrading into an HTTP-only suite or an API suite from claiming a browser lane.
3. `startGenerate` rejects an API e2e run before creating a conversation when configured `apiE2eRequiredEnv` names are absent. Values are never read or stored. Direct API e2e verification performs the same preflight.
4. Host command resolution is the configured suite command, otherwise the plan command, otherwise the result command. The Host rejects a zero-exit run whose parsed test count is all skipped or reports no executed tests, converting a keyless `describe.skipIf` all-skip into a failed run instead of a false green.
5. Final artifacts store `suiteDocPath`, plan hash/coverage, scenarios, host rerun logs and `hostVerified`. The plan copy is named `api-e2e-plan.json` or `browser-e2e-plan.json`. No coverage gate runs.

The test-case catalog audit runs after the source guard and before the Host rerun for both API and browser e2e generation.

### Benchmark finalization

Benchmark generation uses the same source guard and Host rerun but a different result contract:

1. `validateBenchmarkResult` requires `suiteDoc`, `plan`, `command` and `benchmark.metrics`; test counts are optional because benchmark runners do not always print them.
2. `validateBenchmarkPlan` requires a fixed workload (`kind`, `entry`, `input`), a positive sample count and at least one metric with a numeric budget, comparison operator and evidence. `validateBenchmarkPlanCoverage` checks that a passing result accounts for every planned metric and meets each budget; `mergeBenchmarkMetrics` combines plan definitions with observed values for reports and the sidebar.
3. The benchmark command is resolved as configured `benchmarkCommand`, plan command or result command. The Host reruns it with the ordinary suite timeout. Budget enforcement is the project's responsibility: the command must exit non-zero when a budget is exceeded, and the Host records and validates the reported metrics against the plan. The Host does not parse arbitrary third-party benchmark output formats.
4. The final run stores `benchmark.metrics`, environment metadata, plan coverage, suite document and Host rerun logs. No coverage gate runs.

The benchmark finalizer also runs the catalog audit before its Host rerun and records the catalog snapshot when present.

## Project loading (bootstrap)

Project loading is a separate, script-based flow rather than a test suite command:

1. The sidebar's Assets page requires a selected project and exposes a `bootstrap` card. `POST /auto-testing/api/bootstrap/run` calls `queueBootstrapGenerate` for `generate` and `queueBootstrapExecute` for `verify`; the `auto_testing` tool exposes the same modes and can read an optional temporary credential file for automated `verify` calls.
2. Generation runs in a new standard DSH conversation. `buildBootstrapPrompt` requires one idempotent script that resolves the project root from `-ProjectRoot`/`--project-root`, prepares tooling and dependencies, initializes/migrates, starts and verifies the app, writes `.auto-testing/bootstrap-ready.json`, and never hardcodes or prints credentials.
3. `validateBootstrapResult` checks the result version, script platform/shell/path and login fields. `finalizeBootstrapGenerate` source-guards the conversation, copies the script to `stateDir/bootstrap/<project-id>/<name>`, records the hash/size/login metadata, removes any stale marker, and sets either `awaiting_login` or `script_ready`. Without login requirements it immediately queues `queueBootstrapExecute({ trigger: 'auto' })`.
4. `verifyBootstrapRun` verifies the saved script hash, runs it with PowerShell 5.1 (`powershell.exe -NoProfile -ExecutionPolicy Bypass -File ... -ProjectRoot ...`) or `bash`/`sh (... --project-root ...)`, snapshots production sources before/after, deletes the old marker, passes only declared credential fields as environment variables, redacts secret values from captured output, and requires exit code 0 plus the marker. Logs, `result.json` and the run report are recorded; success sets `status=ready`, failure sets `status=failed` and `autoBlocked=true`.
5. `ensureBootstrapTimer` calls `checkBootstrapProjects` every five seconds. Missing checkouts become `source_missing`; a reappearing checkout with a missing marker is stabilized for at least three seconds, then either prompts for login or queues an automatic verification run. Credentials are never persisted in `state.json`, run summaries, reports or logs, and the in-memory credential map is removed when the run finishes.
6. The client stores the selected project's loader state, login fields and script-asset viewer. A project selector gates the Assets page, and `bootstrap` generation/verification plus login form submissions all use explicit, testable API requests.

## Local source watching

Each project may enable `codeWatch` independently (off by default). `codeWatch.intervalSeconds` allows 60–86400 seconds and the sidebar exposes it in whole minutes (1–1440, default 5).

1. `ensureCodeTimer` schedules checks for all projects with code watch enabled; `checkDueCodeChanges` checks each project when its own interval is due. Enabling code watch, or changing its directory, clears the stored snapshot and runs a baseline check synchronously.
2. `src/code-watch.js` scans local files under the project directory. It keeps code extensions plus known project manifests, skips test directories/files, docs, examples, vendor/dependency/build/cache trees and `.auto-testing`, skips binary and files larger than 512 KiB, and fails the check with `lastError` above 5000 watched files.
3. The snapshot is stored under `<stateDir>/code-watch/<project-hash>/` as a manifest of paths/hashes plus content-addressed file objects. The first check records a baseline and creates no run. Later checks compare hashes and classify each change as `added`, `modified` or `deleted`.
4. A bounded summary lists all changed paths and includes added/deleted file contents or unified-style line diffs for modified files (first 3 context lines, capped per file and overall).
5. A detected change set creates a **new-conversation generation run** with `trigger: 'change'`, the diff brief in the prompt, and a focus line naming the changed files. The conversation's prompt uses `allowSkip`; its assistant decides whether a feature was added, modified or deleted and needs tests. When no tests are needed it writes `status: "skipped"`; when needed it follows the normal test-generation path.
6. Only one non-terminal code-change run per project is allowed. While one is queued/running, further checks record the time but do not queue another conversation; changes remain relative to the last snapshotted baseline and are considered again after the run finishes.

The watcher checks **local files only**. GitHub repository changes continue to be detected by the existing PR watcher; there is no default-branch polling. Local projects without git are supported because detection uses filesystem snapshots, not `git diff`. Generated tests and docs are excluded so the auto-testing writeback does not loop back into another conversation.

## Direct verification run (`verify` and PR checks)

1. For a PR run, fetch `refs/pull/<n>/head` from the configured GitHub repository into `refs/auto-testing/pr/<n>`, verify the fetched SHA equals the tracked head SHA, and add a detached worktree under `<stateDir>/worktrees/<run-id>`.
2. The project directory may be a subdirectory of the repository; the test cwd inside the worktree mirrors that relative path.
3. Resolve the command. Unit runs use an enabled coverage command, the configured `testCommand` or `detectTestCommand(cwd)`. Integration runs use the configured `integrationCommand` or `detectIntegrationTestCommand(cwd)`. API e2e, browser e2e and benchmark runs use their configured command field or `detectApiE2eCommand`, `detectBrowserE2eCommand` and `detectBenchmarkCommand`. API e2e runs preflight configured `apiE2eRequiredEnv` names before starting the command. Advanced suites never enable the coverage gate.
4. Build the shell environment:
   - prepend `<cwd>/node_modules/.bin`;
   - prepend directories of Node/Python runtimes shipped with DSH.
5. Run the command via the platform shell with bounded output (last 4 MiB per stream), a hard timeout, and a process-tree kill on timeout or service shutdown.
6. Write `stdout.log` and `stderr.log`.
7. Parse test counts, including skipped counts for the advanced suites. Exit code 0 with no parsed failures is `passed`, except that API e2e and browser e2e fail when every test was skipped or no test executed. Performance benchmarks do not require test counts but still fail on a non-zero exit. The generic unit path additionally treats a parsed zero-test run as failed.
8. For unit runs, when coverage is enabled, parse the report in the run cwd before the worktree is removed, write normalized coverage to `runs/<id>/coverage.json`, and compare line coverage with the threshold (total or per file). A passing test run below the threshold becomes `failed`; a missing or unreadable enabled report also fails the run with an actionable error.
9. Write `result.json`, `report.md`; remove the worktree; persist the run.

## Regression run

Project settings gain a `regression` record. New projects auto-detect only explicit `package.json` scripts named `test:regression` or `test:snapshot`; `:record` and `:refresh` variants are attached only when a known fixture directory is present. `normalizeRegressionSettings` requires a replay command when enabled, requires fixture directories when a write-capable command is configured, keeps fixture paths inside the project and requires the `{tests}` placeholder in a selected-test command. POSIX-style `NAME=value` prefixes in detected scripts are converted to `set "NAME=value" && ...` on Windows.

`queueRegressionVerify` creates a regression verify run. `queueRegressionMaintenance` accepts only `record`/`refresh`, only local sidebar/chat triggers, an explicit `confirm: true` and a configured command. PR polling creates a regression verify run in addition to the unit run when regression is enabled and `runOnPr` is true. The single queue keeps all runs serialized.

`verifyRegressionRun` mirrors the direct verification path, with these additions:

1. Resolve the command by mode: `replayCommand`, `recordCommand` or `refreshCommand`.
2. For a PR verify run, selection is allowed only when the project's current `regressionState.verifiedAt` names the same full `replayCommand` that has passed, a selected-test command exists, and the PR-head impact manifest is valid. `listPrFiles` reads changed paths from `gh pr diff --name-only`; paths outside a subdirectory project fall back to full. `selectRegressionPlan` selects `alwaysRun` plus affected capability tests, and returns `full` for an unverified suite, missing/invalid manifest, missing command, no changed-file list, global triggers, unmapped files or an empty selection.
3. A selected run replaces `{tests}` in `selectCommand` with shell-quoted selectors. A full run uses `replayCommand` unchanged. The selected/full decision and reason are persisted in `run.regression`.
4. Before the command, snapshot either git's dirty-file set with content hashes or, outside git, the fixture files. After the command, diff the states. Replay must change no files; record/refresh must change only `fixtureDirs`. A violation turns a successful command into a failed run. Git auditing also catches tracked source changes; non-git projects report `fixtures-only` and cannot detect writes outside fixture directories.
5. Validate the command result, write `result.json` and `report.md`, and remove any worktree. The run records command kind, full/selected mode, selection reason, selected tests, affected capabilities, unmapped files, fixture changes, unexpected changes and audit mode.
6. Update `regressionState`: a full replay pass records `verifiedAt`/`verifiedCommand`; a full replay failure clears them; a record or refresh clears them. A selected replay does not replace the full-suite verification marker. A later full replay, local or from a PR, establishes the baseline again.

`regression` generation uses `buildRegressionGeneratePrompt`. It can add tests, fixtures, a manifest, a test document and test-related package scripts, but cannot change production code. It must not record live output; it must prove that an intentional expectation change fails while restoring the file. On a passing run, `applyGeneratedRegression` installs returned settings or re-detects suite scripts, but never overrides an already configured regression suite.

The impact manifest is a closed JSON document: `version: 1`, `alwaysRun` selectors, `globalTriggers` globs, optional `ignore` globs, capabilities with `id`/`paths`/`tests`, and `unknownChange: "full"`. Unknown keys, absolute/escaping paths, duplicate capability ids and other values fail validation and make PR selection fall back to full replay. The manifest lives in the project repository, not in plugin state, so the selection is reviewable and versioned with the code.

## Coverage gate

The design follows DSH's own coverage gate: coverage is a machine-checked result rather than prose, thresholds can apply per file, and uncovered gaps are reported as exact clickable `file:line:column` records. The plugin keeps the gate framework-neutral by parsing reports that the project's existing coverage command already writes; it does not install coverage dependencies. The gate applies to unit runs; integration, API e2e, browser e2e and benchmark runs are verified by their plans, evidence, budgets and Host rerun instead.

Project coverage settings are validated by `normalizeCoverageSettings` in `src/core.js` and stored with the project:

```text
coverage: {
  enabled, command, report, threshold, perFile
}
```

`report` is a project-relative path. When empty, `findCoverageReport` checks these candidates in order: `coverage/coverage-final.json`, `coverage/coverage-summary.json`, `coverage.json`, `coverage/lcov.info`, `lcov.info`. `parseCoverageReport` detects Istanbul coverage-final JSON, Istanbul coverage-summary JSON, coverage.py JSON and LCOV info by content. `snapshotCoverageReports` records the existence, modification time and size of the configured report, or of every candidate when `report` is empty. `verifyRun` takes that snapshot before executing the test command; `startGenerate` takes it before prompting the agent and persists it as `run.coverageBefore`. `collectCoverage` accepts the snapshot as `before` and rejects a report that existed in it but was not subsequently updated, so a report left by an earlier run cannot satisfy the current gate.

The normalized result stores `format`, `report`, `percent` (line coverage), `lines`/`statements`/`branches`/`functions` metrics, `threshold`, `perFile`, `passed`, `failedFiles`/`failedFileCount`, `uncovered`/`uncoveredCount` and `command`. Reports with location records keep up to 500 uncovered locations and 100 failed files, with exact `uncoveredCount` and `failedFileCount` totals. Summary-only reports (Istanbul summary, or LCOV with only aggregate counters) retain their metrics but cannot provide uncovered locations, so `uncovered` is empty and `uncoveredCount` is 0. The gate compares line coverage; `threshold: 0` records coverage without a gate, while `enabled: true` with no readable report fails a passing test run. Uncovered locations use the DSH-style `file:line:column` records (`uncovered statement|branch|function|line`) in `report.md` and the sidebar. LCOV `FN` records support both the older `FN:<start>,<name>` form and the `FN:<start>,<end>,<name>` form emitted by coverage.py 7.x.

The gate compares raw `covered/total` line counts rather than the displayed percentage; displayed coverage percentages are floored to two decimals. `parseCoverageReport` rejects missing Istanbul maps, non-numeric or negative counters, malformed LCOV numeric records, and LCOV file records with no line data. Istanbul coverage-final line coverage counts each statement's `start.line` only, matching Istanbul's `getLineCoverage` semantics, so it agrees with coverage-summary percentages and is not inflated by multi-line statement spans.

The PR head's fetch uses the local `gh` token only as an HTTPS `Authorization` header for `github.com`. The token is not stored in state or run artifacts. The fetch environment strips `GIT_CONFIG_*` settings injected by other tools, uses the repository's git binary and configures TLS (OpenSSL, with a Schannel retry for Windows).

## PR polling

`checkPrs(trigger, projectId)` is single-flight per project; the timer calls `checkDuePrs`, which checks each GitHub project with watch enabled when its interval is due. A successful check:

1. lists open PRs (drafts included) via `gh pr list`;
2. calls `stepPrTracking`:
   - first successful check records every current head as baseline and starts nothing;
   - later checks queue PRs whose head SHA changed or that are new;
   - PR numbers absent from the current open set are dropped, so reopening a PR triggers again;
3. creates one queued unit verify run and, when regression is enabled with `runOnPr`, one queued regression verify run per new head, then saves once;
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
- organizes the page into Overview, Suites, Timing, History, Assets and Settings tabs, keeps the selected project in the shared header, and remembers the active tab in `sessionStorage`;
- keeps project, coverage and regression settings in a three-group secondary navigation inside the Settings tab; the project group holds the unit, integration, API e2e, browser e2e and benchmark commands plus the API required-environment names;
- lists the implemented unit, integration, API e2e, browser e2e, benchmark and regression suites in Suites, keeps their generate/verify/replay/record/refresh actions and active run there, and no longer shows the three advanced suites as placeholders;
- configures optional local code watching (switch, interval in minutes and baseline/last-change status) and GitHub PR watch in the Timing tab while keeping the same polling state;
- can pick a directory through `ctx.uiWorkspace.pickDirectory()`;
- starts unit/integration/API e2e/browser e2e/benchmark generation and verification runs plus regression generation/replay runs; scoped test-case generation starts from the AI composer; record and refresh require a second in-page confirmation;
- checks PRs manually;
- opens the generated conversation through the Client Session catalog and `ctx.uiWorkspace.openSession`;
- shows active progress in Overview and Suites and only the selected project's recent runs, test counts, errors, document paths, inline/code-change trigger labels, skipped outcomes and PR links in History;
- uses the Assets tab's default “Test cases” category to fetch `GET /test-cases`, showing a searchable, suite-filterable library grouped by test suite → module (default) or by module → suite. Each case row shows its description; expanding a row reveals file:line, test name, module, source, preconditions, steps, expected result, tags and notes, plus missing/unverified indicators;
- provides an AI composer in the test-case library: generate/enrich with an optional module (leave it blank to let the model locate one) or modify selected cases, with an instruction prompt. Submission posts to `/test-cases/run` and queues a scoped generation conversation; a refresh button, run-driven reload and active scoped-task banner keep the view current;
- keeps test documents, test plans, run reports and coverage data behind the remaining asset-category tabs, reads them through `GET /runs/:id/asset`, and opens the viewer in place; run details also open full stdout/stderr logs and report contents;
- shows plan/suite-document paths, benchmark metrics and Host rerun status with per-run suite labels in History and Overview;
- configures coverage settings (enable, command, report path, threshold and per-file mode), shows coverage metrics and gate state on runs, lists low-coverage files and uncovered locations, and exposes the normalized `coverage.json` as a run asset;
- shows the regression verification state, replay command and fixture directories in Suites, and displays selected/full scope, selection reason, selected tests, fixture changes and unexpected writes in run details;
- uses theme tokens (`--dsw-alias-*`) and has Chinese and English strings.

The visual layout follows the host's management-panel patterns, but remains an independent component.

## Adding the other test layers

The natural extension point is the run's `type` (`unit`/`integration`/`api_e2e`/`browser_e2e`/`benchmark`/`regression`) and mode:

- add suite descriptors to the project settings or a new run request;
- map a suite descriptor to one of the existing executors (an Agent conversation or a direct command);
- widen the PR trigger to enqueue the matrix, while keeping per-`(suite, headSha)` dedup;
- store one result per suite or define a parent run that owns child suite runs.

The current state schema has a single `activeRunId`; a matrix will either keep the single concurrency slot or introduce suite-level child records. All suite paths keep generation and verification separate: generation may edit test files, test support and documents, while verification executes an existing command in a clean worktree where applicable and never edits the checkout. A dedicated session-snapshot adapter would implement the regression command/audit protocol rather than bypassing it.
