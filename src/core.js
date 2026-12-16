/** Pure helpers shared by the Host plugin, the Client API and the unit tests. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, posix, relative, resolve, win32 } from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  DEFAULT_REGRESSION,
  detectRegressionSettings,
  normalizeRegressionSettings,
} from './regression.js'

export const PLUGIN_NAME = 'auto-testing'
export const TOOL_NAME = 'auto_testing'
export const SESSION_PREFIX = 'auto-testing-'
export const RUN_LIMIT = 60
export const TERMINAL_STATUSES = new Set(['passed', 'failed', 'error', 'cancelled', 'skipped'])
export const RUN_STATUSES = ['queued', 'running', 'passed', 'failed', 'error', 'cancelled', 'skipped']
export const DEFAULT_PR_INTERVAL_SECONDS = 60
export const MIN_PR_INTERVAL_SECONDS = 15
export const MAX_PR_INTERVAL_SECONDS = 3600
export const DEFAULT_CODE_INTERVAL_SECONDS = 300
export const MIN_CODE_INTERVAL_SECONDS = 60
export const MAX_CODE_INTERVAL_SECONDS = 24 * 60 * 60
export const STATE_VERSION = 3
export const DEFAULT_COVERAGE = Object.freeze({
  enabled: false,
  command: '',
  report: '',
  threshold: 0,
  perFile: false,
})

/** Files or directories that identify a conversation workspace as a software project. */
export const PROJECT_MARKERS = [
  '.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'requirements-dev.txt',
  'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
  'gradlew', 'setup.py', 'setup.cfg', 'Pipfile', 'Gemfile', 'Rakefile', 'composer.json', 'mix.exs',
  'Package.swift', 'CMakeLists.txt', 'Makefile', 'build.sbt', 'pubspec.yaml', 'project.clj', 'deps.edn',
]

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/
const REPO_PATTERN = /^[A-Za-z0-9._-]+$/

/** Short, collision-resistant identity used for a run and its conversation. */
export function newRunId(prefix = 'run') {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
}

/** Short, collision-resistant identity for a registered project. */
export function newProjectId() {
  return newRunId('project')
}

/**
 * Normalize a GitHub repository link or `owner/name` spelling.
 * Only github.com and one repository path segment are accepted.
 */
export function parseRepo(input) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Enter a GitHub repository such as https://github.com/owner/name')
  let text = input.trim().replace(/^git\+/, '')
  let owner
  let name
  if (/^https?:\/\//i.test(text)) {
    let url
    try { url = new URL(text) } catch { throw new Error('The GitHub link is not a valid URL') }
    if (!['github.com', 'www.github.com'].includes(url.hostname.toLowerCase())) throw new Error('Only github.com repositories are supported')
    const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean).map(part => decodeURIComponent(part))
    if (parts.length !== 2) throw new Error('Use the repository root link, for example https://github.com/owner/name')
    ;[owner, name] = parts
  } else if (/^(?:git@github\.com:|ssh:\/\/git@github\.com\/)/i.test(text)) {
    const match = text.match(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i)
    if (!match) throw new Error('The SSH GitHub link must name one repository')
    owner = match[1]
    name = match[2]
  } else {
    const match = text.match(/^([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/)
    if (!match) throw new Error('Enter a GitHub link or owner/name')
    owner = match[1]
    name = match[2]
  }
  name = name.replace(/\.git$/i, '')
  if (!OWNER_PATTERN.test(owner)) throw new Error(`Invalid GitHub owner: ${owner}`)
  if (!REPO_PATTERN.test(name) || name === '.' || name === '..') throw new Error(`Invalid repository name: ${name}`)
  return { repo: `${owner}/${name}`, url: `https://github.com/${owner}/${name}`, owner, name }
}

/** Validate and normalize an absolute local directory. */
export function normalizeDirectory(input, { check = true } = {}) {
  if (typeof input !== 'string') throw new Error('Enter the project\'s local directory')
  let text = input.trim()
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('\'') && text.endsWith('\'')))) text = text.slice(1, -1)
  if (!text) throw new Error('Enter the project\'s local directory')
  if (text.includes('\0')) throw new Error('The local directory contains an invalid character')
  if (process.platform === 'win32' ? !/^(?:[A-Za-z]:[\\/]|\\\\)/.test(text) : !isAbsolute(text)) {
    throw new Error('The local directory must be an absolute path')
  }
  const directory = resolve(text)
  if (check) {
    let info
    try { info = statSync(directory) } catch { throw new Error(`The local directory does not exist: ${directory}`) }
    if (!info.isDirectory()) throw new Error(`The local directory is not a folder: ${directory}`)
  }
  return directory
}

/** Compare two absolute paths using the file system's case rules. */
export function directoriesEqual(left, right) {
  try {
    const a = normalizeDirectory(left, { check: false })
    const b = normalizeDirectory(right, { check: false })
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
  } catch {
    return false
  }
}

/** Whether `child` is `parent` itself or a directory below it. */
export function directoryContains(parent, child) {
  try {
    let p = normalizeDirectory(parent, { check: false })
    let c = normalizeDirectory(child, { check: false })
    if (process.platform === 'win32') { p = p.toLowerCase(); c = c.toLowerCase() }
    const rel = relative(p, c)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  } catch {
    return false
  }
}

/** Whether an existing directory carries the markers of a software project. */
export function looksLikeProjectDirectory(input) {
  try {
    const directory = normalizeDirectory(input, { check: false })
    if (!statSync(directory).isDirectory()) return false
    if (PROJECT_MARKERS.some(marker => existsSync(join(directory, marker)))) return true
    return readdirSync(directory).some(name => /\.(?:sln|csproj|fsproj|vbproj)$/i.test(name))
  } catch {
    return false
  }
}

/** Human-readable project label: local folder name first, repository name second. */
export function deriveProjectName(input = {}) {
  const directory = typeof input.directory === 'string' ? input.directory.trim() : ''
  if (directory) {
    const parts = directory.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean)
    const folder = parts.at(-1) ?? ''
    if (folder && !/^[A-Za-z]:$/.test(folder)) return folder.slice(0, 120)
  }
  const repo = typeof input.repo === 'string' ? input.repo.trim() : ''
  if (repo) {
    try { return parseRepo(repo).name.slice(0, 120) } catch { /* Fall through to the default name. */ }
  }
  return 'local-project'
}

/** Empty PR tracking record for one project. */
export function emptyPrTracking(repo = '') {
  return { repo, initialized: false, seen: {}, lastCheckAt: null, lastError: null, lastOpenCount: 0 }
}

function coverageDefaults() {
  return { ...DEFAULT_COVERAGE }
}

