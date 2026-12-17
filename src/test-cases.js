import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'
import { resolveInside } from './core.js'

export const TEST_CASE_CATALOG_PATH = 'docs/testing/test-cases.json'
export const TEST_CASE_SUITES = ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression']
export const MAX_TEST_CASE_TARGETS = 30
const TEST_CASE_SUITE_SET = new Set(TEST_CASE_SUITES)
const MAX_CASES = 5000
const MAX_DISCOVERY_FILES = 5000
const MAX_DISCOVERY_FILE_BYTES = 1024 * 1024
const MAX_DISCOVERY_DEPTH = 14
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.venv', 'venv', '__pycache__', '.pytest_cache',
  'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.cache', 'target', 'vendor',
  '.dsh', '.auto-testing', 'tmp', 'temp', '.idea', '.vscode', '.tox', '.mypy_cache', '.ruff_cache',
])
const TEST_DIRS = new Set([
  'test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'unit', 'contract', 'integration',
  'api-e2e', 'api_e2e', 'browser-e2e', 'browser_e2e', 'benchmark', 'benchmarks', 'regression',
])
const GENERIC_PATH_ROOTS = new Set([
  'test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'unit', 'contract', 'integration', 'api-e2e', 'api_e2e',
  'browser-e2e', 'browser_e2e', 'benchmark', 'benchmarks', 'regression', 'src', 'lib',
])
const JS_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'])

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

function text(value, label, maxLength, { required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${label} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const normalized = value.trim()
  if (required && !normalized) throw new Error(`${label} is required`)
  if (normalized.length > maxLength) throw new Error(`${label} is limited to ${maxLength} characters`)
  if (normalized.includes('\0')) throw new Error(`${label} contains an invalid character`)
  return normalized
}

function stringList(value, label, limit, itemLength) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of strings`)
  if (value.length > limit) throw new Error(`${label} is limited to ${limit} entries`)
  return value.map((item, index) => text(item, `${label}[${index}]`, itemLength)).filter(Boolean)
}

function normalizeCatalogFile(value, label) {
  const file = text(value, label, 2000)
  if (/^[A-Za-z]:/.test(file) || file.startsWith('/') || file.split(/[\\/]/).includes('..')) {
    throw new Error(`${label} must be a project-relative path without ".."`)
  }
  const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalized) throw new Error(`${label} is required`)
  return normalized
}

function normalizeLine(value, label) {
  if (value === undefined || value === null || value === '') return undefined
  if (!Number.isInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`)
  return value
}

/**
 * Validate the JSON catalog. The catalog is deliberately stricter than the
 * display fallback: an authored case must say what it protects and how it is
 * judged so the sidebar can manage it as a long-lived asset.
 */
