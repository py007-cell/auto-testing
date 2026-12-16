/** Machine-readable coverage parsing and the configured line-coverage gate. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

export const COVERAGE_REPORT_CANDIDATES = [
  'coverage/coverage-final.json',
  'coverage/coverage-summary.json',
  'coverage.json',
  'coverage/lcov.info',
  'lcov.info',
]
export const MAX_COVERAGE_REPORT_BYTES = 32 * 1024 * 1024
export const MAX_UNCOVERED_LOCATIONS = 500
export const MAX_FAILED_FILES = 100

function roundPercent(value) {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

function metric(covered, total) {
  const c = Number(covered)
  const t = Number(total)
  if (!Number.isFinite(c) || !Number.isFinite(t) || c < 0 || t < 0) return null
  const safe = Math.min(c, t)
  return { covered: safe, total: t, percent: t === 0 ? 100 : roundPercent((safe / t) * 100) }
}

function toPosix(value) {
  return String(value).replace(/\\/g, '/')
}

function displayPath(root, file) {
  if (typeof file !== 'string' || !file.trim()) return ''
  const absolute = isAbsolute(file) ? file : resolve(root, file)
  const rel = relative(root, absolute)
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return toPosix(rel)
  return toPosix(file)
}

function resolveReportPath(root, report) {
  if (typeof report !== 'string' || !report.trim()) return null
  const target = resolve(root, report)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`The coverage report path must stay inside the project directory: ${report}`)
  }
  return target
}

/** Find the configured coverage report, or the first known report inside the project. */
export function findCoverageReport(root, configured = '') {
  if (configured) {
    const target = resolveReportPath(root, configured)
    if (!existsSync(target) || !statSync(target).isFile()) return null
    return { path: target, relative: toPosix(relative(root, target)) }
  }
  for (const candidate of COVERAGE_REPORT_CANDIDATES) {
    const target = join(root, candidate)
    try {
      if (existsSync(target) && statSync(target).isFile()) {
        return { path: target, relative: toPosix(relative(root, target)) }
      }
    } catch { /* An unreadable candidate is treated as absent. */ }
  }
  return null
}

function snapshotReport(file) {
  try {
    const info = statSync(file)
    if (info.isFile()) return { exists: true, mtimeMs: info.mtimeMs, size: info.size }
  } catch { /* A missing or unreadable report is snapshotted as absent. */ }
  return { exists: false }
}

/**
 * Record report metadata before a run so a collector can reject a report left by an earlier run.
 * The result is plain JSON because generate runs persist it with the run while the agent works.
 */
export function snapshotCoverageReports(root, configured = '') {
  const files = configured
    ? [resolveReportPath(root, configured)]
    : COVERAGE_REPORT_CANDIDATES.map(candidate => join(root, candidate))
  const snapshot = {}
  for (const file of files) snapshot[file] = snapshotReport(file)
  return snapshot
}

function reportWasUpdated(found, before) {
  if (!before || typeof before !== 'object') return true
  const previous = before[found.path]
  if (!previous || previous.exists !== true) return true
  let current
  try { current = statSync(found.path) } catch { return false }
  return current.isFile() && (current.mtimeMs !== previous.mtimeMs || current.size !== previous.size)
}

function istanbulSummaryMetric(input) {
  if (!input || typeof input !== 'object') return null
  return metric(input.covered, input.total)
}

function looksLikeIstanbulSummary(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  if (!data.total || typeof data.total !== 'object') return false
  return ['lines', 'statements', 'functions', 'branches']
    .some(key => data.total[key] && typeof data.total[key] === 'object')
}

function summaryEntry(entry) {
  const lines = istanbulSummaryMetric(entry?.lines)
  const statements = istanbulSummaryMetric(entry?.statements)
  const functions = istanbulSummaryMetric(entry?.functions)
  const branches = istanbulSummaryMetric(entry?.branches)
  return {
    lines,
    statements,
    functions,
    branches,
    percent: lines?.percent ?? statements?.percent ?? 0,
  }
}

function parseIstanbulSummary(data, root) {
  const totals = summaryEntry(data.total)
  if (!totals.lines) throw new Error('The coverage summary does not include line coverage totals')
  const files = []
  for (const [file, entry] of Object.entries(data)) {
    if (file === 'total') continue
    const converted = summaryEntry(entry)
    files.push({ file: displayPath(root, file), ...converted })
  }
  return {
    format: 'istanbul-summary',
    percent: totals.lines.percent,
    lines: totals.lines,
    statements: totals.statements,
    branches: totals.branches,
    functions: totals.functions,
    files,
    uncovered: [],
    uncoveredCount: 0,
  }
}

