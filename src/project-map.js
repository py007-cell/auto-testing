import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve, sep } from 'node:path'

export const PROJECT_MAP_PATH = 'docs/testing/project-map.json'
export const PROJECT_MAP_VERSION = 1
export const PROJECT_MAP_SUITES = ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression']
export const PROJECT_MAP_STATUSES = ['not_loaded', 'missing', 'generating', 'ready', 'stale', 'failed']

const PROJECT_MAP_SUITE_SET = new Set(PROJECT_MAP_SUITES)
const MAX_MODULES = 300
const MAX_AREAS = 200
const MAX_PATHS = 50
const MAX_MODULE_DEPTH = 3
const MAX_SCAN_FILES = 6000
const MAX_SCAN_DEPTH = 12
const MAX_HASH_FILE_BYTES = 1024 * 1024
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/
const IGNORED_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', '.venv', 'venv', 'env', '__pycache__',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nox', 'coverage', 'htmlcov', 'dist', 'build',
  'out', 'target', 'vendor', 'third_party', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache',
  '.angular', '.svelte-kit', '.astro', '.idea', '.vscode', '.auto-testing', '.dsh',
])
const SOURCE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx', '.py', '.pyi', '.go', '.rs',
  '.java', '.kt', '.kts', '.cs', '.cpp', '.cc', '.c', '.h', '.hpp', '.rb', '.php', '.swift',
  '.scala', '.sh', '.ps1', '.psm1', '.sql', '.vue', '.svelte',
])
const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.rst', '.txt', '.adoc'])
const CONFIG_EXTENSIONS = new Set(['.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.xml'])
const MANIFEST_NAMES = new Set([
  'package.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'pipfile',
  'cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle',
  'settings.gradle.kts', 'composer.json', 'gemfile', 'pubspec.yaml', 'mix.exs', 'dockerfile',
  'docker-compose.yml', 'docker-compose.yaml', 'makefile', 'justfile',
])
const SKIPPED_FILE_NAMES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'cargo.lock', 'poetry.lock', 'uv.lock',
  'pipfile.lock', 'composer.lock',
])
const TEST_DIRS = new Set([
  'test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'unit', 'integration', 'contract',
  'api-e2e', 'api_e2e', 'browser-e2e', 'browser_e2e', 'benchmark', 'benchmarks', 'regression',
])
const TEST_FILE_PATTERN = /(?:^|[._-])(?:test|spec)\.(?:[cm]?[jt]sx?|py|go|rs)$|^test_.*\.py$|^.*_test\.(?:go|py|rs|ts|js)$/i
const SECRET_FILE_PATTERN = /^(?:\.env(?:\.|$)|.*\.(?:pem|key|p12|pfx)$|id_rsa(?:\.pub)?$|id_ed25519(?:\.pub)?$|credentials?\.(?:json|ya?ml|ini|txt)$|secrets?\.(?:json|ya?ml|ini|txt)$)/i
const MAP_EXCLUDED_FILES = new Set([PROJECT_MAP_PATH, 'docs/testing/project-map.md'])

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

function cleanText(value, label, limit, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${label} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const text = value.trim()
  if (required && !text) throw new Error(`${label} is required`)
  if (text.length > limit) throw new Error(`${label} is limited to ${limit} characters`)
  return text
}

