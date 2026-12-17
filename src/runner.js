/** Run queue, DSH conversation runner, direct unit-test runner, and PR polling. */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, rmdirSync, statSync, writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  SESSION_PREFIX,
  DEFAULT_CODE_INTERVAL_SECONDS,
  buildApiE2ePrompt,
  buildBenchmarkPrompt,
  buildBootstrapPrompt,
  buildBrowserE2ePrompt,
  buildGeneratePrompt,
  buildIntegrationPrompt,
  buildRegressionGeneratePrompt,
  deriveProjectName,
  detectApiE2eCommand,
  detectBenchmarkCommand,
  detectBrowserE2eCommand,
  detectIntegrationTestCommand,
  detectTestCommand,
  directoriesEqual,
  directoryContains,
  emptyPrTracking,
  followupMessageId,
  findRuntimePaths,
  inlineFollowupMessage,
  isTerminal,
  looksLikeProjectDirectory,
  newProjectId,
  newRunId,
  normalizeDirectory,
  normalizeProject,
  parseTestCounts,
  parseTestCountsDetailed,
  publicProject,
  resolveInside,
  stepPrTracking,
  validateTestResult,
  withExtraPath,
  missingRequiredEnv,
} from './core.js'
import {
  buildSelectedRegressionCommand,
  detectRegressionSettings,
  readRegressionManifest,
  selectRegressionPlan,
} from './regression.js'
import { checkProjectCode, clearCodeSnapshot, isProductionSource, scanCodeFiles } from './code-watch.js'
import { collectCoverage, coverageGateMessage, snapshotCoverageReports } from './coverage.js'
import { findGh, listOpenPrs, listPrFiles } from './gh.js'
import { createPrWorktree, removeWorktree, runGit } from './git.js'
import {
  validateIntegrationPlan,
  validateIntegrationPlanCoverage,
  validateIntegrationResult,
  validateSuitePlan,
  validateSuitePlanCoverage,
  validateSuiteResult,
} from './integration.js'
import {
  mergeBenchmarkMetrics,
  validateBenchmarkPlan,
  validateBenchmarkPlanCoverage,
  validateBenchmarkResult,
} from './benchmark.js'
import {
  MAX_TEST_CASE_TARGETS,
  TEST_CASE_CATALOG_PATH,
  appendTestCaseInstructions,
  auditTestCaseCatalogUpdate,
  buildTestCaseView,
  projectRelativeFile,
  readTestCaseCache,
  readTestCaseCatalog,
  validateTestCaseCatalog,
  writeTestCaseCache,
} from './test-cases.js'
import {
  BOOTSTRAP_MARKER_PATH,
  bootstrapCredentialsEnv,
  bootstrapScriptStatePath,
  emptyBootstrapState,
  redactBootstrapSecrets,
  sanitizeBootstrapState,
  validateBootstrapResult,
} from './bootstrap.js'
import {
  PROJECT_MAP_PATH,
  buildProjectMapPrompt,
  buildProjectMapSeed,
  buildProjectMapView,
  createMapModuleResolver,
  emptyProjectMapState,
  projectSourceStamp,
  readProjectMap,
  readProjectMapCache,
  sanitizeProjectMapState,
  validateProjectMap,
  validateProjectMapUpdate,
  writeProjectMap,
  writeProjectMapCache,
} from './project-map.js'

const nowIso = () => new Date().toISOString()
const LOG_CAPTURE = 4 * 1024 * 1024
const STATE_TAIL = 4000
const MAX_TITLE = 120

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function tail(text, limit = STATE_TAIL) {
  const value = String(text ?? '')
  return value.length > limit ? `…${value.slice(-limit)}` : value
}

const SUITE_TYPES = new Set(['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression', 'bootstrap', 'project_map'])
const TEST_CASE_SUITE_TYPES = new Set(['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression'])
const PLAN_E2E_TYPES = new Set(['integration', 'api_e2e', 'browser_e2e'])
const SOURCE_GUARD_TYPES = new Set(['integration', 'api_e2e', 'browser_e2e', 'benchmark', 'bootstrap', 'project_map'])
const BOOTSTRAP_CHECK_INTERVAL_MS = 5_000
const BOOTSTRAP_TIMEOUT_MS = 60 * 60 * 1000

const SUITE_META = {
  unit: { runLabel: 'unit-test', title: '', idGenerate: 'gen', idVerify: 'ver' },
  integration: {
    runLabel: 'integration-test', title: 'integration', idGenerate: 'igen', idVerify: 'iver',
    commandField: 'integrationCommand', docField: 'integrationDoc', planArtifact: 'integration-plan.json',
    detect: detectIntegrationTestCommand,
  },
  api_e2e: {
    runLabel: 'API e2e test', title: 'api e2e', idGenerate: 'ae2gen', idVerify: 'ae2ver',
    commandField: 'apiE2eCommand', docField: 'suiteDoc', planArtifact: 'api-e2e-plan.json',
    detect: detectApiE2eCommand,
  },
  browser_e2e: {
    runLabel: 'browser e2e test', title: 'browser e2e', idGenerate: 'be2gen', idVerify: 'be2ver',
    commandField: 'browserE2eCommand', docField: 'suiteDoc', planArtifact: 'browser-e2e-plan.json',
    detect: detectBrowserE2eCommand,
  },
  benchmark: {
    runLabel: 'benchmark', title: 'benchmark', idGenerate: 'bmgen', idVerify: 'bmver',
    commandField: 'benchmarkCommand', docField: 'suiteDoc', planArtifact: 'benchmark-plan.json',
    detect: detectBenchmarkCommand,
  },
  regression: {
    runLabel: 'regression-test', title: 'regression', idGenerate: 'rgen', idVerify: 'rver',
  },
  bootstrap: {
    runLabel: 'project load', title: 'project load', idGenerate: 'bootgen', idVerify: 'bootrun',
  },
  project_map: {
    runLabel: 'project map', title: 'project map', idGenerate: 'mapgen', idVerify: 'mapver',
  },
}

function suiteMeta(type) {
  return SUITE_META[type] ?? SUITE_META.unit
}

function suiteRunLabel(type) {
  return suiteMeta(type).runLabel
}

function bootstrapMarkerFile(directory) {
  return join(directory, ...BOOTSTRAP_MARKER_PATH.split('/'))
}

function displayCommand(command, args) {
  return [command, ...args]
    .map(part => {
      const value = String(part)
      return /[\s"']/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value
    })
    .join(' ')
}

function suiteCommand(type, project, directory) {
  const meta = suiteMeta(type)
  const configured = configuredSuiteCommand(type, project)
  if (configured) return { command: configured, source: `project ${meta.commandField}` }
  return typeof meta.detect === 'function' ? meta.detect(directory) : null
}

function configuredSuiteCommand(type, project) {
  const meta = suiteMeta(type)
  return meta.commandField && typeof project?.[meta.commandField] === 'string'
    ? project[meta.commandField].trim()
    : ''
}

function suiteDocField(type) {
  return suiteMeta(type).docField ?? 'suiteDoc'
}

function suiteReportName(type) {
  if (type === 'integration') return 'integration'
  if (type === 'api_e2e') return 'API e2e'
  if (type === 'browser_e2e') return 'browser e2e'
  if (type === 'benchmark') return 'benchmark'
  if (type === 'regression') return 'regression'
  if (type === 'bootstrap') return 'project load'
  if (type === 'project_map') return 'project map'
  return 'unit'
}

function suiteReportHeading(type) {
  const name = suiteReportName(type)
  return name === 'API e2e' ? name : `${name[0].toUpperCase()}${name.slice(1)}`
}

function productionSourceSnapshot(directory) {
  return Object.fromEntries(scanCodeFiles(directory)
    .filter(file => isProductionSource(file.path))
    .map(file => [file.path, file.hash]))
}

function killTree(child) {
  if (!child || !child.pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
    return
  }
  try { process.kill(-child.pid, 'SIGKILL') } catch {
    try { child.kill('SIGKILL') } catch { /* The process may already be gone. */ }
  }
}

function capture(limit) {
  let value = ''
  let truncated = false
  return {
    append(chunk) {
      value += chunk
      if (value.length > limit) {
        value = value.slice(value.length - limit)
        truncated = true
      }
    },
    read() {
      return truncated ? `…[earlier output truncated]…\n${value}` : value
    },
  }
}

function fileFingerprint(file) {
  try {
    const info = lstatSync(file)
    if (info.isSymbolicLink()) {
      return createHash('sha256').update(`link:${readlinkSync(file)}`).digest('hex')
    }
    if (!info.isFile()) return ''
    return createHash('sha256').update(readFileSync(file)).digest('hex')
  } catch {
    return ''
  }
}

function projectRelativePath(value) {
  const path = String(value ?? '').trim().replaceAll('\\', '/').replace(/^\.\//, '')
  if (!path || path.startsWith('/') || path.split('/').includes('..')) return ''
  return path
}

function insideAnyDirectory(path, directories) {
  return directories.some(directory => path === directory || path.startsWith(`${directory}/`))
}

async function captureGitDirtyState(cwd) {
  try {
    await runGit(['rev-parse', '--is-inside-work-tree'], { cwd, timeoutMs: 30_000 })
    const prefix = await runGit(['rev-parse', '--show-prefix'], { cwd, timeoutMs: 30_000 })
    const raw = await runGit([
      '-c', 'status.relativePaths=false',
      'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.',
    ], { cwd, timeoutMs: 60_000, trim: false })
    const files = new Map()
    const tokens = raw.split('\0')
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index]
      if (!token) continue
      const code = token.slice(0, 2)
      let path = token.slice(3)
      if (code.includes('R') || code.includes('C')) index++
      if (prefix) {
        if (!path.startsWith(prefix)) continue
        path = path.slice(prefix.length)
      }
      path = projectRelativePath(path)
      if (!path) continue
      files.set(path, { code, hash: fileFingerprint(join(cwd, path)) })
    }
    return { supported: true, files }
  } catch {
    return { supported: false, files: new Map() }
  }
}

async function projectGitPrefix(cwd) {
  try {
    return await runGit(['rev-parse', '--show-prefix'], { cwd, timeoutMs: 30_000 })
  } catch {
    return null
  }
}