function looksLikeIstanbulFinal(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  return Object.values(data).some(entry => entry && typeof entry === 'object'
    && entry.statementMap && entry.s && entry.fnMap && entry.f)
}

function buildResult({ format, lines, statements, branches, functions, files, uncovered, uncoveredCount }) {
  if (!lines) throw new Error('The coverage report does not include line coverage')
  return {
    format,
    percent: lines.percent,
    lines,
    statements,
    branches,
    functions,
    files,
    uncovered,
    uncoveredCount,
  }
}

function parseIstanbulFinal(data, root) {
  const files = []
  const uncovered = []
  let uncoveredCount = 0
  const totals = { linesCovered: 0, linesTotal: 0, statementsCovered: 0, statementsTotal: 0, functionsCovered: 0, functionsTotal: 0, branchesCovered: 0, branchesTotal: 0 }

  for (const [key, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== 'object' || !entry.statementMap || !entry.s) continue
    const file = displayPath(root, typeof entry.path === 'string' && entry.path ? entry.path : key)
    const statementsMap = entry.statementMap ?? {}
    const statementHits = entry.s ?? {}
    const lines = new Map()
    let statementsCovered = 0
    const statementsTotal = Object.keys(statementsMap).length
    for (const id of Object.keys(statementsMap)) {
      const location = statementsMap[id]
      const hit = Number(statementHits[id] ?? 0) > 0
      if (hit) statementsCovered += 1
      const start = location?.start
      if (start && Number.isInteger(start.line) && start.line >= 1) {
        const endLine = Number.isInteger(location?.end?.line) ? location.end.line : start.line
        for (let line = start.line; line <= Math.max(start.line, endLine); line += 1) {
          lines.set(line, (lines.get(line) ?? false) || hit)
        }
        if (!hit) {
          uncoveredCount += 1
          if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
            uncovered.push({ file, line: start.line, column: (Number.isInteger(start.column) ? start.column : 0) + 1, kind: 'statement' })
          }
        }
      }
    }
    const linesTotal = lines.size
    let linesCovered = 0
    for (const hit of lines.values()) if (hit) linesCovered += 1

    let functionsCovered = 0
    const functionsMap = entry.fnMap ?? {}
    const functionHits = entry.f ?? {}
    const functionsTotal = Object.keys(functionsMap).length
    for (const id of Object.keys(functionsMap)) {
      if (Number(functionHits[id] ?? 0) > 0) { functionsCovered += 1; continue }
      const fn = functionsMap[id]
      const start = fn?.decl?.start ?? fn?.loc?.start
      uncoveredCount += 1
      if (uncovered.length < MAX_UNCOVERED_LOCATIONS && start && Number.isInteger(start.line) && start.line >= 1) {
        uncovered.push({ file, line: start.line, column: (Number.isInteger(start.column) ? start.column : 0) + 1, kind: 'function' })
      }
    }

    let branchesCovered = 0
    let branchesTotal = 0
    const branchesMap = entry.branchMap ?? {}
    const branchHits = entry.b ?? {}
    for (const id of Object.keys(branchesMap)) {
      const counts = Array.isArray(branchHits[id]) ? branchHits[id] : []
      const branch = branchesMap[id]
      for (let index = 0; index < counts.length; index += 1) {
        branchesTotal += 1
        if (Number(counts[index]) > 0) { branchesCovered += 1; continue }
        const location = branch?.locations?.[index] ?? branch?.loc
        const start = location?.start
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS && start && Number.isInteger(start.line) && start.line >= 1) {
          uncovered.push({ file, line: start.line, column: (Number.isInteger(start.column) ? start.column : 0) + 1, kind: 'branch' })
        }
      }
    }

    const linesMetric = metric(linesCovered, linesTotal)
    const statements = metric(statementsCovered, statementsTotal)
    const functions = metric(functionsCovered, functionsTotal)
    const branches = metric(branchesCovered, branchesTotal)
    files.push({ file, lines: linesMetric, statements, functions, branches, percent: linesMetric?.percent ?? statements?.percent ?? 0 })
    totals.linesCovered += linesCovered
    totals.linesTotal += linesTotal
    totals.statementsCovered += statementsCovered
    totals.statementsTotal += statementsTotal
    totals.functionsCovered += functionsCovered
    totals.functionsTotal += functionsTotal
    totals.branchesCovered += branchesCovered
    totals.branchesTotal += branchesTotal
  }

  if (!files.length) throw new Error('The coverage report does not contain any Istanbul file coverage')
  return buildResult({
    format: 'istanbul',
    lines: metric(totals.linesCovered, totals.linesTotal),
    statements: metric(totals.statementsCovered, totals.statementsTotal),
    branches: metric(totals.branchesCovered, totals.branchesTotal),
    functions: metric(totals.functionsCovered, totals.functionsTotal),
    files,
    uncovered,
    uncoveredCount,
  })
}