/** Validate optional coverage gate settings from the sidebar, API or tool. */
export function normalizeCoverageSettings(input) {
  if (input === undefined || input === null) return coverageDefaults()
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('coverage must be an object')
  const allowed = new Set(['enabled', 'command', 'report', 'threshold', 'perFile'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new Error(`Unknown coverage setting: ${key}`)
  }
  const enabled = input.enabled === undefined ? false : input.enabled
  if (typeof enabled !== 'boolean') throw new Error('coverage.enabled must be true or false')
  let command = input.command === undefined ? '' : input.command
  if (typeof command !== 'string') throw new Error('coverage.command must be a string')
  command = command.trim()
  if (command.length > 4000) throw new Error('coverage.command is limited to 4000 characters')
  if (command.includes('\0')) throw new Error('coverage.command contains an invalid character')
  let report = input.report === undefined ? '' : input.report
  if (typeof report !== 'string') throw new Error('coverage.report must be a string')
  report = report.trim()
  if (report.length > 2000) throw new Error('coverage.report is limited to 2000 characters')
  if (report.includes('\0')) throw new Error('coverage.report contains an invalid character')
  if (report && (isAbsolute(report) || /^[A-Za-z]:[\\/]/.test(report) || report.split(/[\\/]/).includes('..'))) {
    throw new Error('coverage.report must be a relative path inside the project directory')
  }
  const thresholdInput = input.threshold === undefined ? 0 : input.threshold
  if (typeof thresholdInput !== 'number' || !Number.isFinite(thresholdInput) || thresholdInput < 0 || thresholdInput > 100) {
    throw new Error('coverage.threshold must be a number from 0 to 100')
  }
  const threshold = Math.round(thresholdInput * 100) / 100
  const perFile = input.perFile === undefined ? false : input.perFile
  if (typeof perFile !== 'boolean') throw new Error('coverage.perFile must be true or false')
  return { enabled, command, report, threshold, perFile }
}

function sanitizeCoverageSettings(input) {
  try { return normalizeCoverageSettings(input) } catch { return coverageDefaults() }
}

function regressionDefaults() {
  return { ...DEFAULT_REGRESSION, fixtureDirs: [] }
}

function sanitizeRegressionSettings(input, directory = '') {
  try {
    if (input === undefined) {
      if (!directory) return regressionDefaults()
      return normalizeRegressionSettings(detectRegressionSettings(directory))
    }
    return normalizeRegressionSettings(input)
  } catch {
    return regressionDefaults()
  }
}

function sanitizeRegressionState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { verifiedAt: null, verifiedCommand: '', lastRunId: null, lastStatus: null, lastRunAt: null, lastMode: null }
  }
  return {
    verifiedAt: typeof value.verifiedAt === 'string' && value.verifiedAt ? value.verifiedAt : null,
    verifiedCommand: typeof value.verifiedCommand === 'string' ? value.verifiedCommand : '',
    lastRunId: typeof value.lastRunId === 'string' && value.lastRunId ? value.lastRunId : null,
    lastStatus: typeof value.lastStatus === 'string' && RUN_STATUSES.includes(value.lastStatus) ? value.lastStatus : null,
    lastRunAt: typeof value.lastRunAt === 'string' && value.lastRunAt ? value.lastRunAt : null,
    lastMode: ['generate', 'verify', 'record', 'refresh'].includes(value.lastMode) ? value.lastMode : null,
  }
}

/** Accept project settings from the sidebar or the Host API. */
export function normalizeProject(input, { checkFs = true } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Project settings must be an object')
  const rawRepo = input.repo ?? input.url
  if (rawRepo !== undefined && typeof rawRepo !== 'string') throw new Error('repo must be a string')
  const repoText = typeof rawRepo === 'string' ? rawRepo.trim() : ''
  const repoInfo = repoText ? parseRepo(repoText) : { repo: '', url: '' }
  const directory = normalizeDirectory(input.directory ?? '', { check: checkFs })
  if (input.testCommand !== undefined && typeof input.testCommand !== 'string') throw new Error('testCommand must be a string')
  const testCommand = (input.testCommand ?? '').trim()
  if (testCommand.length > 4000) throw new Error('testCommand is limited to 4000 characters')
  if (testCommand.includes('\0')) throw new Error('testCommand contains an invalid character')
  if (input.integrationCommand !== undefined && typeof input.integrationCommand !== 'string') {
    throw new Error('integrationCommand must be a string')
  }
  const integrationCommand = (input.integrationCommand ?? '').trim()
  if (integrationCommand.length > 4000) throw new Error('integrationCommand is limited to 4000 characters')
  if (integrationCommand.includes('\0')) throw new Error('integrationCommand contains an invalid character')
  const rawWatch = input.prWatch ?? {}
  if (!rawWatch || typeof rawWatch !== 'object' || Array.isArray(rawWatch)) throw new Error('prWatch must be an object')
  if (rawWatch.enabled !== undefined && typeof rawWatch.enabled !== 'boolean') throw new Error('prWatch.enabled must be true or false')
  if (rawWatch.intervalSeconds !== undefined && (!Number.isInteger(rawWatch.intervalSeconds)
    || rawWatch.intervalSeconds < MIN_PR_INTERVAL_SECONDS || rawWatch.intervalSeconds > MAX_PR_INTERVAL_SECONDS)) {
    throw new Error(`prWatch.intervalSeconds must be an integer from ${MIN_PR_INTERVAL_SECONDS} to ${MAX_PR_INTERVAL_SECONDS}`)
  }
  const rawCodeWatch = input.codeWatch ?? {}
  const codeWatch = typeof rawCodeWatch === 'boolean' ? { enabled: rawCodeWatch } : rawCodeWatch
  if (!codeWatch || typeof codeWatch !== 'object' || Array.isArray(codeWatch)) throw new Error('codeWatch must be an object')
  if (codeWatch.enabled !== undefined && typeof codeWatch.enabled !== 'boolean') throw new Error('codeWatch.enabled must be true or false')
  if (codeWatch.intervalSeconds !== undefined && (!Number.isInteger(codeWatch.intervalSeconds)
    || codeWatch.intervalSeconds < MIN_CODE_INTERVAL_SECONDS || codeWatch.intervalSeconds > MAX_CODE_INTERVAL_SECONDS)) {
    throw new Error(`codeWatch.intervalSeconds must be an integer from ${MIN_CODE_INTERVAL_SECONDS} to ${MAX_CODE_INTERVAL_SECONDS}`)
  }
  if (input.codeIntervalMinutes !== undefined && (!Number.isInteger(input.codeIntervalMinutes)
    || input.codeIntervalMinutes < 1 || input.codeIntervalMinutes > 1440)) {
    throw new Error('codeIntervalMinutes must be an integer from 1 to 1440')
  }
  const regression = normalizeRegressionSettings(
    input.regression === undefined ? detectRegressionSettings(directory) : input.regression,
  )
  return {
    repo: repoInfo.repo,
    repoUrl: repoInfo.url,
    directory,
    testCommand,
    integrationCommand,
    prWatch: {
      enabled: !!repoInfo.repo && (rawWatch.enabled ?? true),
      intervalSeconds: rawWatch.intervalSeconds ?? DEFAULT_PR_INTERVAL_SECONDS,
    },
    codeWatch: {
      enabled: codeWatch.enabled ?? false,
      intervalSeconds: input.codeIntervalMinutes !== undefined
        ? input.codeIntervalMinutes * 60
        : (codeWatch.intervalSeconds ?? DEFAULT_CODE_INTERVAL_SECONDS),
    },
    coverage: normalizeCoverageSettings(input.coverage),
    regression,
  }
}

/** Stable public representation stored with a run and returned by the API. */
export function publicProject(project) {
  if (!project || typeof project !== 'object') throw new Error('Project settings must be an object')
  const repoText = typeof project.repo === 'string' ? project.repo.trim() : ''
  const parsed = repoText ? parseRepo(repoText) : null
  return {
    id: typeof project.id === 'string' && project.id ? project.id : null,
    name: typeof project.name === 'string' && project.name.trim() ? project.name.trim() : deriveProjectName(project),
    repo: parsed?.repo ?? '',
    repoUrl: parsed?.url ?? '',
    directory: project.directory,
    testCommand: project.testCommand ?? '',
    integrationCommand: project.integrationCommand ?? '',
    local: !parsed,
    prWatch: {
      enabled: !!parsed && (project.prWatch?.enabled ?? true),
      intervalSeconds: project.prWatch?.intervalSeconds ?? DEFAULT_PR_INTERVAL_SECONDS,
    },
    codeWatch: {
      enabled: project.codeWatch?.enabled === true,
      intervalSeconds: Number.isInteger(project.codeWatch?.intervalSeconds)
        && project.codeWatch.intervalSeconds >= MIN_CODE_INTERVAL_SECONDS
        && project.codeWatch.intervalSeconds <= MAX_CODE_INTERVAL_SECONDS
        ? project.codeWatch.intervalSeconds
        : DEFAULT_CODE_INTERVAL_SECONDS,
    },
    coverage: sanitizeCoverageSettings(project.coverage),
    regression: sanitizeRegressionSettings(project.regression, project.directory),
    regressionState: sanitizeRegressionState(project.regressionState),
  }
}

