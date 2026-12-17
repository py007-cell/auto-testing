/** Host half of auto-testing: sidebar API, unit/regression tool, run queue, and PR watcher. */
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { PLUGIN_NAME, SESSION_PREFIX, TOOL_NAME, normalizeDirectory } from './src/core.js'
import { StateStore } from './src/store.js'
import { AutoTesting } from './src/runner.js'

export const name = PLUGIN_NAME
export const inject = ['tools', 'webServer', 'sessionController', 'workspaceRegistry', 'permissionPresets', 'agents']

class RouteError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function resolveHostConfig(raw = {}) {
  const base = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'state', 'auto-testing')
  const profileValue = process.env.DSH_PROFILE || (process.env.DSH_PROFILE_DIR ? basename(process.env.DSH_PROFILE_DIR) : '')
  const profile = /^[A-Za-z0-9._-]+$/.test(profileValue ?? '') ? profileValue : 'default'
  const stateDir = typeof raw.stateDir === 'string' && raw.stateDir.trim()
    ? normalizeDirectory(raw.stateDir, { check: false })
    : join(base, profile)
  const ghPath = typeof raw.ghPath === 'string' ? raw.ghPath.trim() : ''
  const minutes = (value, fallback, name) => {
    if (value === undefined) return fallback
    if (!Number.isFinite(value) || value < 1 || value > 240) throw new Error(`${name} must be a number of minutes from 1 to 240`)
    return value
  }
  const generateMinutes = minutes(raw.generateTimeoutMinutes, 30, 'generateTimeoutMinutes')
  const verifyMinutes = minutes(raw.verifyTimeoutMinutes, 20, 'verifyTimeoutMinutes')
  return {
    stateDir, ghPath,
    generateTimeoutMs: generateMinutes * 60_000,
    verifyTimeoutMs: verifyMinutes * 60_000,
    runLimit: 60,
  }
}

function sameOrigin(req, ctx) {
  if (req.headers['x-auto-testing-request'] !== '1') return false
  let originUrl
  try { originUrl = new URL(ctx.webServer.getOrigin()) } catch { return false }
  const port = originUrl.port || (originUrl.protocol === 'https:' ? '443' : '80')
  const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(originUrl.hostname)
  const hosts = new Set([originUrl.host])
  const origins = new Set([originUrl.origin])
  if (loopback) {
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
      hosts.add(`${host}:${port}`)
      origins.add(`${originUrl.protocol}//${host}:${port}`)
    }
  }
  const host = req.headers.host
  if (!host || !hosts.has(host)) return false
  const origin = req.headers.origin
  return origin === undefined || origins.has(origin)
}

function json(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

async function readBody(req, maxBytes = 256 * 1024) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > maxBytes) throw new RouteError(400, `Request exceeds ${maxBytes} bytes`)
    chunks.push(bytes)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new RouteError(400, 'The request body is not JSON') }
}

function apiError(res, error) {
  if (error instanceof RouteError) { json(res, error.status, { error: error.message }); return }
  const message = error instanceof Error ? error.message : String(error)
  const status = /must|required|requires|Enter|Invalid|invalid|not found|no longer|does not exist|outside|Only github|Use the repository|the local directory|not a test asset|Local projects|No auto-testing project|confirm/i.test(message) ? 400 : 500
  json(res, status, { error: message })
}