function cleanStringList(value, label, maxItems, maxLength) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of strings`)
  if (value.length > maxItems) throw new Error(`${label} is limited to ${maxItems} entries`)
  const result = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') throw new Error(`${label} must be an array of strings`)
    const text = item.trim()
    if (!text) throw new Error(`${label} entries must not be empty`)
    if (text.length > maxLength) throw new Error(`${label} entries are limited to ${maxLength} characters`)
    if (seen.has(text)) continue
    seen.add(text)
    result.push(text)
  }
  return result
}

function cleanId(value, label) {
  const id = cleanText(value, label, 80, { required: true }).toLowerCase()
  if (!ID_PATTERN.test(id)) {
    throw new Error(`${label} must be a lowercase id made of letters, digits, dot, dash or underscore: ${String(value).trim().slice(0, 80)}`)
  }
  return id
}

function isSecretName(name) {
  return SECRET_FILE_PATTERN.test(String(name ?? ''))
}

function isIgnoredDirectory(name) {
  const lower = String(name ?? '').toLowerCase()
  return lower.startsWith('.') || IGNORED_DIRS.has(lower)
}

function normalizeMapPath(projectDir, value, label, { strictPaths = true, allowRoot = false } = {}) {
  if (typeof value !== 'string') throw new Error(`${label} must be an array of project-relative paths`)
  let raw = value.trim().replace(/\\/g, '/')
  if (!raw) throw new Error(`${label} contains an empty path`)
  if (raw === '.') {
    if (!allowRoot) throw new Error(`${label} cannot reference the project root`)
    return '.'
  }
  raw = raw.replace(/^\.\//, '').replace(/\/+$/, '')
  if (!raw || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    throw new Error(`${label} must be project-relative: ${value}`)
  }
  const parts = raw.split('/')
  if (parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error(`${label} must be project-relative: ${value}`)
  }
  for (const part of parts) {
    if (IGNORED_DIRS.has(part.toLowerCase())) {
      throw new Error(`${label} must not reference ignored directory ${part}: ${value}`)
    }
    if (part.startsWith('.') && part.toLowerCase() !== '.gitignore') {
      throw new Error(`${label} must not reference hidden path ${part}: ${value}`)
    }
  }
  if (isSecretName(parts[parts.length - 1])) {
    throw new Error(`${label} must not reference a secret file: ${value}`)
  }
  if (strictPaths) {
    if (!projectDir) throw new Error(`Cannot validate ${label} without the project directory`)
    const absolute = resolve(projectDir, ...parts)
    const root = resolve(projectDir)
    if (absolute !== root && !absolute.startsWith(`${root}${sep}`)) {
      throw new Error(`${label} must be project-relative: ${value}`)
    }
    if (!existsSync(absolute)) throw new Error(`${label} references a missing path: ${value}`)
    statSync(absolute)
  }
  return parts.join('/')
}

function cleanPathList(projectDir, value, label, { strictPaths = true, allowRoot = false } = {}) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of project-relative paths`)
  if (value.length > MAX_PATHS) throw new Error(`${label} is limited to ${MAX_PATHS} entries`)
  const result = []
  const seen = new Set()
  for (const item of value) {
    const path = normalizeMapPath(projectDir, item, label, { strictPaths, allowRoot })
    if (seen.has(path)) continue
    seen.add(path)
    result.push(path)
  }
  return result
}

function cleanTreeParents(entries, label) {
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  for (const entry of entries) {
    if (!entry.parentId) continue
    if (entry.parentId === entry.id) throw new Error(`${label} ${entry.id} cannot be its own parent`)
    if (!byId.has(entry.parentId)) throw new Error(`${label} ${entry.id} references unknown parent ${entry.parentId}`)
  }
  const depthMemo = new Map()
  const visiting = new Set()
  const depth = id => {
    if (depthMemo.has(id)) return depthMemo.get(id)
    if (visiting.has(id)) throw new Error(`${label} parent references contain a cycle`)
    visiting.add(id)
    const entry = byId.get(id)
    const value = entry?.parentId ? depth(entry.parentId) + 1 : 1
    visiting.delete(id)
    if (value > MAX_MODULE_DEPTH) throw new Error(`${label} hierarchy is limited to ${MAX_MODULE_DEPTH} levels`)
    depthMemo.set(id, value)
    return value
  }
  for (const entry of entries) depth(entry.id)
}

function cleanProject(value) {
  if (value === undefined || value === null) return { name: '', summary: '', languages: [], frameworks: [] }
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('project must be an object')
  return {
    name: cleanText(value.name, 'project.name', 120),
    summary: cleanText(value.summary, 'project.summary', 4000),
    languages: cleanStringList(value.languages, 'project.languages', 40, 80),
    frameworks: cleanStringList(value.frameworks, 'project.frameworks', 40, 80),
  }
}

function cleanSource(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return null
  const source = {}
  for (const key of ['stamp', 'generatedAt', 'head']) {
    if (typeof value[key] === 'string' && value[key].trim()) source[key] = value[key].trim().slice(0, 200)
  }
  return Object.keys(source).length ? source : null
}