/** Empty persisted state. */
export function emptyState() {
  return {
    version: STATE_VERSION,
    projectRevision: 0,
    selectedProjectId: null,
    projects: [],
    runs: [],
    activeRunId: null,
  }
}

function sanitizePrTracking(value, repo = '') {
  const base = emptyPrTracking(repo)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base
  const seen = {}
  if (value.seen && typeof value.seen === 'object' && !Array.isArray(value.seen)) {
    for (const [number, sha] of Object.entries(value.seen)) {
      if (typeof sha === 'string' && sha) seen[number] = sha
    }
  }
  return {
    repo,
    initialized: value.initialized === true,
    seen,
    lastCheckAt: typeof value.lastCheckAt === 'string' ? value.lastCheckAt : null,
    lastError: typeof value.lastError === 'string' ? value.lastError : null,
    lastOpenCount: Number.isInteger(value.lastOpenCount) && value.lastOpenCount >= 0 ? value.lastOpenCount : 0,
  }
}

function sanitizeProjectRecord(value, pr, now) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  let directory = ''
  if (typeof value.directory === 'string' && value.directory.trim()) {
    try { directory = normalizeDirectory(value.directory, { check: false }) } catch { return null }
  } else {
    return null
  }
  let repo = ''
  let repoUrl = ''
  const repoText = typeof value.repo === 'string' ? value.repo.trim() : ''
  if (repoText) {
    try {
      const parsed = parseRepo(repoText)
      repo = parsed.repo
      repoUrl = parsed.url
    } catch {
      repo = ''
      repoUrl = ''
    }
  }
  const rawWatch = value.prWatch && typeof value.prWatch === 'object' && !Array.isArray(value.prWatch)
    ? value.prWatch
    : {}
  const intervalSeconds = Number.isInteger(rawWatch.intervalSeconds)
    && rawWatch.intervalSeconds >= MIN_PR_INTERVAL_SECONDS
    && rawWatch.intervalSeconds <= MAX_PR_INTERVAL_SECONDS
    ? rawWatch.intervalSeconds
    : DEFAULT_PR_INTERVAL_SECONDS
  const rawCodeWatch = value.codeWatch && typeof value.codeWatch === 'object' && !Array.isArray(value.codeWatch)
    ? value.codeWatch
    : {}
  const codeIntervalSeconds = Number.isInteger(rawCodeWatch.intervalSeconds)
    && rawCodeWatch.intervalSeconds >= MIN_CODE_INTERVAL_SECONDS
    && rawCodeWatch.intervalSeconds <= MAX_CODE_INTERVAL_SECONDS
    ? rawCodeWatch.intervalSeconds
    : DEFAULT_CODE_INTERVAL_SECONDS
  const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim().slice(0, 160) : newProjectId()
  const name = typeof value.name === 'string' && value.name.trim()
    ? value.name.trim().slice(0, 120)
    : deriveProjectName({ repo, directory })
  return {
    id,
    name,
    repo,
    repoUrl,
    directory,
    testCommand: typeof value.testCommand === 'string' ? value.testCommand.slice(0, 4000) : '',
    integrationCommand: typeof value.integrationCommand === 'string' ? value.integrationCommand.slice(0, 4000) : '',
    coverage: sanitizeCoverageSettings(value.coverage),
    regression: sanitizeRegressionSettings(value.regression, directory),
    regressionState: sanitizeRegressionState(value.regressionState),
    prWatch: {
      enabled: !!repo && rawWatch.enabled !== false,
      intervalSeconds,
    },
    pr: sanitizePrTracking(pr, repo),
    codeWatch: {
      enabled: rawCodeWatch.enabled === true,
      intervalSeconds: codeIntervalSeconds,
      initialized: rawCodeWatch.initialized === true,
      lastCheckAt: typeof rawCodeWatch.lastCheckAt === 'string' ? rawCodeWatch.lastCheckAt : null,
      lastError: typeof rawCodeWatch.lastError === 'string' ? rawCodeWatch.lastError : null,
      lastChangeAt: typeof rawCodeWatch.lastChangeAt === 'string' ? rawCodeWatch.lastChangeAt : null,
    },
    createdAt: typeof value.createdAt === 'string' && value.createdAt ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === 'string' && value.updatedAt
      ? value.updatedAt
      : (typeof value.createdAt === 'string' && value.createdAt ? value.createdAt : now),
  }
}

function matchProjectRecord(projects, directory, repo = '') {
  if (directory) {
    const byDirectory = projects.find(project => directoriesEqual(project.directory, directory))
    if (byDirectory) return byDirectory
  }
  if (repo) {
    const normalized = (() => {
      try { return parseRepo(repo).repo } catch { return '' }
    })()
    if (normalized) {
      const byRepo = projects.find(project => project.repo === normalized)
      if (byRepo) return byRepo
    }
  }
  return null
}

/**
 * Bring loaded state up to the multi-project shape. Legacy state carried one
 * `project` and one `pr` record; runs already held project snapshots, so those
 * old snapshots are the best source for separate projects.
 */
export function migrateState(value) {
  const now = new Date().toISOString()
  const base = emptyState()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base
  const rawRuns = Array.isArray(value.runs) ? value.runs : []
  const projects = []
  let selected = null

  if (Array.isArray(value.projects)) {
    for (const raw of value.projects) {
      const project = sanitizeProjectRecord(raw, raw?.pr, now)
      if (!project) continue
      if (projects.some(item => item.id === project.id)) project.id = newProjectId()
      projects.push(project)
    }
    selected = projects.find(project => project.id === value.selectedProjectId) ?? projects[0] ?? null
  } else {
    const legacy = sanitizeProjectRecord(value.project, value.pr, now)
    if (legacy) {
      projects.push(legacy)
      selected = legacy
    }
    for (const run of rawRuns) {
      const source = run?.project
      if (!source?.directory) continue
      if (projects.some(project => directoriesEqual(project.directory, source.directory))) continue
      const project = sanitizeProjectRecord(source, null, now)
      if (project) projects.push(project)
    }
    if (!selected && projects.length) selected = projects[0]
  }

  const runs = rawRuns
  for (const run of runs) {
    if (!run || typeof run !== 'object' || Array.isArray(run)) continue
    const current = typeof run.projectId === 'string' && projects.some(project => project.id === run.projectId)
      ? projects.find(project => project.id === run.projectId)
      : matchProjectRecord(projects, run.project?.directory, run.project?.repo)
    if (!current) continue
    // Mutate in place so the queue, watchers, and tests keep valid run references
    // when the store saves and re-sanitizes the state.
    run.projectId = current.id
    if (run.project && typeof run.project === 'object') {
      if (run.project.id === undefined) run.project.id = current.id
      if (run.project.name === undefined) run.project.name = current.name
      if (run.project.local === undefined) run.project.local = !current.repo
    }
  }

  return {
    ...base,
    projectRevision: Number.isFinite(Number(value.projectRevision)) ? Number(value.projectRevision) : 0,
    selectedProjectId: selected?.id ?? null,
    projects,
    runs,
    activeRunId: typeof value.activeRunId === 'string' ? value.activeRunId : null,
  }
}

function dedupe(items) {
  return [...new Set(items.filter(Boolean))]
}

/**
 * Locate the Node and Python runtimes bundled with DSH so local test commands can use them
 * even when the Host's PATH does not. Returns executable paths and directories to prepend.
 */