export function parseToolArgs(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('auto_testing arguments must be an object')
  const allowed = new Set([
    'action', 'type', 'focus', 'runId', 'projectId', 'wait', 'maxWaitSeconds', 'repo', 'directory', 'testCommand',
    'integrationCommand', 'apiE2eCommand', 'apiE2eRequiredEnv', 'browserE2eCommand', 'benchmarkCommand',
    'prWatch', 'codeWatch', 'codeIntervalMinutes', 'coverage', 'regression', 'mode', 'confirm',
    'suite', 'module', 'caseIds', 'credentialFile',
  ])
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new Error(`Unknown auto_testing argument: ${key}`)
  if (!['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'test_cases', 'project_map', 'verify', 'regression', 'bootstrap', 'status', 'configure', 'check_prs'].includes(input.action)) {
    throw new Error('action must be one of: unit, integration, api_e2e, browser_e2e, benchmark, test_cases, project_map, verify, regression, bootstrap, status, configure, check_prs')
  }
  if (input.type !== undefined && !['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark'].includes(input.type)) {
    throw new Error('type must be one of: unit, integration, api_e2e, browser_e2e, benchmark')
  }
  if (input.suite !== undefined && !['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression'].includes(input.suite)) {
    throw new Error('suite must be one of: unit, integration, api_e2e, browser_e2e, benchmark, regression')
  }
  if (input.module !== undefined && (typeof input.module !== 'string' || input.module.length > 200)) {
    throw new Error('module must be a string of at most 200 characters')
  }
  if (input.caseIds !== undefined) {
    if (!Array.isArray(input.caseIds) || input.caseIds.length > 30
      || input.caseIds.some(item => typeof item !== 'string' || item.length > 160)) {
      throw new Error('caseIds must be an array of at most 30 test-case ids')
    }
  }
  if (input.action === 'test_cases') {
    if (!input.suite) throw new Error('suite is required for action test_cases')
    if (!String(input.focus ?? '').trim()) throw new Error('focus must contain the test-case prompt for action test_cases')
  }
  if (input.focus !== undefined && (typeof input.focus !== 'string' || input.focus.length > 2000)) throw new Error('focus must be a string of at most 2000 characters')
  if (input.runId !== undefined && (typeof input.runId !== 'string' || input.runId.length > 160)) throw new Error('runId must be a string of at most 160 characters')
  if (input.projectId !== undefined && (typeof input.projectId !== 'string' || input.projectId.length > 160)) throw new Error('projectId must be a string of at most 160 characters')
  if (input.repo !== undefined && (typeof input.repo !== 'string' || input.repo.length > 500)) throw new Error('repo must be a string of at most 500 characters')
  if (input.directory !== undefined && (typeof input.directory !== 'string' || input.directory.length > 2000)) throw new Error('directory must be a string of at most 2000 characters')
  if (input.testCommand !== undefined && (typeof input.testCommand !== 'string' || input.testCommand.length > 4000)) throw new Error('testCommand must be a string of at most 4000 characters')
  if (input.integrationCommand !== undefined && (typeof input.integrationCommand !== 'string' || input.integrationCommand.length > 4000)) throw new Error('integrationCommand must be a string of at most 4000 characters')
  for (const key of ['apiE2eCommand', 'browserE2eCommand', 'benchmarkCommand']) {
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > 4000)) {
      throw new Error(`${key} must be a string of at most 4000 characters`)
    }
  }
  if (input.apiE2eRequiredEnv !== undefined) {
    if (!Array.isArray(input.apiE2eRequiredEnv) || input.apiE2eRequiredEnv.length > 50
      || input.apiE2eRequiredEnv.some(name => typeof name !== 'string' || name.length > 100)) {
      throw new Error('apiE2eRequiredEnv must be an array of at most 50 environment variable names')
    }
  }
  if (input.coverage !== undefined && (!input.coverage || typeof input.coverage !== 'object' || Array.isArray(input.coverage))) throw new Error('coverage must be an object')
  if (input.regression !== undefined && (!input.regression || typeof input.regression !== 'object' || Array.isArray(input.regression))) throw new Error('regression must be an object')
  if (input.mode !== undefined && !['generate', 'verify', 'record', 'refresh'].includes(input.mode)) {
    throw new Error('mode must be one of: generate, verify, record, refresh')
  }
  if (input.credentialFile !== undefined && (typeof input.credentialFile !== 'string' || input.credentialFile.length > 2000)) {
    throw new Error('credentialFile must be a string of at most 2000 characters')
  }
  if (input.confirm !== undefined && typeof input.confirm !== 'boolean') throw new Error('confirm must be true or false')
  if (input.prWatch !== undefined && typeof input.prWatch !== 'boolean') throw new Error('prWatch must be true or false')
  if (input.codeWatch !== undefined && typeof input.codeWatch !== 'boolean') throw new Error('codeWatch must be true or false')
  if (input.codeIntervalMinutes !== undefined && (!Number.isInteger(input.codeIntervalMinutes)
    || input.codeIntervalMinutes < 1 || input.codeIntervalMinutes > 1440)) {
    throw new Error('codeIntervalMinutes must be an integer from 1 to 1440')
  }
  if (input.wait !== undefined && typeof input.wait !== 'boolean') throw new Error('wait must be true or false')
  if (input.maxWaitSeconds !== undefined && (!Number.isInteger(input.maxWaitSeconds) || input.maxWaitSeconds < 5 || input.maxWaitSeconds > 600)) {
    throw new Error('maxWaitSeconds must be an integer from 5 to 600')
  }
  return {
    action: input.action,
    type: input.type,
    suite: input.suite,
    module: input.module?.trim() ?? '',
    caseIds: input.caseIds ?? [],
    focus: input.focus?.trim() ?? '',
    runId: input.runId?.trim() ?? '',
    projectId: input.projectId?.trim() ?? '',
    repo: input.repo === undefined ? undefined : input.repo.trim(),
    directory: input.directory === undefined ? undefined : input.directory.trim(),
    testCommand: input.testCommand,
    integrationCommand: input.integrationCommand,
    apiE2eCommand: input.apiE2eCommand,
    apiE2eRequiredEnv: input.apiE2eRequiredEnv,
    browserE2eCommand: input.browserE2eCommand,
    benchmarkCommand: input.benchmarkCommand,
    coverage: input.coverage,
    regression: input.regression,
    mode: input.mode,
    credentialFile: input.credentialFile,
    confirm: input.confirm ?? false,
    prWatch: input.prWatch,
    codeWatch: input.codeWatch,
    codeIntervalMinutes: input.codeIntervalMinutes,
    wait: input.wait ?? (input.action === 'regression'
      ? undefined
      : !['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'test_cases', 'project_map', 'bootstrap'].includes(input.action)),
    maxWaitSeconds: input.maxWaitSeconds ?? 600,
  }
}

function sessionCwd(exec) {
  const cwd = exec?.agent?.session?.header?.cwd
  return typeof cwd === 'string' ? cwd : ''
}

export function readTemporaryCredentials(filePath) {
  if (!filePath) return null
  if (!isAbsolute(filePath)) throw new Error('credentialFile must be an absolute path')
  const target = resolve(filePath)
  let info
  try { info = statSync(target) } catch { throw new Error('credentialFile does not exist') }
  if (!info.isFile()) throw new Error('credentialFile must be a regular file')
  if (info.size > 64 * 1024) throw new Error('credentialFile is limited to 64 KiB')
  let value
  try {
    // Windows PowerShell 5.1 commonly writes UTF-8 with a BOM; JSON does not
    // allow it. Strip a single leading BOM so a normal temp file still works.
    value = JSON.parse(readFileSync(target, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('credentialFile must contain a JSON object')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('credentialFile must contain a JSON object')
  const credentials = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') throw new Error('credentialFile values must be strings')
    credentials[key] = entry
  }
  return credentials
}

function suiteActionLabel(action) {
  if (action === 'api_e2e') return 'API e2e'
  if (action === 'browser_e2e') return 'browser e2e'
  if (action === 'benchmark') return 'benchmark'
  if (action === 'integration') return 'integration'
  if (action === 'regression') return 'regression'
  return 'unit'
}

function projectSummary(project) {
  if (!project) return null
  return {
    id: project.id ?? null,
    name: project.name ?? null,
    repo: project.repo ?? '',
    repoUrl: project.repoUrl ?? '',
    directory: project.directory ?? '',
    local: project.local ?? !project.repo,
    testCommand: project.testCommand ?? '',
    integrationCommand: project.integrationCommand ?? '',
    apiE2eCommand: project.apiE2eCommand ?? '',
    apiE2eRequiredEnv: project.apiE2eRequiredEnv ?? [],
    browserE2eCommand: project.browserE2eCommand ?? '',
    benchmarkCommand: project.benchmarkCommand ?? '',
    coverage: project.coverage ?? null,
    regression: project.regression ?? null,
    regressionState: project.regressionState ?? null,
    bootstrap: project.bootstrap ?? null,
    prWatch: project.prWatch ?? null,
    codeWatch: project.codeWatch ?? null,
    codeWatchState: project.codeWatchState ?? null,
    watcher: project.watcher ?? null,
    runCount: project.runCount,
  }
}

function runResult(action, run, extra = {}) {
  return {
    action,
    runId: run?.id ?? null,
    mode: run?.mode ?? null,
    type: run?.type ?? 'unit',
    status: run?.status ?? null,
    title: run?.title ?? null,
    sessionId: run?.sessionId ?? null,
    newConversation: Boolean(run?.sessionId) && run?.inline !== true,
    inline: run?.inline === true,
    projectId: run?.projectId ?? run?.project?.id ?? null,
    projectName: run?.project?.name ?? null,
    directory: run?.project?.directory ?? null,
    local: run?.project?.local ?? !run?.project?.repo,
    repository: run?.project?.repo ?? null,
    tests: run?.tests ?? null,
    coverage: run?.coverage ?? null,
    coveragePath: run?.coveragePath ?? null,
    regression: run?.regression ?? null,
    changeFiles: run?.changeFiles ?? [],
    command: run?.command || null,
    summary: run?.summary ?? '',
    error: run?.error ?? '',
    unitDoc: run?.unitDoc ?? null,
    unitDocPath: run?.unitDocPath ?? null,
    plan: run?.plan ?? null,
    planPath: run?.planPath ?? null,
    planArtifactPath: run?.planArtifactPath ?? null,
    planHash: run?.planHash ?? null,
    planCoverage: run?.planCoverage ?? null,
    integrationDoc: run?.integrationDoc ?? null,
    integrationDocPath: run?.integrationDocPath ?? null,
    suiteDoc: run?.suiteDoc ?? null,
    suiteDocPath: run?.suiteDocPath ?? null,
    benchmark: run?.benchmark ?? null,
    harnessFiles: Array.isArray(run?.harnessFiles) ? run.harnessFiles : [],
    hostVerified: run?.hostVerified === true,
    testCaseTask: run?.testCaseTask ?? null,
    testCaseCatalog: run?.testCaseCatalog ?? null,
    projectMap: run?.projectMap ?? null,
    scenarios: Array.isArray(run?.scenarios) ? run.scenarios : [],
    reportPath: run?.reportPath ?? null,
    ...extra,
  }
}

export function toolDefinition(service) {
  return {
    name: TOOL_NAME,
    description: [
      'Automated project loading and unit, integration, API e2e, browser e2e, benchmark and regression testing for local projects and GitHub-backed projects. A GitHub repository is optional.',
      "Use action 'bootstrap' to load a project for the first time or re-run its saved loader. mode 'generate' (default) opens a separate conversation that inspects the project and writes a reusable bootstrap script, saved as a project asset; the Host then runs it automatically. mode 'verify' runs that saved script again. If the script declares login fields, a sidebar user enters them in a secure prompt; for automated execution pass credentialFile, the absolute path to a temporary JSON object keyed by the declared field ids. The file is read only when the run starts and is never stored or printed. No credentials belong in the chat or script. A successful loader is reused automatically when the checkout or its local environment is missing. Bootstrap generation returns immediately; pass wait: true for verify if you want to block.",
      "Use action 'unit' when the user asks to write or generate unit tests, asks to test a newly developed project, or otherwise wants automated unit tests.",
      "Use action 'integration' when the user asks to add or generate integration tests for real interactions between modules, services or dependencies. The task queues in the current conversation like unit and the Host reruns the integration command after the generated tests are written.",
      "Use action 'api_e2e' to add or generate API end-to-end tests against the real public API or service boundary. The generation writes a scenario plan, suite document and result; the Host validates scenario coverage, guards production sources and independently reruns the API e2e command. apiE2eRequiredEnv names credentials the Host must find before an API e2e run starts.",
      "Use action 'browser_e2e' to add or generate real-browser end-to-end tests. The suite keeps the browser and app composition real, uses deterministic fixtures for external boundaries, writes a browser scenario plan and document, and the Host independently reruns the browser command.",
      "Use action 'benchmark' to add or generate performance benchmarks. The plan declares a fixed synthetic workload, sample count and every metric with its budget and comparison; the command must exit non-zero when a budget fails, and the Host independently reruns it.",
      "Use action 'test_cases' to generate or modify the project's managed test cases from the sidebar catalog. Pass suite and focus; optionally pass module to constrain generation to that functional module, or caseIds to modify selected cases. When module is omitted, the model inspects the code and existing catalog, resolves one module, and the Host records it. The task updates tests, test docs and docs/testing/test-cases.json; the Host validates that unrelated catalog cases are preserved and reruns the suite.",
      "Use action 'project_map' to build or refresh the per-project code-structure and functional-module map at docs/testing/project-map.json. It opens a separate conversation, optionally focused by the user, to inspect the source and docs; the Host validates paths, module ids and source stability, then updates the sidebar module options. It does not generate tests or modify production code.",
      "From a chat, unit queues a follow-up task in the current conversation: the current assistant continues in the same conversation window, reads the project docs and code, adds and runs unit tests, writes the test document, and returns the result. It does not open a new conversation.",
      'Local projects are registered automatically when an absolute directory is supplied; if directory is omitted, the tool uses a registered project containing the conversation workspace, auto-registers a project-like workspace, or falls back to the selected project only when that selected project lies inside the workspace. An unrelated workspace requires an explicit directory or projectId.',
      "Use action 'verify' to run the configured or detected test command in the local tree in this conversation without opening a new conversation. Pass type 'integration', 'api_e2e', 'browser_e2e' or 'benchmark' to run that suite; type defaults to 'unit'.",
      "An integration generation writes a machine-readable integration plan, a shared harness, tests, the integration test document and a structured result. The Host validates the plan, checks scenario coverage, guards production sources and independently reruns the integration test command.",
      "Use action 'regression' for deterministic regression testing. mode 'generate' queues a follow-up in the current conversation (or opens a sidebar conversation) to build or extend the project's regression suite and impact manifest without live recording. mode 'verify' runs the configured read-only replay command. mode 'record' or 'refresh' changes committed fixtures; only call those modes after the user explicitly asks for them and pass confirm: true. PR watch runs regression only in replay mode, may select affected tests, and falls back to the full replay command when the impact manifest, selection command, or verification history cannot support a safe selection.",
      "Use action 'status' to inspect a run or list the registered projects. Use action 'configure' to create or update a project; repo is optional for local projects. Configure can set testCommand, integrationCommand, apiE2eCommand, apiE2eRequiredEnv, browserE2eCommand and benchmarkCommand; it can also enable optional local source-change watching through codeWatch and codeIntervalMinutes. GitHub repository changes continue to be handled by the existing PR watch.",
      'Coverage is optional and configured per project through coverage: enabled, command (defaults to testCommand), report (relative report path; auto-detected when empty), threshold (0-100 line coverage; 0 disables the gate) and perFile. When enabled, verify runs the coverage command and the host parses Istanbul coverage-final.json/coverage-summary.json, coverage.py coverage.json or LCOV reports, records structured coverage on the run, and fails the run when the threshold is not met. Generated unit-test runs are also gated from the report the test conversation produces. Integration, API e2e, browser e2e and benchmark runs are checked by their plans, evidence and Host rerun instead of the unit coverage threshold.',
      "Regression is configured through regression: enabled, replayCommand, recordCommand, refreshCommand, selectCommand, fixtureDirs, manifest, and runOnPr. The host auto-detects explicit package scripts named test:regression or test:snapshot when regression is omitted. The impact manifest is a committed regression.manifest.json mapping capabilities to path globs and test selectors; unknown changes always fall back to the full replay command.",
      "Use action 'check_prs' for an immediate pull-request check on a GitHub project.",
      'A unit, integration, api_e2e, browser_e2e, benchmark or test_cases call returns immediately after queueing its follow-up in the current conversation; wait is ignored for them. A regression generate call behaves the same way. A project_map call opens a separate conversation and returns immediately. A verify call waits by default; pass wait=false to return after queueing. The sidebar Generate button still starts a separate test-generation conversation.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'test_cases', 'project_map', 'verify', 'regression', 'bootstrap', 'status', 'configure', 'check_prs'], description: 'The operation to perform.' },
        type: { type: 'string', enum: ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark'], description: "verify only: which suite to run. Defaults to 'unit'. Generation actions already name their suite." },
        suite: { type: 'string', enum: ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression'], description: 'test_cases only: the target test suite whose cases are generated or modified.' },
        module: { type: 'string', description: 'test_cases generate: optional functional module to constrain generation; omit to let the model locate and resolve it.' },
        caseIds: { type: 'array', items: { type: 'string' }, description: 'test_cases modify: managed test-case ids to modify; up to 30.' },
        focus: { type: 'string', description: 'unit, integration, api_e2e, browser_e2e, benchmark, test_cases, project_map, bootstrap or regression generate: optional feature, changed files, behaviour, measured path, test-case instruction, project-map instructions, loader requirement, or a request such as measuring coverage.' },
        mode: {
          type: 'string', enum: ['generate', 'verify', 'record', 'refresh'],
          description: 'regression only: generate tests or the impact manifest, verify by replay, record live fixtures, or refresh expectations. Omitted selects verify when a replay command exists, otherwise generate. bootstrap only: generate creates the script; verify executes the saved script.',
        },
        credentialFile: { type: 'string', description: 'bootstrap verify only: absolute path to a temporary JSON object with the declared credential field ids as keys. Values are read only when the run starts, never stored or printed. Prefer the sidebar login prompt for an interactive user.' },
        confirm: { type: 'boolean', description: 'regression record/refresh only: explicit user confirmation that committed fixtures may change.' },
        runId: { type: 'string', description: 'status only: the run to inspect. Omit to list the active and recent runs.' },
        projectId: { type: 'string', description: 'Registered Auto testing project id. Omit unless targeting a project returned by status.' },
        repo: { type: 'string', description: 'Optional GitHub repository link or owner/name. Omit or leave empty for a local project.' },
        directory: { type: 'string', description: 'Absolute path to the project root. unit/integration/api_e2e/browser_e2e/benchmark/verify target and auto-register a local project; configure creates or updates one.' },
        testCommand: { type: 'string', description: 'Optional unit-test command. For a local project that should measure coverage, include the coverage command. Omit to keep the current value.' },
        integrationCommand: { type: 'string', description: 'Optional integration-test command. Used by verify type=integration and by the integration generation conversation. Omit to keep the current value.' },
        apiE2eCommand: { type: 'string', description: 'Optional API e2e command. Used by verify type=api_e2e and by the API e2e generation conversation. Omit to keep the current value.' },
        apiE2eRequiredEnv: { type: 'array', items: { type: 'string' }, description: 'Optional environment variable names that must exist before an API e2e run starts. Values are never read into state.' },
        browserE2eCommand: { type: 'string', description: 'Optional browser e2e command. Used by verify type=browser_e2e and by the browser e2e generation conversation. Omit to keep the current value.' },
        benchmarkCommand: { type: 'string', description: 'Optional performance-benchmark command. Used by verify type=benchmark and by the benchmark generation conversation. Omit to keep the current value.' },
        coverage: {
          type: 'object',
          additionalProperties: false,
          description: 'configure only: structured coverage measurement and threshold gate. Omit to keep the current value.',
          properties: {
            enabled: { type: 'boolean', description: 'Measure coverage and require a readable coverage report.' },
            command: { type: 'string', description: 'Coverage command. Uses testCommand when empty.' },
            report: { type: 'string', description: 'Relative path of the machine-readable coverage report. Auto-detected when empty.' },
            threshold: { type: 'number', minimum: 0, maximum: 100, description: 'Minimum line coverage percentage. 0 records coverage without a gate.' },
            perFile: { type: 'boolean', description: 'Apply the threshold to every file instead of only the total.' },
          },
        },
        regression: {
          type: 'object',
          additionalProperties: false,
          description: 'configure only: deterministic regression suite settings. Omit to keep the current value; omitted regression on a new project is auto-detected.',
          properties: {
            enabled: { type: 'boolean', description: 'Enable regression runs, including PR-triggered replay when runOnPr is true.' },
            replayCommand: { type: 'string', description: 'Deterministic, read-only replay command; required when enabled.' },
            recordCommand: { type: 'string', description: 'Optional live recording command that may change fixtures.' },
            refreshCommand: { type: 'string', description: 'Optional keyless command that refreshes derived expectations from replay inputs.' },
            selectCommand: { type: 'string', description: 'Optional selected-test command template containing {tests}.' },
            fixtureDirs: { type: 'array', items: { type: 'string' }, description: 'Project-relative directories that record and refresh may change.' },
            manifest: { type: 'string', description: 'Project-relative impact-manifest path, default regression.manifest.json.' },
            runOnPr: { type: 'boolean', description: 'Run regression when watching new PR heads; defaults to true.' },
          },
        },
        prWatch: { type: 'boolean', description: 'configure only: turn GitHub pull-request watching on or off. PR watch is unavailable for local projects.' },
        codeWatch: { type: 'boolean', description: 'configure only: turn periodic local source-change watching on or off. Off by default; GitHub repository PR changes are watched separately.' },
        codeIntervalMinutes: { type: 'integer', minimum: 1, maximum: 1440, description: 'configure only: minutes between local source-change checks (1-1440, default 5).' },
        wait: { type: 'boolean', description: 'unit/integration/api_e2e/browser_e2e/benchmark/regression generate and project_map: ignored. bootstrap generate: ignored and returns immediately. verify/record/refresh and bootstrap verify: wait for completion (default true for verify/record/refresh, false for bootstrap unless wait is true).' },
        maxWaitSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'verify: maximum wait in seconds (default 600).' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 660_000,
    async execute(rawArgs, exec) {
      const args = parseToolArgs(rawArgs)
      if (exec?.agent?.id?.startsWith(SESSION_PREFIX)) {
        throw new Error('An auto-testing conversation cannot start another auto-testing run. Complete the current run instead.')
      }
      if (args.action !== 'status' && service.isInlineSession?.(exec?.agent?.id)) {
        throw new Error('The current conversation is already executing a queued auto-testing task. Let that task finish before starting another run.')
      }
      if (args.action === 'status') {
        if (args.runId) {
          const run = service.getRun(args.runId)
          if (!run) throw new Error(`No auto-testing run named ${args.runId}`)
          return runResult('status', run)
        }
        const state = service.getState()
        return {
          action: 'status',
          activeRunId: state.activeRunId,
          selectedProjectId: state.selectedProjectId,
          project: projectSummary(state.project),
          projects: state.projects.map(projectSummary),
          watcher: {
            enabled: state.watcher.enabled,
            initialized: state.watcher.initialized,
            lastCheckAt: state.watcher.lastCheckAt,
            lastError: state.watcher.lastError,
            lastOpenCount: state.watcher.lastOpenCount,
          },
          runs: state.runs.slice(0, 10).map(run => runResult('status', run)),
        }
      }
      if (args.action === 'configure') {
        let project
        try {
          project = await service.resolveProjectTarget({
            projectId: args.projectId,
            directory: args.directory,
            repo: args.repo,
            testCommand: args.testCommand,
            integrationCommand: args.integrationCommand,
            apiE2eCommand: args.apiE2eCommand,
            apiE2eRequiredEnv: args.apiE2eRequiredEnv,
            browserE2eCommand: args.browserE2eCommand,
            benchmarkCommand: args.benchmarkCommand,
            coverage: args.coverage,
            regression: args.regression,
            prWatch: args.prWatch,
            codeWatch: args.codeWatch,
            codeIntervalMinutes: args.codeIntervalMinutes,
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (/No auto-testing project is selected/i.test(message)) {
            throw new Error('configure needs a directory or projectId (or a selected project)')
          }
          throw error
        }
        const state = service.getState()
        return {
          action: 'configure',
          selectedProjectId: state.selectedProjectId,
          project: projectSummary(state.project),
          projects: state.projects.map(projectSummary),
          watcher: state.watcher,
          runs: state.runs.slice(0, 5),
          note: `Project "${project.name}" is selected. Use unit, integration, api_e2e, browser_e2e or benchmark to generate tests, verify with type set to the suite, or regression to generate or replay the regression suite.`,
        }
      }
      if (args.action === 'check_prs') {
        let project = null
        if (args.projectId) project = service.findProject(args.projectId)
        else if (args.directory) project = service.findProjectByDirectory(args.directory)
        else project = service.getSelectedProject()
        if (!project) throw new Error('Configure or select a GitHub project first')
        if (!project.repo) throw new Error('This is a local project without a GitHub repository; PR checks are unavailable.')
        const result = await service.checkPrs('tool', project.id)
        if (result.error) throw new Error(result.error)
        const runs = (result.newRunIds ?? []).map(id => service.getRun(id)).filter(Boolean)
        return {
          action: 'check_prs',
          projectId: project.id,
          projectName: project.name,
          baseline: !!result.baseline,
          checkedAt: result.checkedAt,
          open: result.open ?? null,
          newRuns: runs.map(run => runResult('verify', run)),
          note: result.baseline
            ? 'Open PRs were recorded as a baseline. Future PR heads will trigger the enabled test suites.'
            : runs.length ? 'New PR heads were queued.' : 'No new PR heads were found.',
        }
      }
      if (args.action === 'bootstrap') {
        const mode = args.mode || 'generate'
        if (!['generate', 'verify'].includes(mode)) {
          throw new Error("bootstrap mode must be 'generate' or 'verify'")
        }
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        if (mode === 'generate') {
          const queued = service.queueBootstrapGenerate({
            trigger: 'chat', focus: args.focus, projectId: project.id,
          })
          if (!queued) throw new Error('Could not queue a project-loader generation run')
          return runResult('bootstrap', queued, {
            projectId: project.id,
            bootstrap: service.getBootstrap(project.id).bootstrap,
            note: `The project-loader conversation is opening for project "${project.name}". It will write a reusable script and retain it as a project asset. Use action status with runId to check it; do not wait for it in this turn.`,
          })
        }
        const credentials = readTemporaryCredentials(args.credentialFile)
        const queued = service.queueBootstrapExecute({
          trigger: 'chat', projectId: project.id, credentials,
        })
        if (!queued) throw new Error('Could not queue the project-loader script')
        if (args.wait !== true) {
          return runResult('bootstrap', queued, {
            projectId: project.id,
            bootstrap: service.getBootstrap(project.id).bootstrap,
            note: `The saved project-loader script is running for project "${project.name}". Use action status with runId to check it.`,
          })
        }
        const waited = await service.waitForRun(queued.id, {
          timeoutMs: args.maxWaitSeconds * 1000, signal: exec?.signal,
        })
        const run = waited.run ?? service.getRun(queued.id)
        return runResult('bootstrap', run, {
          projectId: project.id, timedOut: waited.timedOut, bootstrap: service.getBootstrap(project.id).bootstrap,
        })
      }
      if (args.action === 'regression') {
        const sessionId = typeof exec?.agent?.id === 'string' ? exec.agent.id : ''
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          regression: args.regression,
          coverage: args.coverage,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        const mode = args.mode || (project.regression?.enabled && project.regression?.replayCommand ? 'verify' : 'generate')
        if (mode === 'generate') {
          if (!sessionId) {
            throw new Error('A chat regression-test task needs the current conversation. Use the Auto testing sidebar to start a separate conversation instead.')
          }
          const queued = service.queueRegressionGenerate({
            trigger: 'chat', focus: args.focus, projectId: project.id, inline: true, sessionId,
          })
          if (!queued) throw new Error('Could not queue a regression-test run')
          return runResult('regression', queued, {
            inline: true,
            newConversation: false,
            note: `Queued for project "${project.name}" in this same conversation. The regression-test task will run as the next turn after you finish this response; no new conversation window is opened. Do not wait for it in this turn.`,
          })
        }
        if ((mode === 'record' || mode === 'refresh') && !args.confirm) {
          throw new Error(`Regression ${mode} changes committed fixtures. Ask the user explicitly, then pass confirm: true.`)
        }
        const queued = mode === 'verify'
          ? service.queueRegressionVerify({ trigger: 'chat', projectId: project.id })
          : service.queueRegressionMaintenance({ mode, trigger: 'chat', projectId: project.id, confirm: true })
        if (!queued) throw new Error(`Could not queue a regression ${mode} run`)
        if (args.wait === false) {
          return runResult('regression', queued, {
            mode,
            note: `The regression ${mode} run is queued for project "${project.name}". Use action status with runId to check it.`,
          })
        }
        const waited = await service.waitForRun(queued.id, {
          timeoutMs: args.maxWaitSeconds * 1000, signal: exec?.signal,
        })
        const run = waited.run ?? service.getRun(queued.id)
        return runResult('regression', run, { mode, timedOut: waited.timedOut, projectId: project.id })
      }
      if (args.action === 'unit') {
        const sessionId = typeof exec?.agent?.id === 'string' ? exec.agent.id : ''
        if (!sessionId) {
          throw new Error('A chat unit-test task needs the current conversation. Use the Auto testing sidebar to start a separate conversation instead.')
        }
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        const queued = service.queueGenerate({
          trigger: 'chat', focus: args.focus, projectId: project.id, inline: true, sessionId,
        })
        if (!queued) throw new Error('Could not queue a unit-test run')
        return runResult('unit', queued, {
          inline: true,
          newConversation: false,
          note: `Queued for project "${project.name}" in this same conversation. The test-generation task will run as the next turn after you finish this response; no new conversation window is opened. Do not wait for it in this turn.`,
        })
      }
      if (args.action === 'integration') {
        const sessionId = typeof exec?.agent?.id === 'string' ? exec.agent.id : ''
        if (!sessionId) {
          throw new Error('A chat integration-test task needs the current conversation. Use the Auto testing sidebar to start a separate conversation instead.')
        }
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        const queued = service.queueGenerate({
          trigger: 'chat', type: 'integration', focus: args.focus, projectId: project.id, inline: true, sessionId,
        })
        if (!queued) throw new Error('Could not queue an integration-test run')
        return runResult('integration', queued, {
          inline: true,
          newConversation: false,
          note: `Queued for project "${project.name}" in this same conversation. The integration-test task will run as the next turn after you finish this response; no new conversation window is opened. Do not wait for it in this turn.`,
        })
      }
      if (args.action === 'api_e2e' || args.action === 'browser_e2e' || args.action === 'benchmark') {
        const sessionId = typeof exec?.agent?.id === 'string' ? exec.agent.id : ''
        const label = suiteActionLabel(args.action)
        if (!sessionId) {
          throw new Error(`A chat ${label} task needs the current conversation. Use the Auto testing sidebar to start a separate conversation instead.`)
        }
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        const queued = service.queueGenerate({
          trigger: 'chat', type: args.action, focus: args.focus, projectId: project.id, inline: true, sessionId,
        })
        if (!queued) throw new Error(`Could not queue a ${label} run`)
        return runResult(args.action, queued, {
          inline: true,
          newConversation: false,
          note: `Queued for project "${project.name}" in this same conversation. The ${label} task will run as the next turn after you finish this response; no new conversation window is opened. Do not wait for it in this turn.`,
        })
      }
      if (args.action === 'project_map') {
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
        })
        const queued = service.queueProjectMap({
          trigger: 'chat', projectId: project.id, focus: args.focus ?? '',
        })
        if (!queued) throw new Error('Could not queue a project-map task')
        return runResult('project_map', queued, {
          projectId: project.id,
          note: `The project-map conversation is opening for project "${project.name}". It will inspect the source and docs and write docs/testing/project-map.json; use action status with runId to check it, and do not wait for it in this turn.`,
        })
      }
      if (args.action === 'test_cases') {
        const sessionId = typeof exec?.agent?.id === 'string' ? exec.agent.id : ''
        if (!sessionId) {
          throw new Error('A chat test-case task needs the current conversation. Use the Auto testing sidebar to start a separate conversation instead.')
        }
        const project = await service.resolveProjectTarget({
          projectId: args.projectId,
          directory: args.directory,
          cwd: sessionCwd(exec),
          repo: args.repo,
          testCommand: args.testCommand,
          integrationCommand: args.integrationCommand,
          apiE2eCommand: args.apiE2eCommand,
          apiE2eRequiredEnv: args.apiE2eRequiredEnv,
          browserE2eCommand: args.browserE2eCommand,
          benchmarkCommand: args.benchmarkCommand,
          prWatch: args.prWatch,
          codeWatch: args.codeWatch,
          codeIntervalMinutes: args.codeIntervalMinutes,
        })
        const queued = service.queueTestCaseTask({
          trigger: 'chat', projectId: project.id, suite: args.suite || 'unit',
          module: args.module, caseIds: args.caseIds, prompt: args.focus, inline: true, sessionId,
        })
        if (!queued) throw new Error('Could not queue a test-case task')
        return runResult('test_cases', queued, {
          inline: true,
          newConversation: false,
          note: `Queued for project "${project.name}" in this same conversation. The test-case task will run as the next turn after you finish this response; no new conversation window is opened. Do not wait for it in this turn.`,
        })
      }
      const project = await service.resolveProjectTarget({
        projectId: args.projectId,
        directory: args.directory,
        cwd: sessionCwd(exec),
        repo: args.repo,
        testCommand: args.testCommand,
        integrationCommand: args.integrationCommand,
        apiE2eCommand: args.apiE2eCommand,
        apiE2eRequiredEnv: args.apiE2eRequiredEnv,
        browserE2eCommand: args.browserE2eCommand,
        benchmarkCommand: args.benchmarkCommand,
        prWatch: args.prWatch,
        codeWatch: args.codeWatch,
        codeIntervalMinutes: args.codeIntervalMinutes,
      })
      const type = args.type ?? 'unit'
      const queued = service.queueVerify({ trigger: 'chat', type, projectId: project.id })
      if (!queued) throw new Error(`Could not queue a ${suiteActionLabel(type)} verification run`)
      if (!args.wait) return runResult('verify', queued, {
        projectId: project.id,
        note: `The run is queued for project "${project.name}". Use action status with runId to check it.`,
      })
      const waited = await service.waitForRun(queued.id, { timeoutMs: args.maxWaitSeconds * 1000, signal: exec?.signal })
      const run = waited.run ?? service.getRun(queued.id)
      return runResult('verify', run, { timedOut: waited.timedOut, projectId: project.id })
    },
  }
}

export async function apply(ctx, rawConfig = {}) {
  const config = resolveHostConfig(rawConfig && typeof rawConfig === 'object' ? rawConfig : {})
  mkdirSync(config.stateDir, { recursive: true })
  const store = new StateStore(config.stateDir, { logger: ctx.logger })
  const service = new AutoTesting({ ctx, store, config, logger: ctx.logger })

  ctx.effect(() => () => service.dispose())
  ctx.effect(() => {
    const dispose = ctx.tools.register(toolDefinition(service))
    return () => dispose()
  })
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/auto-testing',
    handler: async (req, res) => {
      try {
        if (!sameOrigin(req, ctx)) { json(res, 403, { error: 'Same-origin Auto testing API request required' }); return }
        const url = new URL(req.url ?? '/', 'http://localhost')
        const rest = url.pathname.replace(/^\/auto-testing/, '')
        const parts = rest.split('/').filter(Boolean)
        if (parts[0] !== 'api') { json(res, 404, { error: 'Unknown Auto testing endpoint' }); return }
        const tailPath = parts.slice(1)
        const method = (req.method ?? 'GET').toUpperCase()
        if (method === 'GET' && tailPath.length === 1 && tailPath[0] === 'state') {
          json(res, 200, service.getState()); return
        }
        if (method === 'PUT' && tailPath.length === 1 && tailPath[0] === 'project') {
          const body = await readBody(req)
          const state = await service.saveProject(body)
          json(res, 200, state); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'project' && tailPath[1] === 'select') {
          const body = await readBody(req)
          const projectId = body?.projectId ?? body?.id
          if (typeof projectId !== 'string' || !projectId.trim()) throw new RouteError(400, 'projectId is required')
          const state = service.selectProject(projectId.trim())
          json(res, 200, state); return
        }
        if (method === 'GET' && tailPath.length === 1 && tailPath[0] === 'test-cases') {
          const projectId = url.searchParams.get('projectId')?.trim() || undefined
          json(res, 200, service.getTestCases(projectId)); return
        }
        if (method === 'GET' && tailPath.length === 1 && tailPath[0] === 'project-map') {
          const projectId = url.searchParams.get('projectId')?.trim() || undefined
          json(res, 200, service.getProjectMap(projectId)); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'project-map' && tailPath[1] === 'run') {
          const body = await readBody(req)
          if (body?.focus !== undefined && typeof body.focus !== 'string') {
            throw new RouteError(400, 'project-map focus must be a string')
          }
          const projectId = typeof body?.projectId === 'string' && body.projectId.trim()
            ? body.projectId.trim() : undefined
          const run = service.queueProjectMap({
            trigger: 'sidebar', projectId, focus: typeof body?.focus === 'string' ? body.focus : '',
          })
          json(res, 200, { run, state: service.getState() }); return
        }
        if (method === 'GET' && tailPath.length === 1 && tailPath[0] === 'bootstrap') {
          const projectId = url.searchParams.get('projectId')?.trim() || undefined
          json(res, 200, service.getBootstrap(projectId)); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'test-cases' && tailPath[1] === 'run') {
          const body = await readBody(req)
          const suite = typeof body?.suite === 'string' ? body.suite.trim() : 'unit'
          if (!['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression'].includes(suite)) {
            throw new RouteError(400, 'suite must be unit, integration, api_e2e, browser_e2e, benchmark or regression')
          }
          const projectId = typeof body?.projectId === 'string' && body.projectId.trim()
            ? body.projectId.trim() : undefined
          const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
          const module = typeof body?.module === 'string' ? body.module : ''
          const caseIds = Array.isArray(body?.caseIds) ? body.caseIds : []
          const run = service.queueTestCaseTask({
            trigger: 'sidebar', projectId, suite, mode: body?.mode,
            module, caseIds, prompt,
          })
          json(res, 200, { run, state: service.getState() }); return
        }
        if (method === 'POST' && tailPath.length === 1 && tailPath[0] === 'run') {
          const body = await readBody(req)
          const action = body?.action ?? 'generate'
          const type = body?.type ?? 'unit'
          if (!['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression'].includes(type)) {
            throw new RouteError(400, 'type must be unit, integration, api_e2e, browser_e2e, benchmark or regression')
          }
          const projectId = typeof body?.projectId === 'string' && body.projectId.trim()
            ? body.projectId.trim() : undefined
          let run
          if (type === 'regression') {
            if (!['generate', 'verify', 'record', 'refresh'].includes(action)) {
              throw new RouteError(400, 'regression action must be generate, verify, record or refresh')
            }
            run = action === 'generate'
              ? service.queueRegressionGenerate({
                  trigger: 'sidebar', focus: typeof body.focus === 'string' ? body.focus : '', projectId,
                })
              : action === 'verify'
                ? service.queueRegressionVerify({ trigger: 'sidebar', projectId })
                : service.queueRegressionMaintenance({
                    mode: action, trigger: 'sidebar', projectId, confirm: body?.confirm === true,
                  })
          } else {
            if (action !== 'generate' && action !== 'verify') throw new RouteError(400, 'action must be generate or verify')
            run = action === 'generate'
              ? service.queueGenerate({ trigger: 'sidebar', type, focus: typeof body.focus === 'string' ? body.focus : '', projectId })
              : service.queueVerify({ trigger: 'sidebar', type, projectId })
          }
          json(res, 200, { run, state: service.getState() }); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'bootstrap' && tailPath[1] === 'run') {
          const body = await readBody(req)
          const action = body?.action ?? 'generate'
          if (!['generate', 'verify'].includes(action)) {
            throw new RouteError(400, 'bootstrap action must be generate or verify')
          }
          const projectId = typeof body?.projectId === 'string' && body.projectId.trim()
            ? body.projectId.trim() : undefined
          let run
          if (action === 'generate') {
            run = service.queueBootstrapGenerate({
              trigger: 'sidebar', focus: typeof body.focus === 'string' ? body.focus : '', projectId,
            })
          } else {
            if (body?.credentials !== undefined
              && (!body.credentials || typeof body.credentials !== 'object' || Array.isArray(body.credentials))) {
              throw new RouteError(400, 'bootstrap credentials must be an object keyed by credential id')
            }
            run = service.queueBootstrapExecute({
              trigger: 'sidebar', projectId, credentials: body?.credentials ?? null,
            })
          }
          json(res, 200, { run, state: service.getState() }); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'pr' && tailPath[1] === 'check') {
          const body = await readBody(req)
          const projectId = typeof body?.projectId === 'string' && body.projectId.trim()
            ? body.projectId.trim() : service.getSelectedProject()?.id
          const result = await service.checkPrs('manual', projectId)
          json(res, 200, { result, state: service.getState() }); return
        }
        if (method === 'GET' && tailPath.length === 3 && tailPath[0] === 'runs' && tailPath[2] === 'asset') {
          const asset = service.getRunAsset(decodeURIComponent(tailPath[1]), url.searchParams.get('path') ?? '')
          json(res, 200, asset); return
        }
        if (method === 'GET' && tailPath.length === 2 && tailPath[0] === 'runs') {
          const run = service.getRun(decodeURIComponent(tailPath[1]))
          if (!run) throw new RouteError(404, 'Run not found')
          json(res, 200, { run }); return
        }
        json(res, 404, { error: 'Unknown Auto testing endpoint' })
      } catch (error) {
        apiError(res, error)
      }
    },
  }))

  await service.start()
  ctx.logger.info('auto-testing ready: sidebar "Auto testing"; state directory %s', config.stateDir)
}