function looksLikeCoveragePy(data) {
  return Boolean(data && typeof data === 'object' && !Array.isArray(data)
    && data.files && typeof data.files === 'object' && data.totals && typeof data.totals === 'object')
}

function coveragePyLines(summary) {
  if (!summary || typeof summary !== 'object') return null
  return metric(summary.covered_lines, summary.num_statements)
}

function parseCoveragePy(data, root) {
  const lines = coveragePyLines(data.totals)
  if (!lines) throw new Error('The coverage.py report does not include line coverage totals')
  let branches = null
  if (typeof data.totals.num_branches === 'number') {
    branches = metric(data.totals.covered_branches ?? 0, data.totals.num_branches)
  }
  const files = []
  const uncovered = []
  let uncoveredCount = 0
  for (const [file, entry] of Object.entries(data.files)) {
    const summary = entry?.summary ?? {}
    const fileLines = coveragePyLines(summary)
    const fileBranches = typeof summary.num_branches === 'number'
      ? metric(summary.covered_branches ?? 0, summary.num_branches)
      : null
    const shown = displayPath(root, file)
    files.push({
      file: shown,
      lines: fileLines,
      statements: fileLines,
      functions: null,
      branches: fileBranches,
      percent: fileLines?.percent ?? 0,
    })
    for (const line of Array.isArray(entry?.missing_lines) ? entry.missing_lines : []) {
      if (!Number.isInteger(line) || line < 1) continue
      uncoveredCount += 1
      if (uncovered.length < MAX_UNCOVERED_LOCATIONS) uncovered.push({ file: shown, line, column: 1, kind: 'line' })
    }
    for (const branch of Array.isArray(entry?.missing_branches) ? entry.missing_branches : []) {
      const line = Array.isArray(branch) ? branch[0] : branch
      if (!Number.isInteger(line) || line < 1) continue
      uncoveredCount += 1
      if (uncovered.length < MAX_UNCOVERED_LOCATIONS) uncovered.push({ file: shown, line, column: 1, kind: 'branch' })
    }
  }
  if (!uncoveredCount) {
    uncoveredCount = (Number(data.totals.missing_lines) || 0) + (Number(data.totals.missing_branches) || 0)
  }
  return buildResult({
    format: 'coverage-py',
    lines,
    statements: lines,
    branches,
    functions: null,
    files,
    uncovered,
    uncoveredCount,
  })
}