export function findRuntimePaths({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const paths = []
  const result = { node: null, python: null, paths }
  const roots = dedupe([
    env.DSH_HOME ? join(env.DSH_HOME, 'dsh-runtimes') : null,
    join(home, '.dsh', 'dsh-runtimes'),
  ])
  for (const root of roots) {
    let runtimes
    try { runtimes = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()) } catch { continue }
    for (const runtime of runtimes) {
      const deps = join(root, runtime.name, 'dependencies')
      const nodeDir = join(deps, 'node', 'bin')
      const node = join(nodeDir, platform === 'win32' ? 'node.exe' : 'node')
      if (existsSync(node)) {
        result.node ??= node
        paths.push(nodeDir)
      }
      const pythonDirs = [join(deps, 'python'), join(deps, 'python', 'bin')]
      const python = platform === 'win32'
        ? [join(deps, 'python', 'python.exe')].find(existsSync)
        : [join(deps, 'python', 'bin', 'python3'), join(deps, 'python', 'bin', 'python')].find(existsSync)
      if (python) {
        result.python ??= python
        paths.push(...pythonDirs.filter(existsSync))
        const scripts = join(pythonDirs[0], 'Scripts')
        if (existsSync(scripts)) paths.push(scripts)
      }
    }
  }
  result.paths = dedupe(paths)
  return result
}

/** Copy an environment with extra directories placed first on the platform PATH key. */
export function withExtraPath(env, extraPaths, platform = process.platform) {
  const result = { ...env }
  const key = platform === 'win32'
    ? (Object.keys(result).find(name => name.toLowerCase() === 'path') ?? 'Path')
    : 'PATH'
  const current = result[key] ?? ''
  const separator = platform === 'win32' ? ';' : ':'
  result[key] = dedupe([...extraPaths, ...String(current).split(separator)]).join(separator)
  return result
}

function hasFile(directory, names) {
  return names.some(name => existsSync(join(directory, name)))
}

/**
 * Discover a unit-test command from the project itself. A package.json test script is run
 * directly so a local verification does not require npm/pnpm on PATH.
 */