export function validateProjectMap(input, { projectDir = '', strictPaths = true } = {}) {
  let value = input
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { throw new Error('The project map is not valid JSON') }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The project map must be an object')
  if (value.version !== PROJECT_MAP_VERSION) throw new Error(`The project map version must be ${PROJECT_MAP_VERSION}`)
  if (!Array.isArray(value.modules)) throw new Error('The project map modules must be an array')
  if (value.modules.length > MAX_MODULES) throw new Error(`The project map is limited to ${MAX_MODULES} modules`)
  if (!value.modules.length) throw new Error('The project map must contain at least one functional module')
  if (value.areas !== undefined && !Array.isArray(value.areas)) throw new Error('The project map areas must be an array')
  if ((value.areas?.length ?? 0) > MAX_AREAS) throw new Error(`The project map is limited to ${MAX_AREAS} areas`)

  const project = cleanProject(value.project)
  const areaIds = new Set()
  const areas = (value.areas ?? []).map((item, index) => {
    const label = `areas[${index}]`
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${label} must be an object`)
    const id = cleanId(item.id, `${label}.id`)
    if (areaIds.has(id)) throw new Error(`${label}.id is duplicated: ${id}`)
    areaIds.add(id)
    return {
      id,
      name: cleanText(item.name, `${label}.name`, 120, { required: true }),
      path: normalizeMapPath(projectDir, item.path, `${label}.path`, { strictPaths, allowRoot: true }),
      summary: cleanText(item.summary, `${label}.summary`, 2000),
      parentId: item.parentId ? cleanId(item.parentId, `${label}.parentId`) : null,
    }
  })
  cleanTreeParents(areas, 'area')

  const moduleIds = new Set()
  const moduleNames = new Set()
  const modules = value.modules.map((item, index) => {
    const label = `modules[${index}]`
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${label} must be an object`)
    const id = cleanId(item.id, `${label}.id`)
    if (moduleIds.has(id)) throw new Error(`${label}.id is duplicated: ${id}`)
    moduleIds.add(id)
    const name = cleanText(item.name, `${label}.name`, 120, { required: true })
    const nameKey = name.toLowerCase()
    if (moduleNames.has(nameKey)) throw new Error(`${label}.name is duplicated: ${name}`)
    moduleNames.add(nameKey)
    const paths = cleanPathList(projectDir, item.paths, `${label}.paths`, { strictPaths })
    if (!paths.length) throw new Error(`${label}.paths must contain at least one existing project path`)
    const testSuites = cleanStringList(item.testSuites, `${label}.testSuites`, PROJECT_MAP_SUITES.length, 40)
    for (const suite of testSuites) {
      if (!PROJECT_MAP_SUITE_SET.has(suite)) {
        throw new Error(`${label}.testSuites must use: ${PROJECT_MAP_SUITES.join(', ')}`)
      }
    }
    return {
      id,
      name,
      description: cleanText(item.description, `${label}.description`, 4000, { required: true }),
      parentId: item.parentId ? cleanId(item.parentId, `${label}.parentId`) : null,
      paths,
      entryPoints: cleanPathList(projectDir, item.entryPoints, `${label}.entryPoints`, { strictPaths }),
      docs: cleanPathList(projectDir, item.docs, `${label}.docs`, { strictPaths }),
      testSuites,
    }
  })
  for (const item of modules) {
    if (item.parentId && !moduleIds.has(item.parentId)) {
      throw new Error(`module ${item.id} references unknown parent ${item.parentId}`)
    }
  }
  cleanTreeParents(modules, 'module')

  const source = cleanSource(value.source)
  return {
    version: PROJECT_MAP_VERSION,
    project,
    areas,
    modules,
    ...(source ? { source } : {}),
  }
}

export function validateProjectMapUpdate({ before = null, after }) {
  if (!before) return after
  const afterById = new Map(after.modules.map(item => [item.id, item]))
  for (const item of before.modules ?? []) {
    const next = afterById.get(item.id)
    if (!next) throw new Error(`The project map removed existing module "${item.name}" (${item.id})`)
    if (next.name !== item.name) {
      throw new Error(`The project map renamed existing module "${item.name}" (${item.id}) to "${next.name}"; preserve the existing name and id`)
    }
  }
  return after
}

export function emptyProjectMapState() {
  return {
    status: 'not_loaded',
    path: PROJECT_MAP_PATH,
    hash: null,
    generatedAt: null,
    sourceStamp: null,
    moduleCount: 0,
    areaCount: 0,
    gapCount: 0,
    lastRunId: null,
    lastError: '',
    auto: true,
  }
}

