/** Regression suite settings, discovery, impact manifests and PR test selection. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

export const REGRESSION_MANIFEST_VERSION = 1

/** Settings for a deterministic, read-only regression suite. */
export const DEFAULT_REGRESSION = Object.freeze({
  enabled: false,
  replayCommand: '',
  recordCommand: '',
  refreshCommand: '',
  selectCommand: '',
  fixtureDirs: [],
  manifest: 'regression.manifest.json',
  runOnPr: true,
})

const MAX_COMMAND = 4000
const MAX_PATH = 2000
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const FIXTURE_CANDIDATES = [
  'snapshots',
  'tests/snapshots',
  'test/snapshots',
  'tests/__snapshots__',
  'test/__snapshots__',
  '__snapshots__',
  'tests/fixtures/recordings',
  'test/fixtures/recordings',
  'fixtures/recordings',
  'tests/regression/fixtures',
  'test/regression/fixtures',
]

function text(value, label, { max = MAX_COMMAND, required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${label} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const clean = value.trim()
  if (clean.length > max) throw new Error(`${label} is limited to ${max} characters`)
  if (clean.includes('\0')) throw new Error(`${label} contains an invalid character`)
  if (required && !clean) throw new Error(`${label} is required`)
  return clean
}

function relativePath(value, label, { required = false, pattern = false } = {}) {
  const clean = text(value, label, { max: MAX_PATH, required })
  if (!clean) return ''
  if (isAbsolute(clean) || /^[A-Za-z]:[\\/]/.test(clean) || clean.startsWith('\\\\')) {
    throw new Error(`${label} must be a relative path inside the project directory`)
  }
  const trailingSlash = /[\\/]$/.test(clean)
  const normalized = clean.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (!normalized || normalized === '.' || normalized.split('/').includes('..')) {
    throw new Error(`${label} must stay inside the project directory`)
  }
  if (normalized.includes('\0')) throw new Error(`${label} contains an invalid character`)
  if (!pattern && /[{}[\]*?]/.test(normalized)) {
    throw new Error(`${label} must not contain glob characters`)
  }
  return pattern && trailingSlash ? `${normalized}/**` : normalized
}

function relativePattern(value, label) {
  return relativePath(value, label, { required: true, pattern: true })
}

function stringArray(value, label, { patterns = false, paths = false } = {}) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of strings`)
  const result = []
  for (const [index, item] of value.entries()) {
    if (typeof item !== 'string') throw new Error(`${label}[${index}] must be a string`)
    const clean = item.trim()
    if (!clean) throw new Error(`${label}[${index}] must not be empty`)
    if (paths) result.push(relativePath(clean, `${label}[${index}]`))
    else if (patterns) result.push(relativePattern(clean, `${label}[${index}]`))
    else {
      if (clean.length > 2000) throw new Error(`${label}[${index}] is limited to 2000 characters`)
      if (clean.includes('\0')) throw new Error(`${label}[${index}] contains an invalid character`)
      result.push(clean)
    }
  }
  return [...new Set(result)]
}

/**
 * Validate regression settings from a project file, the sidebar or a tool.
 * Commands may contain flags, but the selected command must declare where
 * the selected test list belongs.
 */
export function normalizeRegressionSettings(input) {
  const defaults = { ...DEFAULT_REGRESSION, fixtureDirs: [] }
  if (input === undefined || input === null) return defaults
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('regression must be an object')
  const allowed = new Set([
    'enabled', 'replayCommand', 'recordCommand', 'refreshCommand', 'selectCommand',
    'fixtureDirs', 'manifest', 'runOnPr',
  ])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new Error(`Unknown regression setting: ${key}`)
  }
  const enabled = input.enabled === undefined ? false : input.enabled
  if (typeof enabled !== 'boolean') throw new Error('regression.enabled must be true or false')
  const replayCommand = text(input.replayCommand, 'regression.replayCommand')
  const recordCommand = text(input.recordCommand, 'regression.recordCommand')
  const refreshCommand = text(input.refreshCommand, 'regression.refreshCommand')
  const selectCommand = text(input.selectCommand, 'regression.selectCommand')
  if (selectCommand && !selectCommand.includes('{tests}')) {
    throw new Error('regression.selectCommand must contain the {tests} placeholder')
  }
  if (enabled && !replayCommand) throw new Error('regression.replayCommand is required when regression is enabled')
  let rawFixtureDirs = input.fixtureDirs === undefined ? [] : input.fixtureDirs
  if (typeof rawFixtureDirs === 'string') {
    rawFixtureDirs = rawFixtureDirs.split(/[,\n]/).map(item => item.trim()).filter(Boolean)
  }
  const fixtureDirs = stringArray(rawFixtureDirs, 'regression.fixtureDirs', { paths: true })
  if ((recordCommand || refreshCommand) && fixtureDirs.length === 0) {
    throw new Error('regression.fixtureDirs is required when recordCommand or refreshCommand is configured')
  }
  const manifest = relativePath(input.manifest ?? DEFAULT_REGRESSION.manifest, 'regression.manifest')
  const runOnPr = input.runOnPr === undefined ? true : input.runOnPr
  if (typeof runOnPr !== 'boolean') throw new Error('regression.runOnPr must be true or false')
  return {
    enabled,
    replayCommand,
    recordCommand,
    refreshCommand,
    selectCommand,
    fixtureDirs,
    manifest,
    runOnPr,
  }
}

function findFixtureDirs(directory) {
  return FIXTURE_CANDIDATES.filter(relativeDir => {
    try { return statSync(join(directory, relativeDir)).isDirectory() } catch { return false }
  })
}

function selectionCommandFor(command) {
  // These runners accept file paths after their normal options. Projects with
  // a wrapper command stay full-suite until they declare an explicit template.
  if (/(?:^|[\\/ ])(?:vitest|jest)(?:\.cmd)?(?:\s|$)/i.test(command)
    || /\bnode\s+--test\b/i.test(command)
    || /\bpython(?:3)?\s+-m\s+pytest\b/i.test(command)
    || /(?:^|[\\/ ])pytest(?:\.exe)?(?:\s|$)/i.test(command)) {
    return `${command} {tests}`
  }
  return ''
}

function scriptCommandForPlatform(command, platform) {
  if (platform !== 'win32') return command
  let rest = command.trim()
  const assignments = []
  while (true) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(?:"([^"]*)"|'([^']*)'|(\S+))\s+/.exec(rest)
    if (!match) break
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    assignments.push(`${match[1]}=${value}`)
    rest = rest.slice(match[0].length)
  }
  if (!assignments.length) return command
  return `${assignments.map(value => `set "${value}"`).join(' && ')} && ${rest}`
}

/**
 * Conservatively discover an existing deterministic regression command.
 * Only explicit script names are considered; the ordinary `test`/`test:unit`
 * command is not treated as a regression suite.
 */
export function detectRegressionSettings(directory, { platform = process.platform } = {}) {
  let scripts = {}
  const packageFile = join(directory, 'package.json')
  if (existsSync(packageFile)) {
    try {
      const pkg = JSON.parse(readFileSync(packageFile, 'utf8'))
      if (pkg && typeof pkg === 'object' && pkg.scripts && typeof pkg.scripts === 'object') scripts = pkg.scripts
    } catch { /* Invalid manifests leave the feature disabled until the user configures it. */ }
  }
  let base = ''
  for (const key of ['test:regression', 'test:snapshot']) {
    if (typeof scripts[key] === 'string' && scripts[key].trim()) { base = key; break }
  }
  if (!base) return { ...DEFAULT_REGRESSION, fixtureDirs: [] }
  const replayCommand = scriptCommandForPlatform(scripts[base].trim(), platform)
  const fixtureDirs = findFixtureDirs(directory)
  const canMaintain = fixtureDirs.length > 0
  const record = canMaintain && typeof scripts[`${base}:record`] === 'string'
    ? scriptCommandForPlatform(scripts[`${base}:record`].trim(), platform)
    : ''
  const refresh = canMaintain && typeof scripts[`${base}:refresh`] === 'string'
    ? scriptCommandForPlatform(scripts[`${base}:refresh`].trim(), platform)
    : ''
  const selectCommand = selectionCommandFor(replayCommand)
  try {
    return normalizeRegressionSettings({
      enabled: true,
      replayCommand,
      recordCommand: record,
      refreshCommand: refresh,
      selectCommand,
      fixtureDirs,
      manifest: 'regression.manifest.json',
      runOnPr: true,
    })
  } catch {
    return { ...DEFAULT_REGRESSION, fixtureDirs: [] }
  }
}

function assertKnownKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`)
  const unknown = Object.keys(value).filter(key => !allowed.includes(key)).sort()
  if (unknown.length) throw new Error(`${label} has unknown field(s): ${unknown.join(', ')}`)
}

