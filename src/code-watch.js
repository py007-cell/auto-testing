/** Local code-change watcher: snapshots source files and builds a bounded diff brief. */
import { createHash } from 'node:crypto'
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

const MAX_FILES = 5000
const MAX_FILE_BYTES = 512 * 1024
const MAX_SUMMARY_CHARS = 64 * 1024
const MAX_FILE_DIFF_CHARS = 16 * 1024
const LCS_CELL_LIMIT = 1_500_000
const HUGE_FILE_LINES = 8000

const CODE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.vue', '.svelte', '.astro',
  '.py', '.pyi', '.pyx', '.go', '.rs', '.java', '.kt', '.kts', '.scala', '.groovy', '.cs', '.fs', '.vb',
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx', '.m', '.mm', '.swift', '.rb', '.php', '.dart',
  '.lua', '.r', '.ex', '.exs', '.erl', '.hrl', '.clj', '.cljs', '.cljc', '.sh', '.bash', '.zsh', '.fish',
  '.ps1', '.bat', '.cmd', '.sql', '.graphql', '.gql', '.proto', '.css', '.scss', '.sass', '.less', '.html', '.htm',
])

const SPECIAL_CODE_FILES = new Set([
  'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts',
  'settings.gradle', 'settings.gradle.kts', 'setup.py', 'setup.cfg', 'Pipfile', 'Gemfile', 'Rakefile',
  'composer.json', 'mix.exs', 'Package.swift', 'CMakeLists.txt', 'Makefile', 'build.sbt', 'pubspec.yaml',
  'project.clj', 'deps.edn', 'requirements.txt', 'requirements-dev.txt', 'Dockerfile',
])

const LOCK_FILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb',
  'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.sum', 'composer.lock', 'Gemfile.lock', 'uv.lock',
  'mix.lock', 'pubspec.lock', 'packages.lock.json', 'flake.lock',
])

const IGNORED_DIRECTORIES = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', '.venv', 'venv', 'env', '__pycache__',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nox', 'coverage', 'htmlcov', 'dist', 'build',
  'out', 'target', 'vendor', 'third_party', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.angular',
  '.svelte-kit', '.astro', '.idea', '.vscode', '.github', '.gitlab', '.circleci', 'tests', 'test', '__tests__',
  'spec', 'specs', 'docs', 'doc', 'examples', 'example', 'samples', 'sample', '.auto-testing', '.dsh',
])

const TEST_FILE_PATTERNS = [
  /^test_.*\.py$/i,
  /.*_test\.py$/i,
  /.*\.test\.py$/i,
  /^conftest\.py$/i,
  /.*\.(?:test|spec)\.[cm]?[jt]sx?$/i,
  /.*_test\.(?:go|rb|rs)$/i,
  /.*_spec\.rb$/i,
  /.*(?:Test|Tests)\.(?:java|kt|kts|cs|scala)$/,
]

function normalizePath(value) {
  return value.split(sep).join('/')
}