export function validateTestCaseCatalog(input) {
  let value = input
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { throw new Error('The test-case catalog is not valid JSON') }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The test-case catalog must be an object')
  if (value.version !== 1) throw new Error('The test-case catalog version must be 1')
  if (!Array.isArray(value.cases)) throw new Error('The test-case catalog cases must be an array')
  if (value.cases.length > MAX_CASES) throw new Error(`The test-case catalog is limited to ${MAX_CASES} cases`)
  const ids = new Set()
  const cases = value.cases.map((item, index) => {
    const label = `cases[${index}]`
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${label} must be an object`)
    const id = text(item.id, `${label}.id`, 160)
    if (ids.has(id)) throw new Error(`${label}.id is duplicated: ${id}`)
    ids.add(id)
    const suite = text(item.suite, `${label}.suite`, 40)
    if (!TEST_CASE_SUITE_SET.has(suite)) {
      throw new Error(`${label}.suite must be one of: ${TEST_CASE_SUITES.join(', ')}`)
    }
    const source = item.source === undefined ? 'manual' : text(item.source, `${label}.source`, 20)
    if (!['generated', 'manual', 'imported', 'discovered'].includes(source)) {
      throw new Error(`${label}.source must be generated, manual, imported or discovered`)
    }
    const line = normalizeLine(item.line, `${label}.line`)
    const normalized = {
      id,
      suite,
      module: text(item.module, `${label}.module`, 200),
      title: text(item.title, `${label}.title`, 500),
      description: text(item.description, `${label}.description`, 4000),
      file: normalizeCatalogFile(item.file, `${label}.file`),
      testName: text(item.testName, `${label}.testName`, 500),
      ...(line === undefined ? {} : { line }),
      preconditions: text(item.preconditions, `${label}.preconditions`, 4000, { required: false }),
      steps: stringList(item.steps, `${label}.steps`, 50, 1000),
      expected: text(item.expected, `${label}.expected`, 4000),
      tags: stringList(item.tags, `${label}.tags`, 40, 80),
      source,
      notes: text(item.notes, `${label}.notes`, 4000, { required: false }),
    }
    return normalized
  })
  return { version: 1, cases }
}

export function readTestCaseCatalog(projectDir, relativePath = TEST_CASE_CATALOG_PATH) {
  const file = resolveInside(projectDir, relativePath)
  if (!existsSync(file)) return null
  let info
  try { info = statSync(file) } catch { return null }
  if (!info.isFile()) throw new Error(`The test-case catalog is not a file: ${relativePath}`)
  const bytes = readFileSync(file)
  let catalog
  try { catalog = validateTestCaseCatalog(bytes.toString('utf8')) } catch (error) {
    throw new Error(`The test-case catalog ${relativePath} is invalid: ${message(error)}`)
  }
  return {
    catalog,
    file,
    relativePath,
    bytes,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }
}

export function projectRelativeFile(projectDir, file) {
  if (typeof file !== 'string' || !file.trim()) return ''
  try {
    if (/^[A-Za-z]:/.test(file) || file.startsWith('/')) {
      const rel = relative(projectDir, file).replace(/\\/g, '/')
      return rel && !rel.startsWith('..') && !rel.startsWith('/') ? rel : ''
    }
    const rel = relative(projectDir, resolveInside(projectDir, file)).replace(/\\/g, '/')
    return rel && !rel.startsWith('..') && !rel.startsWith('/') ? rel : ''
  } catch { return '' }
}

function looksLikeTestFile(relativeFile) {
  const normalized = relativeFile.replace(/\\/g, '/')
  const lower = normalized.toLowerCase()
  const name = basename(lower)
  const extension = extname(name)
  const directories = lower.split('/').slice(0, -1)
  const underTestDirectory = directories.some(part => TEST_DIRS.has(part))
  if (JS_EXTENSIONS.has(extension)) {
    if (/(?:^|\.)(?:test|spec|bench)\.[cm]?[jt]sx?$/.test(name)) return true
    return underTestDirectory
  }
  if (extension === '.py') {
    if (name.startsWith('test_') || name.endsWith('_test.py')) return true
    return underTestDirectory
  }
  if (extension === '.go') return name.endsWith('_test.go')
  if (extension === '.rs') return true
  return false
}

function inferSuite(relativeFile, testName, knownSuites) {
  const known = knownSuites.get(relativeFile)
  if (known) return known
  if (testName.startsWith('Benchmark')) return 'benchmark'
  const lower = relativeFile.replace(/\\/g, '/').toLowerCase()
  const parts = lower.split('/')
  const name = parts.at(-1) ?? ''
  if (/(?:^|\.)bench\./.test(name) || parts.includes('benchmark') || parts.includes('benchmarks')) return 'benchmark'
  const directories = parts.slice(0, -1)
  // Suite directories are structural: the outermost explicit suite marker wins,
  // so a module directory such as tests/unit/browser (or a framework package
  // such as tests/unit/playwright) cannot promote a unit test to browser_e2e.
  for (const part of directories) {
    if (/(?:api[-_]?e2e|e2e[-_]?api)/.test(part)) return 'api_e2e'
    if (/(?:browser[-_]?e2e|e2e[-_]?browser)/.test(part)) return 'browser_e2e'
    if (part === 'unit' || part === 'contract') return 'unit'
    if (part === 'integration') return 'integration'
    if (part === 'regression') return 'regression'
    if (part === 'playwright' || part === 'cypress') return 'browser_e2e'
    if (part === 'e2e') return 'browser_e2e'
  }
  if (directories.some(part => part === 'browser' || part === 'web')) return 'browser_e2e'
  return 'unit'
}

function inferModule(relativeFile) {
  const parts = relativeFile.replace(/\\/g, '/').split('/')
  parts.pop()
  let index = 0
  while (index < parts.length && GENERIC_PATH_ROOTS.has(parts[index].toLowerCase())) index += 1
  const names = parts.slice(index).filter(Boolean)
  return names.join(' / ')
}

function stableDiscoveredId(suite, file, testName, line) {
  const digest = createHash('sha1').update(`${suite}\0${file}\0${testName}\0${line}`).digest('hex').slice(0, 16)
  return `discovered:${digest}`
}

function parseJavaScriptTests(lines) {
  const cases = []
  const pattern = /^\s*(?:test|it)(?:\.(?:only|skip|todo|concurrent|failing))?\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue
    const match = line.match(pattern)
    if (!match) continue
    const name = match[2]
    if (match[1] === '`' && name.includes('${')) continue
    if (!name.trim()) continue
    cases.push({ testName: name.trim(), line: index + 1 })
  }
  return cases
}

function parsePythonTests(lines) {
  const cases = []
  const pattern = /^\s*(?:async\s+)?def\s+(test_[A-Za-z0-9_]+)\s*\(/
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim().startsWith('#')) continue
    const match = line.match(pattern)
    if (match) cases.push({ testName: match[1], line: index + 1 })
  }
  return cases
}

function parseGoTests(lines) {
  const cases = []
  const pattern = /^\s*func\s+((?:Test|Benchmark|Fuzz)[A-Za-z0-9_]+)\s*\(/
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(pattern)
    if (!match || match[1] === 'TestMain') continue
    cases.push({ testName: match[1], line: index + 1 })
  }
  return cases
}

function parseRustTests(lines) {
  const cases = []
  const attribute = /^\s*#\[(?:(?:tokio|async_std|actix_rt|rstest|test_log)::)?test(?:\s*\([^)]*\))?\]/
  for (let index = 0; index < lines.length; index += 1) {
    if (!attribute.test(lines[index])) continue
    for (let cursor = index; cursor < Math.min(lines.length, index + 6); cursor += 1) {
      const match = lines[cursor].match(/\bfn\s+([A-Za-z_][A-Za-z0-9_]*)/)
      if (match) {
        cases.push({ testName: match[1], line: cursor + 1 })
        break
      }
    }
  }
  return cases
}

function hasSupportedExtension(file) {
  const extension = extname(file.toLowerCase())
  return JS_EXTENSIONS.has(extension) || extension === '.py' || extension === '.go' || extension === '.rs'
}

function parseTestFile(relativeFile, content) {
  const extension = extname(relativeFile.toLowerCase())
  const lines = content.split(/\r?\n/)
  if (JS_EXTENSIONS.has(extension)) return parseJavaScriptTests(lines)
  if (extension === '.py') return parsePythonTests(lines)
  if (extension === '.go') return parseGoTests(lines)
  if (extension === '.rs') return parseRustTests(lines)
  return []
}

function collectCandidateFiles(projectDir, knownFiles, catalogFiles) {
  const files = new Set()
  const add = file => {
    const normalized = projectRelativeFile(projectDir, file)
    if (!normalized) return
    if (hasSupportedExtension(normalized)) files.add(normalized)
  }
  for (const file of knownFiles) add(file)
  for (const file of catalogFiles) add(file)

  const stack = [{ dir: projectDir, rel: '', depth: 0 }]
  let visited = 0
  while (stack.length) {
    const current = stack.pop()
    if (current.depth > MAX_DISCOVERY_DEPTH) continue
    let entries
    try { entries = readdirSync(current.dir, { withFileTypes: true }) } catch { continue }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name) || entry.name === 'docs') continue
        stack.push({ dir: join(current.dir, entry.name), rel, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile()) continue
      visited += 1
      if (visited > MAX_DISCOVERY_FILES) return files
      if (looksLikeTestFile(rel)) files.add(rel)
    }
  }
  return files
}