function safeText(value, limit) {
  return typeof value === 'string' ? value.slice(0, limit) : ''
}

function count(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0
}

export function sanitizeProjectMapState(value) {
  const fallback = emptyProjectMapState()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  return {
    status: PROJECT_MAP_STATUSES.includes(value.status) ? value.status : fallback.status,
    path: PROJECT_MAP_PATH,
    hash: typeof value.hash === 'string' && value.hash ? value.hash.slice(0, 80) : null,
    generatedAt: typeof value.generatedAt === 'string' && value.generatedAt ? value.generatedAt : null,
    sourceStamp: typeof value.sourceStamp === 'string' && value.sourceStamp ? value.sourceStamp : null,
    moduleCount: count(value.moduleCount),
    areaCount: count(value.areaCount),
    gapCount: count(value.gapCount),
    lastRunId: typeof value.lastRunId === 'string' && value.lastRunId ? value.lastRunId.slice(0, 200) : null,
    lastError: safeText(value.lastError, 8000),
    auto: value.auto !== false,
  }
}

function mapFile(projectDir) {
  return join(projectDir, ...PROJECT_MAP_PATH.split('/'))
}

export function projectMapFile(projectDir) {
  return mapFile(projectDir)
}

export function readProjectMap(projectDir, { strictPaths = true } = {}) {
  const file = mapFile(projectDir)
  if (!existsSync(file)) return null
  const bytes = readFileSync(file)
  let parsed
  try { parsed = JSON.parse(bytes.toString('utf8')) } catch { throw new Error('The project map is not valid JSON') }
  const map = validateProjectMap(parsed, { projectDir, strictPaths })
  return { map, bytes, hash: createHash('sha1').update(bytes).digest('hex'), path: PROJECT_MAP_PATH }
}

export function writeProjectMap(projectDir, map) {
  const file = mapFile(projectDir)
  mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
  const content = `${JSON.stringify(map, null, 2)}\n`
  writeFileSync(file, content, 'utf8')
  return {
    map,
    bytes: Buffer.from(content, 'utf8'),
    hash: createHash('sha1').update(content).digest('hex'),
    path: PROJECT_MAP_PATH,
  }
}

function mapCacheFile(stateDir, projectId) {
  return join(stateDir, 'project-map', `${projectId}.json`)
}

export function readProjectMapCache(stateDir, projectId) {
  const file = mapCacheFile(stateDir, projectId)
  if (!existsSync(file)) return null
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    if (!value || typeof value !== 'object' || !value.map) return null
    const map = validateProjectMap(value.map, { strictPaths: false })
    return { ...value, map }
  } catch {
    return null
  }
}