function rootKey(directory) {
  const resolved = resolve(directory)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function isTestFile(name) {
  return TEST_FILE_PATTERNS.some(pattern => pattern.test(name))
}

/** Whether a relative project path is a source file worth watching. */
export function isWatchableSource(relativePath) {
  const normalized = normalizePath(String(relativePath ?? '')).replace(/^\/+/, '')
  if (!normalized) return false
  const parts = normalized.split('/')
  const name = parts.at(-1) ?? ''
  if (!name || LOCK_FILES.has(name)) return false
  if (name.includes('.min.')) return false
  if (parts.slice(0, -1).some(part => IGNORED_DIRECTORIES.has(part))) return false
  if (name.startsWith('.') && !SPECIAL_CODE_FILES.has(name)) return false
  if (isTestFile(name)) return false
  if (SPECIAL_CODE_FILES.has(name)) return true
  const dot = name.lastIndexOf('.')
  if (dot < 0) return false
  return CODE_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

/**
 * Whether a relative path is production source code that a test-generation
 * conversation must not modify. Test files, test configuration, manifests and
 * ignored trees are outside this set.
 */
export function isProductionSource(relativePath) {
  const normalized = normalizePath(String(relativePath ?? '')).replace(/^\/+/, '')
  if (!normalized) return false
  const name = normalized.split('/').at(-1) ?? ''
  if (SPECIAL_CODE_FILES.has(name)) return false
  if (/\.config\.[cm]?[jt]sx?$/i.test(name)) return false
  if (/^(?:tsconfig|jsconfig|eslint|prettier|babel|jest|vitest|playwright|webpack|vite|rollup|tsup|nodemon|nyc)\./i.test(name)) return false
  const dot = name.lastIndexOf('.')
  if (dot < 0) return false
  return isWatchableSource(normalized) && CODE_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

/** Scan watched source files, optionally storing new content-addressed objects. */
export function scanCodeFiles(directory, { objectsDir = null } = {}) {
  const root = resolve(directory)
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`The local directory no longer exists: ${root}`)
  const files = []
  const stack = ['']
  while (stack.length) {
    const relativeDirectory = stack.pop()
    const absoluteDirectory = relativeDirectory ? join(root, relativeDirectory) : root
    let entries
    try {
      entries = readdirSync(absoluteDirectory, { withFileTypes: true })
    } catch (error) {
      if (!relativeDirectory) throw error
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const path = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) stack.push(path)
        continue
      }
      if (!entry.isFile() || !isWatchableSource(path)) continue
      const absolute = join(root, path)
      let bytes
      try {
        const info = statSync(absolute)
        if (!info.isFile() || info.size > MAX_FILE_BYTES) continue
        bytes = readFileSync(absolute)
      } catch {
        continue
      }
      if (bytes.length > MAX_FILE_BYTES || bytes.includes(0)) continue
      const hash = createHash('sha256').update(bytes).digest('hex')
      if (objectsDir) {
        try {
          mkdirSync(objectsDir, { recursive: true })
          const objectFile = join(objectsDir, hash)
          if (!existsSync(objectFile)) writeFileSync(objectFile, bytes)
        } catch {
          // Objects are a best-effort diff source; hashes still detect changes.
        }
      }
      files.push({ path, absolute, size: bytes.length, hash })
      if (files.length > MAX_FILES) {
        throw new Error(`The code watch found more than ${MAX_FILES} source files; narrow the project directory or disable code watch.`)
      }
    }
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return files
}

/** Directory holding one project's manifest and content-addressed file objects. */
export function codeSnapshotDirectory(stateDir, projectId) {
  const name = createHash('sha1').update(String(projectId ?? '')).digest('hex')
  return join(stateDir, 'code-watch', name)
}

export function clearCodeSnapshot(stateDir, projectId) {
  const directory = codeSnapshotDirectory(stateDir, projectId)
  rmSync(directory, { recursive: true, force: true })
}

function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    renameSync(temporary, file)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

function readManifest(file, directory) {
  if (!existsSync(file)) return null
  let manifest
  try { manifest = JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
  if (!manifest || typeof manifest !== 'object' || manifest.version !== 1) return null
  if (rootKey(manifest.directory ?? '') !== rootKey(directory)) return null
  if (!manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) return null
  const files = {}
  for (const [path, value] of Object.entries(manifest.files)) {
    if (!String(path) || !value || typeof value !== 'object' || typeof value.hash !== 'string' || !value.hash) return null
    files[path] = { hash: value.hash, size: Number.isFinite(value.size) ? value.size : 0 }
  }
  return { ...manifest, files }
}

function writeManifest(file, directory, files) {
  const record = {}
  for (const file of files) record[file.path] = { hash: file.hash, size: file.size }
  writeJsonAtomic(file, { version: 1, directory, updatedAt: new Date().toISOString(), files: record })
  return record
}

function cleanupObjects(objectsDir, keep) {
  if (!existsSync(objectsDir)) return
  for (const name of readdirSync(objectsDir)) {
    if (!keep.has(name)) rmSync(join(objectsDir, name), { force: true })
  }
}

function readObject(objectsDir, hash) {
  if (!hash) return null
  const file = join(objectsDir, hash)
  try { return readFileSync(file, 'utf8') } catch { return null }
}

function splitLines(text) {
  if (text === '') return []
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  if (lines.length && lines.at(-1) === '') lines.pop()
  return lines
}

function coarseOperations(oldLines, newLines) {
  let prefix = 0
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++
  let suffix = 0
  while (
    suffix < oldLines.length - prefix && suffix < newLines.length - prefix
    && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix++
  return [
    ...oldLines.slice(0, prefix).map(line => ({ type: ' ', line })),
    ...oldLines.slice(prefix, oldLines.length - suffix).map(line => ({ type: '-', line })),
    ...newLines.slice(prefix, newLines.length - suffix).map(line => ({ type: '+', line })),
    ...oldLines.slice(oldLines.length - suffix).map(line => ({ type: ' ', line })),
  ]
}

function lineOperations(oldLines, newLines) {
  if (!oldLines.length) return newLines.map(line => ({ type: '+', line }))
  if (!newLines.length) return oldLines.map(line => ({ type: '-', line }))
  if (oldLines.length * newLines.length > LCS_CELL_LIMIT) return coarseOperations(oldLines, newLines)
  const rows = oldLines.length + 1
  const columns = newLines.length + 1
  const table = new Array(rows)
  for (let row = 0; row < rows; row++) table[row] = new Uint32Array(columns)
  for (let i = oldLines.length - 1; i >= 0; i--) {
    for (let j = newLines.length - 1; j >= 0; j--) {
      table[i][j] = oldLines[i] === newLines[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const operations = []
  let i = 0
  let j = 0
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      operations.push({ type: ' ', line: oldLines[i] })
      i++
      j++
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      operations.push({ type: '-', line: oldLines[i] })
      i++
    } else {
      operations.push({ type: '+', line: newLines[j] })
      j++
    }
  }
  while (i < oldLines.length) operations.push({ type: '-', line: oldLines[i++] })
  while (j < newLines.length) operations.push({ type: '+', line: newLines[j++] })
  return operations
}

function unifiedDiff(oldText, newText, { context = 3 } = {}) {
  const oldLines = splitLines(oldText)
  const newLines = splitLines(newText)
  if (oldLines.length + newLines.length > HUGE_FILE_LINES) {
    return '[This file is too large for an inline diff. Inspect the current file and the change list.]'
  }
  const operations = lineOperations(oldLines, newLines)
  const changed = []
  operations.forEach((operation, index) => { if (operation.type !== ' ') changed.push(index) })
  if (!changed.length) return ''
  const ranges = []
  for (const index of changed) {
    const start = Math.max(0, index - context)
    const end = Math.min(operations.length - 1, index + context)
    const last = ranges.at(-1)
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end)
    else ranges.push({ start, end })
  }
  const oldPrefix = new Uint32Array(operations.length + 1)
  const newPrefix = new Uint32Array(operations.length + 1)
  for (let index = 0; index < operations.length; index++) {
    oldPrefix[index + 1] = oldPrefix[index] + (operations[index].type === '+' ? 0 : 1)
    newPrefix[index + 1] = newPrefix[index] + (operations[index].type === '-' ? 0 : 1)
  }
  const lines = []
  for (const range of ranges) {
    const oldCount = oldPrefix[range.end + 1] - oldPrefix[range.start]
    const newCount = newPrefix[range.end + 1] - newPrefix[range.start]
    const oldStart = oldCount === 0 ? 0 : oldPrefix[range.start] + 1
    const newStart = newCount === 0 ? 0 : newPrefix[range.start] + 1
    lines.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (let index = range.start; index <= range.end; index++) {
      const operation = operations[index]
      lines.push(`${operation.type}${operation.line}`)
    }
  }
  return lines.join('\n')
}

function capText(text, limit) {
  if (text.length <= limit) return text
  return `${text.slice(0, Math.max(0, limit - 60))}\n… [diff truncated] …`
}

function formatFileChange(change, objectsDir, root) {
  let oldText = null
  let newText = null
  if (change.status !== 'added') oldText = readObject(objectsDir, change.oldHash)
  if (change.status !== 'deleted') {
    try { newText = readFileSync(join(root, change.path), 'utf8') } catch { newText = null }
  }
  const oldLabel = change.status === 'added' ? '/dev/null' : `a/${change.path}`
  const newLabel = change.status === 'deleted' ? '/dev/null' : `b/${change.path}`
  const header = `--- ${oldLabel}\n+++ ${newLabel}`
  let body
  if (change.status === 'added') {
    const lines = newText === null ? ['[current content unavailable]'] : splitLines(newText)
    const shown = lines.slice(0, 400).map(line => `+${line}`)
    if (lines.length > shown.length) shown.push(`+… ${lines.length - shown.length} more lines`)
    body = shown.join('\n')
  } else if (change.status === 'deleted') {
    const lines = oldText === null ? ['[previous content unavailable]'] : splitLines(oldText)
    const shown = lines.slice(0, 400).map(line => `-${line}`)
    if (lines.length > shown.length) shown.push(`-… ${lines.length - shown.length} more lines`)
    body = shown.join('\n')
  } else if (oldText === null || newText === null) {
    body = '[previous or current content unavailable; inspect the current file]'
  } else {
    body = unifiedDiff(oldText, newText)
  }
  return capText([header, body].filter(Boolean).join('\n'), MAX_FILE_DIFF_CHARS)
}

function focusText(changes) {
  const detail = changes.slice(0, 12).map(change => `${change.status} ${change.path}`).join(', ')
  const suffix = changes.length > 12 ? `, and ${changes.length - 12} more` : ''
  return `Local source changes (${changes.length} file${changes.length === 1 ? '' : 's'}): ${detail}${suffix}`
}

function changeSummary(changes, sections) {
  const lines = [
    `Local source changes since the previous check (${changes.length} file${changes.length === 1 ? '' : 's'}):`,
    ...changes.map(change => `- ${change.status}: ${change.path}`),
    '',
    'Use this change set to decide whether a feature was added, modified, or deleted and needs unit tests.',
    '',
  ]
  for (const section of sections) lines.push(section, '')
  return capText(lines.join('\n'), MAX_SUMMARY_CHARS)
}

/**
 * Compare the current project source with its last snapshot.
 * The first check (or a changed project directory) establishes a baseline.
 */
export function checkProjectCode({ directory, stateDir, projectId }) {
  const root = resolve(directory)
  const snapshot = codeSnapshotDirectory(stateDir, projectId)
  const manifestFile = join(snapshot, 'manifest.json')
  const objectsDir = join(snapshot, 'objects')
  const previous = readManifest(manifestFile, root)
  if (!previous) clearCodeSnapshot(stateDir, projectId)
  mkdirSync(objectsDir, { recursive: true })
  const current = scanCodeFiles(root, { objectsDir })
  if (!previous) {
    const files = writeManifest(manifestFile, root, current)
    cleanupObjects(objectsDir, new Set(Object.values(files).map(file => file.hash)))
    return { baseline: true, changed: false, changes: [], summary: '', fileCount: current.length }
  }
  const currentByPath = new Map(current.map(file => [file.path, file]))
  const previousByPath = new Map(Object.entries(previous.files))
  const changes = []
  for (const file of current) {
    const before = previousByPath.get(file.path)
    if (!before) changes.push({ path: file.path, status: 'added', oldHash: null, newHash: file.hash })
    else if (before.hash !== file.hash) changes.push({ path: file.path, status: 'modified', oldHash: before.hash, newHash: file.hash })
  }
  for (const [path, before] of previousByPath) {
    if (!currentByPath.has(path)) changes.push({ path, status: 'deleted', oldHash: before.hash, newHash: null })
  }
  changes.sort((left, right) => left.path.localeCompare(right.path) || left.status.localeCompare(right.status))
  if (!changes.length) {
    return { baseline: false, changed: false, changes: [], summary: '', fileCount: current.length }
  }
  const sections = changes.map(change => formatFileChange(change, objectsDir, root))
  const summary = changeSummary(changes, sections)
  const files = writeManifest(manifestFile, root, current)
  cleanupObjects(objectsDir, new Set(Object.values(files).map(file => file.hash)))
  return {
    baseline: false,
    changed: true,
    changes: changes.map(({ path, status }) => ({ path, status })),
    focus: focusText(changes),
    summary,
    fileCount: current.length,
  }
}