/** Validate one committed impact manifest used to select regression tests on PRs. */
export function validateRegressionManifest(value) {
  assertKnownKeys(value, ['version', 'alwaysRun', 'globalTriggers', 'ignore', 'capabilities', 'unknownChange'], 'regression manifest')
  if (value.version !== REGRESSION_MANIFEST_VERSION) {
    throw new Error(`regression manifest version must equal ${REGRESSION_MANIFEST_VERSION}`)
  }
  const unknownChange = value.unknownChange === undefined ? 'full' : value.unknownChange
  if (unknownChange !== 'full') throw new Error('regression manifest unknownChange must equal full')
  const alwaysRun = stringArray(value.alwaysRun, 'regression manifest alwaysRun')
  const globalTriggers = stringArray(value.globalTriggers, 'regression manifest globalTriggers', { patterns: true })
  const ignore = stringArray(value.ignore, 'regression manifest ignore', { patterns: true })
  if (!Array.isArray(value.capabilities)) throw new Error('regression manifest capabilities must be an array')
  const ids = new Set()
  const capabilities = value.capabilities.map((capability, index) => {
    assertKnownKeys(capability, ['id', 'description', 'paths', 'tests'], `regression manifest capabilities[${index}]`)
    if (typeof capability.id !== 'string' || !NAME_RE.test(capability.id)) {
      throw new Error(`regression manifest capabilities[${index}].id must be a lowercase identifier`)
    }
    if (ids.has(capability.id)) throw new Error(`duplicate regression capability: ${capability.id}`)
    ids.add(capability.id)
    const paths = stringArray(capability.paths, `regression manifest capabilities[${index}].paths`, { patterns: true })
    const tests = stringArray(capability.tests, `regression manifest capabilities[${index}].tests`)
    if (!paths.length) throw new Error(`regression capability ${capability.id} must declare at least one path`)
    if (!tests.length) throw new Error(`regression capability ${capability.id} must declare at least one test`)
    const description = capability.description === undefined
      ? undefined
      : text(capability.description, `regression manifest capabilities[${index}].description`, { max: 2000 })
    return {
      id: capability.id,
      ...(description === undefined ? {} : { description }),
      paths,
      tests,
    }
  })
  return { version: REGRESSION_MANIFEST_VERSION, alwaysRun, globalTriggers, ignore, capabilities, unknownChange }
}