export function writeProjectMapCache(stateDir, projectId, map) {
  const file = mapCacheFile(stateDir, projectId)
  mkdirSync(join(stateDir, 'project-map'), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ projectId, cachedAt: new Date().toISOString(), map }, null, 2)}\n`, 'utf8')
  return file
}

function classifyFile(relativePath, name) {
  const lowerName = name.toLowerCase()
  const parts = relativePath.split('/')
  const directoryParts = parts.slice(0, -1).map(part => part.toLowerCase())
  if (directoryParts.some(part => TEST_DIRS.has(part)) || TEST_FILE_PATTERN.test(name)) return 'test'
  if (
    DOC_EXTENSIONS.has(extname(lowerName))
    || directoryParts.some(part => part === 'docs' || part === 'doc')
    || /^(readme|changelog|contributing|license)(?:\.|$)/i.test(name)
  ) return 'docs'
  if (MANIFEST_NAMES.has(lowerName)) return 'manifest'
  if (SOURCE_EXTENSIONS.has(extname(lowerName))) return 'source'
  if (CONFIG_EXTENSIONS.has(extname(lowerName))) return 'config'
  return 'other'
}

function shouldSkipFile(name) {
  const lower = name.toLowerCase()
  return SKIPPED_FILE_NAMES.has(lower) || lower.includes('.min.') || isSecretName(name)
}

export function collectProjectFiles(directory) {
  const files = []
  let truncated = false
  const walk = (current, relative, depth) => {
    if (files.length >= MAX_SCAN_FILES) { truncated = true; return }
    if (depth > MAX_SCAN_DEPTH) { truncated = true; return }
    let entries
    try { entries = readdirSync(current, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (files.length >= MAX_SCAN_FILES) { truncated = true; break }
      const name = entry.name
      if (name.startsWith('.')) continue
      const relativePath = relative ? `${relative}/${name}` : name
      if (entry.isDirectory()) {
        if (isIgnoredDirectory(name)) continue
        walk(join(current, name), relativePath, depth + 1)
        continue
      }
      if (!entry.isFile() || shouldSkipFile(name) || MAP_EXCLUDED_FILES.has(relativePath)) continue
      let stat
      try { stat = statSync(join(current, name)) } catch { continue }
      let hash = ''
      if (stat.size <= MAX_HASH_FILE_BYTES) {
        try { hash = createHash('sha1').update(readFileSync(join(current, name))).digest('hex') } catch { hash = '' }
      }
      files.push({ path: relativePath, kind: classifyFile(relativePath, name), size: stat.size, hash })
    }
  }
  walk(directory, '', 0)
  return { files, truncated }
}

export function projectSourceStamp(directory) {
  const { files, truncated } = collectProjectFiles(directory)
  const relevant = files
    .filter(file => file.kind !== 'other')
    .sort((left, right) => left.path.localeCompare(right.path))
  const digest = createHash('sha1')
  for (const file of relevant) {
    digest.update(`${file.path}:${file.hash || `size:${file.size}`}\n`)
  }
  return { stamp: digest.digest('hex'), files: relevant.length, truncated }
}

export function buildProjectMapSeed(directory) {
  const { files, truncated: scanTruncated } = collectProjectFiles(directory)
  const topLevel = new Map()
  const directories = new Map()
  for (const file of files) {
    const parts = file.path.split('/')
    const top = parts[0]
    if (!topLevel.has(top)) topLevel.set(top, { name: top, type: parts.length > 1 ? 'directory' : 'file', files: 0 })
    topLevel.get(top).files++
    for (let index = 1; index <= Math.min(2, parts.length - 1); index++) {
      const path = parts.slice(0, index).join('/')
      if (!directories.has(path)) directories.set(path, { path, files: 0 })
      directories.get(path).files++
    }
  }
  const filesByKind = {}
  for (const kind of ['source', 'test', 'docs', 'manifest', 'config']) {
    const all = files.filter(file => file.kind === kind).map(file => file.path).sort()
    const limit = kind === 'source' ? 250 : kind === 'test' ? 180 : 100
    filesByKind[kind] = all.slice(0, limit)
    if (all.length > limit) {
      filesByKind[`${kind}Truncated`] = all.length - limit
    }
  }
  return {
    topLevel: [...topLevel.values()].sort((left, right) => left.name.localeCompare(right.name)),
    directories: [...directories.values()].sort((left, right) => left.path.localeCompare(right.path)).slice(0, 300),
    files: filesByKind,
    scannedFiles: files.length,
    truncated: scanTruncated,
  }
}

function promptModuleLines(modules = []) {
  if (!modules.length) return '  (none)'
  return modules.map(module => `  - ${module.id} | ${module.name}${module.parentId ? ` | parent: ${module.parentId}` : ''}`).join('\n')
}

export function buildProjectMapPrompt({
  project, run, focus = '', seed = null, existingMap = null, existingError = '',
  testCaseModules = [], mapFile = PROJECT_MAP_PATH,
} = {}) {
  const lines = [
    `You are updating the project map for the local project "${project?.name || 'project'}" for the auto-testing plugin.`,
    'This is a project-understanding task, not a test-generation task. Do not run tests and do not modify production code, tests, the test-case catalog, or any file other than the project map.',
    '',
    `Write exactly one JSON file at \`${mapFile}\` in the project root. It must be valid JSON with this shape:`,
    '```json',
    '{',
    '  "version": 1,',
    '  "project": { "name": "…", "summary": "…", "languages": ["…"], "frameworks": ["…"] },',
    '  "areas": [{ "id": "area-id", "name": "…", "path": "existing/dir-or-file", "summary": "…", "parentId": null }],',
    '  "modules": [{ "id": "module-id", "name": "…", "description": "…", "parentId": null, "paths": ["existing/path"], "entryPoints": [], "docs": [], "testSuites": ["unit"] }]',
    '}',
    '```',
    'Rules:',
    '- `areas` describe the physical code structure: top-level packages, applications, libraries and important directories. `modules` describe functional modules and may span multiple areas. Each has a unique lowercase `id` (letters, digits, dot, dash, underscore; max 80 characters) and a unique name. Existing module ids are preserved; for a new module derive the id as a lowercase slug, converting spaces and slashes to `-` (for example `API server` -> `api-server`, `app / auth` -> `app-auth`). Never use uppercase or `/` in an id.',
    '- Use `parentId` only to build a hierarchy of at most 3 levels. A parent id must refer to another area/module in the same collection.',
    '- Every module must list at least one existing project-relative path in `paths`. Use exact file or directory paths, never globs, absolute paths or paths inside node_modules/.git/build/coverage caches. `entryPoints` and `docs` are optional arrays of existing project-relative paths. When a module has associated test directories or test files, include those paths too: the Host uses exact paths to link discovered tests to the module.',
    `- \`testSuites\` may contain only: ${PROJECT_MAP_SUITES.join(', ')}.`,
    '- Preserve every existing module id and name. Do not remove modules or rename them. You may update descriptions, paths, docs, entry points and test suites, add areas, and add new modules. Prefer adding the test paths of discovered test modules to an existing functional module; add a new module only when the feature is genuinely not represented. Do not create one module per test directory or per discovered test module.',
    '- The map is an index, not a copy of the code or test cases. Keep summaries concise and factual. Do not include source snippets, credentials, .env files or secrets. Only reference files that exist.',
    '- Use the test modules below to align module names and associate test paths; the test-case catalog remains the source of truth for case entries. Discovered-only directory modules are useful hints for locating tests, not mandatory names for functional modules.',
    '- The Host will add `source` metadata after validation. Do not worry about it. Do not write a result.json; the Host finalizes the run when your turn ends.',
    '- Inspect the seed, README/docs, manifests, test layout and the relevant source files. You may use file/search tools. If the seed is truncated, explore the remaining paths yourself. If no existing module fits a feature, create a new one. Never ask the user for more input; make reasonable choices and write the file.',
    '',
  ]
  if (focus && String(focus).trim()) {
    lines.push('Additional user instructions:', String(focus).trim(), '')
  }
  lines.push('Existing project-map modules (must be preserved by id and name):', promptModuleLines(existingMap?.modules ?? []), '')
  if (existingError) lines.push(`An existing project-map file could not be validated: ${existingError}. Replace it with a valid map while preserving any valid module ids and names you can identify.`, '')
  if (testCaseModules.length) {
    lines.push('Test modules currently represented by test cases (catalog and discovered):')
    for (const item of testCaseModules.slice(0, 200)) {
      lines.push(`  - ${item.name}${item.id ? ` (id: ${item.id})` : ''} — ${item.caseCount ?? 0} tests (${item.catalogCases ?? 0} catalog, ${item.discoveredCases ?? 0} discovered)`)
    }
    lines.push('')
  }
  if (seed) {
    lines.push('Project structure seed (truncated lists; use tools for anything missing):', '```json', JSON.stringify(seed, null, 2), '```', '')
  }
  return lines.join('\n')
}