export function discoverTestCases(projectDir, { knownFiles = [], knownSuites = new Map() } = {}) {
  const catalogPaths = []
  let catalog = null
  try {
    const record = readTestCaseCatalog(projectDir)
    if (record) {
      catalog = record
      for (const item of record.catalog.cases) catalogPaths.push(item.file)
    }
  } catch { /* The catalog error is reported by buildTestCaseView. */ }
  const inputFiles = knownFiles
    .map(file => projectRelativeFile(projectDir, file))
    .filter(Boolean)
  const candidates = collectCandidateFiles(projectDir, inputFiles, catalogPaths)
  const cases = []
  for (const file of [...candidates].sort()) {
    let info
    try { info = statSync(join(projectDir, file)) } catch { continue }
    if (!info.isFile() || info.size > MAX_DISCOVERY_FILE_BYTES) continue
    let content
    try { content = readFileSync(join(projectDir, file), 'utf8') } catch { continue }
    if (content.includes('\0')) continue
    for (const found of parseTestFile(file, content)) {
      const suite = inferSuite(file, found.testName, knownSuites)
      cases.push({
        file,
        line: found.line,
        testName: found.testName,
        suite,
        module: inferModule(file),
        inferredSuite: !knownSuites.has(file) && !found.testName.startsWith('Benchmark'),
      })
    }
  }
  return { cases, catalog: catalog?.catalog ?? null }
}