function parseLcov(text, root) {
  const files = []
  const uncovered = []
  let uncoveredCount = 0
  const totals = { linesCovered: 0, linesTotal: 0, functionsCovered: 0, functionsTotal: 0, branchesCovered: 0, branchesTotal: 0 }
  let current = null

  const finish = () => {
    if (!current) return
    const linesTotal = current.lineHits.size || current.lf
    let linesCovered = 0
    if (current.lineHits.size) {
      for (const [line, hits] of current.lineHits) {
        if (hits > 0) linesCovered += 1
        else {
          uncoveredCount += 1
          if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
            uncovered.push({ file: current.file, line, column: 1, kind: 'line' })
          }
        }
      }
    } else {
      linesCovered = current.lh
    }
    const functionsTotal = current.fnHits.size || current.fnf
    let functionsCovered = 0
    if (current.fnHits.size) {
      for (const [name, hits] of current.fnHits) {
        if (hits > 0) functionsCovered += 1
        else {
          uncoveredCount += 1
          const line = current.fnLines.get(name) ?? 1
          if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
            uncovered.push({ file: current.file, line, column: 1, kind: 'function' })
          }
        }
      }
    } else {
      functionsCovered = current.fnh
    }
    let branchesCovered = current.brC
    let branchesTotal = current.brT
    if (!current.hasBranchRecords) {
      branchesCovered = current.brh
      branchesTotal = current.brf
    } else {
      for (const line of current.uncoveredBranches) {
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
          uncovered.push({ file: current.file, line, column: 1, kind: 'branch' })
        }
      }
    }
    const linesMetric = metric(linesCovered, linesTotal)
    const functions = metric(functionsCovered, functionsTotal)
    const branches = branchesTotal > 0 ? metric(branchesCovered, branchesTotal) : null
    files.push({ file: current.file, lines: linesMetric, statements: null, functions, branches, percent: linesMetric?.percent ?? 0 })
    totals.linesCovered += linesCovered
    totals.linesTotal += linesTotal
    totals.functionsCovered += functionsCovered
    totals.functionsTotal += functionsTotal
    totals.branchesCovered += branchesCovered
    totals.branchesTotal += branchesTotal
    current = null
  }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line === 'end_of_record') { finish(); continue }
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const tag = line.slice(0, colon)
    const value = line.slice(colon + 1)
    if (tag === 'SF') {
      finish()
      current = {
        file: displayPath(root, value), lineHits: new Map(), fnLines: new Map(), fnHits: new Map(),
        lf: 0, lh: 0, fnf: 0, fnh: 0, brf: 0, brh: 0, brC: 0, brT: 0, hasBranchRecords: false, uncoveredBranches: [],
      }
      continue
    }
    if (!current) continue
    if (tag === 'DA') {
      const [lineText, hitsText] = value.split(',')
      const lineNo = Number(lineText)
      const hits = Number(hitsText)
      if (!Number.isInteger(lineNo) || lineNo < 1 || !Number.isFinite(hits)) continue
      current.lineHits.set(lineNo, Math.max(current.lineHits.get(lineNo) ?? 0, hits))
    } else if (tag === 'FN') {
      const parts = value.split(',')
      if (parts.length < 2) continue
      const lineNo = Number(parts[0])
      if (!Number.isInteger(lineNo) || lineNo < 1) continue
      // LCOV 2.x added an end line: FN:<start>,<end>,<name>. Older records use FN:<start>,<name>.
      const modern = parts.length >= 3 && /^\d+$/.test(parts[1].trim())
      const name = (modern ? parts.slice(2) : parts.slice(1)).join(',')
      if (name) current.fnLines.set(name, lineNo)
    } else if (tag === 'FNDA') {
      const comma = value.indexOf(',')
      if (comma === -1) continue
      const hits = Number(value.slice(0, comma))
      if (Number.isFinite(hits)) current.fnHits.set(value.slice(comma + 1), hits)
    } else if (tag === 'BRDA') {
      const parts = value.split(',')
      const lineNo = Number(parts[0])
      if (!Number.isInteger(lineNo) || lineNo < 1) continue
      current.hasBranchRecords = true
      current.brT += 1
      const taken = parts[3]
      if (taken !== '-' && Number(taken) > 0) current.brC += 1
      else current.uncoveredBranches.push(lineNo)
    } else if (tag === 'LF') {
      current.lf = Number(value) || 0
    } else if (tag === 'LH') {
      current.lh = Number(value) || 0
    } else if (tag === 'FNF') {
      current.fnf = Number(value) || 0
    } else if (tag === 'FNH') {
      current.fnh = Number(value) || 0
    } else if (tag === 'BRF') {
      current.brf = Number(value) || 0
    } else if (tag === 'BRH') {
      current.brh = Number(value) || 0
    }
  }
  finish()
  if (!files.length) throw new Error('The LCOV report does not contain any file records')
  return buildResult({
    format: 'lcov',
    lines: metric(totals.linesCovered, totals.linesTotal),
    statements: null,
    branches: totals.branchesTotal > 0 ? metric(totals.branchesCovered, totals.branchesTotal) : null,
    functions: metric(totals.functionsCovered, totals.functionsTotal),
    files,
    uncovered,
    uncoveredCount,
  })
}