export function detectTestCommand(directory) {
  const packageFile = join(directory, 'package.json')
  if (existsSync(packageFile)) {
    let pkg
    try { pkg = JSON.parse(readFileSync(packageFile, 'utf8')) } catch { pkg = undefined }
    if (pkg && typeof pkg === 'object') {
      const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
      for (const key of ['test:unit', 'test']) {
        if (typeof scripts[key] === 'string' && scripts[key].trim()) {
          return { command: scripts[key].trim(), source: `package.json scripts.${key}` }
        }
      }
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
      if (hasFile(directory, ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mjs', 'vitest.config.mts', 'vitest.config.cjs'])
        || deps.vitest) return { command: 'vitest run', source: 'vitest' }
      if (hasFile(directory, ['jest.config.ts', 'jest.config.js', 'jest.config.mjs', 'jest.config.cjs'])
        || deps.jest) return { command: 'jest', source: 'jest' }
    }
  }
  const pyproject = join(directory, 'pyproject.toml')
  if (hasFile(directory, ['pytest.ini', 'tox.ini', 'setup.cfg'])
    || (existsSync(pyproject) && /\[tool\.pytest/.test(readFileSync(pyproject, 'utf8')))) {
    return { command: 'python -m pytest -q', source: existsSync(pyproject) && /\[tool\.pytest/.test(readFileSync(pyproject, 'utf8')) ? 'pyproject.toml' : 'pytest configuration' }
  }
  if (existsSync(join(directory, 'go.mod'))) return { command: 'go test ./...', source: 'go.mod' }
  if (existsSync(join(directory, 'Cargo.toml'))) return { command: 'cargo test', source: 'Cargo.toml' }
  return null
}

function hasDirectory(directory, ...parts) {
  try {
    return statSync(join(directory, ...parts)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Discover an integration-test command from explicit project scripts or a
 * conventional integration-test directory. Integration tests usually need a
 * more specific runner than the unit suite, so only strong signals are used.
 */
export function detectIntegrationTestCommand(directory) {
  const packageFile = join(directory, 'package.json')
  let packageJson = null
  if (existsSync(packageFile)) {
    try { packageJson = JSON.parse(readFileSync(packageFile, 'utf8')) } catch { packageJson = null }
  }
  const scripts = packageJson && typeof packageJson.scripts === 'object' && !Array.isArray(packageJson.scripts)
    ? packageJson.scripts
    : {}
  for (const key of ['test:integration', 'integration', 'test:int']) {
    if (typeof scripts[key] === 'string' && scripts[key].trim()) {
      return { command: scripts[key].trim(), source: `package.json scripts.${key}` }
    }
  }
  if (packageJson && typeof packageJson === 'object') {
    const deps = { ...(packageJson.dependencies ?? {}), ...(packageJson.devDependencies ?? {}) }
    if (hasDirectory(directory, 'tests', 'integration')
      && (hasFile(directory, ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mjs', 'vitest.config.mts', 'vitest.config.cjs']) || deps.vitest)) {
      return { command: 'vitest run tests/integration', source: 'vitest integration directory' }
    }
  }
  const pyproject = join(directory, 'pyproject.toml')
  if (hasDirectory(directory, 'tests', 'integration')
    && (hasFile(directory, ['pytest.ini', 'tox.ini', 'setup.cfg'])
      || (existsSync(pyproject) && /\[tool\.pytest/.test(readFileSync(pyproject, 'utf8'))))) {
    return { command: 'python -m pytest -q tests/integration', source: 'pytest integration directory' }
  }
  return null
}

function nonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0 ? value : undefined
}

/**
 * Validate the structured result a session or the Host writes for a run.
 * `requireCounts` and `requireUnitDoc` are set for agent-authored generate runs.
 */
export function validateTestResult(value, {
  requireCounts = false, requireUnitDoc = false, allowSkipped = false,
  allowRegression = false, testLabel = 'unit',
} = {}) {
  let data = value
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { throw new Error('The result is not valid JSON') }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The result must be a JSON object')
  const allowedStatuses = allowSkipped ? ['passed', 'failed', 'skipped'] : ['passed', 'failed']
  if (!allowedStatuses.includes(data.status)) {
    throw new Error(allowSkipped
      ? 'The result status must be "passed", "failed", or "skipped"'
      : 'The result status must be "passed" or "failed"')
  }
  const skipped = data.status === 'skipped'
  const command = typeof data.command === 'string' ? data.command.trim() : ''
  if (!skipped && !command) throw new Error('The result must include the command that was run')
  let tests = null
  if (data.tests !== undefined && data.tests !== null) {
    if (typeof data.tests !== 'object' || Array.isArray(data.tests)) throw new Error('tests must be an object')
    const passed = nonNegativeInteger(data.tests.passed)
    const failed = nonNegativeInteger(data.tests.failed)
    if (passed === undefined || failed === undefined) throw new Error('tests.passed and tests.failed must be non-negative integers')
    const total = data.tests.total === undefined ? passed + failed : nonNegativeInteger(data.tests.total)
    if (total === undefined || total < passed + failed) throw new Error('tests.total must be an integer at least tests.passed + tests.failed')
    tests = { passed, failed, total }
  } else if (requireCounts && !skipped) {
    throw new Error('The result must include tests.passed, tests.failed and tests.total')
  }
  if (requireCounts && !skipped && tests && tests.total === 0 && data.status === 'passed') {
    throw new Error(`A passing run must include at least one ${testLabel} test`)
  }
  if (tests && data.status === 'passed' && tests.failed > 0) throw new Error('A passing result cannot include failed tests')
  if (requireCounts && data.status === 'passed' && tests.total !== tests.passed) throw new Error('A passing result must report tests.total equal to tests.passed')
  const unitDoc = typeof data.unitDoc === 'string' ? data.unitDoc.trim() : ''
  if (requireUnitDoc && !skipped && !unitDoc) throw new Error(`The result must name the ${testLabel} test document in unitDoc`)
  const testFiles = data.testFiles === undefined ? [] : data.testFiles
  if (!Array.isArray(testFiles) || testFiles.some(item => typeof item !== 'string' || !item.trim())) throw new Error('testFiles must be an array of paths')
  const error = typeof data.error === 'string' ? data.error.trim() : ''
  if (data.status === 'failed' && !(tests && tests.failed > 0) && !error) throw new Error('A failed result must report failed tests or an error')
  const summary = typeof data.summary === 'string' && data.summary.trim()
    ? data.summary.trim().slice(0, 4000)
    : data.status === 'passed'
      ? `${testLabel[0].toUpperCase()}${testLabel.slice(1)} tests passed`
      : data.status === 'skipped'
        ? `No feature change needs ${testLabel} tests`
        : `${testLabel[0].toUpperCase()}${testLabel.slice(1)} tests failed`
  const codeFlow = data.codeFlow === undefined ? [] : data.codeFlow
  if (!Array.isArray(codeFlow) || codeFlow.some(item => typeof item !== 'string')) throw new Error('codeFlow must be an array of strings')
  let regression
  if (data.regression !== undefined) {
    if (!allowRegression) throw new Error('regression settings are only accepted for regression runs')
    regression = normalizeRegressionSettings(data.regression)
  }
  return {
    status: data.status,
    command,
    tests,
    testFiles: testFiles.slice(0, 200).map(item => item.trim()),
    unitDoc,
    summary,
    error: error.slice(0, 4000),
    codeFlow: codeFlow.slice(0, 100).map(item => item.trim()).filter(Boolean),
    ...(regression === undefined ? {} : { regression }),
  }
}

function counts(passed, failed, skipped = 0, total) {
  const p = Number(passed)
  const f = Number(failed)
  const s = Number(skipped) || 0
  const declared = Number(total)
  return { passed: p, failed: f, total: Number.isFinite(declared) && declared >= p + f + s ? declared : p + f + s }
}

/** Best-effort parsing of counts from common test-runner output; returns null when unknown. */
export function parseTestCounts(output) {
  const text = String(output ?? '')
  // Node 22's default TAP reporter prints "# tests"; newer spec-style output prints "ℹ tests".
  const node = text.match(/^(?:#|ℹ)\s+tests\s+(\d+)\s*$/m)
  if (node) {
    const pass = text.match(/^(?:#|ℹ)\s+pass\s+(\d+)\s*$/m)
    const fail = text.match(/^(?:#|ℹ)\s+fail\s+(\d+)\s*$/m)
    const skipped = text.match(/^(?:#|ℹ)\s+skipped\s+(\d+)\s*$/m)
    return counts(pass?.[1] ?? 0, fail?.[1] ?? 0, skipped?.[1] ?? 0, node[1])
  }
  const jest = text.match(/^Tests:\s*(.+)$/m)
  if (jest) {
    const passed = jest[1].match(/(\d+)\s+passed/)
    const failed = jest[1].match(/(\d+)\s+failed/)
    const total = jest[1].match(/(\d+)\s+total/)
    if (passed || failed || total) return counts(passed?.[1] ?? 0, failed?.[1] ?? 0, 0, total?.[1])
  }
  const vitest = text.match(/^\s*Tests\s+(.+)$/m)
  if (vitest) {
    const passed = vitest[1].match(/(\d+)\s+passed/)
    const failed = vitest[1].match(/(\d+)\s+failed/)
    const skipped = vitest[1].match(/(\d+)\s+skipped/)
    if (passed || failed) return counts(passed?.[1] ?? 0, failed?.[1] ?? 0, skipped?.[1] ?? 0)
  }
  const pytest = text.match(/(?:^|\n)[^\n]*\b(\d+)\s+passed\b([^\n]*)/)
  if (pytest) {
    const failed = pytest[2].match(/(\d+)\s+failed/)
    const skipped = pytest[2].match(/(\d+)\s+skipped/)
    return counts(pytest[1], failed?.[1] ?? 0, skipped?.[1] ?? 0)
  }
  const mocha = text.match(/(\d+)\s+passing/)
  if (mocha) {
    const failing = text.match(/(\d+)\s+failing/)
    return counts(mocha[1], failing?.[1] ?? 0)
  }
  return null
}

/**
 * Advance PR tracking. The first successful check establishes a baseline without running;
 * later head changes trigger, and a closed/reopened PR triggers again because it leaves `seen`.
 */
export function stepPrTracking(previous, prs) {
  const prev = previous && typeof previous === 'object' ? previous : {}
  const initialized = prev.initialized === true
  const open = new Map()
  for (const pr of prs) open.set(String(pr.number), pr)
  const seen = {}
  const newPrs = []
  for (const [number, pr] of open) {
    if (!initialized) seen[number] = pr.headSha
    else {
      if (prev.seen?.[number] !== pr.headSha) newPrs.push(pr)
      seen[number] = pr.headSha
    }
  }
  return {
    tracking: { initialized: true, seen, lastOpenCount: open.size },
    newPrs,
    baseline: !initialized,
  }
}

/** Resolve a documented path inside a project, rejecting escape through `..` or an absolute path. */
export function resolveInside(root, file) {
  if (typeof file !== 'string' || !file.trim()) throw new Error('A path is required')
  const absolute = resolve(root, file)
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`The path leaves the project directory: ${file}`)
  return absolute
}

export function isTerminal(run) {
  return !!run && TERMINAL_STATUSES.has(run.status)
}

/**
 * Prompt for an agent session that adds and runs unit tests, then writes the test document.
 * `inline` marks a follow-up delivered into the user's existing conversation.
 * `allowSkip` is used by conversations opened for detected local code changes.
 */
export function buildGeneratePrompt({
  project, run, stateDir, focus = '', runtime = {}, platform = process.platform, configCommand = '',
  resultFile = '', inline = false, changeSummary = '', allowSkip = false,
}) {
  const coverage = project.coverage && typeof project.coverage === 'object' ? project.coverage : null
  const coverageEnabled = coverage?.enabled === true
  const coverageCommand = coverageEnabled && typeof coverage.command === 'string' ? coverage.command.trim() : ''
  const preferredCommand = configCommand || project.testCommand || ''
  const artifactsDir = join(stateDir, 'runs', run.id)
  const resultPath = resultFile || join(artifactsDir, 'result.json')
  const lines = []
  lines.push('You are the Auto testing unit-test agent. Work only on unit tests for the project described below.')
  if (inline) {
    lines.push('')
    lines.push('This task is a follow-up in the user\'s existing conversation, queued by the auto_testing tool. Continue in this conversation; do not create, fork, or open another conversation. Proceed directly with the work below.')
  }
  if (allowSkip) {
    lines.push('')
    lines.push('This task was triggered by local source changes. First decide whether the change set adds, modifies, or deletes a feature that needs unit tests. If it does not, use the skipped result described in step 6 and stop.')
  }
  lines.push('')
  lines.push('## Project')
  lines.push(`- Project: ${project.name || deriveProjectName(project)}`)
  if (project.repoUrl) lines.push(`- Repository: ${project.repoUrl}`)
  else lines.push('- Repository: none (local project). Do not attempt any GitHub, remote fetch, push, or pull-request operation.')
  lines.push(`- Local working directory: ${project.directory}`)
  lines.push(`- Working tree: the local directory itself, including uncommitted changes. Do not switch branches or create a worktree.`)
  lines.push(`- Operating system: ${platform}`)
  lines.push(`- Requested focus (may be empty): ${focus?.trim() || '(the current local changes and the behaviour most recently developed)'}`)
  if (preferredCommand) lines.push(`- Preferred test command from the sidebar: ${preferredCommand}`)
  if (coverageEnabled) {
    if (coverageCommand) lines.push(`- Coverage command: ${coverageCommand}`)
    lines.push(`- Coverage gate: ${coverage.threshold > 0 ? `minimum ${coverage.threshold}% of lines${coverage.perFile ? ' per file' : ''}` : 'record only (threshold 0)'}; report path: ${coverage.report || '(auto-detected)'}`)
  }
  lines.push('')
  if (changeSummary) {
    lines.push('## Local source changes')
    lines.push(changeSummary.trim())
    lines.push('')
  }
  lines.push('## Your job')
  if (allowSkip) {
    lines.push('0. Review the local code changes above. If they are only refactoring, comments, formatting, generated files, documentation, or other changes that do not add, modify, or delete a user-visible or public feature needing new tests, write a skipped result in step 6 and stop. When in doubt, add focused tests for the changed behaviour.')
  }
  lines.push('1. Read the project README, requirement/design documents, manifests, existing tests, and the code that implements the requested feature or, for a code-change task, the changed behaviour. Trace the real code flow: entry point, call path, inputs, outputs, branches, errors, and side effects.')
  lines.push('2. Identify the unit-testable behaviour and the important edge cases. Reuse the project\'s test framework and conventions. If no framework exists, use the platform\'s standard runner (for example node:test, Python unittest/pytest) without adding an unneeded dependency.')
  lines.push('3. Add or extend focused, deterministic unit tests for the requested feature or changed behaviour and its critical edge cases. Tests must assert behaviour through public or stable interfaces, not assert that source text contains a string. Use temporary files/directories for filesystem tests and restore any global state you change. Do not use real network services, live APIs, browsers, timers that make the test slow, or random data without a fixed seed.')
  lines.push('4. Run the unit tests and record the exact command, pass/fail counts and any skipped tests. Use the actual output; do not invent numbers. If a test cannot run in this environment, report the blocker instead of claiming success.')
  lines.push('   If the request asks for coverage, or the project already has a coverage command, run that coverage command with the tests and record the coverage percentage, the command, and the important uncovered areas in the test document and the result summary. Do not add a coverage dependency unless the project already provides one; if coverage cannot run, say so.')
  if (coverageEnabled) {
    lines.push('   The host coverage gate is enabled for this run. Run the coverage command so it writes a machine-readable report that the host can parse: coverage/coverage-final.json or coverage/coverage-summary.json (Istanbul), coverage.json (coverage.py), coverage/lcov.info, or lcov.info. If coverage.report is configured, write the report there. Write a fresh report during this run; a report that already existed before the run is not accepted. If the project cannot produce one without adding a dependency, report the blocker in result.json instead of inventing coverage numbers. The host reads the report and enforces the threshold; do not add a coverage object to result.json.')
  }
  lines.push('5. Write or update the test document `docs/testing/unit-tests.md` (keep an existing equivalent document if the project already has one and preserve useful content). Write it in the project\'s documentation language; if that is unclear, use Chinese. It must include:')
  lines.push('   - the test scope and how it maps to the requirements/feature;')
  lines.push('   - a code-flow section that walks from entry point to the tested behaviour, naming files and symbols;')
  lines.push('   - a table of test cases and edge cases;')
  lines.push('   - the exact run command, latest result, counts, and gaps/risks.')
  lines.push('6. Write the structured result to the absolute path below after the final test run. Use UTF-8 JSON with this shape:')
  lines.push('```json')
  lines.push('{ "status": "passed", "command": "the exact command you ran", "tests": { "passed": 0, "failed": 0, "total": 0 }, "testFiles": ["test/file.test.mjs"], "unitDoc": "docs/testing/unit-tests.md", "summary": "one short paragraph", "codeFlow": ["entry -> ..."] }')
  lines.push('```')
  lines.push('`status` is "passed" only when the unit test command exited successfully with at least one test and no failed tests. Use "failed" when tests fail, and include `"error"` with the reason when the run is blocked by a production bug, missing tool, or other blocker. The path in `unitDoc` must stay inside the project. `command` must be the real command, not a placeholder.')
  if (allowSkip) {
    lines.push('For this code-change task, if the change set does not add, modify, or delete a feature that needs new tests, do not add or change tests or the test document, and write a skipped result such as:')
    lines.push('```json')
    lines.push('{ "status": "skipped", "summary": "one short paragraph explaining why no feature change needs tests", "error": "" }')
    lines.push('```')
    lines.push('A skipped result may omit `command`, `tests`, `unitDoc`, `testFiles`, and `codeFlow`.')
  }
  lines.push('Write `summary` in the same language as the test document (and the final reply). Keep test file paths and the command literal.')
  lines.push('')
  lines.push('## Rules')
  lines.push('- Only add or change tests, test support, and test documentation. Do not change production code merely to make a test pass. If you find a production bug, keep the failing test, report it in the result and test document, and set status to "failed".')
  if (allowSkip) lines.push('- When writing a skipped result, do not add or change tests or the test document.')
  if (inline) lines.push('- This task runs in the user\'s current conversation. Do not create, fork, or open another conversation, and do not switch workspaces.')
  lines.push('- Do not commit, push, create a PR, reset, rebase, or change git configuration. Leave the working tree changes for review.')
  lines.push('- Do not install packages from the network unless the project already requires it and it is available. Do not modify lockfiles, CI, or unrelated files.')
  lines.push('- This run is unit tests only. Do not add combination, API end-to-end, session snapshot, browser end-to-end, or performance tests. Do not call the auto_testing tool from this conversation.')
  lines.push('- If the user-supplied focus names a feature that cannot be found, report that clearly rather than writing unrelated tests.')
  lines.push('')
  lines.push('## Host facts')
  lines.push(`- Run id: ${run.id}`)
  lines.push(`- Run artifacts directory: ${artifactsDir}`)
  lines.push(`- Result file to write last: ${resultPath}`)
  if (inline) lines.push('- The result file above is inside the current conversation workspace. Do not write it under the host run artifacts directory.')
  if (runtime.node) {
    const runtimePath = platform === 'win32' ? win32 : posix
    lines.push(`- Node.js executable on this host: ${runtime.node}. If \`node\` is not on PATH, prepend its directory to PATH for the command, for example the PowerShell phrase: $env:Path = "${runtimePath.dirname(runtime.node)};$env:Path"; then run the tests.`)
  }
  if (runtime.python) lines.push(`- Python executable on this host: ${runtime.python}.`)
  lines.push('- DSH shell tools are available. Check the real operating system before choosing command syntax; do not assume a POSIX shell on Windows.')
  lines.push('')
  lines.push('When you are done, reply in the test document\'s language with a short summary naming the test files, the test command and result, and the test document path. If you wrote a skipped result, reply with the reason instead. Do not present assumptions as verified facts.')
  return lines.join('\n')
}

/**
 * Prompt for an agent session that adds integration tests: it first writes a
 * plan naming the real entry, replaced boundaries and observable scenarios,
 * then implements the shared harness, tests, document and structured result.
 */
export function buildIntegrationPrompt({
  project, run, stateDir, focus = '', runtime = {}, platform = process.platform,
  resultFile = '', inline = false,
}) {
  const artifactsDir = join(stateDir, 'runs', run.id)
  const resultPath = resultFile || join(artifactsDir, 'result.json')
  const preferredCommand = typeof project.integrationCommand === 'string' ? project.integrationCommand.trim() : ''
  const lines = []
  lines.push('You are the Auto testing integration-test agent. Work only on integration tests for the project described below.')
  if (inline) {
    lines.push('')
    lines.push('This task is a follow-up in the user\'s existing conversation, queued by the auto_testing tool. Continue in this conversation; do not create, fork, or open another conversation. Proceed directly with the work below.')
  }
  lines.push('')
  lines.push('## Project')
  lines.push(`- Project: ${project.name || deriveProjectName(project)}`)
  if (project.repoUrl) lines.push(`- Repository: ${project.repoUrl}`)
  else lines.push('- Repository: none (local project). Do not attempt any GitHub, remote fetch, push, or pull-request operation.')
  lines.push(`- Local working directory: ${project.directory}`)
  lines.push('- Working tree: the local directory itself, including uncommitted changes. Do not switch branches or create a worktree.')
  lines.push(`- Operating system: ${platform}`)
  lines.push(`- Requested focus (may be empty): ${focus?.trim() || '(the project\'s integration seams and recently developed behaviour)'}`)
  lines.push(`- Preferred integration test command from the sidebar: ${preferredCommand || '(not configured; discover or propose one)'}`)
  lines.push('- Integration tests exercise collaboration between real modules, services or dependencies. Unit tests are a separate suite and are not part of this task.')
  lines.push('')
  lines.push('## Your job')
  lines.push('1. Read the project README, requirement/design documents, manifests, existing tests, test support helpers, and the public entry points (CLI, HTTP server, worker, public API, or DSH profile). Follow the project\'s existing test layout and conventions; local AGENTS.md rules take precedence.')
  lines.push('2. Write a machine-readable integration plan before writing tests. Prefer `tests/integration/plan.json`, but use an existing integration test directory when the project already has one. The plan must use this shape:')
  lines.push('```json')
  lines.push('{ "version": 1, "suite": "integration", "entry": { "kind": "cli|http|worker|dsh-profile|library", "public": true, "boot": "how the real public entry starts" }, "boundaries": [{ "name": "llm", "replace": "scripted adapter", "via": "the project test configuration that swaps it" }], "harness": ["tests/integration/support/..."], "scenarios": [{ "id": "int-<stable-id>", "setup": "isolated fixture and seed data", "action": "real operation through the public entry", "oracle": "externally observable expected result", "evidence": ["process exit code", "database row", "file content"] }], "command": "the command that runs these integration tests" }')
  lines.push('```')
  lines.push('   - `entry` must name how the real public entry starts. Do not replace it with a hand-built collection of internal modules.');
  lines.push('   - `boundaries` must name only external or nondeterministic boundaries you replace (for example an LLM, network API, clock or third-party service). Keep internal modules, registries, persistence and wiring real.');
  lines.push('   - `scenarios` must be non-empty and every scenario must name an oracle and at least one externally observable piece of evidence.');
  lines.push('   - Every scenario id must be unique and stable across reruns.');
  lines.push('3. Create or reuse one shared integration harness. It must boot the real entry through its public interface, use the project\'s existing test framework, and replace only the boundaries listed in the plan. Use test configuration or adapters, not module-internal mocks.')
  lines.push('4. Add integration tests for every planned scenario. Put the scenario id in each test title so failures are traceable. Assert actual responses, exit codes, persisted rows, files, emitted events or other external state; do not assert only log text or that no exception was thrown. Tests must be repeatable: allocate temporary directories, random/free ports and isolated databases, wait for readiness events instead of fixed sleeps, and dispose resources in teardown.')
  lines.push('5. Run the integration command, fix only the new tests/harness, and record the real command, counts and result. The Host will independently rerun the same command after you finish, so do not fake a pass.')
  lines.push('6. Write or update the integration test document `docs/testing/integration-tests.md` (keep an existing equivalent document if the project already has one and preserve useful content). Write it in the project\'s documentation language; if that is unclear, use Chinese. It must include:')
  lines.push('   - the integration scope and how it maps to the project requirements;')
  lines.push('   - the real entry point, boundaries replaced and boundaries intentionally kept real;')
  lines.push('   - a table of scenarios with their oracles and evidence;')
  lines.push('   - the exact run command, latest result, counts, and gaps/risks.')
  lines.push('7. Write the structured result to the absolute path below after the final test run. Use UTF-8 JSON with this shape:')
  lines.push('```json')
  lines.push('{ "status": "passed", "command": "the exact integration command you ran", "tests": { "passed": 0, "failed": 0, "total": 0 }, "testFiles": ["tests/integration/test_flow.py"], "integrationDoc": "docs/testing/integration-tests.md", "plan": "tests/integration/plan.json", "scenarios": [{ "id": "int-...", "status": "passed", "evidence": ["the evidence actually observed"] }], "summary": "one short paragraph", "codeFlow": ["entry -> ..."] }')
  lines.push('```')
  lines.push('`status` is "passed" only when the command exited successfully, every planned scenario passed, and every passed scenario has observed evidence. Use "failed" when a test fails, and include `"error"` with the reason when the run is blocked by a production bug, missing service or other blocker. The paths in `plan`, `integrationDoc` and `testFiles` must stay inside the project. `command` must be the real command, not a placeholder. `tests` may be omitted when the command does not print a test count; the scenario rows and command exit code are still required.')
  lines.push('Write `summary` in the same language as the test document (and the final reply). Keep test file paths and the command literal.')
  lines.push('')
  lines.push('## Rules')
  lines.push('- Only add or change integration tests, test support, test configuration and test documentation. Do not change production code merely to make a test pass. If you find a production bug, keep the failing test, report it in the result and test document, and set status to "failed".')
  if (inline) lines.push('- This task runs in the user\'s current conversation. Do not create, fork, or open another conversation, and do not switch workspaces.')
  lines.push('- Do not commit, push, create a PR, reset, rebase, or change git configuration. Leave the working tree changes for review.')
  lines.push('- Do not install packages or start external services from the network unless the project already requires them and they are available. Do not modify lockfiles, CI, or unrelated files.')
  lines.push('- This run is integration tests only. Do not add unit, API e2e, session snapshot, browser end-to-end, or performance suites. Do not call the auto_testing tool from this conversation.')
  lines.push('- Do not treat an integration test as a unit test by importing and mocking internal modules. Use the public entry and real wiring described in the plan.')
  lines.push('- If the user-supplied focus names a feature that cannot be found, report that clearly rather than writing unrelated tests.')
  lines.push('')
  lines.push('## Host facts')
  lines.push(`- Run id: ${run.id}`)
  lines.push(`- Run artifacts directory: ${artifactsDir}`)
  lines.push(`- Result file to write last: ${resultPath}`)
  if (inline) lines.push('- The result file above is inside the current conversation workspace. Do not write it under the host run artifacts directory.')
  if (runtime.node) {
    const runtimePath = platform === 'win32' ? win32 : posix
    lines.push(`- Node.js executable on this host: ${runtime.node}. If \`node\` is not on PATH, prepend its directory to PATH for the command, for example the PowerShell phrase: $env:Path = "${runtimePath.dirname(runtime.node)};$env:Path"; then run the tests.`)
  }
  if (runtime.python) lines.push(`- Python executable on this host: ${runtime.python}.`)
  lines.push('- DSH shell tools are available. Check the real operating system before choosing command syntax; do not assume a POSIX shell on Windows.')
  lines.push('')
  lines.push('When you are done, reply in the test document\'s language with a short summary naming the plan, integration tests, command/result and document. Do not present assumptions as verified facts.')
  return lines.join('\n')
}

/**
 * Prompt for an agent that builds or extends a deterministic regression suite.
 * The agent may author fixtures, but must not record live model/network output.
 */
export function buildRegressionGeneratePrompt({
  project, run, stateDir, focus = '', runtime = {}, platform = process.platform,
  resultFile = '', inline = false,
}) {
  const artifactsDir = join(stateDir, 'runs', run.id)
  const resultPath = resultFile || join(artifactsDir, 'result.json')
  const regression = project.regression && typeof project.regression === 'object' ? project.regression : {}
  const lines = []
  lines.push('You are the Auto testing regression-test agent. Work only on deterministic regression tests for the project described below.')
  if (inline) {
    lines.push('')
    lines.push('This task is a follow-up in the user\'s existing conversation, queued by the auto_testing tool. Continue in this conversation; do not create, fork, or open another conversation. Proceed directly with the work below.')
  }
  lines.push('')
  lines.push('## Project')
  lines.push(`- Project: ${project.name || deriveProjectName(project)}`)
  if (project.repoUrl) lines.push(`- Repository: ${project.repoUrl}`)
  else lines.push('- Repository: none (local project). Do not attempt any GitHub, remote fetch, push, or pull-request operation.')
  lines.push(`- Local working directory: ${project.directory}`)
  lines.push(`- Working tree: the local directory itself, including uncommitted changes. Do not switch branches or create a worktree.`)
  lines.push(`- Operating system: ${platform}`)
  lines.push(`- Requested focus (may be empty): ${focus?.trim() || '(core user-visible flows and the behaviour most recently developed)'}`)
  if (regression.replayCommand) lines.push(`- Existing regression replay command: ${regression.replayCommand}`)
  if (regression.recordCommand) lines.push(`- Existing regression record command: ${regression.recordCommand}`)
  if (regression.refreshCommand) lines.push(`- Existing regression refresh command: ${regression.refreshCommand}`)
  if (regression.selectCommand) lines.push(`- Existing selected-test command template: ${regression.selectCommand}`)
  if (Array.isArray(regression.fixtureDirs) && regression.fixtureDirs.length) {
    lines.push(`- Existing fixture directories: ${regression.fixtureDirs.join(', ')}`)
  }
  lines.push('')
  lines.push('## Your job')
  lines.push('1. Read the project README, architecture/design documents, manifests, existing tests, CI configuration, and the code for the requested focus. Identify the highest-value user-visible or public flows and their failure, cancellation, resume, and persistence edges.')
  lines.push('2. Prefer the project\'s existing deterministic regression suite and test framework. If a replay command exists, preserve it and extend the suite. If none exists, build the smallest usable harness in the project\'s test framework; do not introduce a new test dependency unless the project already uses it.')
  lines.push('3. The suite must have a clear separation of modes: a deterministic replay command that never calls a live API and never updates fixtures by default; an optional record command that may capture real output; and an optional refresh command that rebuilds derived expectations without a live model. Add or update only test-related scripts in package.json as needed, using the conventional names test:regression, test:regression:record, test:regression:refresh, and test:regression:selected. Do not run a record or refresh command during this task and do not commit, push, or create a PR.')
  lines.push('4. Follow the boundary discipline proven by recorded-session and HTTP-cassette tests: fix only the expensive or nondeterministic boundary (the model stream, HTTP transport, clock, or random source); keep the real entry path, validation, business logic, persistence, and tools running. A fixture should be both replay input and expected-output evidence where the framework allows it. Compare user-visible output, exit status, complete persisted state/events, and real workspace effects, not the assistant\'s self-report. A mutating scenario needs an independent expected-workspace oracle.')
  lines.push('5. Normalize only known volatile values (generated ids, timestamps, temporary paths, generated tokens), preserving relationships and unexpected fields. Never redact arbitrary user or tool text. Fixtures must be committed under the project, contain no credentials, and fail loudly when missing, invalid, orphaned, not fully consumed, or unexpectedly updated. Do not use auto-updating snapshots in the replay command. Error, cancellation, and hang cases that a live model cannot reproduce must be authored explicitly.')
  lines.push('6. Create or update the impact manifest `regression.manifest.json` at the project root. It must use version 1 and contain: a list of always-run core selectors; global triggers such as package.json, lockfiles, shared configuration, schema, or test harness files; optional ignored documentation paths; and capabilities with a stable id, project-relative source path globs, and test selectors (test file paths or runner filters). Every test selector must actually run under the configured selected-test command. Use test paths when the runner supports file filtering; otherwise use stable runner selectors and make the selected-test command accept them.')
  lines.push('7. Validate the suite by running the replay command and recording the exact command, counts, and result. Prove the failure path without leaving changes: temporarily alter one expected value or fixture, confirm the replay command exits non-zero, then restore it. Report that check in the test document and result summary. Do not leave any temporary fixture change behind.')
  lines.push('8. Write or update `docs/testing/regression-tests.md` in the project\'s documentation language. Include the covered capabilities and critical paths, the replay/record/refresh commands, fixture layout and update policy, the impact-manifest mapping, the boundary that is fixed, the failure path check, the latest real run result, and remaining gaps.')
  lines.push('9. Write the structured result to the absolute path below after the final replay run. Use UTF-8 JSON with this shape:')
  lines.push('```json')
  lines.push('{ "status": "passed", "command": "the exact replay command you ran", "tests": { "passed": 0, "failed": 0, "total": 0 }, "testFiles": ["tests/regression/example.test.ts"], "unitDoc": "docs/testing/regression-tests.md", "summary": "one short paragraph", "codeFlow": ["entry -> ..."], "regression": { "enabled": true, "replayCommand": "deterministic replay command", "recordCommand": "", "refreshCommand": "", "selectCommand": "command with {tests}", "fixtureDirs": ["tests/regression/fixtures"], "manifest": "regression.manifest.json", "runOnPr": true } }')
  lines.push('```')
  lines.push('`status` is "passed" only when the replay command exited successfully with at least one test and no failed tests. Use "failed" when a test fails and include `"error"` when a production bug, missing tool, or other blocker prevents a passing result. The `unitDoc` path must stay inside the project; it carries the regression test document path. `regression` describes the commands the host may configure for future runs if the project had no regression suite yet. Omit fields the project does not support, for example recordCommand when no live recording is needed. Do not claim a count you did not observe.')
  lines.push('Write `summary` in the same language as the test document (and the final reply). Keep test file paths and the command literal.')
  lines.push('')
  lines.push('## Rules')
  lines.push('- Only add or change tests, test support, fixtures, test documentation, the impact manifest, and test-script entries in package.json. Do not change production code merely to make a test pass. If you find a production bug, keep the failing test, report it in the result and test document, and set status to "failed".')
  lines.push('- Do not call real model or external paid APIs. Do not use credentials in fixtures. Do not run or automate a record/refresh command in this task.')
  lines.push('- Do not install packages from the network. Do not change lockfiles, CI, or unrelated files. Do not commit, push, create a PR, reset, rebase, or change git configuration.')
  if (inline) lines.push('- This task runs in the user\'s current conversation. Do not create, fork, or open another conversation, and do not switch workspaces.')
  lines.push('- Do not call the auto_testing tool from this conversation.')
  lines.push('- If the requested focus cannot be found, report that clearly rather than writing unrelated tests.')
  lines.push('')
  lines.push('## Host facts')
  lines.push(`- Run id: ${run.id}`)
  lines.push(`- Run artifacts directory: ${artifactsDir}`)
  lines.push(`- Result file to write last: ${resultPath}`)
  if (inline) lines.push('- The result file above is inside the current conversation workspace. Do not write it under the host run artifacts directory.')
  if (runtime.node) {
    const runtimePath = platform === 'win32' ? win32 : posix
    lines.push(`- Node.js executable on this host: ${runtime.node}. If \`node\` is not on PATH, prepend its directory to PATH for the command, for example the PowerShell phrase: $env:Path = "${runtimePath.dirname(runtime.node)};$env:Path"; then run the tests.`)
  }
  if (runtime.python) lines.push(`- Python executable on this host: ${runtime.python}.`)
  lines.push('- DSH shell tools are available. Check the real operating system before choosing command syntax; do not assume a POSIX shell on Windows.')
  lines.push('')
  lines.push('When you are done, reply in the test document\'s language with a short summary naming the critical paths, the test files, the replay command and result, and the test document path. Do not present assumptions as verified facts.')
  return lines.join('\n')
}

/** Stable message id used to find the queued inline task in conversation events. */
export function followupMessageId(runId) {
  return `auto-testing:${runId}`
}

/**
 * Message delivered through DSH's Agent.followup API. Its producer source marks
 * it as automation rather than text typed by the user; unknown source kinds are
 * part of the message-source contract and are rendered as opaque context.
 */
export function inlineFollowupMessage(runId, prompt) {
  return {
    id: followupMessageId(runId),
    role: 'user',
    content: [{ type: 'text', text: prompt }],
    source: { kind: 'auto-testing', form: 'relay' },
  }
}