function catalogCodeStatus(projectDir, entry) {
  let file
  try { file = resolveInside(projectDir, entry.file) } catch { return 'missing' }
  if (!existsSync(file)) return 'missing'
  try { if (!statSync(file).isFile()) return 'missing' } catch { return 'missing' }
  return 'unverified'
}

export function buildTestCaseView(projectDir, { knownFiles = [], knownSuites = new Map() } = {}) {
  const catalogPath = resolveInside(projectDir, TEST_CASE_CATALOG_PATH)
  const catalogExists = existsSync(catalogPath)
  let record = null
  let catalogError = ''
  if (catalogExists) {
    try { record = readTestCaseCatalog(projectDir) } catch (error) { catalogError = message(error) }
  }
  let discovered = { cases: [] }
  let discoveryError = ''
  try {
    discovered = discoverTestCases(projectDir, { knownFiles, knownSuites })
  } catch (error) {
    discoveryError = `Could not scan test files: ${message(error)}`
  }
  const catalog = record?.catalog ?? null
  const byFileAndName = new Map()
  for (const found of discovered.cases) {
    const key = `${found.file}\0${found.testName}`
    const list = byFileAndName.get(key) ?? []
    list.push(found)
    byFileAndName.set(key, list)
  }
  const matched = new Set()
  const cases = []
  for (const entry of catalog?.cases ?? []) {
    const candidates = byFileAndName.get(`${entry.file}\0${entry.testName}`) ?? []
    let resolved = candidates.find(item => !matched.has(item) && item.line === entry.line)
    if (!resolved) resolved = candidates.find(item => !matched.has(item))
    if (resolved) matched.add(resolved)
    const fileStatus = catalogCodeStatus(projectDir, entry)
    cases.push({
      ...entry,
      title: entry.title,
      line: resolved?.line ?? entry.line ?? null,
      codeStatus: resolved ? 'resolved' : fileStatus,
      metadataMissing: false,
      catalog: true,
      inferred: false,
    })
  }
  const extras = discovered.cases
    .filter(item => !matched.has(item))
    .map(item => ({
      id: stableDiscoveredId(item.suite, item.file, item.testName, item.line),
      suite: item.suite,
      module: item.module,
      title: item.testName,
      description: '',
      file: item.file,
      testName: item.testName,
      line: item.line,
      preconditions: '',
      steps: [],
      expected: '',
      tags: [],
      source: 'discovered',
      notes: '',
      codeStatus: 'resolved',
      metadataMissing: true,
      catalog: false,
      inferred: true,
    }))
    .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.testName.localeCompare(right.testName))
  cases.push(...extras)
  const summary = {
    total: cases.length,
    catalog: cases.filter(item => item.catalog).length,
    discovered: extras.length,
    metadataMissing: cases.filter(item => item.metadataMissing).length,
    missingFiles: cases.filter(item => item.codeStatus === 'missing').length,
    unverified: cases.filter(item => item.codeStatus === 'unverified').length,
  }
  return {
    path: TEST_CASE_CATALOG_PATH,
    hasCatalog: catalogExists,
    catalogHash: record?.hash ?? null,
    cases,
    summary,
    error: [catalogError, discoveryError].filter(Boolean).join(' '),
    catalogError,
    discoveryError,
    loadedAt: new Date().toISOString(),
  }
}