function captureFixtureFiles(cwd, fixtureDirs) {
  const files = new Map()
  const visit = (absolute, relativeDirectory) => {
    let entries
    try { entries = readdirSync(absolute, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const relativePath = projectRelativePath(`${relativeDirectory}/${entry.name}`)
      if (!relativePath) continue
      const child = join(absolute, entry.name)
      if (entry.isDirectory()) {
        visit(child, relativePath)
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        files.set(relativePath, { code: '', hash: fileFingerprint(child) })
      }
    }
  }
  for (const directory of fixtureDirs) {
    const root = join(cwd, directory)
    try {
      if (!statSync(root).isDirectory()) continue
    } catch { continue }
    visit(root, directory)
  }
  return files
}

function auditChanges(before, after) {
  const changes = []
  for (const [path, entry] of after.files) {
    const prior = before.files.get(path)
    if (prior && prior.hash === entry.hash) continue
    const status = entry.code.includes('D')
      ? 'deleted'
      : !prior
        ? (entry.code === '' || entry.code.startsWith('??') || entry.code.startsWith('A') ? 'added' : 'modified')
        : 'modified'
    changes.push({ path, status })
  }
  for (const [path, entry] of before.files) {
    if (after.files.has(path)) continue
    changes.push({ path, status: entry.code.includes('D') ? 'deleted' : 'modified' })
  }
  return changes.sort((left, right) => left.path.localeCompare(right.path))
}

async function captureRegressionAudit(cwd, fixtureDirs) {
  const git = await captureGitDirtyState(cwd)
  if (git.supported) return { mode: 'git', files: git.files }
  if (fixtureDirs.length) return { mode: 'fixtures-only', files: captureFixtureFiles(cwd, fixtureDirs) }
  return { mode: 'none', files: new Map() }
}

/**
 * Owns persisted state and the single active test run.
 * Generate runs create and watch a DSH conversation; verify runs execute a test command directly,
 * optionally in a detached worktree for the pull request head.
 */
export class AutoTesting {
  constructor({ ctx, store, config, logger }) {
    this.ctx = ctx
    this.store = store
    this.state = store.get()
    this.config = config
    this.logger = logger ?? {}
    this.ghPath = findGh({ env: process.env, configured: config.ghPath })
    this.lifetime = new AbortController()
    this.listeners = []
    this.waiters = new Map()
    this.watches = new Map()
    this.finalizeTimers = new Set()
    this.pendingFinalize = new Set()
    this.finalizing = new Set()
    this.activeChild = null
    this.prChecks = new Map()
    this.prTimer = null
    this.codeTimer = null
    this.bootstrapTimer = null
    this.bootstrapCredentials = new Map()
    this.bootstrapChecking = false
    this.startupTimers = new Set()
    this.stopped = false
    this.started = false
  }

  /* ---------------------------------------------------------------- lifecycle */

  async start() {
    if (this.started) return
    this.started = true
    this.listeners.push(this.ctx.on('session/event', (session, event) => {
      if (event?.type === 'turn/end') this.onTurnEnd(session.id, Number(event.seq ?? 0))
    }))
    this.listeners.push(this.ctx.on('agent/error', ({ agent, error }) => {
      const watch = [...this.watches.values()].find(item => item.agent?.id === agent.id)
      if (!watch) return
      watch.lastAgentError = errorMessage(error)
      watch.lastAgentErrorAt = Date.now()
    }))
    await this.resume()
    this.ensurePrTimer()
    this.ensureCodeTimer()
    this.ensureBootstrapTimer()
    for (const project of this.watchedProjects()) {
      const timer = setTimeout(() => {
        this.startupTimers.delete(timer)
        void this.checkPrs('startup', project.id)
      }, 1500)
      if (timer.unref) timer.unref()
      this.startupTimers.add(timer)
    }
    for (const project of this.watchedCodeProjects()) {
      const timer = setTimeout(() => {
        this.startupTimers.delete(timer)
        try { this.checkCodeChanges(project.id, 'startup') } catch (error) {
          this.logger?.warn?.('auto-testing code check failed: %s', errorMessage(error))
        }
      }, 1500)
      if (timer.unref) timer.unref()
      this.startupTimers.add(timer)
    }
    const bootstrapTimer = setTimeout(() => {
      this.startupTimers.delete(bootstrapTimer)
      try { this.checkBootstrapProjects() } catch (error) {
        this.logger?.warn?.('auto-testing project-loader check failed: %s', errorMessage(error))
      }
    }, 1500)
    if (bootstrapTimer.unref) bootstrapTimer.unref()
    this.startupTimers.add(bootstrapTimer)
  }

  async resume() {
    const active = this.state.activeRunId ? this.findRun(this.state.activeRunId) : undefined
    if (!active) {
      if (this.state.activeRunId) { this.state.activeRunId = null }
      this.pump()
      return
    }
    if (isTerminal(active)) {
      this.state.activeRunId = null
      this.persist()
      this.pump()
      return
    }
    if (active.mode === 'generate') {
      try {
        const agent = await this.resolveAgent(active)
        this.watchGenerate(active, agent)
      } catch (error) {
        this.finishRun(active.id, { status: 'error', error: `The auto-testing conversation could not be resumed: ${errorMessage(error)}` })
      }
      return
    }
    const isBootstrap = active.type === 'bootstrap'
    this.finishRun(active.id, {
      status: 'error',
      summary: isBootstrap
        ? 'The project-loader script was interrupted when auto testing stopped.'
        : `The ${active.type === 'integration' ? 'integration' : active.type === 'regression' ? 'regression' : 'unit'} test command was interrupted when auto testing stopped.`,
      error: isBootstrap
        ? 'DSH or the auto-testing plugin stopped while the project-loader script was running. Trigger it again.'
        : 'DSH or the auto-testing plugin stopped while this test command was running. Trigger the run again.',
    })
  }

  dispose() {
    this.stopped = true
    this.lifetime.abort()
    if (this.prTimer) { clearInterval(this.prTimer); this.prTimer = null }
    if (this.codeTimer) { clearInterval(this.codeTimer); this.codeTimer = null }
    if (this.bootstrapTimer) { clearInterval(this.bootstrapTimer); this.bootstrapTimer = null }
    this.bootstrapCredentials.clear()
    for (const timer of this.startupTimers) clearTimeout(timer)
    this.startupTimers.clear()
    for (const watch of this.watches.values()) { if (watch.timer) clearInterval(watch.timer) }
    this.watches.clear()
    for (const timer of this.finalizeTimers) clearTimeout(timer)
    this.finalizeTimers.clear()
    if (this.activeChild) killTree(this.activeChild)
    for (const dispose of this.listeners.splice(0)) {
      try { dispose() } catch { /* The plugin context may already be unwinding. */ }
    }
    for (const [id, set] of this.waiters) {
      for (const notify of [...set]) notify()
      this.waiters.delete(id)
    }
  }

  /* ---------------------------------------------------------------- persistence */

  persist() {
    this.store.save()
  }

  hasProject() {
    return this.state.projects.length > 0
  }

  runDir(runId) {
    return join(this.config.stateDir, 'runs', runId)
  }

  findRun(id) {
    return this.state.runs.find(run => run.id === id)
  }

  findProject(id) {
    return this.state.projects.find(project => project.id === id)
  }

  getSelectedProject() {
    return this.findProject(this.state.selectedProjectId) ?? this.state.projects[0] ?? null
  }

  findProjectByDirectory(directory) {
    let normalized
    try { normalized = normalizeDirectory(directory, { check: false }) } catch { return null }
    return this.state.projects.find(project => directoriesEqual(project.directory, normalized)) ?? null
  }

  findProjectContainingDirectory(directory) {
    let normalized
    try { normalized = normalizeDirectory(directory, { check: false }) } catch { return null }
    let best = null
    for (const project of this.state.projects) {
      if (!directoryContains(project.directory, normalized)) continue
      if (!best || project.directory.length > best.directory.length) best = project
    }
    return best
  }

  selectProject(id) {
    const project = this.findProject(id)
    if (!project) throw new Error(`No auto-testing project named ${id}`)
    if (this.state.selectedProjectId !== project.id) {
      this.state.selectedProjectId = project.id
      this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
      this.persist()
    }
    return this.getState()
  }

  watchedProjects() {
    return this.state.projects.filter(project => project.repo && project.prWatch?.enabled)
  }

  watchedCodeProjects() {
    return this.state.projects.filter(project => project.codeWatch?.enabled === true)
  }

  /* ---------------------------------------------------------------- public state */

  emptyWatcher() {
    return {
      enabled: false,
      intervalSeconds: 60,
      initialized: false,
      lastCheckAt: null,
      lastError: null,
      lastOpenCount: 0,
      running: false,
      ghFound: !!this.ghPath,
      ghPath: this.ghPath,
    }
  }

  watcherForProject(project) {
    return {
      enabled: !!(project.repo && project.prWatch?.enabled),
      intervalSeconds: project.prWatch?.intervalSeconds ?? 60,
      initialized: project.pr?.initialized === true,
      lastCheckAt: project.pr?.lastCheckAt ?? null,
      lastError: project.pr?.lastError ?? null,
      lastOpenCount: project.pr?.lastOpenCount ?? 0,
      running: this.prChecks.has(project.id),
      ghFound: !!this.ghPath,
      ghPath: this.ghPath,
    }
  }

  summarizeRun(run) {
    let runProject = null
    if (run.project) {
      try { runProject = publicProject(run.project) } catch { runProject = null }
    }
    return {
      id: run.id,
      mode: run.mode,
      trigger: run.trigger,
      status: run.status,
      type: SUITE_TYPES.has(run.type) ? run.type : 'unit',
      title: run.title,
      focus: run.focus ?? '',
      projectId: run.projectId ?? runProject?.id ?? null,
      projectName: runProject?.name ?? null,
      directory: runProject?.directory ?? null,
      local: runProject?.local ?? true,
      repository: runProject?.repo ?? '',
      project: runProject ? {
        id: runProject.id,
        name: runProject.name,
        repo: runProject.repo,
        repoUrl: runProject.repoUrl,
        directory: runProject.directory,
        testCommand: runProject.testCommand ?? '',
        integrationCommand: runProject.integrationCommand ?? '',
        apiE2eCommand: runProject.apiE2eCommand ?? '',
        apiE2eRequiredEnv: runProject.apiE2eRequiredEnv ?? [],
        browserE2eCommand: runProject.browserE2eCommand ?? '',
        benchmarkCommand: runProject.benchmarkCommand ?? '',
        local: runProject.local,
      } : null,
      pr: run.pr ?? null,
      inline: run.inline === true,
      changeFiles: Array.isArray(run.changeFiles) ? run.changeFiles : [],
      sessionId: run.sessionId ?? null,
      createdAt: run.createdAt ?? null,
      startedAt: run.startedAt ?? null,
      finishedAt: run.finishedAt ?? null,
      summary: run.summary ?? '',
      error: run.error ?? '',
      tests: run.tests ?? null,
      command: run.command ?? '',
      coverage: run.coverage ?? null,
      coveragePath: run.coveragePath ?? null,
      regression: run.regression ?? null,
      plan: run.plan ?? null,
      planPath: run.planPath ?? null,
      planArtifactPath: run.planArtifactPath ?? null,
      planHash: run.planHash ?? null,
      planCoverage: run.planCoverage ?? null,
      integrationDoc: run.integrationDoc ?? null,
      integrationDocPath: run.integrationDocPath ?? null,
      suiteDoc: run.suiteDoc ?? null,
      suiteDocPath: run.suiteDocPath ?? null,
      benchmark: run.benchmark ?? null,
      harnessFiles: Array.isArray(run.harnessFiles) ? run.harnessFiles : [],
      hostVerified: run.hostVerified === true,
      testCaseTask: run.testCaseTask ?? null,
      testCaseCatalog: run.testCaseCatalog ?? null,
      projectMap: run.projectMap ?? null,
      scenarios: Array.isArray(run.scenarios) ? run.scenarios : [],
      testFiles: run.testFiles ?? [],
      unitDoc: run.unitDoc ?? null,
      unitDocPath: run.unitDocPath ?? null,
      codeFlow: run.codeFlow ?? [],
      reportPath: run.reportPath ?? null,
      resultPath: run.resultPath ?? null,
      stdoutLogPath: run.stdoutLogPath ?? null,
      stderrLogPath: run.stderrLogPath ?? null,
      worktreePath: run.worktreePath ?? null,
      worktreeRemoved: run.worktreeRemoved ?? false,
      exitCode: run.exitCode ?? null,
      durationMs: run.durationMs ?? null,
      timedOut: run.timedOut ?? false,
      stdoutTail: run.stdoutTail ?? '',
      stderrTail: run.stderrTail ?? '',
    }
  }

  getState() {
    const selected = this.getSelectedProject()
    const projects = this.state.projects.map(project => ({
      ...publicProject(project),
      watcher: this.watcherForProject(project),
      codeWatchState: {
        initialized: project.codeWatch?.initialized === true,
        lastCheckAt: project.codeWatch?.lastCheckAt ?? null,
        lastError: project.codeWatch?.lastError ?? null,
        lastChangeAt: project.codeWatch?.lastChangeAt ?? null,
      },
      createdAt: project.createdAt ?? null,
      updatedAt: project.updatedAt ?? null,
      runCount: this.state.runs.filter(run => run.projectId === project.id).length,
    }))
    const project = selected ? (projects.find(item => item.id === selected.id) ?? null) : null
    return {
      plugin: 'auto-testing',
      stateDir: this.config.stateDir,
      platform: process.platform,
      activeRunId: this.state.activeRunId,
      selectedProjectId: selected?.id ?? null,
      projects,
      project,
      watcher: project?.watcher ?? this.emptyWatcher(),
      capabilities: {
        unit: true,
        integration: true,
        regression: true,
        combination: false,
        api_e2e: true,
        session_snapshot: false,
        browser_e2e: true,
        performance: true,
        bootstrap: true,
      },
      runtime: findRuntimePaths(),
      projectRevision: Number(this.state.projectRevision ?? 0),
      runs: this.state.runs.map(run => this.summarizeRun(run)),
    }
  }

  projectMapSnapshot(record) {
    let map = null
    let source = 'none'
    let error = ''
    const sourceExists = existsSync(record.directory)
    if (sourceExists) {
      try {
        const read = readProjectMap(record.directory, { strictPaths: false })
        if (read) {
          map = read.map
          source = 'repo'
        }
      } catch (readError) {
        error = errorMessage(readError)
      }
    }
    if (!map && !error) {
      const cached = readProjectMapCache(this.config.stateDir, record.id)
      if (cached?.map) {
        map = cached.map
        source = 'cache'
      }
    }
    let stale = true
    let stamp = null
    if (sourceExists && map) {
      try {
        stamp = projectSourceStamp(record.directory).stamp
        stale = !map.source?.stamp || map.source.stamp !== stamp
      } catch {
        stale = true
      }
    }
    return { map, source, error, stale, stamp, sourceExists }
  }

  projectMapViewFor(record, testCaseView) {
    const snapshot = this.projectMapSnapshot(record)
    const view = buildProjectMapView({
      map: snapshot.map,
      testCaseView,
      stale: snapshot.stale,
      error: snapshot.error,
    })
    view.source = snapshot.source
    view.sourceMissing = !snapshot.sourceExists
    view.currentStamp = snapshot.stamp
    view.state = sanitizeProjectMapState(record.projectMap)
    return view
  }

  snapshotProjectMapInputs(run, project, directory) {
    const record = this.findProject(run.projectId)
    const snapshot = record ? this.projectMapSnapshot(record) : { map: null, stamp: null }
    run.projectMapBeforePath = null
    run.projectMapBeforeStamp = snapshot.stamp
    if (!run.projectMapBeforeStamp) {
      try { run.projectMapBeforeStamp = projectSourceStamp(project.directory).stamp } catch (error) {
        this.logger?.warn?.('auto-testing could not snapshot project sources for the project map: %s', errorMessage(error))
      }
    }
    if (snapshot.map) {
      run.projectMapBeforePath = join(directory, 'project-map-before.json')
      writeFileSync(run.projectMapBeforePath, `${JSON.stringify(snapshot.map, null, 2)}\n`, 'utf8')
    }
    return snapshot
  }

  getTestCases(projectId = this.state.selectedProjectId) {
    const record = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!record) throw new Error('Select or configure a project in the Auto testing sidebar first')
    const project = publicProject(record)
    if (!existsSync(project.directory)) {
      const cached = readTestCaseCache(this.config.stateDir, record.id)
      if (cached) {
        const projectMap = this.projectMapViewFor(record, cached)
        const resolveMapModule = createMapModuleResolver(projectMap.modules)
        return {
          projectId: record.id,
          ...cached,
          cases: (cached.cases ?? []).map(item => {
            const module = resolveMapModule(item)
            return module ? { ...item, mapModule: module.name, mapModuleId: module.id } : item
          }),
          stale: true,
          error: cached.error || `The local directory no longer exists: ${project.directory}`,
          projectMap,
          modules: projectMap.moduleOptions,
        }
      }
      throw new Error(`The local directory no longer exists: ${project.directory}`)
    }
    const knownSuites = new Map()
    const knownFiles = new Set()
    for (const run of this.state.runs) {
      if (run.projectId !== record.id) continue
      for (const file of run.testFiles ?? []) {
        const relativeFile = projectRelativeFile(project.directory, file)
        if (!relativeFile) continue
        knownFiles.add(relativeFile)
        if (!knownSuites.has(relativeFile) && SUITE_TYPES.has(run.type)) knownSuites.set(relativeFile, run.type)
      }
    }
    const view = buildTestCaseView(project.directory, {
      knownFiles: [...knownFiles], knownSuites,
    })
    const projectMap = this.projectMapViewFor(record, view)
    const resolveMapModule = createMapModuleResolver(projectMap.modules)
    const fullView = {
      ...view,
      cases: (view.cases ?? []).map(item => {
        const module = resolveMapModule(item)
        return module ? { ...item, mapModule: module.name, mapModuleId: module.id } : item
      }),
      projectMap,
      modules: projectMap.moduleOptions,
    }
    try {
      writeTestCaseCache(this.config.stateDir, record.id, fullView)
    } catch (error) {
      this.logger?.warn?.('auto-testing could not cache the test-case catalog: %s', errorMessage(error))
    }
    return { projectId: record.id, ...fullView }
  }

  getProjectMap(projectId = this.state.selectedProjectId) {
    const record = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!record) throw new Error('Select or configure a project in the Auto testing sidebar first')
    const view = this.getTestCases(record.id)
    return { projectId: record.id, ...view.projectMap }
  }

  getRunAsset(runId, filePath) {
    const run = this.findRun(runId)
    if (!run) throw new Error(`No auto-testing run named ${runId}`)
    if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('A file path is required')
    const target = resolve(filePath.trim())
    const allowed = new Set()
    const add = value => { if (typeof value === 'string' && value) allowed.add(resolve(value)) }
    add(run.unitDocPath)
    add(run.integrationDocPath)
    add(run.suiteDocPath)
    add(run.planPath)
    add(run.planArtifactPath)
    add(run.reportPath)
    add(run.resultPath)
    add(run.stdoutLogPath)
    add(run.stderrLogPath)
    add(run.coveragePath)
    add(run.testCaseCatalog?.artifactPath)
    add(run.projectMap?.artifactPath)
    for (const file of run.testFiles ?? []) {
      try { allowed.add(resolveInside(run.project.directory, file)) } catch { /* The assistant may have returned an escaped path. */ }
    }
    for (const file of run.harnessFiles ?? []) {
      try { allowed.add(resolveInside(run.project.directory, file)) } catch { /* Best-effort harness asset. */ }
    }
    if (!allowed.has(target)) throw new Error('The requested file is not a test asset recorded for this run')
    let info
    try { info = statSync(target) } catch { throw new Error(`The test asset no longer exists: ${target}`) }
    if (!info.isFile()) throw new Error(`The test asset is not a file: ${target}`)
    const bytes = readFileSync(target)
    const limit = 512 * 1024
    return {
      path: target,
      content: bytes.subarray(0, limit).toString('utf8'),
      truncated: bytes.length > limit,
      size: bytes.length,
    }
  }

  getRun(id) {
    const run = this.findRun(id)
    return run ? this.summarizeRun(run) : undefined
  }

  getBootstrap(projectId = this.state.selectedProjectId) {
    const project = this.findProject(projectId)
    if (!project) throw new Error('Select or configure a project in the Auto testing sidebar first')
    const bootstrap = publicProject(project).bootstrap
    let sourceExists = false
    let markerExists = false
    try { sourceExists = existsSync(project.directory) && statSync(project.directory).isDirectory() } catch { sourceExists = false }
    const markerFile = sourceExists ? bootstrapMarkerFile(project.directory) : ''
    markerExists = !!markerFile && existsSync(markerFile)
    let script = null
    if (bootstrap.script) {
      const statePath = bootstrapScriptStatePath(this.config.stateDir, project.id, bootstrap.script.name)
      let file = statePath
      let origin = 'state'
      if (!existsSync(file)) {
        try {
          const projectCopy = resolveInside(project.directory, bootstrap.script.path)
          if (existsSync(projectCopy) && statSync(projectCopy).isFile()) {
            file = projectCopy
            origin = 'project'
          }
        } catch { /* The project copy is optional. */ }
      }
      if (existsSync(file) && statSync(file).isFile()) {
        const bytes = readFileSync(file)
        const limit = 512 * 1024
        script = {
          name: bootstrap.script.name,
          path: bootstrap.script.path,
          origin,
          content: bytes.subarray(0, limit).toString('utf8'),
          truncated: bytes.length > limit,
          size: bytes.length,
        }
      } else {
        script = { name: bootstrap.script.name, path: bootstrap.script.path, origin, missing: true, content: '', truncated: false, size: 0 }
      }
    }
    return { projectId: project.id, bootstrap, sourceExists, markerExists, script }
  }

  /* ---------------------------------------------------------------- project settings */

  async saveProject(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Project settings must be an object')
    // Let in-flight polls finish before resetting PR tracking or changing project paths.
    if (this.prChecks.size) await Promise.allSettled([...this.prChecks.values()])
    let project = typeof input.id === 'string' && input.id.trim() ? this.findProject(input.id.trim()) : null
    if (input.id && !project) throw new Error(`No auto-testing project named ${input.id}`)
    if (!project && typeof input.directory === 'string' && input.directory.trim()) {
      project = this.findProjectByDirectory(input.directory)
    }
    const previous = project
    const directoryInput = input.directory === undefined ? previous?.directory : input.directory
    const repoInput = input.repo === undefined ? (previous?.repo ?? '') : input.repo
    const commandInput = input.testCommand === undefined ? (previous?.testCommand ?? '') : input.testCommand
    const integrationCommandInput = input.integrationCommand === undefined
      ? (previous?.integrationCommand ?? '')
      : input.integrationCommand
    const apiE2eCommandInput = input.apiE2eCommand === undefined
      ? (previous?.apiE2eCommand ?? '')
      : input.apiE2eCommand
    const apiE2eRequiredEnvInput = input.apiE2eRequiredEnv === undefined
      ? (previous?.apiE2eRequiredEnv ?? [])
      : input.apiE2eRequiredEnv
    const browserE2eCommandInput = input.browserE2eCommand === undefined
      ? (previous?.browserE2eCommand ?? '')
      : input.browserE2eCommand
    const benchmarkCommandInput = input.benchmarkCommand === undefined
      ? (previous?.benchmarkCommand ?? '')
      : input.benchmarkCommand
    const coverageInput = input.coverage === undefined
      ? previous?.coverage
      : (input.coverage && typeof input.coverage === 'object' && !Array.isArray(input.coverage)
          ? { ...(previous?.coverage ?? {}), ...input.coverage }
          : input.coverage)
    const watchInput = input.prWatch === undefined
      ? (previous?.prWatch ?? { enabled: false, intervalSeconds: 60 })
      : (typeof input.prWatch === 'boolean'
          ? { enabled: input.prWatch, intervalSeconds: previous?.prWatch?.intervalSeconds ?? 60 }
          : input.prWatch)
    let codeWatchInput
    if (input.codeWatch === undefined) {
      codeWatchInput = previous?.codeWatch ?? { enabled: false, intervalSeconds: DEFAULT_CODE_INTERVAL_SECONDS }
    } else if (typeof input.codeWatch === 'boolean') {
      codeWatchInput = { ...(previous?.codeWatch ?? {}), enabled: input.codeWatch }
    } else if (input.codeWatch && typeof input.codeWatch === 'object' && !Array.isArray(input.codeWatch)) {
      codeWatchInput = { ...(previous?.codeWatch ?? {}), ...input.codeWatch }
    } else {
      codeWatchInput = input.codeWatch
    }
    let regressionInput
    if (input.regression === undefined) {
      regressionInput = previous && directoriesEqual(previous.directory, directoryInput)
        ? previous.regression
        : undefined
    } else if (previous?.regression && input.regression && typeof input.regression === 'object' && !Array.isArray(input.regression)) {
      regressionInput = { ...previous.regression, ...input.regression }
    } else {
      regressionInput = input.regression
    }
    const normalized = normalizeProject({
      repo: repoInput,
      directory: directoryInput,
      testCommand: commandInput,
      integrationCommand: integrationCommandInput,
      apiE2eCommand: apiE2eCommandInput,
      apiE2eRequiredEnv: apiE2eRequiredEnvInput,
      browserE2eCommand: browserE2eCommandInput,
      benchmarkCommand: benchmarkCommandInput,
      coverage: coverageInput,
      ...(regressionInput === undefined ? {} : { regression: regressionInput }),
      prWatch: watchInput,
      codeWatch: codeWatchInput,
      ...(input.codeIntervalMinutes === undefined ? {} : { codeIntervalMinutes: input.codeIntervalMinutes }),
    }, { checkFs: true })
    const now = nowIso()
    let resetCodeWatch = false
    if (!project) {
      resetCodeWatch = true
      project = {
        id: newProjectId(),
        name: deriveProjectName(normalized),
        repo: normalized.repo,
        repoUrl: normalized.repoUrl,
        directory: normalized.directory,
        testCommand: normalized.testCommand,
        integrationCommand: normalized.integrationCommand,
        apiE2eCommand: normalized.apiE2eCommand,
        apiE2eRequiredEnv: normalized.apiE2eRequiredEnv,
        browserE2eCommand: normalized.browserE2eCommand,
        benchmarkCommand: normalized.benchmarkCommand,
        coverage: normalized.coverage,
        regression: normalized.regression,
        regressionState: {
          verifiedAt: null, verifiedCommand: '', lastRunId: null, lastStatus: null, lastRunAt: null, lastMode: null,
        },
        bootstrap: emptyBootstrapState(),
        projectMap: emptyProjectMapState(),
        prWatch: normalized.prWatch,
        codeWatch: {
          ...normalized.codeWatch,
          initialized: false, lastCheckAt: null, lastError: null, lastChangeAt: null,
        },
        pr: emptyPrTracking(normalized.repo),
        createdAt: now,
        updatedAt: now,
      }
      this.state.projects.unshift(project)
    } else {
      const directoryChanged = !directoriesEqual(project.directory, normalized.directory)
      const resetTracking = project.repo !== normalized.repo || directoryChanged
      if (directoryChanged) project.projectMap = emptyProjectMapState()
      const previousCodeWatch = project.codeWatch && typeof project.codeWatch === 'object' ? project.codeWatch : {}
      resetCodeWatch = directoryChanged || (previousCodeWatch.enabled === true) !== (normalized.codeWatch.enabled === true)
      const previousRegression = JSON.stringify(project.regression ?? null)
      const nextRegression = JSON.stringify(normalized.regression)
      const regressionChanged = previousRegression !== nextRegression
      project.name = deriveProjectName(normalized)
      project.repo = normalized.repo
      project.repoUrl = normalized.repoUrl
      project.directory = normalized.directory
      project.testCommand = normalized.testCommand
      project.integrationCommand = normalized.integrationCommand
      project.apiE2eCommand = normalized.apiE2eCommand
      project.apiE2eRequiredEnv = normalized.apiE2eRequiredEnv
      project.browserE2eCommand = normalized.browserE2eCommand
      project.benchmarkCommand = normalized.benchmarkCommand
      project.coverage = normalized.coverage
      project.regression = normalized.regression
      if (regressionChanged || !project.regressionState || typeof project.regressionState !== 'object') {
        project.regressionState = {
          verifiedAt: null, verifiedCommand: '', lastRunId: null, lastStatus: null, lastRunAt: null, lastMode: null,
        }
      }
      project.prWatch = normalized.prWatch
      project.codeWatch = {
        ...normalized.codeWatch,
        ...(resetCodeWatch
          ? { initialized: false, lastCheckAt: null, lastError: null, lastChangeAt: null }
          : {
              initialized: previousCodeWatch.initialized === true,
              lastCheckAt: typeof previousCodeWatch.lastCheckAt === 'string' ? previousCodeWatch.lastCheckAt : null,
              lastError: typeof previousCodeWatch.lastError === 'string' ? previousCodeWatch.lastError : null,
              lastChangeAt: typeof previousCodeWatch.lastChangeAt === 'string' ? previousCodeWatch.lastChangeAt : null,
            }),
      }
      project.updatedAt = now
      if (!project.pr || typeof project.pr !== 'object') project.pr = emptyPrTracking(normalized.repo)
      if (resetTracking) project.pr = emptyPrTracking(normalized.repo)
      else project.pr.repo = normalized.repo
      if (!project.bootstrap || typeof project.bootstrap !== 'object') project.bootstrap = emptyBootstrapState()
    }
    if (resetCodeWatch) clearCodeSnapshot(this.config.stateDir, project.id)
    this.state.selectedProjectId = project.id
    this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
    this.persist()
    this.ensurePrTimer()
    this.ensureCodeTimer()
    if (project.prWatch.enabled && !this.stopped) await this.checkPrs('config', project.id)
    if (project.codeWatch.enabled && resetCodeWatch && !this.stopped) this.checkCodeChanges(project.id, 'config')
    return this.getState()
  }

  /**
   * Pick the project for a chat action, or register the local directory
   * currently open in the conversation when it has not been configured yet.
   */
  async resolveProjectTarget({
    projectId, directory, cwd, repo, testCommand, integrationCommand,
    apiE2eCommand, apiE2eRequiredEnv, browserE2eCommand, benchmarkCommand,
    coverage, regression, prWatch, codeWatch, codeIntervalMinutes,
  } = {}) {
    const patch = {}
    if (repo !== undefined) patch.repo = repo
    if (testCommand !== undefined) patch.testCommand = testCommand
    if (integrationCommand !== undefined) patch.integrationCommand = integrationCommand
    if (apiE2eCommand !== undefined) patch.apiE2eCommand = apiE2eCommand
    if (apiE2eRequiredEnv !== undefined) patch.apiE2eRequiredEnv = apiE2eRequiredEnv
    if (browserE2eCommand !== undefined) patch.browserE2eCommand = browserE2eCommand
    if (benchmarkCommand !== undefined) patch.benchmarkCommand = benchmarkCommand
    if (coverage !== undefined) patch.coverage = coverage
    if (regression !== undefined) patch.regression = regression
    if (prWatch !== undefined) patch.prWatch = prWatch
    if (codeWatch !== undefined) patch.codeWatch = codeWatch
    if (codeIntervalMinutes !== undefined) patch.codeIntervalMinutes = codeIntervalMinutes
    let project = null
    let newDirectory = ''
    let cwdDirectory = ''
    if (projectId) {
      project = this.findProject(projectId)
      if (!project) throw new Error(`No auto-testing project named ${projectId}`)
      if (directory !== undefined) patch.directory = normalizeDirectory(directory, { check: true })
    } else if (directory) {
      const normalized = normalizeDirectory(directory, { check: true })
      project = this.findProjectByDirectory(normalized)
      if (!project) newDirectory = normalized
    } else if (cwd) {
      try { cwdDirectory = normalizeDirectory(cwd, { check: true }) } catch { cwdDirectory = '' }
      if (cwdDirectory) {
        project = this.findProjectContainingDirectory(cwdDirectory)
        if (!project && looksLikeProjectDirectory(cwdDirectory)) newDirectory = cwdDirectory
      }
    }
    if (!project && !newDirectory) {
      const selected = this.getSelectedProject()
      if (cwdDirectory) {
        if (selected && directoryContains(cwdDirectory, selected.directory)) {
          project = selected
        } else if (selected) {
          throw new Error(`The conversation workspace "${cwdDirectory}" is not a registered project and does not contain the selected project. Pass the project directory or projectId explicitly.`)
        } else {
          throw new Error(`The conversation workspace "${cwdDirectory}" is not a recognized project. Pass the project directory for the local project you want to test.`)
        }
      } else {
        project = selected
        if (!project) throw new Error('No auto-testing project is selected. Pass the project directory to test a local project.')
      }
    }
    if (!project) {
      await this.saveProject({
        directory: newDirectory,
        repo: repo === undefined ? '' : repo,
        ...(testCommand === undefined ? {} : { testCommand }),
        ...(integrationCommand === undefined ? {} : { integrationCommand }),
        ...(apiE2eCommand === undefined ? {} : { apiE2eCommand }),
        ...(apiE2eRequiredEnv === undefined ? {} : { apiE2eRequiredEnv }),
        ...(browserE2eCommand === undefined ? {} : { browserE2eCommand }),
        ...(benchmarkCommand === undefined ? {} : { benchmarkCommand }),
        ...(coverage === undefined ? {} : { coverage }),
        ...(regression === undefined ? {} : { regression }),
        ...(prWatch === undefined ? {} : { prWatch }),
        ...(codeWatch === undefined ? {} : { codeWatch }),
        ...(codeIntervalMinutes === undefined ? {} : { codeIntervalMinutes }),
      })
      return this.getSelectedProject() ?? this.findProjectByDirectory(newDirectory)
    }
    if (Object.keys(patch).length) {
      await this.saveProject({ id: project.id, ...patch })
      return this.getSelectedProject() ?? this.findProject(project.id)
    }
    this.selectProject(project.id)
    return this.getSelectedProject() ?? this.findProject(project.id)
  }

  /* ---------------------------------------------------------------- run queue */

  createRun({
    mode, type = 'unit', trigger, focus = '', pr = null, projectId = this.state.selectedProjectId,
    inline = false, sessionId = null, changeSummary = '', changeFiles = [], testCaseTask = null,
  }) {
    const record = this.findProject(projectId)
    if (!record) throw new Error('Select or configure a project in the Auto testing sidebar first')
    if (!SUITE_TYPES.has(type)) throw new Error(`Unsupported test suite type: ${type}`)
    if (type === 'project_map' && mode !== 'generate') throw new Error('Project-map runs only support generate mode')
    const project = publicProject(record)
    const meta = suiteMeta(type)
    const id = newRunId(mode === 'generate'
      ? meta.idGenerate
      : meta.idVerify)
    const label = pr ? (project.repo || project.name) : project.name
    let title
    if (pr) title = meta.title
      ? `auto-testing · ${meta.title} · PR #${pr.number} · ${label}`
      : `auto-testing · PR #${pr.number} · ${label}`
    else if (testCaseTask) title = `auto-testing · ${label} · ${meta.title ? `${meta.title} cases` : 'test cases'} · ${id.slice(-6)}`
    else title = meta.title
      ? `auto-testing · ${label} · ${meta.title} · ${id.slice(-6)}`
      : `auto-testing · ${label} · ${id.slice(-6)}`
    title = title.slice(0, MAX_TITLE)
    const run = {
      id, mode, trigger, type, status: 'queued', title,
      focus: mode === 'generate' ? (typeof focus === 'string' ? focus.trim().slice(0, 2000) : '') : '',
      inline: inline === true,
      projectId: record.id,
      project: {
        id: project.id, name: project.name, repo: project.repo, repoUrl: project.repoUrl, directory: project.directory,
        testCommand: project.testCommand, integrationCommand: project.integrationCommand,
        apiE2eCommand: project.apiE2eCommand, apiE2eRequiredEnv: project.apiE2eRequiredEnv,
        browserE2eCommand: project.browserE2eCommand, benchmarkCommand: project.benchmarkCommand,
        coverage: project.coverage,
        regression: project.regression, regressionState: project.regressionState,
        prWatch: project.prWatch, local: project.local,
      },
      pr: pr ? {
        number: pr.number, title: pr.title, url: pr.url, headSha: pr.headSha,
        headRefName: pr.headRefName ?? '', baseRefName: pr.baseRefName ?? '', isDraft: !!pr.isDraft,
      } : null,
      changeSummary: mode === 'generate' && typeof changeSummary === 'string' ? changeSummary.slice(0, 64 * 1024) : '',
      changeFiles: mode === 'generate' && Array.isArray(changeFiles) ? changeFiles.slice(0, 200) : [],
      markerId: inline ? followupMessageId(id) : null,
      startSeq: null,
      resultSourceFile: null,
      sessionId: inline && typeof sessionId === 'string' && sessionId ? sessionId : null,
      createdAt: nowIso(), startedAt: null, finishedAt: null,
      summary: '', error: '', tests: null, command: '', testFiles: [], unitDoc: null, unitDocPath: null,
      coverage: null, coveragePath: null,
      regression: null,
      plan: null, planPath: null, planArtifactPath: null, planHash: null, planCoverage: null,
      integrationDoc: null, integrationDocPath: null, suiteDoc: null, suiteDocPath: null,
      benchmark: null, hostVerified: false, scenarios: [],
      harnessFiles: [], sourceBeforePath: null,
      testCaseTask,
      testCasesBeforePath: null,
      testCasesBeforeExisted: false,
      testCaseCatalog: null,
      projectMap: null,
      projectMapBeforePath: null,
      projectMapBeforeStamp: null,
      codeFlow: [], reportPath: null, resultPath: null, worktreePath: null, worktreeRemoved: false,
      stdoutLogPath: null, stderrLogPath: null, stdoutTail: '', stderrTail: '', exitCode: null, durationMs: null, timedOut: false,
    }
    this.state.runs.unshift(run)
    this.pruneRuns()
    return run
  }

  pruneRuns() {
    const limit = this.config.runLimit ?? 60
    while (this.state.runs.length > limit) {
      let removeAt = -1
      for (let index = this.state.runs.length - 1; index >= 0; index--) {
        const run = this.state.runs[index]
        if (run.id !== this.state.activeRunId && isTerminal(run) && run.status !== 'queued') { removeAt = index; break }
      }
      if (removeAt === -1) break
      this.state.runs.splice(removeAt, 1)
    }
  }

  queueGenerate({
    trigger = 'sidebar', type = 'unit', focus = '', projectId = this.state.selectedProjectId,
    inline = false, sessionId = null, changeSummary = '', changeFiles = [],
  } = {}) {
    if (inline && !(typeof sessionId === 'string' && sessionId)) {
      throw new Error(`An inline ${suiteRunLabel(type)} run needs the current conversation session`)
    }
    const run = this.createRun({ mode: 'generate', type, trigger, focus, projectId, inline, sessionId, changeSummary, changeFiles })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueTestCaseTask({
    projectId = this.state.selectedProjectId, suite = 'unit', mode, module = '', caseIds = [], prompt = '',
    trigger = 'sidebar', inline = false, sessionId = null,
  } = {}) {
    if (inline && !(typeof sessionId === 'string' && sessionId)) {
      throw new Error(`An inline test-case task needs the current conversation session`)
    }
    const record = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!record) throw new Error('Select or configure a project in the Auto testing sidebar first')
    if (!TEST_CASE_SUITE_TYPES.has(suite)) throw new Error(`Unsupported suite type: ${suite}`)
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A prompt is required for a test-case task')
    const promptText = prompt.trim()
    if (promptText.length > 4000) throw new Error('The test-case prompt is limited to 4000 characters')
    if (caseIds !== undefined && !Array.isArray(caseIds)) throw new Error('caseIds must be an array of test-case ids')
    if (Array.isArray(caseIds) && caseIds.some(item => typeof item !== 'string')) {
      throw new Error('caseIds must be an array of test-case ids')
    }
    const normalizedIds = Array.isArray(caseIds)
      ? [...new Set(caseIds.map(item => item.trim()).filter(Boolean))]
      : []
    if (normalizedIds.length > MAX_TEST_CASE_TARGETS) {
      throw new Error(`A test-case task can modify at most ${MAX_TEST_CASE_TARGETS} cases`)
    }
    const taskMode = mode === undefined ? (normalizedIds.length ? 'modify' : 'generate') : mode
    if (!['generate', 'modify'].includes(taskMode)) throw new Error('Test-case mode must be generate or modify')
    let task
    if (taskMode === 'generate') {
      if (normalizedIds.length) throw new Error('caseIds are only used when modifying existing test cases')
      const moduleName = typeof module === 'string' ? module.trim() : ''
      if (moduleName.length > 200) throw new Error('module is limited to 200 characters')
      task = { kind: 'generate', suite, module: moduleName, caseIds: [], prompt: promptText, targets: [] }
    } else {
      if (!normalizedIds.length) throw new Error('Select at least one test case to modify')
      const view = this.getTestCases(record.id)
      const byId = new Map((view.cases ?? []).map(item => [item.id, item]))
      const targets = normalizedIds.map(id => {
        const found = byId.get(id)
        if (!found) throw new Error(`Test case not found: ${id}`)
        if (found.suite !== suite) {
          throw new Error(`Test case "${id}" belongs to ${found.suite}, not ${suite}`)
        }
        return {
          id: found.id,
          suite: found.suite,
          module: found.module || '',
          title: found.title,
          file: found.file,
          testName: found.testName,
          catalog: found.catalog === true,
        }
      })
      const providedModule = typeof module === 'string' ? module.trim().slice(0, 200) : ''
      const modules = new Set(targets.map(item => item.module).filter(Boolean))
      const targetModule = providedModule || (modules.size === 1 ? [...modules][0] : '')
      task = {
        kind: 'modify', suite, module: targetModule, caseIds: normalizedIds,
        prompt: promptText, targets,
      }
    }
    const run = this.createRun({
      mode: 'generate', type: suite, trigger, focus: promptText, projectId: record.id,
      inline, sessionId, testCaseTask: task,
    })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  bootstrapStateFor(project) {
    if (!project) return null
    if (!project.bootstrap || typeof project.bootstrap !== 'object' || Array.isArray(project.bootstrap)) {
      project.bootstrap = emptyBootstrapState()
    } else {
      project.bootstrap = sanitizeBootstrapState(project.bootstrap)
    }
    return project.bootstrap
  }

  activeBootstrapRun(projectId) {
    return this.state.runs.find(run =>
      run.projectId === projectId && run.type === 'bootstrap' && !isTerminal(run))
  }

  queueBootstrapGenerate({ projectId = this.state.selectedProjectId, focus = '', trigger = 'sidebar' } = {}) {
    const project = this.findProject(projectId)
    if (!project) throw new Error('Select or configure a project in the Auto testing sidebar first')
    if (!existsSync(project.directory) || !statSync(project.directory).isDirectory()) {
      throw new Error(`The local directory no longer exists: ${project.directory}`)
    }
    if (this.activeBootstrapRun(project.id)) throw new Error('A project-loader run is already active for this project')
    const state = this.bootstrapStateFor(project)
    const run = this.createRun({ mode: 'generate', type: 'bootstrap', trigger, focus, projectId: project.id })
    state.status = 'generating'
    state.autoBlocked = false
    state.lastRunId = run.id
    state.lastRunMode = 'generate'
    state.lastError = ''
    state.observedSourceAt = null
    project.updatedAt = nowIso()
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueBootstrapExecute({
    projectId = this.state.selectedProjectId, credentials = null, trigger = 'sidebar',
  } = {}) {
    const project = this.findProject(projectId)
    if (!project) throw new Error('Select or configure a project in the Auto testing sidebar first')
    if (!existsSync(project.directory) || !statSync(project.directory).isDirectory()) {
      throw new Error(`The local directory no longer exists: ${project.directory}`)
    }
    const state = this.bootstrapStateFor(project)
    if (!state.script) throw new Error('No project-loader script exists yet. Run a project-loader generation first.')
    if (this.activeBootstrapRun(project.id)) throw new Error('A project-loader run is already active for this project')
    const { env, secrets } = bootstrapCredentialsEnv(state.login, credentials)
    const run = this.createRun({ mode: 'verify', type: 'bootstrap', trigger, projectId: project.id })
    this.bootstrapCredentials.set(run.id, { env, secrets })
    state.status = 'running'
    state.autoBlocked = false
    state.lastRunId = run.id
    state.lastRunMode = 'verify'
    state.lastError = ''
    state.observedSourceAt = null
    project.updatedAt = nowIso()
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  ensureBootstrapTimer() {
    if (this.stopped || this.bootstrapTimer) return
    this.bootstrapTimer = setInterval(() => {
      try { this.checkBootstrapProjects() } catch (error) {
        this.logger?.warn?.('auto-testing project-loader check failed: %s', errorMessage(error))
      }
    }, BOOTSTRAP_CHECK_INTERVAL_MS)
    if (this.bootstrapTimer.unref) this.bootstrapTimer.unref()
  }

  checkBootstrapProjects() {
    if (this.stopped || this.bootstrapChecking) return
    this.bootstrapChecking = true
    try {
      const now = Date.now()
      let changed = false
      for (const project of this.state.projects) {
        const state = this.bootstrapStateFor(project)
        if (!state.script?.path) continue
        let directoryExists = false
        try {
          directoryExists = existsSync(project.directory) && statSync(project.directory).isDirectory()
        } catch { directoryExists = false }
        const markerExists = directoryExists && existsSync(bootstrapMarkerFile(project.directory))
        if (!directoryExists) {
          if (state.status !== 'source_missing') {
            state.status = 'source_missing'
            state.observedSourceAt = null
            project.updatedAt = nowIso()
            changed = true
          }
          continue
        }
        if (markerExists) {
          if (state.status !== 'ready') {
            state.status = 'ready'
            state.lastReadyAt = state.lastReadyAt || nowIso()
            state.autoBlocked = false
            state.observedSourceAt = null
            project.updatedAt = nowIso()
            changed = true
          }
          continue
        }
        if (state.status === 'ready' || state.status === 'source_missing') {
          // The checkout was removed or the local environment was deleted.
          state.status = 'script_ready'
          state.observedSourceAt = nowIso()
          project.updatedAt = nowIso()
          changed = true
        }
        if (!state.auto || state.autoBlocked) continue
        if (this.activeBootstrapRun(project.id)) continue
        if (state.status === 'awaiting_login') continue
        if (state.status === 'generating' || state.status === 'running') {
          // A terminal transition always updates the project state. If no run is
          // active here, the transition was interrupted; require user retry.
          continue
        }
        if (!state.observedSourceAt) {
          state.observedSourceAt = nowIso()
          project.updatedAt = nowIso()
          changed = true
          continue
        }
        const observedAt = Date.parse(state.observedSourceAt)
        if (!Number.isFinite(observedAt) || now - observedAt < 3000) continue
        if (state.login.required) {
          if (state.status !== 'awaiting_login') {
            state.status = 'awaiting_login'
            project.updatedAt = nowIso()
            changed = true
          }
          continue
        }
        try {
          this.queueBootstrapExecute({ projectId: project.id, trigger: 'auto' })
        } catch (error) {
          state.status = 'failed'
          state.autoBlocked = true
          state.lastError = errorMessage(error)
          project.updatedAt = nowIso()
          changed = true
        }
      }
      if (changed) {
        this.persist()
      }
    } finally {
      this.bootstrapChecking = false
    }
  }

  queueProjectMap({ projectId = this.state.selectedProjectId, focus = '', trigger = 'sidebar' } = {}) {
    const record = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!record) throw new Error('Select or configure a project in the Auto testing sidebar first')
    if (!existsSync(record.directory) || !statSync(record.directory).isDirectory()) {
      throw new Error(`The local directory no longer exists: ${record.directory}`)
    }
    const active = this.state.runs.find(run =>
      run.type === 'project_map' && run.projectId === record.id && !isTerminal(run))
    if (active) return this.getRun(active.id)
    const run = this.createRun({
      mode: 'generate',
      type: 'project_map',
      trigger,
      focus,
      projectId: record.id,
    })
    record.projectMap = sanitizeProjectMapState({
      ...(record.projectMap ?? {}),
      status: 'generating',
      lastRunId: run.id,
      lastError: '',
    })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  maybeQueueProjectMapAfterLoad(record) {
    if (!record) return null
    if (this.config.projectMapAuto === false) return null
    const settings = sanitizeProjectMapState(record.projectMap)
    if (settings.auto === false) return null
    if (!existsSync(record.directory) || !statSync(record.directory).isDirectory()) return null
    const active = this.state.runs.find(run =>
      run.type === 'project_map' && run.projectId === record.id && !isTerminal(run))
    if (active) return null
    const snapshot = this.projectMapSnapshot(record)
    if (snapshot.map && !snapshot.error && !snapshot.stale) {
      if (snapshot.source === 'repo') return null
      if (snapshot.source === 'cache') {
        try {
          const written = writeProjectMap(record.directory, snapshot.map)
          record.projectMap = sanitizeProjectMapState({
            ...settings,
            status: 'ready',
            hash: written.hash,
            generatedAt: snapshot.map.source?.generatedAt ?? nowIso(),
            sourceStamp: snapshot.map.source?.stamp ?? snapshot.stamp,
            moduleCount: snapshot.map.modules.length,
            areaCount: snapshot.map.areas.length,
            lastError: '',
          })
          writeProjectMapCache(this.config.stateDir, record.id, snapshot.map)
          this.persist()
          return null
        } catch (error) {
          this.logger?.warn?.('auto-testing could not restore the cached project map: %s', errorMessage(error))
        }
      }
    }
    try {
      return this.queueProjectMap({ projectId: record.id, trigger: 'load' })
    } catch (error) {
      this.logger?.warn?.('auto-testing could not queue the project map: %s', errorMessage(error))
      return null
    }
  }

  queueVerify({ trigger = 'sidebar', type = 'unit', projectId = this.state.selectedProjectId } = {}) {
    const run = this.createRun({ mode: 'verify', type, trigger, projectId })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueRegressionGenerate({
    trigger = 'sidebar', focus = '', projectId = this.state.selectedProjectId,
    inline = false, sessionId = null,
  } = {}) {
    if (inline && !(typeof sessionId === 'string' && sessionId)) {
      throw new Error('An inline regression-test run needs the current conversation session')
    }
    const run = this.createRun({
      mode: 'generate', type: 'regression', trigger, focus, projectId, inline, sessionId,
    })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueRegressionVerify({ trigger = 'sidebar', projectId = this.state.selectedProjectId } = {}) {
    const project = this.findProject(projectId)
    if (!project) throw new Error('Select or configure a project in the Auto testing sidebar first')
    const command = project.regression?.replayCommand ?? ''
    if (!command) {
      throw new Error('No regression replay command is configured. Run action regression with mode generate to create a suite, or configure regression.replayCommand.')
    }
    const run = this.createRun({ mode: 'verify', type: 'regression', trigger, projectId })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueRegressionMaintenance({
    mode, trigger = 'sidebar', projectId = this.state.selectedProjectId, confirm = false,
  } = {}) {
    if (mode !== 'record' && mode !== 'refresh') throw new Error('Regression maintenance mode must be record or refresh')
    if (trigger !== 'sidebar' && trigger !== 'chat') {
      throw new Error('Recording or refreshing regression fixtures is only available from a local sidebar or chat action')
    }
    if (!confirm) {
      throw new Error(`Regression ${mode} changes fixtures and requires explicit confirmation`)
    }
    const project = this.findProject(projectId)
    if (!project) throw new Error('Select or configure a project in the Auto testing sidebar first')
    const command = mode === 'record' ? project.regression?.recordCommand : project.regression?.refreshCommand
    if (!command) {
      throw new Error(`No regression ${mode} command is configured for this project`)
    }
    if (!Array.isArray(project.regression?.fixtureDirs) || project.regression.fixtureDirs.length === 0) {
      throw new Error('Configure regression.fixtureDirs before recording or refreshing fixtures')
    }
    // Record and refresh replace fixture evidence; a later full replay must verify
    // the new baseline before PR selection can use it again.
    project.regressionState = {
      verifiedAt: null,
      verifiedCommand: '',
      lastRunId: project.regressionState?.lastRunId ?? null,
      lastStatus: project.regressionState?.lastStatus ?? null,
      lastRunAt: project.regressionState?.lastRunAt ?? null,
      lastMode: project.regressionState?.lastMode ?? null,
    }
    project.updatedAt = nowIso()
    this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
    const run = this.createRun({ mode, type: 'regression', trigger, projectId })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  pump() {
    if (this.stopped) return
    if (this.state.activeRunId) {
      const active = this.findRun(this.state.activeRunId)
      if (active && !isTerminal(active)) return
      this.state.activeRunId = null
    }
    const queued = this.state.runs
      .map((run, index) => ({ run, index }))
      .filter(item => item.run.status === 'queued')
      .sort((a, b) => String(a.run.createdAt).localeCompare(String(b.run.createdAt)) || b.index - a.index)
    const next = queued[0]?.run
    if (!next) {
      if (this.state.activeRunId) { this.state.activeRunId = null; this.persist() }
      return
    }
    this.state.activeRunId = next.id
    next.status = 'running'
    next.startedAt = nowIso()
    this.persist()
    void this.execute(next).catch(error => {
      this.finishRun(next.id, {
        status: 'error', summary: 'The auto-testing run failed before it could finish.',
        error: errorMessage(error),
      })
    })
  }

  async execute(run) {
    if (this.stopped) return
    if (run.mode === 'generate') await this.startGenerate(run)
    else await this.verifyRun(run)
  }

  finishRun(runId, patch) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run)) return run
    Object.assign(run, patch)
    if (!run.finishedAt) run.finishedAt = nowIso()
    if (this.state.activeRunId === runId) this.state.activeRunId = null
    if (run.type === 'bootstrap') {
      this.bootstrapCredentials.delete(runId)
      const project = this.findProject(run.projectId)
      const state = project ? this.bootstrapStateFor(project) : null
      if (state && (run.status === 'failed' || run.status === 'error')) {
        state.status = 'failed'
        state.autoBlocked = true
        state.lastError = run.error || run.summary || 'The project-loader task failed.'
        state.lastRunId = run.id
        state.lastRunMode = run.mode
        state.lastRunAt = run.finishedAt
        state.lastExitCode = run.exitCode ?? null
        state.observedSourceAt = null
        project.updatedAt = nowIso()
      }
    }
    try {
      const directory = this.runDir(runId)
      mkdirSync(directory, { recursive: true })
      run.reportPath = join(directory, 'report.md')
      writeFileSync(run.reportPath, this.reportMarkdown(run), 'utf8')
    } catch (error) {
      this.logger?.warn?.('auto-testing could not write a run report: %s', errorMessage(error))
    }
    try { this.persist() } catch (error) {
      this.logger?.warn?.('auto-testing could not save state: %s', errorMessage(error))
    }
    this.notifyWaiters(runId)
    this.pump()
    return run
  }

  /* ---------------------------------------------------------------- waiting and tool helpers */

  notifyWaiters(runId) {
    const set = this.waiters.get(runId)
    if (!set) return
    for (const notify of [...set]) notify()
  }

  waitForRun(runId, { timeoutMs = 600_000, signal } = {}) {
    const initial = this.findRun(runId)
    if (!initial) return Promise.reject(new Error(`No auto-testing run named ${runId}`))
    if (isTerminal(initial)) return Promise.resolve({ run: this.getRun(runId), timedOut: false })
    return new Promise((resolvePromise, reject) => {
      let settled = false
      let timer
      let set
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        if (set) { set.delete(notify); if (!set.size) this.waiters.delete(runId) }
        if (signal) signal.removeEventListener('abort', onAbort)
      }
      const finish = (timedOut) => {
        if (settled) return
        settled = true
        cleanup()
        const run = this.findRun(runId)
        resolvePromise({ run: run ? this.summarizeRun(run) : undefined, timedOut })
      }
      const notify = () => {
        if (isTerminal(this.findRun(runId)) || this.stopped) finish(false)
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('The wait for the auto-testing run was cancelled; the run itself continues'))
      }
      timer = setTimeout(() => finish(true), Math.max(1000, timeoutMs))
      if (timer.unref) timer.unref()
      if (signal) {
        if (signal.aborted) { onAbort(); return }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      set = this.waiters.get(runId)
      if (!set) { set = new Set(); this.waiters.set(runId, set) }
      set.add(notify)
    })
  }

  /* ---------------------------------------------------------------- PR watcher */

  ensurePrTimer() {
    if (this.prTimer) { clearInterval(this.prTimer); this.prTimer = null }
    if (this.stopped) return
    const watched = this.watchedProjects()
    if (!watched.length) return
    const seconds = Math.min(...watched.map(project => project.prWatch.intervalSeconds ?? 60))
    this.prTimer = setInterval(() => { void this.checkDuePrs('timer') }, Math.max(1, seconds) * 1000)
    if (this.prTimer.unref) this.prTimer.unref()
  }

  async checkDuePrs(trigger) {
    if (this.stopped) return
    const now = Date.now()
    for (const project of this.watchedProjects()) {
      if (this.stopped) return
      const last = project.pr?.lastCheckAt ? Date.parse(project.pr.lastCheckAt) : 0
      const interval = (project.prWatch.intervalSeconds ?? 60) * 1000
      if (!last || !Number.isFinite(last) || now - last >= interval) {
        try { await this.checkPrs(trigger, project.id) } catch (error) {
          this.logger?.warn?.('auto-testing PR check failed: %s', errorMessage(error))
        }
      }
    }
  }

  checkPrs(trigger = 'timer', projectId = this.state.selectedProjectId) {
    const checkedAt = nowIso()
    const project = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!project) return Promise.resolve({ checkedAt, skipped: true, error: 'Configure a project first' })
    if (!project.repo) return Promise.resolve({ checkedAt, skipped: true, error: 'Local projects do not have pull requests to check' })
    const existing = this.prChecks.get(project.id)
    if (existing) return existing
    let promise
    promise = this.runPrCheck(project, trigger).finally(() => {
      if (this.prChecks.get(project.id) === promise) this.prChecks.delete(project.id)
    })
    this.prChecks.set(project.id, promise)
    return promise
  }

  async runPrCheck(project, trigger) {
    const checkedAt = nowIso()
    if (!project.pr || typeof project.pr !== 'object') project.pr = emptyPrTracking(project.repo)
    if (!this.ghPath) {
      project.pr.lastCheckAt = checkedAt
      project.pr.lastError = 'GitHub CLI (gh) was not found. Install it and sign in, or set ghPath in the plugin config, then reload the plugin.'
      try { this.persist() } catch { /* An unsaved diagnostic is not worth breaking a poll. */ }
      return { checkedAt, error: project.pr.lastError, projectId: project.id, repo: project.repo }
    }
    let prs
    try {
      prs = await listOpenPrs(this.ghPath, project.repo)
    } catch (error) {
      project.pr.lastCheckAt = checkedAt
      project.pr.lastError = errorMessage(error)
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      this.logger?.warn?.('auto-testing PR check failed: %s', project.pr.lastError)
      return { checkedAt, error: project.pr.lastError, projectId: project.id, repo: project.repo }
    }
    if (this.stopped) return { checkedAt, skipped: true, projectId: project.id, repo: project.repo }
    const step = stepPrTracking(project.pr, prs)
    project.pr = {
      ...project.pr,
      ...step.tracking,
      lastCheckAt: checkedAt,
      lastError: null,
    }
    const newRunIds = []
    for (const pr of step.newPrs) {
      const run = this.createRun({ mode: 'verify', trigger: 'pr', pr, projectId: project.id })
      newRunIds.push(run.id)
      if (project.regression?.enabled === true
        && project.regression?.runOnPr !== false
        && project.regression?.replayCommand) {
        const regressionRun = this.createRun({
          mode: 'verify', type: 'regression', trigger: 'pr', pr, projectId: project.id,
        })
        newRunIds.push(regressionRun.id)
      }
    }
    try { this.persist() } catch (error) {
      this.logger?.warn?.('auto-testing could not save a PR check: %s', errorMessage(error))
    }
    if (newRunIds.length) this.pump()
    return {
      checkedAt, open: prs.length, baseline: step.baseline, newRunIds,
      error: null, trigger, projectId: project.id, repo: project.repo,
    }
  }

  /* ---------------------------------------------------------------- local code watch */

  ensureCodeTimer() {
    if (this.codeTimer) { clearInterval(this.codeTimer); this.codeTimer = null }
    if (this.stopped) return
    const watched = this.watchedCodeProjects()
    if (!watched.length) return
    const seconds = Math.min(...watched.map(project => project.codeWatch.intervalSeconds ?? DEFAULT_CODE_INTERVAL_SECONDS))
    this.codeTimer = setInterval(() => { this.checkDueCodeChanges('timer') }, Math.max(1, seconds) * 1000)
    if (this.codeTimer.unref) this.codeTimer.unref()
  }

  checkDueCodeChanges(trigger) {
    if (this.stopped) return
    const now = Date.now()
    for (const project of this.watchedCodeProjects()) {
      if (this.stopped) return
      const last = project.codeWatch?.lastCheckAt ? Date.parse(project.codeWatch.lastCheckAt) : 0
      const interval = (project.codeWatch.intervalSeconds ?? DEFAULT_CODE_INTERVAL_SECONDS) * 1000
      if (!last || !Number.isFinite(last) || now - last >= interval) {
        try { this.checkCodeChanges(project.id, trigger) } catch (error) {
          this.logger?.warn?.('auto-testing code check failed: %s', errorMessage(error))
        }
      }
    }
  }

  hasPendingCodeChange(projectId) {
    return this.state.runs.some(run => run.projectId === projectId && run.trigger === 'change' && !isTerminal(run))
  }

  isInlineSession(sessionId) {
    return !!sessionId && this.state.runs.some(run => run.inline && run.sessionId === sessionId && !isTerminal(run))
  }

  checkCodeChanges(projectId = this.state.selectedProjectId, trigger = 'timer') {
    const checkedAt = nowIso()
    const project = projectId ? this.findProject(projectId) : this.getSelectedProject()
    if (!project) return { checkedAt, skipped: true, error: 'Configure a project first' }
    if (!project.codeWatch?.enabled) return { checkedAt, skipped: true, error: 'Code watch is disabled for this project' }
    if (this.hasPendingCodeChange(project.id)) {
      project.codeWatch.lastCheckAt = checkedAt
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      return { checkedAt, skipped: true, busy: true, projectId: project.id }
    }
    let result
    try {
      result = checkProjectCode({ directory: project.directory, stateDir: this.config.stateDir, projectId: project.id })
    } catch (error) {
      project.codeWatch.lastCheckAt = checkedAt
      project.codeWatch.lastError = errorMessage(error)
      try { this.persist() } catch { /* An unsaved diagnostic is not worth breaking a poll. */ }
      this.logger?.warn?.('auto-testing local code check failed: %s', project.codeWatch.lastError)
      return { checkedAt, error: project.codeWatch.lastError, projectId: project.id, trigger }
    }
    project.codeWatch.initialized = true
    project.codeWatch.lastCheckAt = checkedAt
    project.codeWatch.lastError = null
    if (result.baseline) {
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      return { checkedAt, baseline: true, projectId: project.id, fileCount: result.fileCount, trigger }
    }
    if (!result.changed) {
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      return { checkedAt, changed: false, projectId: project.id, fileCount: result.fileCount, trigger }
    }
    project.codeWatch.lastChangeAt = checkedAt
    if (this.stopped) {
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      return { checkedAt, skipped: true, projectId: project.id }
    }
    let run
    try {
      run = this.createRun({
        mode: 'generate', trigger: 'change', focus: result.focus ?? '', projectId: project.id,
        changeSummary: result.summary ?? '', changeFiles: result.changes ?? [],
      })
      this.persist()
      this.pump()
    } catch (error) {
      project.codeWatch.lastError = errorMessage(error)
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      return { checkedAt, error: project.codeWatch.lastError, projectId: project.id, trigger }
    }
    return {
      checkedAt, changed: true, baseline: false, projectId: project.id, runId: run.id,
      changes: result.changes, trigger,
    }
  }

  /* ---------------------------------------------------------------- generate conversation */

  async resolveAgent(run) {
    const result = await this.ctx.sessionController.resolveAgent(run.sessionId)
    if (result?.error) throw new Error(result.error.message ?? result.error.code ?? 'session could not be resolved')
    if (!result?.agent) throw new Error('The session did not return an agent')
    return result.agent
  }

  generationPrompt(run, project, runtime, { resultFile = '', inline = false } = {}) {
    const common = {
      project: { ...publicProject(project) },
      run,
      stateDir: this.config.stateDir,
      focus: run.focus,
      runtime,
      platform: process.platform,
      inline,
      ...(resultFile ? { resultFile } : {}),
    }
    let prompt
    if (run.type === 'project_map') {
      const record = this.findProject(run.projectId)
      const snapshot = record ? this.projectMapSnapshot(record) : { map: null, error: '' }
      let testCaseModules = []
      try {
        const caseView = this.getTestCases(run.projectId)
        const counts = new Map()
        for (const item of caseView.cases ?? []) {
          const name = typeof item.module === 'string' ? item.module.trim() : ''
          if (!name) continue
          const entry = counts.get(name) ?? { name, catalogCases: 0, discoveredCases: 0 }
          if (item.catalog === false) entry.discoveredCases++
          else entry.catalogCases++
          counts.set(name, entry)
        }
        testCaseModules = [...counts.values()]
          .map(entry => ({ ...entry, caseCount: entry.catalogCases + entry.discoveredCases }))
          .sort((left, right) => right.caseCount - left.caseCount || left.name.localeCompare(right.name))
      } catch (error) {
        this.logger?.warn?.('auto-testing could not read test-case modules for the project map: %s', errorMessage(error))
      }
      let seed = null
      try { seed = buildProjectMapSeed(project.directory) } catch (error) {
        this.logger?.warn?.('auto-testing could not build the project-map seed: %s', errorMessage(error))
      }
      return buildProjectMapPrompt({
        project,
        run,
        focus: run.focus,
        seed,
        existingMap: snapshot.map,
        existingError: snapshot.error,
        testCaseModules,
        mapFile: PROJECT_MAP_PATH,
      })
    }
    if (run.type === 'bootstrap') return buildBootstrapPrompt(common)
    else if (run.type === 'regression') prompt = buildRegressionGeneratePrompt(common)
    else if (run.type === 'integration') prompt = buildIntegrationPrompt(common)
    else if (run.type === 'api_e2e') prompt = buildApiE2ePrompt(common)
    else if (run.type === 'browser_e2e') prompt = buildBrowserE2ePrompt(common)
    else if (run.type === 'benchmark') prompt = buildBenchmarkPrompt(common)
    else {
      prompt = buildGeneratePrompt({
        ...common, configCommand: project.testCommand,
        changeSummary: run.changeSummary ?? '', allowSkip: run.trigger === 'change',
      })
    }
    return appendTestCaseInstructions(prompt, run)
  }

  async startGenerate(run) {
    const project = run.project
    if (!existsSync(project.directory) || !statSync(project.directory).isDirectory()) {
      throw new Error(`The local directory no longer exists: ${project.directory}`)
    }
    if (run.type === 'api_e2e') {
      const missing = missingRequiredEnv(project)
      if (missing.length) {
        this.finishRun(run.id, {
          status: 'error',
          summary: 'API e2e credentials are not configured.',
          error: `Missing required environment variable(s): ${missing.join(', ')}. Set them in the environment that launches DSH or remove them from apiE2eRequiredEnv.`,
        })
        return
      }
    }
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    const coverageSettings = run.project?.coverage
    run.coverageBefore = run.type === 'unit' && coverageSettings?.enabled === true
      ? snapshotCoverageReports(project.directory, coverageSettings.report)
      : null
    run.testCasesBeforeExisted = false
    run.testCasesBeforePath = null
    try {
      const catalogFile = resolveInside(project.directory, TEST_CASE_CATALOG_PATH)
      run.testCasesBeforeExisted = existsSync(catalogFile)
      const catalog = readTestCaseCatalog(project.directory)
      if (catalog) {
        run.testCasesBeforePath = join(directory, 'test-cases-before.json')
        writeFileSync(run.testCasesBeforePath, catalog.bytes)
      }
    } catch (error) {
      try { run.testCasesBeforeExisted = existsSync(resolveInside(project.directory, TEST_CASE_CATALOG_PATH)) } catch { run.testCasesBeforeExisted = false }
      this.logger?.warn?.('auto-testing could not snapshot the test-case catalog for the %s run: %s', run.type, errorMessage(error))
    }
    if (SOURCE_GUARD_TYPES.has(run.type)) {
      try {
        const snapshot = productionSourceSnapshot(project.directory)
        run.sourceBeforePath = join(directory, 'source-before.json')
        writeFileSync(run.sourceBeforePath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
      } catch (error) {
        run.sourceBeforePath = null
        this.logger?.warn?.('auto-testing could not snapshot production sources for the %s run: %s', run.type, errorMessage(error))
      }
    }
    if (run.type === 'project_map') this.snapshotProjectMapInputs(run, project, directory)
    const runtime = findRuntimePaths()
    if (run.inline) {
      await this.startInlineGenerate(run, project, directory, runtime)
      return
    }
    const generated = await this.ctx.sessionController.create({
      sessionId: `${SESSION_PREFIX}${run.id}`,
      workspaceId: (await this.ctx.workspaceRegistry.create(project.directory)).id,
      agentPreset: 'standard',
    })
    run.sessionId = generated?.sessionId ?? `${SESSION_PREFIX}${run.id}`
    this.persist()
    const agent = await this.resolveAgent(run)
    try { this.ctx.permissionPresets.set(agent.session, 'danger-full-access') } catch (error) {
      this.logger?.warn?.('auto-testing could not set test-session permissions: %s', errorMessage(error))
    }
    try { await this.ctx.sessionController.rename({ sessionId: run.sessionId, title: run.title }) } catch { /* The title is cosmetic. */ }
    const startSeq = Number(agent.session.snapshotEvents().at(-1)?.seq ?? 0)
    run.startSeq = startSeq
    const prompt = this.generationPrompt(run, project, runtime)
    writeFileSync(join(directory, 'prompt.md'), prompt, 'utf8')
    const resultFile = join(directory, 'result.json')
    rmSync(resultFile, { force: true })
    this.persist()
    if (this.stopped) return
    try {
      await this.ctx.sessionController.prompt({
        requestId: `auto-testing-${run.id}`,
        sessionId: run.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: prompt }],
      }, this.lifetime.signal)
    } catch (error) {
      throw new Error(`Could not submit the prompt to the ${suiteRunLabel(run.type)} conversation: ${errorMessage(error)}`)
    }
    if (this.stopped) return
    this.watchGenerate(run, agent)
  }

  async startInlineGenerate(run, project, directory, runtime) {
    const label = suiteRunLabel(run.type)
    const sessionId = typeof run.sessionId === 'string' && run.sessionId ? run.sessionId : ''
    if (!sessionId) throw new Error(`The current conversation is not available for the inline ${label} task`)
    const live = this.ctx.agents?.get?.(sessionId)
    const agent = live ?? await this.resolveAgent(run)
    if (!agent || typeof agent.followup !== 'function') {
      throw new Error(`The current conversation cannot accept a queued ${label} task`)
    }
    run.sessionId = agent.id ?? sessionId
    const sessionCwd = typeof agent.session?.header?.cwd === 'string' && agent.session.header.cwd.trim()
      ? agent.session.header.cwd
      : project.directory
    const resultDirectory = join(sessionCwd, '.auto-testing', run.id)
    mkdirSync(resultDirectory, { recursive: true })
    const resultFile = join(resultDirectory, 'result.json')
    rmSync(resultFile, { force: true })
    run.markerId = run.markerId || followupMessageId(run.id)
    run.resultSourceFile = resultFile
    run.startSeq = Number(agent.session?.snapshotEvents?.()?.at(-1)?.seq ?? 0)
    const prompt = this.generationPrompt(run, project, runtime, { resultFile, inline: true })
    writeFileSync(join(directory, 'prompt.md'), prompt, 'utf8')
    this.persist()
    if (this.stopped) return
    try {
      await agent.followup(inlineFollowupMessage(run.id, prompt))
    } catch (error) {
      throw new Error(`Could not queue the ${label} task in the current conversation: ${errorMessage(error)}`)
    }
    if (this.stopped) return
    this.watchGenerate(run, agent)
  }

  watchGenerate(run, agent) {
    if (this.watches.has(run.id)) return
    const watch = {
      agent, startSeq: Number(run.startSeq ?? 0), markerId: run.markerId ?? null, inline: run.inline === true,
      lastAgentError: '', lastAgentErrorAt: 0,
      startedAt: Date.now(), timer: null,
    }
    watch.timer = setInterval(() => this.tickGenerate(run.id), 2000)
    if (watch.timer.unref) watch.timer.unref()
    this.watches.set(run.id, watch)
  }

  unwatchGenerate(runId) {
    const watch = this.watches.get(runId)
    if (!watch) return
    if (watch.timer) clearInterval(watch.timer)
    this.watches.delete(runId)
  }

  onTurnEnd(sessionId, seq) {
    const entry = [...this.watches.entries()].find(([, watch]) => watch.agent?.id === sessionId)
    if (!entry) return
    const [runId, watch] = entry
    let events = []
    try { events = watch.agent.session.snapshotEvents() } catch { events = [] }
    if (this.taskFinished(watch, events, seq)) this.scheduleGenerateFinalize(runId, 250, 0)
  }

  markerEvent(watch, events) {
    if (!watch.markerId) return null
    return events.find(event => Number(event.seq ?? 0) > watch.startSeq
      && event.type === 'user/message' && event.data?.id === watch.markerId) ?? null
  }

  taskFinished(watch, events, turnEndSeq = null) {
    if (!watch.markerId) {
      if (turnEndSeq !== null) return turnEndSeq > watch.startSeq
      return events.some(event => event.type === 'turn/end' && Number(event.seq ?? 0) > watch.startSeq)
    }
    const marker = this.markerEvent(watch, events)
    if (!marker) return false
    const markerSeq = Number(marker.seq ?? 0)
    if (turnEndSeq !== null) return turnEndSeq > markerSeq
    return events.some(event => event.type === 'turn/end' && Number(event.seq ?? 0) > markerSeq)
  }

  tickGenerate(runId) {
    const watch = this.watches.get(runId)
    const run = this.findRun(runId)
    if (!watch || !run || isTerminal(run)) { this.unwatchGenerate(runId); return }
    if (this.stopped) { this.unwatchGenerate(runId); return }
    const label = suiteRunLabel(run.type)
    let events = []
    try { events = watch.agent.session.snapshotEvents() } catch { events = [] }
    if (this.taskFinished(watch, events)) {
      this.scheduleGenerateFinalize(runId, 250, 0)
      return
    }
    if (!this.ctx.agents.get(run.sessionId)) {
      // The agent may have been disposed after it finished; the result file decides what happened.
      this.scheduleGenerateFinalize(runId, 250, 0)
      return
    }
    const taskStarted = !watch.markerId || !!this.markerEvent(watch, events)
    if (taskStarted && watch.lastAgentError && Date.now() - watch.lastAgentErrorAt > 5000 && watch.agent.status === 'idle') {
      this.unwatchGenerate(runId)
      this.finishRun(runId, {
        status: 'error', summary: `The ${label} conversation failed.`,
        error: `The agent reported an error: ${watch.lastAgentError}`,
      })
      return
    }
    if (Date.now() - watch.startedAt > this.config.generateTimeoutMs) {
      this.unwatchGenerate(runId)
      if (!watch.inline) {
        try { watch.agent.cancel({ kind: 'user' }, { keepInbox: false }) } catch { /* Ignore a stale agent. */ }
      }
      this.finishRun(runId, {
        status: 'error', summary: `The ${label} conversation timed out.`,
        error: watch.inline
          ? `The ${label} task did not finish within ${Math.round(this.config.generateTimeoutMs / 60_000)} minutes. The plugin stopped tracking it and did not cancel the user's conversation.`
          : `The conversation did not finish within ${Math.round(this.config.generateTimeoutMs / 60_000)} minutes and was cancelled.`,
      })
    }
  }

  scheduleGenerateFinalize(runId, delay, attempt) {
    const key = `${runId}:${attempt}`
    if (this.pendingFinalize.has(key) || this.stopped) return
    this.pendingFinalize.add(key)
    const timer = setTimeout(() => {
      this.finalizeTimers.delete(timer)
      this.pendingFinalize.delete(key)
      this.finalizeGenerate(runId, attempt)
    }, delay)
    if (timer.unref) timer.unref()
    this.finalizeTimers.add(timer)
  }

  finalizeTestCaseCatalog(run, resultStatus = 'passed') {
    const projectDir = run.project.directory
    let before = null
    if (run.testCasesBeforePath && existsSync(run.testCasesBeforePath)) {
      try {
        before = validateTestCaseCatalog(readFileSync(run.testCasesBeforePath, 'utf8'))
      } catch (error) {
        throw new Error(`The test-case catalog snapshot could not be verified: ${errorMessage(error)}`)
      }
    }
    let after = null
    let afterBytes = null
    let hash = null
    const catalogFile = resolveInside(projectDir, TEST_CASE_CATALOG_PATH)
    if (existsSync(catalogFile)) {
      try {
        const record = readTestCaseCatalog(projectDir)
        after = record.catalog
        afterBytes = record.bytes
        hash = record.hash
      } catch (error) {
        throw new Error(`The test-case catalog is invalid after this run: ${errorMessage(error)}`)
      }
    }
    const resolvedModule = auditTestCaseCatalogUpdate({
      before,
      beforeExisted: run.testCasesBeforeExisted === true,
      after,
      type: run.type,
      resultStatus,
      caseTask: run.testCaseTask ?? null,
    })
    if (run.testCaseTask?.kind === 'generate' && !run.testCaseTask.module && resolvedModule) {
      run.testCaseTask.module = resolvedModule
      run.testCaseTask.moduleAuto = true
    }
    if (!after) {
      run.testCaseCatalog = null
      return null
    }
    const artifactPath = join(this.runDir(run.id), 'test-cases.json')
    writeFileSync(artifactPath, afterBytes)
    const info = {
      path: TEST_CASE_CATALOG_PATH,
      hash,
      count: after.cases.length,
      artifactPath,
    }
    run.testCaseCatalog = info
    return info
  }

  finalizeGenerate(runId, attempt = 0) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped) return
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    const sourceFile = run.inline && run.resultSourceFile ? run.resultSourceFile : resultPath
    if (run.type === 'project_map') {
      this.finalizeProjectMapGenerate(runId, attempt)
      return
    }
    if (run.type === 'bootstrap') {
      if (this.finalizing.has(runId)) return
      if (!existsSync(sourceFile)) {
        if (attempt < 2) { this.scheduleGenerateFinalize(runId, 750, attempt + 1); return }
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The project-loader conversation ended without a result.',
          error: `The session finished without writing ${sourceFile}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }
      void this.finalizeBootstrapGenerate(runId)
      return
    }
    if (run.type === 'api_e2e' || run.type === 'browser_e2e' || run.type === 'benchmark') {
      if (this.finalizing.has(runId)) return
      if (!existsSync(sourceFile)) {
        if (attempt < 2) { this.scheduleGenerateFinalize(runId, 750, attempt + 1); return }
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: `The ${suiteRunLabel(run.type)} conversation ended without a result.`,
          error: `The session finished without writing ${sourceFile}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }
      if (run.type === 'benchmark') void this.finalizeBenchmarkGenerate(runId)
      else void this.finalizeE2eGenerate(runId)
      return
    }
    if (run.type === 'integration') {
      if (this.finalizing.has(runId)) return
      if (!existsSync(sourceFile)) {
        if (attempt < 2) { this.scheduleGenerateFinalize(runId, 750, attempt + 1); return }
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The integration-test conversation ended without a result.',
          error: `The session finished without writing ${sourceFile}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }
      void this.finalizeIntegrationGenerate(runId)
      return
    }
    if (!existsSync(sourceFile)) {
      if (attempt < 2) { this.scheduleGenerateFinalize(runId, 750, attempt + 1); return }
      const watch = this.watches.get(runId)
      const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: 'error',
        summary: `The ${suiteRunLabel(run.type)} conversation ended without a result.`,
        error: `The session finished without writing ${sourceFile}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
      })
      return
    }
    try {
      const isRegression = run.type === 'regression'
      const value = validateTestResult(readFileSync(sourceFile, 'utf8'), {
        requireCounts: true, requireUnitDoc: true, allowSkipped: run.trigger === 'change',
        allowRegression: isRegression, testLabel: isRegression ? 'regression' : 'unit',
      })
      let unitDocPath = null
      if (value.status !== 'skipped') {
        unitDocPath = resolveInside(run.project.directory, value.unitDoc)
        if (!existsSync(unitDocPath) || !statSync(unitDocPath).isFile()) {
          throw new Error(`The test document named in unitDoc does not exist: ${unitDocPath}`)
        }
      }
      const testFiles = value.testFiles.map(file => {
        try { return resolveInside(run.project.directory, file) } catch { return file }
      })
      let testCaseCatalog = null
      try {
        testCaseCatalog = this.finalizeTestCaseCatalog(run, value.status)
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The test-case catalog could not be verified.',
          error: errorMessage(error),
        })
        return
      }
      let status = value.status
      let summary = value.summary
      let error = value.error
      let coverage = null
      let coveragePath = null
      const coverageSettings = run.project?.coverage
      if (!isRegression && value.status !== 'skipped' && coverageSettings?.enabled === true) {
        try {
          coverage = collectCoverage({
            root: run.project.directory,
            report: coverageSettings.report,
            threshold: coverageSettings.threshold,
            perFile: coverageSettings.perFile,
            command: value.command,
            before: run.coverageBefore,
          })
          coveragePath = join(directory, 'coverage.json')
          writeFileSync(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`, 'utf8')
          if (value.status === 'passed' && coverage.passed === false) {
            status = 'failed'
            error = coverageGateMessage(coverage)
            summary = `${value.summary} ${error}`.trim()
          }
        } catch (coverageError) {
          if (value.status === 'passed') {
            status = 'failed'
            error = errorMessage(coverageError)
            summary = 'The unit tests passed, but coverage could not be measured.'
          }
        }
      }
      if (sourceFile !== resultPath) copyFileSync(sourceFile, resultPath)
      if (coverage || status !== value.status) {
        const final = validateTestResult({
          ...value, status, summary, error,
        }, {
          requireCounts: true, requireUnitDoc: true, allowSkipped: run.trigger === 'change',
          allowRegression: isRegression, testLabel: isRegression ? 'regression' : 'unit',
        })
        writeFileSync(resultPath, `${JSON.stringify(coverage ? { ...final, coverage } : final, null, 2)}\n`, 'utf8')
      }
      if (isRegression && status === 'passed') this.applyGeneratedRegression(run, value.regression)
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status,
        command: value.command,
        tests: value.tests,
        testFiles,
        unitDoc: value.unitDoc ? value.unitDoc.replace(/\\/g, '/') : null,
        unitDocPath,
        codeFlow: value.codeFlow,
        summary,
        error,
        resultPath,
        coverage,
        coveragePath,
        testCaseCatalog,
      })
    } catch (error) {
      const watch = this.watches.get(runId)
      const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
      if (sourceFile !== resultPath) {
        try { copyFileSync(sourceFile, join(directory, 'invalid-result.json')) } catch { /* Best-effort diagnostic. */ }
      }
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: 'error',
        summary: `The ${suiteRunLabel(run.type)} conversation returned an invalid result.`,
        error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
      })
    }
  }

  async finalizeBootstrapGenerate(runId) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped || this.finalizing.has(runId)) return
    this.finalizing.add(runId)
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    try {
      const value = validateBootstrapResult(readFileSync(resultPath, 'utf8'))
      const project = this.findProject(run.projectId)
      if (!project) throw new Error('The project for this project-loader run no longer exists.')
      const previousBootstrapScript = typeof project.bootstrap?.script?.path === 'string'
        ? project.bootstrap.script.path
        : ''
      if (run.sourceBeforePath && existsSync(run.sourceBeforePath)) {
        let changed
        try {
          const before = JSON.parse(readFileSync(run.sourceBeforePath, 'utf8'))
          const current = productionSourceSnapshot(run.project.directory)
          changed = Object.keys(before).filter(file =>
            current[file] !== before[file] && file !== previousBootstrapScript)
        } catch (error) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'The production source snapshot could not be verified.',
            error: errorMessage(error),
          })
          return
        }
        if (changed.length) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'Production source files changed during project-loader generation.',
            error: `The generated loader task changed existing production source files: ${changed.slice(0, 20).join(', ')}`,
          })
          return
        }
      }
      const state = this.bootstrapStateFor(project)
      if (value.status === 'passed') {
        if (value.script.platform !== process.platform) {
          throw new Error(`The generated script targets ${value.script.platform}, but this host is ${process.platform}.`)
        }
        if (process.platform === 'win32' && value.script.shell !== 'powershell') {
          throw new Error('Windows project-loader scripts must use PowerShell.')
        }
        if (process.platform !== 'win32' && !['bash', 'sh'].includes(value.script.shell)) {
          throw new Error('POSIX project-loader scripts must use bash or sh.')
        }
        const scriptFile = resolveInside(project.directory, value.script.path)
        if (!existsSync(scriptFile) || !statSync(scriptFile).isFile()) {
          throw new Error(`The generated bootstrap script does not exist in the project: ${scriptFile}`)
        }
        const bytes = readFileSync(scriptFile)
        if (!bytes.length) throw new Error('The generated bootstrap script is empty.')
        if (bytes.length > 2 * 1024 * 1024) throw new Error('The generated bootstrap script is larger than 2 MiB.')
        const scriptStatePath = bootstrapScriptStatePath(this.config.stateDir, project.id, value.script.name)
        mkdirSync(dirname(scriptStatePath), { recursive: true })
        writeFileSync(scriptStatePath, bytes)
        state.script = {
          name: value.script.name,
          path: value.script.path,
          platform: value.script.platform,
          shell: value.script.shell,
          hash: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.length,
          generatedAt: nowIso(),
        }
        state.login = value.login
        state.status = value.login.required ? 'awaiting_login' : 'script_ready'
        state.auto = true
        state.autoBlocked = false
        state.lastGeneratedAt = nowIso()
        state.lastReadyAt = null
        state.lastRunId = run.id
        state.lastRunMode = 'generate'
        state.lastRunAt = nowIso()
        state.lastExitCode = null
        state.lastError = ''
        state.lastSummary = value.summary
        state.notes = value.notes
        state.observedSourceAt = null
        try { rmSync(bootstrapMarkerFile(project.directory), { force: true }) } catch { /* The marker may not exist. */ }
        project.updatedAt = nowIso()
      } else {
        state.status = 'failed'
        state.autoBlocked = true
        state.lastRunId = run.id
        state.lastRunMode = 'generate'
        state.lastRunAt = nowIso()
        state.lastExitCode = null
        state.lastError = value.error || value.summary
        state.lastSummary = value.summary
        state.notes = value.notes
        state.observedSourceAt = null
        project.updatedAt = nowIso()
      }
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: value.status,
        summary: value.summary,
        error: value.error,
        resultPath,
      })
      if (value.status === 'passed' && !value.login.required) {
        try {
          this.queueBootstrapExecute({ projectId: project.id, trigger: 'auto' })
        } catch (error) {
          const current = this.bootstrapStateFor(project)
          current.status = 'failed'
          current.autoBlocked = true
          current.lastError = errorMessage(error)
          project.updatedAt = nowIso()
          this.persist()
        }
      }
    } catch (error) {
      const watch = this.watches.get(runId)
      const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: 'error',
        summary: 'The project-loader result could not be verified.',
        error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
      })
    } finally {
      this.finalizing.delete(runId)
    }
  }

  finalizeProjectMapGenerate(runId, attempt = 0) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped || this.finalizing.has(runId)) return
    this.finalizing.add(runId)
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    const project = this.findProject(run.projectId)
    const startedAt = Date.parse(run.startedAt ?? '')
    try {
      if (!project) throw new Error('The project for this project-map run no longer exists.')
      if (!existsSync(project.directory) || !statSync(project.directory).isDirectory()) {
        throw new Error(`The local directory no longer exists: ${project.directory}`)
      }
      const mapFile = resolveInside(project.directory, PROJECT_MAP_PATH)
      if (!existsSync(mapFile)) {
        if (attempt < 2) {
          this.scheduleGenerateFinalize(runId, 750, attempt + 1)
          return
        }
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        throw new Error(`The project-map conversation ended without writing ${PROJECT_MAP_PATH}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`)
      }
      let afterStamp = null
      try { afterStamp = projectSourceStamp(project.directory).stamp } catch (error) {
        throw new Error(`The project source could not be scanned after the map was generated: ${errorMessage(error)}`)
      }
      if (run.projectMapBeforeStamp && afterStamp && afterStamp !== run.projectMapBeforeStamp) {
        throw new Error('The project source changed while the project map was being generated; retry the project-map task.')
      }
      let after = validateProjectMap(readFileSync(mapFile, 'utf8'), {
        projectDir: project.directory,
        strictPaths: true,
      })
      let before = null
      if (run.projectMapBeforePath && existsSync(run.projectMapBeforePath)) {
        try {
          before = validateProjectMap(readFileSync(run.projectMapBeforePath, 'utf8'), { strictPaths: false })
        } catch (error) {
          this.logger?.warn?.('auto-testing could not validate the project-map snapshot: %s', errorMessage(error))
        }
      }
      after = validateProjectMapUpdate({ before, after })
      after.source = {
        ...(after.source ?? {}),
        stamp: afterStamp,
        generatedAt: nowIso(),
      }
      const written = writeProjectMap(project.directory, after)
      writeProjectMapCache(this.config.stateDir, project.id, after)
      const artifactPath = join(directory, 'project-map.json')
      writeFileSync(artifactPath, written.bytes)

      let gapCount = 0
      try {
        const mapView = this.getProjectMap(project.id)
        const gaps = mapView.gaps ?? {}
        gapCount = (gaps.modulesWithoutCatalogCases?.length ?? 0)
          + (gaps.unmappedModules?.length ?? 0)
          + (gaps.unmappedAreas?.length ?? 0)
      } catch (error) {
        this.logger?.warn?.('auto-testing could not compute project-map gaps: %s', errorMessage(error))
      }
      const previous = sanitizeProjectMapState(project.projectMap)
      project.projectMap = sanitizeProjectMapState({
        ...previous,
        status: 'ready',
        hash: written.hash,
        generatedAt: after.source.generatedAt,
        sourceStamp: after.source.stamp,
        moduleCount: after.modules.length,
        areaCount: after.areas.length,
        gapCount,
        lastRunId: run.id,
        lastError: '',
      })
      project.updatedAt = nowIso()
      run.projectMap = {
        path: PROJECT_MAP_PATH,
        hash: written.hash,
        generatedAt: after.source.generatedAt,
        sourceStamp: after.source.stamp,
        moduleCount: after.modules.length,
        areaCount: after.areas.length,
        gapCount,
        artifactPath,
      }
      const summary = `Project map saved: ${after.modules.length} modules, ${after.areas.length} code areas${gapCount ? `, ${gapCount} module/area mapping gaps` : ''}.`
      const result = {
        version: 1,
        status: 'passed',
        summary,
        error: '',
        mapPath: PROJECT_MAP_PATH,
        projectMap: run.projectMap,
      }
      try { writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8') } catch { /* Best-effort. */ }
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: 'passed',
        summary,
        error: '',
        resultPath,
        exitCode: 0,
        durationMs: Number.isFinite(startedAt) ? Math.max(0, Date.now() - startedAt) : null,
      })
    } catch (error) {
      const failure = errorMessage(error)
      if (project) {
        try {
          const mapFile = resolveInside(project.directory, PROJECT_MAP_PATH)
          if (run.projectMapBeforePath && existsSync(run.projectMapBeforePath)) {
            writeFileSync(mapFile, readFileSync(run.projectMapBeforePath))
          } else if (existsSync(mapFile)) {
            rmSync(mapFile, { force: true })
          }
        } catch (restoreError) {
          this.logger?.warn?.('auto-testing could not restore the previous project map: %s', errorMessage(restoreError))
        }
        project.projectMap = sanitizeProjectMapState({
          ...(project.projectMap ?? {}),
          status: 'failed',
          lastRunId: run.id,
          lastError: failure,
        })
        project.updatedAt = nowIso()
      }
      const result = {
        version: 1,
        status: 'error',
        summary: 'The project map could not be verified.',
        error: failure,
      }
      try { writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8') } catch { /* Best-effort. */ }
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status: 'error',
        summary: 'The project map could not be verified.',
        error: failure,
        resultPath,
        exitCode: 1,
        durationMs: Number.isFinite(startedAt) ? Math.max(0, Date.now() - startedAt) : null,
      })
    } finally {
      this.finalizing.delete(runId)
    }
  }

  async finalizeE2eGenerate(runId) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped || this.finalizing.has(runId)) return
    this.finalizing.add(runId)
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    const sourceFile = run.inline && run.resultSourceFile ? run.resultSourceFile : resultPath
    const label = suiteRunLabel(run.type)
    try {
      let value
      let plan
      let planFile
      let planArtifactPath
      let planHash
      let planCoverage
      let suiteDocPath
      let testFiles
      try {
        value = validateSuiteResult(readFileSync(sourceFile, 'utf8'), { suite: run.type, docField: 'suiteDoc' })
        planFile = resolveInside(run.project.directory, value.plan)
        if (!existsSync(planFile) || !statSync(planFile).isFile()) {
          throw new Error(`The ${label} plan named in plan does not exist: ${planFile}`)
        }
        const planBytes = readFileSync(planFile)
        plan = validateSuitePlan(planBytes.toString('utf8'), { suite: run.type })
        if (run.type === 'browser_e2e' && plan.entry.kind !== 'browser') {
          throw new Error('A browser e2e plan must use entry.kind "browser".')
        }
        if (run.type === 'api_e2e' && plan.entry.kind === 'browser') {
          throw new Error('An API e2e plan must name an API or service entry, not entry.kind "browser".')
        }
        planHash = createHash('sha256').update(planBytes).digest('hex')
        planCoverage = validateSuitePlanCoverage(plan, value, { suite: run.type })
        suiteDocPath = resolveInside(run.project.directory, value.suiteDoc)
        if (!existsSync(suiteDocPath) || !statSync(suiteDocPath).isFile()) {
          throw new Error(`The ${label} document named in suiteDoc does not exist: ${suiteDocPath}`)
        }
        testFiles = value.testFiles.map(file => {
          try { return resolveInside(run.project.directory, file) } catch { return file }
        })
        planArtifactPath = join(directory, suiteMeta(run.type).planArtifact)
        copyFileSync(planFile, planArtifactPath)
        if (sourceFile !== resultPath) copyFileSync(sourceFile, resultPath)
        Object.assign(run, {
          plan: value.plan.replace(/\\/g, '/'),
          planPath: planFile,
          planArtifactPath,
          planHash,
          planCoverage,
          suiteDoc: value.suiteDoc.replace(/\\/g, '/'),
          suiteDocPath,
          scenarios: value.scenarios,
          harnessFiles: plan.harness,
          testFiles,
          codeFlow: value.codeFlow,
        })
      } catch (error) {
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        if (sourceFile !== resultPath) {
          try { copyFileSync(sourceFile, join(directory, 'invalid-result.json')) } catch { /* Best-effort diagnostic. */ }
        }
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: `The ${label} conversation returned an invalid result.`,
          error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }

      if (run.sourceBeforePath && existsSync(run.sourceBeforePath)) {
        let changed
        try {
          const before = JSON.parse(readFileSync(run.sourceBeforePath, 'utf8'))
          const current = productionSourceSnapshot(run.project.directory)
          changed = Object.keys(before).filter(file => current[file] !== before[file])
        } catch (error) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'The production source snapshot could not be verified.',
            error: errorMessage(error),
          })
          return
        }
        if (changed.length) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: `Production source files changed during ${label} generation.`,
            error: `Only tests, test support or test documentation may change. Modified or removed production source files: ${changed.slice(0, 20).join(', ')}${changed.length > 20 ? ` (and ${changed.length - 20} more)` : ''}`,
          })
          return
        }
      }

      let testCaseCatalog = null
      try {
        testCaseCatalog = this.finalizeTestCaseCatalog(run, value.status)
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The test-case catalog could not be verified.',
          error: errorMessage(error),
        })
        return
      }

      const command = configuredSuiteCommand(run.type, run.project) || plan.command || value.command
      let hostOutcome
      try {
        hostOutcome = await this.runSuiteCommand({
          run, cwd: run.project.directory, command, requireExecutedTests: true,
        })
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: `The ${label} command could not be run by the Host.`,
          error: errorMessage(error),
          command: command || run.command || '',
          resultPath,
        })
        return
      }
      if (this.stopped) return

      const hostPassed = hostOutcome.status === 'passed'
      const accepted = hostPassed && value.status === 'passed'
      const status = accepted ? 'passed' : 'failed'
      let summary = value.summary
      let error = value.error
      if (!hostPassed) {
        summary = hostOutcome.summary
        error = [value.error, hostOutcome.error || hostOutcome.summary].filter(Boolean).join(' ')
      } else if (value.status === 'failed') {
        error = value.error || `The generated result reported a failed ${label} run although the Host rerun exited successfully.`
      } else {
        summary = `${value.summary} Host rerun passed${hostOutcome.tests ? `: ${hostOutcome.tests.passed}/${hostOutcome.tests.total} tests` : ''}.`.trim()
      }
      const tests = hostOutcome.tests ?? value.tests
      const hostVerification = {
        ran: true,
        passed: hostPassed,
        command: hostOutcome.command,
        exitCode: hostOutcome.exitCode,
        signal: hostOutcome.signal,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutLog: hostOutcome.stdoutLog,
        stderrLog: hostOutcome.stderrLog,
      }
      const finalResult = {
        ...value,
        status,
        command: hostOutcome.command,
        tests,
        summary,
        error,
        planHash,
        planCoverage,
        hostVerification,
        testCaseCatalog,
      }
      writeFileSync(resultPath, `${JSON.stringify(finalResult, null, 2)}\n`, 'utf8')
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status,
        command: hostOutcome.command,
        tests,
        testFiles,
        plan: run.plan,
        planPath: run.planPath,
        planArtifactPath: run.planArtifactPath,
        planHash,
        planCoverage,
        suiteDoc: run.suiteDoc,
        suiteDocPath,
        scenarios: value.scenarios,
        harnessFiles: plan.harness,
        hostVerified: true,
        testCaseCatalog,
        codeFlow: value.codeFlow,
        summary,
        error,
        resultPath,
        exitCode: hostOutcome.exitCode,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutTail: tail(hostOutcome.stdout),
        stderrTail: tail(hostOutcome.stderr),
        stdoutLogPath: hostOutcome.stdoutLog,
        stderrLogPath: hostOutcome.stderrLog,
      })
    } finally {
      this.finalizing.delete(runId)
    }
  }

  async finalizeBenchmarkGenerate(runId) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped || this.finalizing.has(runId)) return
    this.finalizing.add(runId)
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    const sourceFile = run.inline && run.resultSourceFile ? run.resultSourceFile : resultPath
    const label = suiteRunLabel(run.type)
    try {
      let value
      let plan
      let planFile
      let planArtifactPath
      let planHash
      let planCoverage
      let suiteDocPath
      let testFiles
      try {
        value = validateBenchmarkResult(readFileSync(sourceFile, 'utf8'))
        planFile = resolveInside(run.project.directory, value.plan)
        if (!existsSync(planFile) || !statSync(planFile).isFile()) {
          throw new Error(`The benchmark plan named in plan does not exist: ${planFile}`)
        }
        const planBytes = readFileSync(planFile)
        plan = validateBenchmarkPlan(planBytes.toString('utf8'))
        planHash = createHash('sha256').update(planBytes).digest('hex')
        planCoverage = validateBenchmarkPlanCoverage(plan, value)
        suiteDocPath = resolveInside(run.project.directory, value.suiteDoc)
        if (!existsSync(suiteDocPath) || !statSync(suiteDocPath).isFile()) {
          throw new Error(`The benchmark document named in suiteDoc does not exist: ${suiteDocPath}`)
        }
        testFiles = value.testFiles.map(file => {
          try { return resolveInside(run.project.directory, file) } catch { return file }
        })
        planArtifactPath = join(directory, suiteMeta(run.type).planArtifact)
        copyFileSync(planFile, planArtifactPath)
        if (sourceFile !== resultPath) copyFileSync(sourceFile, resultPath)
        Object.assign(run, {
          plan: value.plan.replace(/\\/g, '/'),
          planPath: planFile,
          planArtifactPath,
          planHash,
          planCoverage,
          suiteDoc: value.suiteDoc.replace(/\\/g, '/'),
          suiteDocPath,
          harnessFiles: [],
          testFiles,
          codeFlow: value.codeFlow,
        })
      } catch (error) {
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        if (sourceFile !== resultPath) {
          try { copyFileSync(sourceFile, join(directory, 'invalid-result.json')) } catch { /* Best-effort diagnostic. */ }
        }
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The benchmark conversation returned an invalid result.',
          error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }

      if (run.sourceBeforePath && existsSync(run.sourceBeforePath)) {
        let changed
        try {
          const before = JSON.parse(readFileSync(run.sourceBeforePath, 'utf8'))
          const current = productionSourceSnapshot(run.project.directory)
          changed = Object.keys(before).filter(file => current[file] !== before[file])
        } catch (error) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'The production source snapshot could not be verified.',
            error: errorMessage(error),
          })
          return
        }
        if (changed.length) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'Production source files changed during benchmark generation.',
            error: `Only benchmarks, test support or test documentation may change. Modified or removed production source files: ${changed.slice(0, 20).join(', ')}${changed.length > 20 ? ` (and ${changed.length - 20} more)` : ''}`,
          })
          return
        }
      }

      let testCaseCatalog = null
      try {
        testCaseCatalog = this.finalizeTestCaseCatalog(run, value.status)
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The test-case catalog could not be verified.',
          error: errorMessage(error),
        })
        return
      }

      const command = configuredSuiteCommand(run.type, run.project) || plan.command || value.command
      let hostOutcome
      try {
        hostOutcome = await this.runSuiteCommand({
          run, cwd: run.project.directory, command, requireExecutedTests: false, allowZeroTests: true,
        })
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The benchmark command could not be run by the Host.',
          error: errorMessage(error),
          command: command || run.command || '',
          resultPath,
        })
        return
      }
      if (this.stopped) return

      const hostPassed = hostOutcome.status === 'passed'
      const accepted = hostPassed && value.status === 'passed'
      const status = accepted ? 'passed' : 'failed'
      let summary = value.summary
      let error = value.error
      if (!hostPassed) {
        summary = hostOutcome.summary
        error = [value.error, hostOutcome.error || hostOutcome.summary].filter(Boolean).join(' ')
      } else if (value.status === 'failed') {
        error = value.error || 'The generated result reported a failed benchmark although the Host rerun exited successfully.'
      } else {
        summary = `${value.summary} Host rerun passed${hostOutcome.tests ? `: ${hostOutcome.tests.passed}/${hostOutcome.tests.total} tests` : ''}.`.trim()
      }
      const tests = hostOutcome.tests ?? value.tests
      const benchmark = {
        metrics: mergeBenchmarkMetrics(plan, value),
        environment: value.benchmark.environment,
      }
      const hostVerification = {
        ran: true,
        passed: hostPassed,
        command: hostOutcome.command,
        exitCode: hostOutcome.exitCode,
        signal: hostOutcome.signal,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutLog: hostOutcome.stdoutLog,
        stderrLog: hostOutcome.stderrLog,
      }
      const finalResult = {
        ...value,
        status,
        command: hostOutcome.command,
        tests,
        summary,
        error,
        planHash,
        planCoverage,
        benchmark,
        hostVerification,
        testCaseCatalog,
      }
      writeFileSync(resultPath, `${JSON.stringify(finalResult, null, 2)}\n`, 'utf8')
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status,
        command: hostOutcome.command,
        tests,
        testFiles,
        plan: run.plan,
        planPath: run.planPath,
        planArtifactPath: run.planArtifactPath,
        planHash,
        planCoverage,
        suiteDoc: run.suiteDoc,
        suiteDocPath,
        benchmark,
        hostVerified: true,
        testCaseCatalog,
        codeFlow: value.codeFlow,
        summary,
        error,
        resultPath,
        exitCode: hostOutcome.exitCode,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutTail: tail(hostOutcome.stdout),
        stderrTail: tail(hostOutcome.stderr),
        stdoutLogPath: hostOutcome.stdoutLog,
        stderrLogPath: hostOutcome.stderrLog,
      })
    } finally {
      this.finalizing.delete(runId)
    }
  }

  async finalizeIntegrationGenerate(runId) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped || this.finalizing.has(runId)) return
    this.finalizing.add(runId)
    const directory = this.runDir(runId)
    const resultPath = join(directory, 'result.json')
    const sourceFile = run.inline && run.resultSourceFile ? run.resultSourceFile : resultPath
    try {
      let value
      let plan
      let planFile
      let planArtifactPath
      let planHash
      let planCoverage
      let integrationDocPath
      let testFiles
      try {
        value = validateIntegrationResult(readFileSync(sourceFile, 'utf8'))
        planFile = resolveInside(run.project.directory, value.plan)
        if (!existsSync(planFile) || !statSync(planFile).isFile()) {
          throw new Error(`The integration plan named in plan does not exist: ${planFile}`)
        }
        const planBytes = readFileSync(planFile)
        plan = validateIntegrationPlan(planBytes.toString('utf8'))
        planHash = createHash('sha256').update(planBytes).digest('hex')
        planCoverage = validateIntegrationPlanCoverage(plan, value)
        integrationDocPath = resolveInside(run.project.directory, value.integrationDoc)
        if (!existsSync(integrationDocPath) || !statSync(integrationDocPath).isFile()) {
          throw new Error(`The integration document named in integrationDoc does not exist: ${integrationDocPath}`)
        }
        testFiles = value.testFiles.map(file => {
          try { return resolveInside(run.project.directory, file) } catch { return file }
        })
        planArtifactPath = join(directory, 'integration-plan.json')
        copyFileSync(planFile, planArtifactPath)
        if (sourceFile !== resultPath) copyFileSync(sourceFile, resultPath)
        Object.assign(run, {
          plan: value.plan.replace(/\\/g, '/'),
          planPath: planFile,
          planArtifactPath,
          planHash,
          planCoverage,
          integrationDoc: value.integrationDoc.replace(/\\/g, '/'),
          integrationDocPath,
          scenarios: value.scenarios,
          harnessFiles: plan.harness,
          testFiles,
          codeFlow: value.codeFlow,
        })
      } catch (error) {
        const watch = this.watches.get(runId)
        const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
        if (sourceFile !== resultPath) {
          try { copyFileSync(sourceFile, join(directory, 'invalid-result.json')) } catch { /* Best-effort diagnostic. */ }
        }
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The integration-test conversation returned an invalid result.',
          error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
        })
        return
      }

      if (run.sourceBeforePath && existsSync(run.sourceBeforePath)) {
        let changed
        try {
          const before = JSON.parse(readFileSync(run.sourceBeforePath, 'utf8'))
          const current = productionSourceSnapshot(run.project.directory)
          changed = Object.keys(before).filter(file => current[file] !== before[file])
        } catch (error) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'The production source snapshot could not be verified.',
            error: errorMessage(error),
          })
          return
        }
        if (changed.length) {
          this.unwatchGenerate(runId)
          this.cleanupInlineResultSource(run)
          this.finishRun(runId, {
            status: 'error',
            summary: 'Production source files changed during integration-test generation.',
            error: `Only tests, test support or test documentation may change. Modified or removed production source files: ${changed.slice(0, 20).join(', ')}${changed.length > 20 ? ` (and ${changed.length - 20} more)` : ''}`,
          })
          return
        }
      }

      let testCaseCatalog = null
      try {
        testCaseCatalog = this.finalizeTestCaseCatalog(run, value.status)
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The test-case catalog could not be verified.',
          error: errorMessage(error),
        })
        return
      }

      const command = run.project.integrationCommand || plan.command || value.command
      let hostOutcome
      try {
        hostOutcome = await this.runIntegrationCommand({
          run, cwd: run.project.directory, command,
        })
      } catch (error) {
        this.unwatchGenerate(runId)
        this.cleanupInlineResultSource(run)
        this.finishRun(runId, {
          status: 'error',
          summary: 'The integration test command could not be run by the Host.',
          error: errorMessage(error),
          command: command || run.command || '',
          resultPath,
        })
        return
      }
      if (this.stopped) return

      const hostPassed = hostOutcome.status === 'passed'
      const accepted = hostPassed && value.status === 'passed'
      const status = accepted ? 'passed' : 'failed'
      let summary = value.summary
      let error = value.error
      if (!hostPassed) {
        summary = hostOutcome.summary
        error = [value.error, hostOutcome.error || hostOutcome.summary].filter(Boolean).join(' ')
      } else if (value.status === 'failed') {
        error = value.error || 'The generated result reported a failed scenario although the Host rerun exited successfully.'
      } else {
        summary = `${value.summary} Host rerun passed${hostOutcome.tests ? `: ${hostOutcome.tests.passed}/${hostOutcome.tests.total} tests` : ''}.`.trim()
      }
      const tests = hostOutcome.tests ?? value.tests
      const hostVerification = {
        ran: true,
        passed: hostPassed,
        command: hostOutcome.command,
        exitCode: hostOutcome.exitCode,
        signal: hostOutcome.signal,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutLog: hostOutcome.stdoutLog,
        stderrLog: hostOutcome.stderrLog,
      }
      const finalResult = {
        ...value,
        status,
        command: hostOutcome.command,
        tests,
        summary,
        error,
        planHash,
        planCoverage,
        hostVerification,
        testCaseCatalog,
      }
      writeFileSync(resultPath, `${JSON.stringify(finalResult, null, 2)}\n`, 'utf8')
      this.unwatchGenerate(runId)
      this.cleanupInlineResultSource(run)
      this.finishRun(runId, {
        status,
        command: hostOutcome.command,
        tests,
        testFiles,
        plan: run.plan,
        planPath: run.planPath,
        planArtifactPath: run.planArtifactPath,
        planHash,
        planCoverage,
        integrationDoc: run.integrationDoc,
        integrationDocPath,
        scenarios: value.scenarios,
        harnessFiles: plan.harness,
        hostVerified: true,
        testCaseCatalog,
        codeFlow: value.codeFlow,
        summary,
        error,
        resultPath,
        exitCode: hostOutcome.exitCode,
        timedOut: hostOutcome.timedOut,
        durationMs: hostOutcome.durationMs,
        stdoutTail: tail(hostOutcome.stdout),
        stderrTail: tail(hostOutcome.stderr),
        stdoutLogPath: hostOutcome.stdoutLog,
        stderrLogPath: hostOutcome.stderrLog,
      })
    } finally {
      this.finalizing.delete(runId)
    }
  }

  async runIntegrationCommand({ run, cwd, command }) {
    const directory = this.runDir(run.id)
    const nodeModulesBin = join(cwd, 'node_modules', '.bin')
    const runtime = this.findRuntime()
    const env = withExtraPath(process.env, [nodeModulesBin, ...runtime.paths])
    const started = Date.now()
    const result = await this.runCommand(command, cwd, env, this.config.verifyTimeoutMs)
    const stdoutLog = join(directory, 'stdout.log')
    const stderrLog = join(directory, 'stderr.log')
    writeFileSync(stdoutLog, result.stdout, 'utf8')
    writeFileSync(stderrLog, result.stderr, 'utf8')
    if (result.spawnError) throw new Error(`The integration test process could not start: ${result.spawnError}`)
    const tests = parseTestCounts(`${result.stdout}\n${result.stderr}`)
    const noTests = !!tests && tests.total === 0
    const status = !result.timedOut && result.code === 0 && !(tests && tests.failed > 0) && !noTests ? 'passed' : 'failed'
    let error = ''
    if (result.timedOut) error = `The integration test command did not finish within ${Math.round(this.config.verifyTimeoutMs / 60_000)} minutes.`
    else if (noTests) error = 'The integration test command reported zero tests.'
    else if (status === 'failed' && !(tests && tests.failed > 0)) {
      error = `The integration test command exited with code ${result.code ?? 'unknown'}${result.signal ? ` (signal ${result.signal})` : ''}.`
    }
    const summary = result.timedOut ? 'The integration test command timed out.'
      : status === 'passed'
        ? (tests ? `Integration tests passed: ${tests.passed}/${tests.total} tests.` : 'The integration test command completed successfully.')
        : tests && tests.failed > 0
          ? `Integration tests failed: ${tests.failed} failed, ${tests.passed} passed.`
          : `The integration test command failed${result.code !== null ? ` with exit code ${result.code}` : ''}.`
    return {
      status, command, tests, summary, error,
      stdout: result.stdout, stderr: result.stderr, exitCode: result.code, signal: result.signal,
      timedOut: result.timedOut, durationMs: Date.now() - started, stdoutLog, stderrLog,
    }
  }

  async runSuiteCommand({
    run, cwd, command, type = run.type, requireExecutedTests = false, allowZeroTests = false,
  }) {
    const directory = this.runDir(run.id)
    const nodeModulesBin = join(cwd, 'node_modules', '.bin')
    const runtime = this.findRuntime()
    const env = withExtraPath(process.env, [nodeModulesBin, ...runtime.paths])
    const started = Date.now()
    const result = await this.runCommand(command, cwd, env, this.config.verifyTimeoutMs)
    const stdoutLog = join(directory, 'stdout.log')
    const stderrLog = join(directory, 'stderr.log')
    writeFileSync(stdoutLog, result.stdout, 'utf8')
    writeFileSync(stderrLog, result.stderr, 'utf8')
    const label = suiteRunLabel(type)
    const labelTitle = label === 'benchmark' ? 'Benchmark' : `${label[0].toUpperCase()}${label.slice(1)}`
    if (result.spawnError) throw new Error(`The ${label} process could not start: ${result.spawnError}`)
    const tests = parseTestCounts(`${result.stdout}\n${result.stderr}`)
    const detailed = parseTestCountsDetailed(`${result.stdout}\n${result.stderr}`)
    const noTests = !!tests && tests.total === 0
    const allSkipped = !!detailed && detailed.passed === 0 && detailed.failed === 0 && detailed.skipped > 0
    const noExecuted = requireExecutedTests && !!detailed && detailed.passed === 0 && detailed.failed === 0
    const passed = !result.timedOut
      && result.code === 0
      && !(tests && tests.failed > 0)
      && !allSkipped
      && !noExecuted
      && (allowZeroTests || !noTests)
    const status = passed ? 'passed' : 'failed'
    let error = ''
    if (result.timedOut) error = `The ${label} command did not finish within ${Math.round(this.config.verifyTimeoutMs / 60_000)} minutes.`
    else if (allSkipped) error = `The ${label} command skipped every test; no test actually executed.`
    else if (noExecuted) error = `The ${label} command reported no passed tests.`
    else if (noTests && !allowZeroTests) error = `The ${label} command reported zero tests.`
    else if (status === 'failed' && !(tests && tests.failed > 0)) {
      error = `The ${label} command exited with code ${result.code ?? 'unknown'}${result.signal ? ` (signal ${result.signal})` : ''}.`
    }
    const summary = result.timedOut ? `The ${label} command timed out.`
      : status === 'passed'
        ? (tests ? `${labelTitle} passed: ${tests.passed}/${tests.total} tests.` : `The ${label} command completed successfully.`)
        : tests && tests.failed > 0
          ? `${labelTitle} failed: ${tests.failed} failed, ${tests.passed} passed.`
          : allSkipped
            ? `${labelTitle} skipped every test.`
            : `The ${label} command failed${result.code !== null ? ` with exit code ${result.code}` : ''}.`
    return {
      status, command, tests, summary, error,
      stdout: result.stdout, stderr: result.stderr, exitCode: result.code, signal: result.signal,
      timedOut: result.timedOut, durationMs: Date.now() - started, stdoutLog, stderrLog,
    }
  }

  applyGeneratedRegression(run, settings) {
    const project = this.findProject(run.projectId)
    if (!project) return
    if (project.regression?.replayCommand) return
    const next = settings ?? detectRegressionSettings(project.directory)
    if (!next?.enabled || !next.replayCommand) return
    project.regression = next
    project.regressionState = {
      verifiedAt: null,
      verifiedCommand: '',
      lastRunId: run.id,
      lastStatus: 'passed',
      lastRunAt: nowIso(),
      lastMode: 'generate',
    }
    project.updatedAt = nowIso()
    this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
    this.persist()
  }

  cleanupInlineResultSource(run) {
    if (!run.inline || !run.resultSourceFile) return
    const source = run.resultSourceFile
    try { rmSync(source, { force: true }) } catch { /* The assistant may have moved it. */ }
    const directory = dirname(source)
    try { rmdirSync(directory) } catch { /* Keep a non-empty directory. */ }
    try { rmdirSync(dirname(directory)) } catch { /* Keep a non-empty .auto-testing directory. */ }
  }

  lastAssistantText(agent) {
    try {
      const events = agent.session.snapshotEvents()
      for (let index = events.length - 1; index >= 0; index--) {
        const event = events[index]
        if (event.type !== 'assistant/message') continue
        const blocks = event.data?.message?.content
        if (!Array.isArray(blocks)) continue
        const text = blocks.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n').trim()
        if (text) return text
      }
    } catch { /* A diagnostic is best effort. */ }
    return ''
  }

  /* ---------------------------------------------------------------- direct verification */

  async checkoutPullRequest(run) {
    return createPrWorktree({
      repo: run.project.repo, projectDir: run.project.directory, runId: run.id, pr: run.pr,
      stateDir: this.config.stateDir, ghPath: this.ghPath,
    })
  }

  async pullRequestFiles(run) {
    return listPrFiles(this.ghPath, run.project.repo, run.pr.number)
  }

  async verifyIntegrationRun(run) {
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    let worktree = null
    let command = ''
    let outcome = null
    let failure = null
    try {
      let cwd = run.project.directory
      if (run.pr) {
        worktree = await this.checkoutPullRequest(run)
        cwd = worktree.cwd
        run.worktreePath = worktree.worktreePath
        run.worktreeRoot = worktree.root
        run.worktreeRemoved = false
        run.pr = { ...run.pr, headSha: worktree.headSha }
        this.persist()
      }
      const detected = detectIntegrationTestCommand(cwd)
      command = run.project.integrationCommand || detected?.command || ''
      if (!command) {
        throw new Error('No integration test command was configured or detected. Add an integrationCommand in Auto testing, a package.json test:integration script, or a tests/integration and pytest/vitest setup.')
      }
      run.command = command
      this.persist()
      outcome = await this.runIntegrationCommand({ run, cwd, command })
    } catch (error) {
      failure = error
    } finally {
      if (worktree) {
        try {
          run.worktreeRemoved = await removeWorktree(worktree)
        } catch (error) {
          this.logger?.warn?.('auto-testing could not remove its PR worktree: %s', errorMessage(error))
        }
      }
    }
    if (this.stopped) return
    if (failure) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The integration test command could not run.',
        error: errorMessage(failure), command: command || run.command || '',
      })
      return
    }
    try {
      const validated = validateTestResult({
        status: outcome.status, command: outcome.command, tests: outcome.tests,
        summary: outcome.summary, error: outcome.error,
      }, { testLabel: 'integration' })
      const resultPath = join(directory, 'result.json')
      writeFileSync(resultPath, `${JSON.stringify({ ...validated, type: 'integration' }, null, 2)}\n`, 'utf8')
      this.finishRun(run.id, {
        status: validated.status,
        command: validated.command,
        tests: validated.tests,
        testFiles: [],
        unitDoc: null,
        unitDocPath: null,
        summary: validated.summary,
        error: validated.error,
        resultPath,
        coverage: null,
        coveragePath: null,
        exitCode: outcome.exitCode,
        timedOut: outcome.timedOut,
        durationMs: outcome.durationMs,
        stdoutTail: tail(outcome.stdout),
        stderrTail: tail(outcome.stderr),
        stdoutLogPath: outcome.stdoutLog,
        stderrLogPath: outcome.stderrLog,
        worktreeRemoved: worktree ? run.worktreeRemoved : false,
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The integration test result could not be recorded.',
        error: errorMessage(error),
      })
    }
  }

  async verifyAdvancedSuiteRun(run) {
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    if (run.type === 'api_e2e') {
      const missing = missingRequiredEnv(run.project)
      if (missing.length) {
        this.finishRun(run.id, {
          status: 'error',
          summary: 'API e2e credentials are not configured.',
          error: `Missing required environment variable(s): ${missing.join(', ')}. Set them in the environment that launches DSH or remove them from apiE2eRequiredEnv.`,
        })
        return
      }
    }
    const label = suiteRunLabel(run.type)
    const found = suiteCommand(run.type, run.project, run.project.directory)
    if (!found?.command) {
      this.finishRun(run.id, {
        status: 'error',
        summary: `No ${label} command was configured or detected.`,
        error: `Set ${suiteMeta(run.type).commandField} in Auto testing or add a recognized ${label} script to the project.`,
      })
      return
    }
    const command = found.command
    run.command = command
    this.persist()
    let outcome
    try {
      outcome = await this.runSuiteCommand({
        run, cwd: run.project.directory, command,
        requireExecutedTests: run.type !== 'benchmark',
        allowZeroTests: run.type === 'benchmark',
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: `The ${label} command could not be run.`,
        error: errorMessage(error), command,
      })
      return
    }
    if (this.stopped) return
    try {
      const validated = validateTestResult({
        status: outcome.status, command: outcome.command, tests: outcome.tests,
        summary: outcome.summary, error: outcome.error,
      }, { testLabel: label })
      const resultPath = join(directory, 'result.json')
      writeFileSync(resultPath, `${JSON.stringify({ ...validated, type: run.type }, null, 2)}\n`, 'utf8')
      this.finishRun(run.id, {
        status: validated.status,
        command: validated.command,
        tests: validated.tests,
        testFiles: [],
        unitDoc: null,
        unitDocPath: null,
        summary: validated.summary,
        error: validated.error,
        resultPath,
        coverage: null,
        coveragePath: null,
        exitCode: outcome.exitCode,
        timedOut: outcome.timedOut,
        durationMs: outcome.durationMs,
        stdoutTail: tail(outcome.stdout),
        stderrTail: tail(outcome.stderr),
        stdoutLogPath: outcome.stdoutLog,
        stderrLogPath: outcome.stderrLog,
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: `The ${label} result could not be recorded.`,
        error: errorMessage(error),
      })
    }
  }

  async verifyBootstrapRun(run) {
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    const resultPath = join(directory, 'result.json')
    const started = Date.now()
    const credential = this.bootstrapCredentials.get(run.id) ?? { env: {}, secrets: [] }
    this.bootstrapCredentials.delete(run.id)
    const project = this.findProject(run.projectId)
    const state = project ? this.bootstrapStateFor(project) : null
    let stdout = ''
    let stderr = ''
    let exitCode = null
    let timedOut = false
    let spawnError = ''
    let markerExists = false
    let sourceChanged = []
    let command = ''
    let executionStarted = false
    let outcome = null
    try {
      if (!project) throw new Error('The project for this project-loader run no longer exists.')
      if (!state || !state.script) throw new Error('No project-loader script exists for this project.')
      if (state.script.platform !== process.platform) {
        throw new Error(`The saved script targets ${state.script.platform}, but this host is ${process.platform}.`)
      }
      if (state.login.required) {
        const missing = state.login.fields.filter(field =>
          typeof credential.env[field.env] !== 'string' || credential.env[field.env].length === 0)
        if (missing.length) {
          throw new Error(`Credentials are missing for: ${missing.map(field => field.label).join(', ')}. Enter them again to run the loader.`)
        }
      }
      let scriptPath = bootstrapScriptStatePath(this.config.stateDir, project.id, state.script.name)
      if (!existsSync(scriptPath)) {
        const projectCopy = resolveInside(project.directory, state.script.path)
        if (existsSync(projectCopy) && statSync(projectCopy).isFile()) {
          mkdirSync(dirname(scriptPath), { recursive: true })
          copyFileSync(projectCopy, scriptPath)
        } else {
          throw new Error('The saved project-loader script asset is missing. Regenerate the project-loader script.')
        }
      }
      const bytes = readFileSync(scriptPath)
      if (state.script.hash && createHash('sha256').update(bytes).digest('hex') !== state.script.hash) {
        throw new Error('The saved project-loader script no longer matches its recorded hash. Regenerate the project-loader script.')
      }
      let shellCommand
      let args
      if (state.script.platform === 'win32') {
        if (state.script.shell !== 'powershell') throw new Error('Windows project-loader scripts must use PowerShell.')
        shellCommand = 'powershell.exe'
        args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ProjectRoot', project.directory]
      } else {
        if (!['bash', 'sh'].includes(state.script.shell)) throw new Error('POSIX project-loader scripts must use bash or sh.')
        shellCommand = state.script.shell
        args = [scriptPath, '--project-root', project.directory]
      }
      command = displayCommand(shellCommand, args)
      const before = productionSourceSnapshot(project.directory)
      try { rmSync(bootstrapMarkerFile(project.directory), { force: true }) } catch { /* The marker may not exist. */ }
      executionStarted = true
      const env = { ...process.env, ...credential.env }
      const result = await this.runCommand(shellCommand, project.directory, env, BOOTSTRAP_TIMEOUT_MS, { args, resolveOnExit: true })
      stdout = redactBootstrapSecrets(result.stdout, credential.secrets)
      stderr = redactBootstrapSecrets(result.stderr, credential.secrets)
      exitCode = Number.isInteger(result.code) ? result.code : null
      timedOut = result.timedOut === true
      spawnError = result.spawnError ? redactBootstrapSecrets(result.spawnError, credential.secrets) : ''
      markerExists = existsSync(bootstrapMarkerFile(project.directory))
      const after = productionSourceSnapshot(project.directory)
      sourceChanged = Object.keys(before).filter(file => after[file] !== before[file])
      let status = 'passed'
      let summary = `The project-loader script ${state.script.name} completed successfully and wrote the readiness marker.`
      let error = ''
      if (timedOut) {
        status = 'failed'
        error = 'The project-loader script did not finish within 60 minutes.'
      } else if (spawnError) {
        status = 'failed'
        error = `The project-loader script could not start: ${spawnError}`
      } else if (exitCode !== 0) {
        status = 'failed'
        error = `The project-loader script exited with code ${exitCode ?? 'unknown'}.`
      } else if (sourceChanged.length) {
        status = 'failed'
        error = `The project-loader script changed existing production source files: ${sourceChanged.slice(0, 20).join(', ')}`
      } else if (!markerExists) {
        status = 'failed'
        error = `The project-loader script exited successfully but did not write ${BOOTSTRAP_MARKER_PATH}.`
      }
      if (status === 'failed') {
        summary = 'The project-loader script did not complete successfully.'
        if (stderr.trim()) error += `\n\n${tail(stderr, 3000)}`
      }
      outcome = { status, summary, error, durationMs: Date.now() - started }
    } catch (error) {
      outcome = {
        status: 'failed',
        summary: 'The project-loader script could not complete.',
        error: redactBootstrapSecrets(errorMessage(error), credential.secrets),
        durationMs: Date.now() - started,
      }
    }
    const stdoutLogPath = join(directory, 'stdout.log')
    const stderrLogPath = join(directory, 'stderr.log')
    try {
      writeFileSync(stdoutLogPath, stdout, 'utf8')
      writeFileSync(stderrLogPath, stderr, 'utf8')
    } catch { /* Best-effort diagnostics. */ }
    if (executionStarted && outcome.status !== 'passed') {
      try { rmSync(bootstrapMarkerFile(project.directory || ''), { force: true }) } catch { /* The marker may not exist. */ }
      markerExists = false
    }
    if (project && state) {
      state.status = outcome.status === 'passed' ? 'ready' : 'failed'
      if (outcome.status === 'passed') state.auto = true
      state.autoBlocked = outcome.status !== 'passed'
      state.lastRunId = run.id
      state.lastRunMode = 'verify'
      state.lastRunAt = nowIso()
      state.lastExitCode = exitCode
      state.lastError = outcome.error
      state.lastSummary = outcome.summary
      if (outcome.status === 'passed') state.lastReadyAt = state.lastRunAt
      state.observedSourceAt = null
      project.updatedAt = nowIso()
    }
    const finalResult = {
      version: 1,
      status: outcome.status,
      summary: outcome.summary,
      error: outcome.error,
      script: state?.script ?? null,
      login: state?.login ?? null,
      command,
      exitCode,
      timedOut,
      markerPath: BOOTSTRAP_MARKER_PATH,
      markerExists,
      sourceChanged,
      durationMs: outcome.durationMs,
      stdoutTail: tail(stdout, 4000),
      stderrTail: tail(stderr, 4000),
    }
    try { writeFileSync(resultPath, `${JSON.stringify(finalResult, null, 2)}\n`, 'utf8') } catch { /* Best-effort. */ }
    this.finishRun(run.id, {
      status: outcome.status,
      summary: outcome.summary,
      error: outcome.error,
      command,
      resultPath,
      stdoutLogPath,
      stderrLogPath,
      stdoutTail: tail(stdout, 4000),
      stderrTail: tail(stderr, 4000),
      exitCode,
      timedOut,
      durationMs: outcome.durationMs,
      testFiles: [],
    })
    if (outcome.status === 'passed') {
      try {
        this.maybeQueueProjectMapAfterLoad(this.findProject(run.projectId))
      } catch (error) {
        this.logger?.warn?.('auto-testing could not start the project map after loading: %s', errorMessage(error))
      }
    }
  }

  async verifyRun(run) {
    if (run.type === 'bootstrap') {
      await this.verifyBootstrapRun(run)
      return
    }
    if (run.type === 'regression') {
      await this.verifyRegressionRun(run)
      return
    }
    if (run.type === 'integration') {
      await this.verifyIntegrationRun(run)
      return
    }
    if (run.type === 'api_e2e' || run.type === 'browser_e2e' || run.type === 'benchmark') {
      await this.verifyAdvancedSuiteRun(run)
      return
    }
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    let worktree = null
    let command = ''
    let outcome = null
    let failure = null
    try {
      let cwd = run.project.directory
      if (run.pr) {
        worktree = await this.checkoutPullRequest(run)
        cwd = worktree.cwd
        run.worktreePath = worktree.worktreePath
        run.worktreeRoot = worktree.root
        run.worktreeRemoved = false
        run.pr = { ...run.pr, headSha: worktree.headSha }
        this.persist()
      }
      const detected = detectTestCommand(cwd)
      const coverageSettings = run.project?.coverage
      const coverageEnabled = coverageSettings?.enabled === true
      command = (coverageEnabled && coverageSettings.command) || run.project.testCommand || detected?.command || ''
      if (!command) {
        throw new Error('No unit test command was configured or detected. Add scripts.test:unit or scripts.test to package.json, or set a test command in the Auto testing sidebar.')
      }
      run.command = command
      this.persist()
      const nodeModulesBin = join(cwd, 'node_modules', '.bin')
      const runtime = this.findRuntime()
      const env = withExtraPath(process.env, [nodeModulesBin, ...runtime.paths])
      const coverageBefore = coverageEnabled
        ? snapshotCoverageReports(cwd, coverageSettings.report)
        : null
      const started = Date.now()
      const result = await this.runCommand(command, cwd, env, this.config.verifyTimeoutMs)
      const stdoutLog = join(directory, 'stdout.log')
      const stderrLog = join(directory, 'stderr.log')
      writeFileSync(stdoutLog, result.stdout, 'utf8')
      writeFileSync(stderrLog, result.stderr, 'utf8')
      if (result.spawnError) throw new Error(`The test process could not start: ${result.spawnError}`)
      const tests = parseTestCounts(`${result.stdout}\n${result.stderr}`)
      const noTests = !!tests && tests.total === 0
      let status = !result.timedOut && result.code === 0 && !(tests && tests.failed > 0) && !noTests ? 'passed' : 'failed'
      let error = ''
      if (result.timedOut) error = `The unit test command did not finish within ${Math.round(this.config.verifyTimeoutMs / 60_000)} minutes.`
      else if (noTests) error = 'The unit test command reported zero tests.'
      else if (status === 'failed' && !(tests && tests.failed > 0)) {
        error = `The unit test command exited with code ${result.code ?? 'unknown'}${result.signal ? ` (signal ${result.signal})` : ''}.`
      }
      let summary = result.timedOut ? 'The unit test command timed out.'
        : status === 'passed'
          ? (tests ? `Unit tests passed: ${tests.passed}/${tests.total} tests.` : 'The unit test command completed successfully.')
          : tests && tests.failed > 0
            ? `Unit tests failed: ${tests.failed} failed, ${tests.passed} passed.`
            : `The unit test command failed${result.code !== null ? ` with exit code ${result.code}` : ''}.`
      let coverage = null
      let coveragePath = null
      if (coverageEnabled) {
        try {
          coverage = collectCoverage({
            root: cwd,
            report: coverageSettings.report,
            threshold: coverageSettings.threshold,
            perFile: coverageSettings.perFile,
            command,
            before: coverageBefore,
          })
          coveragePath = join(directory, 'coverage.json')
          writeFileSync(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`, 'utf8')
          if (status === 'passed' && coverage.passed === false) {
            status = 'failed'
            error = coverageGateMessage(coverage)
            summary = `${summary} ${error}`.trim()
          } else if (status === 'passed') {
            summary = `${summary} Coverage: ${coverage.percent}% of lines.`.trim()
          }
        } catch (coverageError) {
          if (status === 'passed') {
            status = 'failed'
            error = errorMessage(coverageError)
            summary = `${summary} Coverage could not be measured.`.trim()
          }
        }
      }
      outcome = {
        status, command, tests, summary, error, testFiles: [], unitDoc: '', codeFlow: [],
        coverage, coveragePath,
        stdout: result.stdout, stderr: result.stderr, exitCode: result.code, signal: result.signal,
        timedOut: result.timedOut, durationMs: Date.now() - started, stdoutLog, stderrLog,
      }
    } catch (error) {
      failure = error
    } finally {
      if (worktree) {
        try {
          run.worktreeRemoved = await removeWorktree(worktree)
        } catch (error) {
          this.logger?.warn?.('auto-testing could not remove its PR worktree: %s', errorMessage(error))
        }
      }
    }
    if (this.stopped) return
    if (failure) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The unit test command could not run.',
        error: errorMessage(failure), command: command || run.command || '',
      })
      return
    }
    try {
      const validated = validateTestResult({
        status: outcome.status, command: outcome.command, tests: outcome.tests,
        testFiles: outcome.testFiles, unitDoc: outcome.unitDoc, summary: outcome.summary,
        error: outcome.error, codeFlow: outcome.codeFlow,
      })
      const resultPath = join(directory, 'result.json')
      const finalResult = outcome.coverage ? { ...validated, coverage: outcome.coverage } : validated
      writeFileSync(resultPath, `${JSON.stringify(finalResult, null, 2)}\n`, 'utf8')
      this.finishRun(run.id, {
        status: validated.status, command: validated.command, tests: validated.tests,
        testFiles: validated.testFiles, unitDoc: validated.unitDoc || null, unitDocPath: null,
        summary: validated.summary, error: validated.error, resultPath,
        coverage: outcome.coverage ?? null, coveragePath: outcome.coveragePath ?? null,
        exitCode: outcome.exitCode, timedOut: outcome.timedOut, durationMs: outcome.durationMs,
        stdoutTail: tail(outcome.stdout), stderrTail: tail(outcome.stderr),
        stdoutLogPath: outcome.stdoutLog, stderrLogPath: outcome.stderrLog,
        worktreeRemoved: worktree ? run.worktreeRemoved : false,
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The unit test result could not be recorded.',
        error: errorMessage(error),
      })
    }
  }

  async verifyRegressionRun(run) {
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    let worktree = null
    let command = ''
    let outcome = null
    let failure = null
    try {
      let cwd = run.project.directory
      if (run.pr) {
        worktree = await this.checkoutPullRequest(run)
        cwd = worktree.cwd
        run.worktreePath = worktree.worktreePath
        run.worktreeRoot = worktree.root
        run.worktreeRemoved = false
        run.pr = { ...run.pr, headSha: worktree.headSha }
        this.persist()
      }
      const config = run.project?.regression && typeof run.project.regression === 'object'
        ? run.project.regression
        : {}
      const mode = run.mode
      const fixtureDirs = Array.isArray(config.fixtureDirs) ? config.fixtureDirs : []
      let plan = {
        mode: 'full',
        reasonCode: mode === 'verify' ? 'local-full' : 'maintenance-full',
        reason: mode === 'verify' ? 'local verification runs the full replay command' : `${mode} runs the full fixture command`,
        selected: [], alwaysRun: [], capabilities: [], unknown: [], ignored: [],
      }
      let selectionError = ''
      if (mode === 'verify' && run.pr) {
        const project = this.findProject(run.projectId)
        const verified = project?.regression?.replayCommand === config.replayCommand
          && !!project?.regressionState?.verifiedAt
          && project.regressionState.verifiedCommand === config.replayCommand
        if (!verified) {
          plan = { ...plan, reasonCode: 'unverified', reason: 'the full regression suite has not passed yet' }
        } else if (!config.selectCommand) {
          plan = { ...plan, reasonCode: 'no-select-command', reason: 'no selected-test command is configured' }
        } else {
          const manifest = readRegressionManifest(cwd, config.manifest)
          if (!manifest.ok) {
            plan = { ...plan, reasonCode: 'no-manifest', reason: manifest.error }
          } else {
            let changedFiles = null
            try {
              changedFiles = await this.pullRequestFiles(run)
            } catch (error) {
              selectionError = errorMessage(error)
            }
            if (changedFiles === null) {
              plan = { ...plan, reasonCode: 'no-changed-files', reason: selectionError || 'the pull request changed-file list is unavailable' }
            } else {
              const prefix = await projectGitPrefix(cwd)
              const relative = prefix === null
                ? null
                : changedFiles.map(file => prefix && !file.startsWith(prefix) ? null : file.slice(prefix.length))
              if (relative === null || relative.some(file => file === null)) {
                plan = {
                  ...plan,
                  reasonCode: 'outside-project-change',
                  reason: prefix === null
                    ? 'could not determine the project path inside its git repository'
                    : 'the pull request changes files outside the configured project directory',
                }
              } else {
                plan = selectRegressionPlan({
                  manifest: manifest.manifest,
                  changedFiles: relative,
                  verified: true,
                  selectCommand: config.selectCommand,
                })
                plan.changedFiles = relative
                plan.manifest = config.manifest
              }
            }
          }
        }
      }
      if (plan.mode === 'selected') {
        command = config.selectCommand.includes('{tests}')
          ? buildSelectedRegressionCommand(config.selectCommand, plan.selected)
          : ''
      } else if (mode === 'verify') {
        command = config.replayCommand ?? ''
      } else {
        command = mode === 'record' ? (config.recordCommand ?? '') : (config.refreshCommand ?? '')
      }
      if (!command) {
        const field = mode === 'record' ? 'recordCommand' : mode === 'refresh' ? 'refreshCommand' : 'replayCommand'
        throw new Error(`No regression ${field.replace(/Command$/, '')} command is configured for this project`)
      }
      run.command = command
      run.regression = {
        commandKind: mode === 'record' ? 'record' : mode === 'refresh' ? 'refresh' : 'replay',
        full: plan.mode !== 'selected',
        reasonCode: plan.reasonCode,
        reason: plan.reason,
        selected: plan.selected ?? [],
        alwaysRun: plan.alwaysRun ?? [],
        capabilities: plan.capabilities ?? [],
        changedFiles: plan.changedFiles ?? [],
        unknown: plan.unknown ?? [],
        ignored: plan.ignored ?? [],
        manifest: config.manifest ?? 'regression.manifest.json',
        selectionError,
        auditMode: 'pending',
        fixtureChanges: [],
        unexpectedChanges: [],
      }
      this.persist()
      const nodeModulesBin = join(cwd, 'node_modules', '.bin')
      const runtime = this.findRuntime()
      const env = withExtraPath(process.env, [nodeModulesBin, ...runtime.paths])
      const before = await captureRegressionAudit(cwd, fixtureDirs)
      const started = Date.now()
      const result = await this.runCommand(command, cwd, env, this.config.verifyTimeoutMs)
      const after = await captureRegressionAudit(cwd, fixtureDirs)
      const changes = auditChanges(before, after)
      const fixtureChanges = mode === 'verify'
        ? []
        : changes.filter(change => insideAnyDirectory(change.path, fixtureDirs))
      const unexpectedChanges = mode === 'verify'
        ? changes
        : changes.filter(change => !insideAnyDirectory(change.path, fixtureDirs))
      const stdoutLog = join(directory, 'stdout.log')
      const stderrLog = join(directory, 'stderr.log')
      writeFileSync(stdoutLog, result.stdout, 'utf8')
      writeFileSync(stderrLog, result.stderr, 'utf8')
      if (result.spawnError) throw new Error(`The regression process could not start: ${result.spawnError}`)
      const tests = parseTestCounts(`${result.stdout}\n${result.stderr}`)
      const noTests = !!tests && tests.total === 0
      let status = !result.timedOut && result.code === 0 && !(tests && tests.failed > 0) && !noTests ? 'passed' : 'failed'
      let error = ''
      if (result.timedOut) error = `The regression command did not finish within ${Math.round(this.config.verifyTimeoutMs / 60_000)} minutes.`
      else if (noTests) error = 'The regression command reported zero tests.'
      else if (status === 'failed' && !(tests && tests.failed > 0)) {
        error = `The regression command exited with code ${result.code ?? 'unknown'}${result.signal ? ` (signal ${result.signal})` : ''}.`
      }
      if (status === 'passed' && unexpectedChanges.length > 0) {
        status = 'failed'
        error = mode === 'verify'
          ? `The regression replay changed project files, although replay must be read-only: ${unexpectedChanges.slice(0, 8).map(change => change.path).join(', ')}`
          : `The regression ${mode} changed files outside fixtureDirs: ${unexpectedChanges.slice(0, 8).map(change => change.path).join(', ')}`
      }
      let summary = result.timedOut ? 'The regression command timed out.'
        : status === 'passed'
          ? mode === 'record'
            ? `Regression fixtures recorded: ${fixtureChanges.length} file(s) changed.`
            : mode === 'refresh'
              ? `Regression expectations refreshed: ${fixtureChanges.length} file(s) changed.`
              : plan.mode === 'selected'
                ? `Selected regression tests passed: ${(tests ? `${tests.passed}/${tests.total}` : `${plan.selected.length}`)}.`
                : tests
                  ? `Regression tests passed: ${tests.passed}/${tests.total} tests.`
                  : 'The regression replay command completed successfully.'
          : tests && tests.failed > 0
            ? `Regression tests failed: ${tests.failed} failed, ${tests.passed} passed.`
            : error || `The regression command failed${result.code !== null ? ` with exit code ${result.code}` : ''}.`
      run.regression = {
        ...run.regression,
        auditMode: before.mode,
        fixtureChanges,
        unexpectedChanges,
      }
      outcome = {
        status, command, tests, summary, error,
        stdout: result.stdout, stderr: result.stderr, exitCode: result.code, signal: result.signal,
        timedOut: result.timedOut, durationMs: Date.now() - started, stdoutLog, stderrLog,
      }
    } catch (error) {
      failure = error
    } finally {
      if (worktree) {
        try {
          run.worktreeRemoved = await removeWorktree(worktree)
        } catch (error) {
          this.logger?.warn?.('auto-testing could not remove its PR worktree: %s', errorMessage(error))
        }
      }
    }
    if (this.stopped) return
    if (failure) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The regression command could not run.',
        error: errorMessage(failure), command: command || run.command || '',
      })
      return
    }
    try {
      const validated = validateTestResult({
        status: outcome.status, command: outcome.command, tests: outcome.tests,
        testFiles: [], unitDoc: '', summary: outcome.summary, error: outcome.error, codeFlow: [],
      }, { testLabel: 'regression' })
      const project = this.findProject(run.projectId)
      if (project) {
        const current = project.regressionState && typeof project.regressionState === 'object'
          ? project.regressionState
          : {}
        const mode = run.mode
        let verifiedAt = current.verifiedAt ?? null
        let verifiedCommand = current.verifiedCommand ?? ''
        if (mode === 'record' || mode === 'refresh') {
          verifiedAt = null
          verifiedCommand = ''
        } else if (run.type === 'regression' && mode === 'verify' && run.regression?.full === true) {
          if (validated.status === 'passed') {
            verifiedAt = nowIso()
            verifiedCommand = run.project?.regression?.replayCommand ?? ''
          } else {
            verifiedAt = null
            verifiedCommand = ''
          }
        }
        project.regressionState = {
          verifiedAt,
          verifiedCommand,
          lastRunId: run.id,
          lastStatus: validated.status,
          lastRunAt: nowIso(),
          lastMode: mode,
        }
        project.updatedAt = nowIso()
        this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
        this.persist()
      }
      const resultPath = join(directory, 'result.json')
      writeFileSync(resultPath, `${JSON.stringify({ ...validated, regression: run.regression }, null, 2)}\n`, 'utf8')
      this.finishRun(run.id, {
        status: validated.status, command: validated.command, tests: validated.tests,
        testFiles: [], unitDoc: null, unitDocPath: null,
        summary: validated.summary, error: validated.error, resultPath,
        coverage: null, coveragePath: null,
        exitCode: outcome.exitCode, timedOut: outcome.timedOut, durationMs: outcome.durationMs,
        stdoutTail: tail(outcome.stdout), stderrTail: tail(outcome.stderr),
        stdoutLogPath: outcome.stdoutLog, stderrLogPath: outcome.stderrLog,
        worktreeRemoved: worktree ? run.worktreeRemoved : false,
        regression: run.regression,
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The regression result could not be recorded.',
        error: errorMessage(error),
      })
    }
  }

  findRuntime() {
    const runtime = findRuntimePaths()
    this.runtime = runtime
    return runtime
  }

  runCommand(command, cwd, env, timeoutMs, options = {}) {
    return new Promise((resolvePromise) => {
      const isWindows = process.platform === 'win32'
      const started = Date.now()
      const stdout = capture(LOG_CAPTURE)
      const stderr = capture(LOG_CAPTURE)
      let child
      let settled = false
      let timedOut = false
      let timer
      let hardTimer
      let exitTimer
      const finish = (result) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (hardTimer) clearTimeout(hardTimer)
        if (exitTimer) clearTimeout(exitTimer)
        if (this.activeChild === child) this.activeChild = null
        resolvePromise({
          code: result.code ?? null, signal: result.signal ?? null, spawnError: result.spawnError ?? null,
          timedOut, stdout: stdout.read(), stderr: stderr.read(), durationMs: Date.now() - started,
        })
      }
      try {
        // Node builds the platform shell invocation and quotes the command correctly for cmd.exe.
        // The args form bypasses the shell for scripts that already have a fixed argv.
        child = Array.isArray(options.args)
          ? spawn(command, options.args, { cwd, env, shell: false, windowsHide: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] })
          : spawn(command, { cwd, env, shell: true, windowsHide: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (error) {
        resolvePromise({ code: null, signal: null, spawnError: errorMessage(error), timedOut: false, stdout: '', stderr: '', durationMs: 0 })
        return
      }
      this.activeChild = child
      child.stdout.on('data', chunk => stdout.append(String(chunk)))
      child.stderr.on('data', chunk => stderr.append(String(chunk)))
      child.on('error', error => finish({ spawnError: errorMessage(error) }))
      child.on('exit', (code, signal) => {
        if (!options.resolveOnExit) return
        // A loader may start a long-lived service. On Windows the service can
        // inherit the launcher's stdout/stderr pipe handles, so Node's `close`
        // event waits for the service even after the loader itself exits. The
        // loader's own output has already been produced; give the pipes a short
        // chance to drain, then settle on the loader's exit code.
        exitTimer = setTimeout(() => finish({ code, signal }), 1000)
        if (exitTimer.unref) exitTimer.unref()
      })
      child.on('close', (code, signal) => finish({ code, signal }))
      timer = setTimeout(() => {
        timedOut = true
        killTree(child)
        hardTimer = setTimeout(() => finish({ code: null, signal: 'SIGKILL' }), 15_000)
        if (hardTimer.unref) hardTimer.unref()
      }, timeoutMs)
      if (timer.unref) timer.unref()
    })
  }

  /* ---------------------------------------------------------------- reports */

  reportMarkdown(run) {
    const reportName = suiteReportName(run.type)
    const mode = run.type === 'project_map'
      ? 'build the project map'
      : run.type === 'bootstrap'
      ? (run.mode === 'generate' ? 'generate the project-loader script' : 'run the saved project-loader script')
      : run.type === 'api_e2e' || run.type === 'browser_e2e' || run.type === 'benchmark'
      ? run.mode === 'generate'
        ? (run.inline
            ? `generate ${reportName} tests in the current conversation`
            : run.trigger === 'change'
              ? `generate ${reportName} tests in a new conversation after local code changes`
              : `generate ${reportName} tests in a new conversation`)
        : `run the ${reportName} command`
      : run.type === 'integration'
      ? run.mode === 'generate'
        ? (run.inline
            ? 'generate integration tests in the current conversation'
            : run.trigger === 'change'
              ? 'generate integration tests in a new conversation after local code changes'
              : 'generate integration tests in a new conversation')
        : 'run the integration-test command'
      : run.type === 'regression'
      ? run.mode === 'generate'
        ? (run.inline ? 'generate regression tests in the current conversation' : 'generate regression tests in a new conversation')
        : run.mode === 'record'
          ? 'record regression fixtures'
          : run.mode === 'refresh'
            ? 'refresh regression expectations'
            : 'run the regression replay command'
      : run.mode === 'generate'
        ? (run.inline
            ? 'generate unit tests in the current conversation'
            : run.trigger === 'change'
              ? 'generate unit tests in a new conversation after local code changes'
              : 'generate unit tests in a new conversation')
        : 'run the unit-test command'
    const lines = [
      `# Auto testing run ${run.id}`, '',
      `- Status: **${run.status}**`,
      `- Mode: ${mode}`,
      `- Trigger: ${run.trigger}`,
      `- Project: ${run.project?.name ?? deriveProjectName(run.project ?? {})}`,
      `- Repository: ${run.project?.repo || '(local project)'}`,
      `- Directory: ${run.project?.directory ?? ''}`,
      `- Created: ${run.createdAt ?? ''}`,
      `- Started: ${run.startedAt ?? ''}`,
      `- Finished: ${run.finishedAt ?? ''}`,
    ]
    if (run.pr) {
      lines.push(`- Pull request: [#${run.pr.number}](${run.pr.url}) — \`${run.pr.headSha}\``)
      if (run.worktreePath) lines.push(`- PR worktree: \`${run.worktreePath}\`${run.worktreeRemoved ? ' (removed after the run)' : ''}`)
    }
    if (run.sessionId) lines.push(`- Conversation: \`${run.sessionId}\``)
    if (run.command) lines.push(`- Command: \`${run.command}\``)
    if (run.type !== 'unit') lines.push(`- Suite type: ${run.type}`)
    if (run.mode === 'generate' && (run.type === 'integration' || run.type === 'api_e2e' || run.type === 'browser_e2e' || run.type === 'benchmark')) {
      lines.push(`- Host reran the ${run.type === 'integration' ? 'integration' : reportName} command: ${run.hostVerified ? 'yes' : 'no'}`)
    }
    if (run.tests) lines.push(`- Tests: ${run.tests.passed} passed, ${run.tests.failed} failed, ${run.tests.total} total`)
    if (run.durationMs !== undefined) lines.push(`- Duration: ${Math.round(Number(run.durationMs) / 1000)}s`)
    if (run.exitCode !== null && run.exitCode !== undefined) lines.push(`- Exit code: ${run.exitCode}${run.timedOut ? ' (timed out)' : ''}`)
    lines.push('', '## Summary', '', run.summary || run.error || '(none)', '')
    if (run.error) lines.push('## Error', '', '```text', run.error, '```', '')
    if (run.projectMap) {
      lines.push(
        '## Project map',
        '',
        `- Map: \`${run.projectMap.path}\``,
        `- Modules: ${run.projectMap.moduleCount}`,
        `- Code areas: ${run.projectMap.areaCount}`,
        `- Module/area mapping gaps: ${run.projectMap.gapCount}`,
        `- Generated: ${run.projectMap.generatedAt}`,
        `- Hash: \`${run.projectMap.hash}\``,
        ...(run.projectMap.artifactPath ? [`- Artifact: \`${run.projectMap.artifactPath}\``] : []),
        '',
      )
    }
    if (run.plan) {
      lines.push(`## ${suiteReportHeading(run.type)} plan`, '')
      lines.push(`- Plan: \`${run.plan}\`${run.planPath ? ` (${run.planPath})` : ''}`)
      if (run.planHash) lines.push(`- Plan hash: \`${run.planHash}\``)
      if (run.planCoverage) {
        const unit = run.type === 'benchmark' ? 'metrics' : 'scenarios'
        lines.push(`- ${unit[0].toUpperCase()}${unit.slice(1)}: ${run.planCoverage.reported}/${run.planCoverage.planned} reported`)
        if (run.planCoverage.missing?.length) lines.push(`- Missing ${unit}: ${run.planCoverage.missing.join(', ')}`)
        if (run.planCoverage.failed?.length) lines.push(`- Failed ${unit}: ${run.planCoverage.failed.join(', ')}`)
        if (run.planCoverage.skipped?.length) lines.push(`- Skipped ${unit}: ${run.planCoverage.skipped.join(', ')}`)
      }
      lines.push('')
    }
    if (run.scenarios?.length) {
      lines.push(`## ${suiteReportHeading(run.type)} scenarios`, '', '| Scenario | Status | Evidence |', '|---|---|---|')
      for (const scenario of run.scenarios) {
        lines.push(`| \`${scenario.id}\` | ${scenario.status} | ${(scenario.evidence ?? []).join('; ').replace(/\|/g, '\\|')} |`)
      }
      lines.push('')
    }
    if (run.benchmark?.metrics?.length) {
      lines.push('## Benchmark metrics', '', '| Metric | Value | Budget | Result |', '|---|---|---|---|')
      for (const metric of run.benchmark.metrics) {
        const budget = metric.budget === undefined ? '—' : `${metric.comparison ?? ''} ${metric.budget} ${metric.unit ?? ''}`.trim()
        lines.push(`| \`${metric.id}\` | ${metric.value} ${metric.unit ?? ''} | ${budget} | ${metric.passed === true ? 'passed' : metric.passed === false ? 'failed' : 'reported'} |`)
      }
      lines.push('')
    }
    if (run.type === 'regression' && run.regression) {
      const regression = run.regression
      lines.push('## Regression scope', '')
      lines.push(`- Command kind: ${regression.commandKind ?? run.mode}`)
      lines.push(`- Full replay: ${regression.full === false ? 'no' : 'yes'}`)
      if (regression.reason) lines.push(`- Selection reason: ${regression.reason}`)
      lines.push(`- Audit: ${regression.auditMode ?? 'unknown'}`)
      if (Array.isArray(regression.selected) && regression.selected.length) {
        lines.push('', '### Selected tests', '')
        for (const test of regression.selected) lines.push(`- \`${test}\``)
      }
      if (Array.isArray(regression.capabilities) && regression.capabilities.length) {
        lines.push('', '### Affected capabilities', '')
        for (const capability of regression.capabilities) lines.push(`- ${capability}`)
      }
      if (Array.isArray(regression.unknown) && regression.unknown.length) {
        lines.push('', '### Unmapped changes', '')
        for (const file of regression.unknown) lines.push(`- \`${file}\``)
      }
      if (Array.isArray(regression.fixtureChanges) && regression.fixtureChanges.length) {
        lines.push('', '### Fixture changes', '')
        for (const change of regression.fixtureChanges) lines.push(`- ${change.status}: \`${change.path}\``)
      }
      if (Array.isArray(regression.unexpectedChanges) && regression.unexpectedChanges.length) {
        lines.push('', '### Unexpected file changes', '')
        for (const change of regression.unexpectedChanges) lines.push(`- ${change.status}: \`${change.path}\``)
      }
      if (regression.selectionError) lines.push('', `- Selection fallback detail: ${regression.selectionError}`)
      lines.push('')
    }
    if (run.coverage) {
      const coverage = run.coverage
      lines.push('## Coverage', '')
      lines.push(`- Format: ${coverage.format}`)
      lines.push(`- Report: \`${coverage.report}\``)
      if (coverage.lines) lines.push(`- Line coverage: ${coverage.percent}% (${coverage.lines.covered}/${coverage.lines.total})`)
      if (coverage.statements) lines.push(`- Statements: ${coverage.statements.percent}% (${coverage.statements.covered}/${coverage.statements.total})`)
      if (coverage.branches) lines.push(`- Branches: ${coverage.branches.percent}% (${coverage.branches.covered}/${coverage.branches.total})`)
      if (coverage.functions) lines.push(`- Functions: ${coverage.functions.percent}% (${coverage.functions.covered}/${coverage.functions.total})`)
      if (coverage.threshold > 0) {
        lines.push(`- Gate: **${coverage.passed ? 'passed' : 'failed'}** — at least ${coverage.threshold}% of lines${coverage.perFile ? ' per file' : ''}`)
      } else {
        lines.push('- Gate: not enforced (threshold 0)')
      }
      if (coverage.failedFileCount) {
        lines.push('', '### Files below threshold', '')
        for (const item of coverage.failedFiles.slice(0, 20)) lines.push(`- \`${item.file}\`: ${item.percent}%`)
        if (coverage.failedFileCount > 20) lines.push(`- … and ${coverage.failedFileCount - 20} more`)
      }
      if (coverage.uncoveredCount) {
        lines.push('', `### Uncovered locations (${coverage.uncoveredCount})`, '')
        for (const item of coverage.uncovered.slice(0, 100)) {
          lines.push(`- \`${item.file}:${item.line}:${item.column}\` uncovered ${item.kind}`)
        }
        if (coverage.uncoveredCount > 100) lines.push(`- … and ${coverage.uncoveredCount - 100} more`)
      }
      lines.push('')
    }
    if (run.changeFiles?.length) {
      lines.push('## Local source changes', '')
      for (const change of run.changeFiles) lines.push(`- ${change.status}: \`${change.path}\``)
      lines.push('')
    }
    if (run.codeFlow?.length) {
      lines.push('## Code flow', '')
      for (const step of run.codeFlow) lines.push(`- ${step}`)
      lines.push('')
    }
    if (run.testFiles?.length) {
      lines.push('## Test files', '')
      for (const file of run.testFiles) lines.push(`- \`${file}\``)
      lines.push('')
    }
    if (run.harnessFiles?.length) {
      lines.push(`## ${suiteReportHeading(run.type)} harness`, '')
      for (const file of run.harnessFiles) lines.push(`- \`${file}\``)
      lines.push('')
    }
    if (run.unitDoc) lines.push('## Unit test document', '', `- \`${run.unitDoc}\`${run.unitDocPath ? ` (${run.unitDocPath})` : ''}`, '')
    if (run.integrationDoc) lines.push('## Integration test document', '', `- \`${run.integrationDoc}\`${run.integrationDocPath ? ` (${run.integrationDocPath})` : ''}`, '')
    if (run.suiteDoc) lines.push(`## ${suiteReportHeading(run.type)} test document`, '', `- \`${run.suiteDoc}\`${run.suiteDocPath ? ` (${run.suiteDocPath})` : ''}`, '')
    if (run.stdoutTail) lines.push('## Standard output (tail)', '', '```text', run.stdoutTail, '```', '')
    if (run.stderrTail) lines.push('## Standard error (tail)', '', '```text', run.stderrTail, '```', '')
    return `${lines.join('\n')}\n`
  }
}