/** Read a manifest from the project, returning a fallback reason instead of throwing. */
export function readRegressionManifest(directory, manifestPath = DEFAULT_REGRESSION.manifest) {
  const file = resolve(directory, manifestPath)
  const rel = relative(directory, file)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: 'the impact manifest leaves the project directory' }
  }
  if (!existsSync(file)) return { ok: false, error: `impact manifest not found: ${manifestPath}` }
  try {
    return { ok: true, manifest: validateRegressionManifest(JSON.parse(readFileSync(file, 'utf8'))) }
  } catch (error) {
    return { ok: false, error: `invalid impact manifest: ${error instanceof Error ? error.message : String(error)}` }
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Match one POSIX project path against the small glob dialect used by manifests. */
export function globMatches(filePath, pattern) {
  const path = String(filePath).replaceAll('\\', '/').replace(/^\.\//, '')
  let expression = ''
  const textPattern = String(pattern).replaceAll('\\', '/')
  for (let index = 0; index < textPattern.length; index++) {
    const char = textPattern[index]
    if (char === '*') {
      if (textPattern[index + 1] === '*') {
        if (textPattern[index + 2] === '/') {
          expression += '(?:.*/)?'
          index += 2
        } else {
          expression += '.*'
          index += 1
        }
      } else {
        expression += '[^/]*'
      }
    } else if (char === '?') {
      expression += '[^/]'
    } else {
      expression += escapeRegex(char)
    }
  }
  try { return new RegExp(`^${expression}$`).test(path) } catch { return false }
}

function globAny(filePath, patterns) {
  return patterns.some(pattern => globMatches(filePath, pattern))
}

function selectorMatches(filePath, selector) {
  if (globAny(filePath, [selector])) return true
  const prefix = selector.replace(/\/+$/, '')
  return filePath === prefix || filePath.startsWith(`${prefix}/`)
}

function normalizeChangedFiles(changedFiles) {
  if (!Array.isArray(changedFiles)) return null
  const result = []
  for (const item of changedFiles) {
    if (typeof item !== 'string' || !item.trim()) return null
    let path = item.trim().replaceAll('\\', '/').replace(/^\.\//, '')
    if (path.startsWith('/') || path.split('/').includes('..')) return null
    if (path) result.push(path)
  }
  return [...new Set(result)]
}

function fullPlan(reasonCode, reason, extra = {}) {
  return { mode: 'full', reasonCode, reason, selected: [], alwaysRun: [], capabilities: [], unknown: [], ...extra }
}

/**
 * Choose the PR regression scope. Unknown inputs, invalid manifests and missing
 * selection interfaces all fall back to the full replay command.
 */
export function selectRegressionPlan({ manifest, changedFiles, verified, selectCommand }) {
  if (!verified) return fullPlan('unverified', 'the full regression suite has not passed yet')
  if (typeof selectCommand !== 'string' || !selectCommand.trim()) {
    return fullPlan('no-select-command', 'no selected-test command is configured')
  }
  if (!manifest) return fullPlan('no-manifest', 'no valid impact manifest is available')
  const files = normalizeChangedFiles(changedFiles)
  if (files === null) return fullPlan('no-changed-files', 'the pull request changed-file list is unavailable')
  if (!files.length) return fullPlan('no-changed-files', 'the pull request has no changed files')
  const global = files.filter(file => globAny(file, manifest.globalTriggers))
  if (global.length) {
    return fullPlan('global-trigger', `global trigger changed: ${global.slice(0, 5).join(', ')}`, { global })
  }
  const selected = new Set(manifest.alwaysRun)
  const capabilities = new Set()
  const unknown = []
  const ignored = []
  for (const file of files) {
    if (globAny(file, manifest.ignore)) { ignored.push(file); continue }
    let matched = false
    let testFile = false
    for (const capability of manifest.capabilities) {
      if (globAny(file, capability.paths)) {
        matched = true
        capabilities.add(capability.id)
        for (const test of capability.tests) selected.add(test)
      }
      for (const test of capability.tests) {
        if (selectorMatches(file, test)) {
          matched = true
          testFile = true
          selected.add(test)
        }
      }
    }
    if (!matched) unknown.push(file)
    if (testFile) { /* Changing a test runs that test even when its capability path is not touched. */ }
  }
  if (unknown.length) {
    return fullPlan('unmapped-change', `unmapped change: ${unknown.slice(0, 5).join(', ')}`, {
      unknown, capabilities: [...capabilities], alwaysRun: [...manifest.alwaysRun], ignored,
    })
  }
  const selectedTests = [...selected]
  if (!selectedTests.length) {
    return fullPlan('no-tests', 'no regression test was selected', {
      capabilities: [...capabilities], alwaysRun: [...manifest.alwaysRun], ignored,
    })
  }
  return {
    mode: 'selected',
    reasonCode: 'affected',
    reason: capabilities.size
      ? `affected capabilities: ${[...capabilities].join(', ')}`
      : 'always-run regression tests',
    selected: selectedTests,
    alwaysRun: [...manifest.alwaysRun],
    capabilities: [...capabilities],
    unknown: [],
    ignored,
  }
}

function quoteArgument(value, platform) {
  const textValue = String(value)
  if (/^[A-Za-z0-9_./:@%+=-]+$/.test(textValue)) return textValue
  if (platform === 'win32') return `"${textValue.replaceAll('"', '\\"')}"`
  return `'${textValue.replaceAll("'", "'\\''")}'`
}

/** Fill a selected-test command template with shell-quoted manifest selectors. */
export function buildSelectedRegressionCommand(template, tests, { platform = process.platform } = {}) {
  if (typeof template !== 'string' || !template.includes('{tests}')) {
    throw new Error('regression.selectCommand must contain the {tests} placeholder')
  }
  if (!Array.isArray(tests) || tests.length === 0) throw new Error('At least one regression test is required')
  const rendered = tests.map(test => quoteArgument(test, platform)).join(' ')
  return template.replaceAll('{tests}', rendered)
}