/** Parse one covered report into per-file metrics plus bounded uncovered locations. */
export function parseCoverageReport(filePath, { root = process.cwd() } = {}) {
  let info
  try { info = statSync(filePath) } catch { throw new Error(`The coverage report does not exist: ${filePath}`) }
  if (!info.isFile()) throw new Error(`The coverage report is not a file: ${filePath}`)
  if (info.size > MAX_COVERAGE_REPORT_BYTES) {
    throw new Error(`The coverage report is too large to read (${info.size} bytes; limit ${MAX_COVERAGE_REPORT_BYTES})`)
  }
  const text = readFileSync(filePath, 'utf8')
  const trimmed = text.trim()
  if (!trimmed) throw new Error('The coverage report is empty')
  if (trimmed.startsWith('{')) {
    let data
    try { data = JSON.parse(trimmed) } catch (error) {
      throw new Error(`The coverage report is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (looksLikeCoveragePy(data)) return parseCoveragePy(data, root)
    if (looksLikeIstanbulSummary(data)) return parseIstanbulSummary(data, root)
    if (looksLikeIstanbulFinal(data)) return parseIstanbulFinal(data, root)
    throw new Error('Unsupported coverage report JSON. Expected Istanbul coverage-final.json or coverage-summary.json, or coverage.py coverage.json.')
  }
  if (/^SF:/m.test(text) || /^TN:/m.test(text)) return parseLcov(text, root)
  throw new Error('Unsupported coverage report format. Expected Istanbul JSON, coverage.py JSON, or LCOV info.')
}

/** Apply the line-coverage threshold to the total or to every file. */
export function applyCoverageGate(parsed, { threshold = 0, perFile = false } = {}) {
  const limit = Number(threshold) || 0
  if (limit <= 0) return { passed: null, failedFiles: [], failedFileCount: 0 }
  const failedFiles = perFile
    ? parsed.files
      .filter(file => (file.percent ?? 0) < limit)
      .sort((left, right) => left.percent - right.percent || left.file.localeCompare(right.file))
      .map(file => ({ file: file.file, percent: file.percent }))
    : []
  const passed = parsed.percent >= limit && failedFiles.length === 0
  return { passed, failedFiles, failedFileCount: failedFiles.length }
}

/**
 * Read the configured (or auto-discovered) coverage report, evaluate the gate,
 * and return the bounded structure persisted with a run.
 */
export function collectCoverage({ root, report = '', threshold = 0, perFile = false, command = '', before = null }) {
  const found = findCoverageReport(root, report)
  if (!found) {
    throw new Error(report
      ? `The coverage report was not found at ${report}. Run the coverage command so it writes that file, or update coverage.report.`
      : 'Coverage is enabled but no supported coverage report was found. Run the coverage command with a machine-readable reporter (coverage/coverage-final.json, coverage/coverage-summary.json, coverage.json, coverage/lcov.info or lcov.info), or set coverage.report.')
  }
  if (!reportWasUpdated(found, before)) {
    throw new Error(`The coverage report at ${found.relative} was not updated by this run. Remove stale coverage reports, or make the coverage command write a fresh report to coverage.report.`)
  }
  const parsed = parseCoverageReport(found.path, { root })
  const gate = applyCoverageGate(parsed, { threshold, perFile })
  return {
    format: parsed.format,
    report: found.relative,
    percent: parsed.percent,
    lines: parsed.lines,
    statements: parsed.statements,
    branches: parsed.branches,
    functions: parsed.functions,
    threshold: Number(threshold) || 0,
    perFile: perFile === true,
    passed: gate.passed,
    failedFiles: gate.failedFiles.slice(0, MAX_FAILED_FILES),
    failedFileCount: gate.failedFileCount,
    uncovered: parsed.uncovered.slice(0, MAX_UNCOVERED_LOCATIONS),
    uncoveredCount: parsed.uncoveredCount,
    command: typeof command === 'string' ? command : '',
  }
}

/** Actionable error for a failed threshold gate; empty when it did not fail. */
export function coverageGateMessage(coverage) {
  if (!coverage || coverage.passed !== false) return ''
  if (coverage.perFile) {
    const listed = coverage.failedFiles.slice(0, 5).map(item => `${item.file} (${item.percent}%)`).join(', ')
    const more = coverage.failedFileCount > 5 ? `, and ${coverage.failedFileCount - 5} more` : ''
    return `Coverage gate failed: ${coverage.failedFileCount} file(s) are below the ${coverage.threshold}% line threshold${listed ? `: ${listed}${more}` : ''}.`
  }
  return `Coverage gate failed: line coverage is ${coverage.percent}%, below the ${coverage.threshold}% threshold.`
}