function cacheFile(stateDir, projectId) {
  return join(stateDir, 'test-cases', `${String(projectId).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)}.json`)
}

export function writeTestCaseCache(stateDir, projectId, view) {
  const file = cacheFile(stateDir, projectId)
  mkdirSync(join(stateDir, 'test-cases'), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ projectId, ...view }, null, 2)}\n`, 'utf8')
  return file
}

export function readTestCaseCache(stateDir, projectId) {
  const file = cacheFile(stateDir, projectId)
  if (!existsSync(file)) return null
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return value && typeof value === 'object' ? value : null
  } catch { return null }
}

function testCaseFingerprint(item) {
  return JSON.stringify({
    id: item.id,
    suite: item.suite,
    module: item.module,
    title: item.title,
    description: item.description,
    file: item.file,
    testName: item.testName,
    preconditions: item.preconditions ?? '',
    steps: item.steps ?? [],
    expected: item.expected,
    tags: [...(item.tags ?? [])].sort(),
    source: item.source,
    notes: item.notes ?? '',
  })
}

function inferGeneratedModule({ before, after, type }) {
  const beforeById = new Map((before?.cases ?? []).map(item => [item.id, item]))
  const touched = after.cases.filter(item => item.suite === type).filter(item => {
    const prior = beforeById.get(item.id)
    return !prior || testCaseFingerprint(prior) !== testCaseFingerprint(item)
  })
  if (!touched.length) {
    throw new Error(`The test-case task did not add or update any ${type} cases; the functional module could not be inferred.`)
  }
  const modules = new Set()
  for (const item of touched) {
    modules.add(item.module)
    const prior = beforeById.get(item.id)
    if (prior?.module) modules.add(prior.module)
  }
  if (modules.size !== 1) {
    const names = [...modules].sort().join(', ')
    throw new Error(`The test-case task added or updated cases in multiple functional modules (${names}); choose one module or create a feature-level module.`)
  }
  return [...modules][0]
}

export function auditTestCaseCatalogUpdate({
  before = null, beforeExisted = false, after = null, type, resultStatus = 'passed', caseTask = null,
}) {
  if (beforeExisted && !after) {
    throw new Error(`The test-case catalog ${TEST_CASE_CATALOG_PATH} existed before this run but is missing now.`)
  }
  if (caseTask && !after) {
    throw new Error(`The scoped test-case task did not produce a valid ${TEST_CASE_CATALOG_PATH}.`)
  }
  if (!after) return ''
  if (before) {
    const afterIds = new Set(after.cases.map(item => item.id))
    const missing = []
    for (const item of before.cases) {
      const mustKeep = item.suite !== type || caseTask
      if (mustKeep && !afterIds.has(item.id)) missing.push(item.id)
    }
    if (missing.length) {
      throw new Error(`The test-case catalog dropped existing cases that this run was not allowed to remove: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ` (and ${missing.length - 20} more)` : ''}`)
    }
  }
  if (resultStatus !== 'passed') return ''
  const suiteCases = after.cases.filter(item => item.suite === type)
  if (!suiteCases.length) {
    throw new Error(`The test-case catalog ${TEST_CASE_CATALOG_PATH} has no ${type} cases after this passed run.`)
  }
  if (!caseTask) return ''
  if (caseTask.kind === 'generate') {
    if (caseTask.module) {
      const moduleCases = suiteCases.filter(item => item.module === caseTask.module)
      if (!moduleCases.length) {
        throw new Error(`The test-case task did not add or update cases for module "${caseTask.module}" in suite ${type}.`)
      }
      return caseTask.module
    }
    return inferGeneratedModule({ before, after, type })
  }
  for (const target of caseTask.targets ?? []) {
    if (target.catalog) {
      if (!after.cases.some(item => item.id === target.id)) {
        throw new Error(`The selected test case "${target.id}" was not preserved in ${TEST_CASE_CATALOG_PATH}.`)
      }
      continue
    }
    const matched = after.cases.some(item => item.suite === type && item.file === target.file && item.testName === target.testName)
    if (!matched) {
      throw new Error(`The discovered test case "${target.testName}" in ${target.file} was not added to ${TEST_CASE_CATALOG_PATH}.`)
    }
  }
  return caseTask.module || ''
}

export function appendTestCaseInstructions(prompt, run) {
  const suite = run.type
  const caseTask = run.testCaseTask ?? null
  const lines = [
    '',
    '## IMPORTANT: Test-case catalog and scope',
    'The project keeps a long-lived test-case catalog at `docs/testing/test-cases.json` (version 1). The Host validates it and the sidebar manages it as a first-class asset. Update this file as part of your work; never leave it stale.',
    'Catalog shape: top-level `{"version":1,"cases":[...]}`. Every case entry must contain a stable unique `id`, `suite`, `module`, `title`, `description`, `file`, `testName`, `expected`, and may contain `line`, `preconditions`, `steps`, `tags`, `source`, and `notes`. Use project-relative paths and code declaration names for `testName`. `description` explains which behaviour the case protects; `expected` states the observable verdict; `source` is `generated` for new cases. Keep existing case ids stable.',
    'Tests, test support, test documentation and `docs/testing/test-cases.json` are allowed to change. Never change production code. The normal suite plan/result/document for this run must still be written and remain valid.',
  ]
  if (!caseTask) {
    lines.push(
      `Preserve existing cases in all other suites. Add or refresh the catalog entries for every ${suite} test case you add or change.`,
      'The Host validates the catalog after the run, preserves unrelated suites and records the resulting case count as a run asset.',
    )
  } else {
    const targetLabels = (caseTask.targets ?? []).map(target => {
      const origin = target.catalog ? 'catalog' : 'discovered'
      return `- ${target.id} (${origin}) · ${target.file} :: ${target.testName}${target.module ? ` · module: ${target.module}` : ''}`
    })
    lines.push(
      `This is a scoped test-case task requested from the test-case manager. Target suite: ${suite}.`,
      `User prompt: ${caseTask.prompt}`,
      caseTask.kind === 'generate'
        ? (caseTask.module
          ? `Mode: generate. Target module: ${caseTask.module}.`
          : 'Mode: generate. Target module: not specified; resolve one from the code and existing test-case catalog.')
        : `Mode: ${caseTask.kind}.`,
    )
    if (targetLabels.length) {
      lines.push('Selected cases:', ...targetLabels)
    }
    if (caseTask.kind === 'generate') {
      if (caseTask.module) {
        lines.push(
          `Generate or enrich test cases for module "${caseTask.module}" in suite ${suite}. Preserve every existing catalog case and its id; do not delete cases. Other modules and suites must remain untouched.`,
          'If the module has no existing cases, create them. Update the suite plan/result/document consistently with the normal suite instructions above.',
        )
      } else {
        lines.push(
          'No functional module was specified. Before changing tests, inspect the relevant production code, the existing test layout and `docs/testing/test-cases.json`. Choose the single most appropriate functional module: reuse an existing module name when one fits; otherwise create a concise new module name. Do not ask the user for a module name.',
          'Put every catalog entry you add or update under that one module. The Host infers the chosen module from the catalog additions or updates and will reject cases changed across more than one module. If the feature spans multiple areas, choose the primary module or create one feature-level module rather than splitting the change across modules.',
          `Generate or enrich test cases for that resolved module in suite ${suite}. Preserve every existing catalog case and its id; do not delete cases. Other modules and suites must remain untouched. If the module has no existing cases, create them. Update the suite plan/result/document consistently with the normal suite instructions above.`,
        )
      }
    } else {
      lines.push(
        'Modify only the selected cases and their tests, docs and catalog entries. Preserve every existing catalog case and its id; do not delete cases. If a selected case was discovered but is not in the catalog yet, add a catalog entry for it with a stable id and keep its tests consistent. Other cases and suites must remain untouched.',
        'Update the suite plan/result/document consistently with the normal suite instructions above.',
      )
    }
    lines.push('The Host will independently rerun the suite and verify the catalog scope. Keep the test code, plan/result and catalog consistent.')
  }
  return `${prompt.trimEnd()}\n${lines.join('\n')}\n`
}

export function testCaseCacheDirectory(stateDir) {
  return join(stateDir, 'test-cases')
}