function areaCovers(areaPath, modulePaths) {
  if (areaPath === '.') return modulePaths.length > 0
  return modulePaths.some(path => path === areaPath || path.startsWith(`${areaPath}/`) || areaPath.startsWith(`${path}/`))
}

export function createMapModuleResolver(modules = []) {
  const mapModules = Array.isArray(modules) ? modules.filter(module => module && typeof module.name === 'string' && module.name) : []
  const byName = new Map(mapModules.map(module => [module.name.toLowerCase(), module]))
  const pathEntries = []
  for (const module of mapModules) {
    for (const path of Array.isArray(module.paths) ? module.paths : []) {
      if (typeof path === 'string' && path) pathEntries.push({ module, path: path.replace(/\\/g, '/') })
    }
  }
  pathEntries.sort((left, right) => right.path.length - left.path.length)
  const prefixMatches = [...mapModules].sort((left, right) => right.name.length - left.name.length)
  return item => {
    const name = typeof item?.module === 'string' ? item.module.trim() : ''
    let target = name ? (byName.get(name.toLowerCase()) ?? null) : null
    if (target || item?.catalog !== false) return target
    if (typeof item?.file === 'string' && item.file) {
      const normalized = item.file.replace(/\\/g, '/').replace(/^\.\//, '')
      for (const entry of pathEntries) {
        const path = entry.path.replace(/\/+$/, '')
        if (normalized === path || normalized.startsWith(`${path}/`)) return entry.module
      }
    }
    if (!name) return null
    const lower = name.toLowerCase()
    for (const module of prefixMatches) {
      const mapName = module.name.toLowerCase()
      if (lower === mapName || lower.startsWith(`${mapName} / `)) return module
    }
    return null
  }
}

export function buildProjectMapView({ map = null, testCaseView = null, stale = false, error = '' } = {}) {
  const cases = Array.isArray(testCaseView?.cases) ? testCaseView.cases : []
  const mapModules = (map?.modules ?? []).map(module => ({
    ...module,
    inMap: true,
    catalogCases: 0,
    discoveredCases: 0,
    caseCount: 0,
  }))
  const resolveMapModule = createMapModuleResolver(mapModules)
  const caseOnlyByModule = new Map()
  for (const item of cases) {
    const name = typeof item.module === 'string' ? item.module.trim() : ''
    const discovered = item.catalog === false
    const target = resolveMapModule(item)
    if (target) {
      if (discovered) target.discoveredCases++
      else target.catalogCases++
      target.caseCount++
      continue
    }
    if (!name) continue
    if (!caseOnlyByModule.has(name)) caseOnlyByModule.set(name, { catalogCases: 0, discoveredCases: 0 })
    const bucket = caseOnlyByModule.get(name)
    if (discovered) bucket.discoveredCases++
    else bucket.catalogCases++
  }
  const caseModuleNames = [...caseOnlyByModule.keys()].sort((left, right) => left.localeCompare(right))
  const moduleOptions = [...mapModules.map(module => ({
    id: module.id,
    name: module.name,
    parentId: module.parentId ?? null,
    inMap: true,
    catalogCases: module.catalogCases,
    discoveredCases: module.discoveredCases,
    caseCount: module.caseCount,
  }))]
  for (const name of caseModuleNames) {
    const bucket = caseOnlyByModule.get(name)
    const catalogCases = bucket.catalogCases
    const discoveredCases = bucket.discoveredCases
    moduleOptions.push({
      id: '',
      name,
      parentId: null,
      inMap: false,
      catalogCases,
      discoveredCases,
      caseCount: catalogCases + discoveredCases,
    })
  }
  const modulesWithoutCatalogCases = mapModules.filter(module => module.catalogCases === 0).map(module => module.name)
  const modulesWithoutAnyCases = mapModules.filter(module => module.caseCount === 0).map(module => module.name)
  const unmappedModules = caseModuleNames
  const unmappedAreas = (map?.areas ?? []).filter(area => !areaCovers(area.path, mapModules.flatMap(module => module.paths))).map(area => area.name)
  const summary = testCaseView?.summary ?? {}
  const gaps = {
    modulesWithoutCatalogCases,
    modulesWithoutAnyCases,
    unmappedModules,
    unmappedAreas,
    discoveredTests: Number.isInteger(summary.discovered) ? summary.discovered : cases.filter(item => item.catalog === false).length,
    missingTestFiles: Number.isInteger(summary.missingFiles) ? summary.missingFiles : cases.filter(item => item.codeStatus === 'missing').length,
    metadataMissing: Number.isInteger(summary.metadataMissing) ? summary.metadataMissing : cases.filter(item => item.metadataMissing).length,
    unverifiedCases: Number.isInteger(summary.unverified) ? summary.unverified : cases.filter(item => item.codeStatus === 'unverified').length,
  }
  const status = error ? 'error' : !map ? 'missing' : stale ? 'stale' : 'ready'
  return {
    exists: !!map,
    status,
    stale: !!stale,
    path: PROJECT_MAP_PATH,
    generatedAt: map?.source?.generatedAt ?? null,
    sourceStamp: map?.source?.stamp ?? null,
    project: map?.project ?? { name: '', summary: '', languages: [], frameworks: [] },
    areas: map?.areas ?? [],
    modules: mapModules,
    moduleOptions,
    gaps,
    testCaseSummary: summary,
    error: error || '',
  }
}
