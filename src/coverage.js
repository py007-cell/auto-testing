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

function floorPercent(value) {
  const floored = Math.floor(value * 100) / 100
  return Object.is(floored, -0) ? 0 : floored
}

function metric(covered, total) {
  const c = Number(covered)
  const t = Number(total)
  if (!Number.isFinite(c) || !Number.isFinite(t) || c < 0 || t < 0) return null
  if (c > t) return null
  return { covered: c, total: t, percent: t === 0 ? 100 : floorPercent((c / t) * 100) }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requireRecord(value, label) {
  if (!isRecord(value)) throw new Error(`${label} must be an object`)
  return value
}

function requireCounter(value, label, { integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) {
    throw new Error(`${label} must be a non-negative ${integer ? 'integer' : 'number'}`)
  }
  return value
}

function requirePositiveInteger(value, label) {
  const number = requireCounter(value, label, { integer: true })
  if (number < 1) throw new Error(`${label} must be a positive integer`)
  return number
}

function requireCounterMap(value, label) {
  const record = requireRecord(value, label)
  for (const [id, count] of Object.entries(record)) requireCounter(count, `${label}[${id}]`)
  return record
}

function requireLocationStart(location, label) {
  const record = requireRecord(location, label)
  const start = requireRecord(record.start, `${label}.start`)
  if (!Number.isInteger(start.line) || start.line < 1) {
    throw new Error(`${label}.start.line must be a positive integer`)
  }
  if (start.column !== undefined && (!Number.isInteger(start.column) || start.column < 0)) {
    throw new Error(`${label}.start.column must be a non-negative integer`)
  }
  return start
}

function requireMatchingKeys(map, counters, context) {
  for (const id of Object.keys(map)) {
    if (!Object.prototype.hasOwnProperty.call(counters, id)) {
      throw new Error(`${context} is missing the counter for id "${id}"`)
    }
  }
  for (const id of Object.keys(counters)) {
    if (!Object.prototype.hasOwnProperty.call(map, id)) {
      throw new Error(`${context} has a counter without a map entry for id "${id}"`)
    }
  }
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

function istanbulSummaryMetric(input, label, required = false) {
  if (input === undefined) {
    if (required) throw new Error(`${label} is required`)
    return null
  }
  const record = requireRecord(input, label)
  const covered = requireCounter(record.covered, `${label}.covered`, { integer: true })
  const total = requireCounter(record.total, `${label}.total`, { integer: true })
  if (covered > total) throw new Error(`${label}.covered must not exceed total`)
  return metric(covered, total)
}

function looksLikeIstanbulSummary(data) {
  if (!isRecord(data) || !isRecord(data.total)) return false
  return ['lines', 'statements', 'functions', 'branches']
    .some(key => isRecord(data.total[key]))
}

function summaryEntry(entry, context, requiredLines) {
  const record = requireRecord(entry, context)
  const lines = istanbulSummaryMetric(record.lines, `${context}.lines`, requiredLines)
  const statements = istanbulSummaryMetric(record.statements, `${context}.statements`)
  const functions = istanbulSummaryMetric(record.functions, `${context}.functions`)
  const branches = istanbulSummaryMetric(record.branches, `${context}.branches`)
  return {
    lines,
    statements,
    functions,
    branches,
    percent: lines?.percent ?? statements?.percent ?? 0,
  }
}

function parseIstanbulSummary(data, root) {
  const totals = summaryEntry(data.total, 'Coverage summary total', true)
  const files = []
  for (const [file, entry] of Object.entries(data)) {
    if (file === 'total') continue
    const shown = displayPath(root, file)
    const converted = summaryEntry(entry, `Coverage summary entry "${shown}"`, true)
    files.push({ file: shown, ...converted })
  }
  if (!files.length) throw new Error('The coverage summary does not contain any file entries')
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
  if (!isRecord(data)) return false
  return Object.values(data).some(entry => isRecord(entry)
    && ['statementMap', 's', 'fnMap', 'f', 'branchMap', 'b'].some(key => key in entry))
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
    const record = requireRecord(entry, `Istanbul coverage entry "${key}"`)
    if (record.path !== undefined && typeof record.path !== 'string') {
      throw new Error(`Istanbul coverage entry "${key}".path must be a string`)
    }
    const file = displayPath(root, typeof record.path === 'string' && record.path ? record.path : key)
    const context = `Istanbul coverage entry "${file}"`
    const statementsMap = requireRecord(record.statementMap, `${context}.statementMap`)
    const statementHits = requireCounterMap(record.s, `${context}.s`)
    const functionsMap = requireRecord(record.fnMap, `${context}.fnMap`)
    const functionHits = requireCounterMap(record.f, `${context}.f`)
    const branchesMap = requireRecord(record.branchMap, `${context}.branchMap`)
    const branchHits = requireRecord(record.b, `${context}.b`)
    requireMatchingKeys(statementsMap, statementHits, `${context} statementMap/s`)
    requireMatchingKeys(functionsMap, functionHits, `${context} fnMap/f`)
    requireMatchingKeys(branchesMap, branchHits, `${context} branchMap/b`)

    const lines = new Map()
    let statementsCovered = 0
    const statementsTotal = Object.keys(statementsMap).length
    for (const id of Object.keys(statementsMap)) {
      const start = requireLocationStart(statementsMap[id], `${context}.statementMap[${id}]`)
      const hit = statementHits[id] > 0
      if (hit) statementsCovered += 1
      // Istanbul defines line coverage by statement start lines, not every line in the statement span.
      lines.set(start.line, (lines.get(start.line) ?? false) || hit)
      if (!hit) {
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
          uncovered.push({ file, line: start.line, column: (start.column ?? 0) + 1, kind: 'statement' })
        }
      }
    }
    const linesTotal = lines.size
    let linesCovered = 0
    for (const hit of lines.values()) if (hit) linesCovered += 1

    let functionsCovered = 0
    const functionsTotal = Object.keys(functionsMap).length
    for (const id of Object.keys(functionsMap)) {
      const fn = requireRecord(functionsMap[id], `${context}.fnMap[${id}]`)
      const location = isRecord(fn.decl) && isRecord(fn.decl.start) ? fn.decl : fn.loc
      const start = requireLocationStart(location, `${context}.fnMap[${id}]`)
      if (functionHits[id] > 0) { functionsCovered += 1; continue }
      uncoveredCount += 1
      if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
        uncovered.push({ file, line: start.line, column: (start.column ?? 0) + 1, kind: 'function' })
      }
    }

    let branchesCovered = 0
    let branchesTotal = 0
    for (const id of Object.keys(branchesMap)) {
      const branch = requireRecord(branchesMap[id], `${context}.branchMap[${id}]`)
      const counts = branchHits[id]
      if (!Array.isArray(counts)) {
        throw new Error(`${context}.b[${id}] must be an array`)
      }
      for (const [index, count] of counts.entries()) {
        requireCounter(count, `${context}.b[${id}][${index}]`)
      }
      const locations = branch.locations
      if (locations !== undefined && (!Array.isArray(locations) || locations.length !== counts.length)) {
        throw new Error(`${context}.branchMap[${id}].locations must match the b counter length`)
      }
      for (let index = 0; index < counts.length; index += 1) {
        branchesTotal += 1
        const location = locations === undefined ? branch.loc : locations[index]
        const start = requireLocationStart(location, `${context}.branchMap[${id}]${locations === undefined ? '.loc' : `.locations[${index}]`}`)
        if (counts[index] > 0) { branchesCovered += 1; continue }
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS) {
          uncovered.push({ file, line: start.line, column: (start.column ?? 0) + 1, kind: 'branch' })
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
  return isRecord(data) && isRecord(data.files) && isRecord(data.totals)
}

function coveragePyLines(summary, context) {
  const record = requireRecord(summary, context)
  const covered = requireCounter(record.covered_lines, `${context}.covered_lines`, { integer: true })
  const total = requireCounter(record.num_statements, `${context}.num_statements`, { integer: true })
  if (covered > total) throw new Error(`${context}.covered_lines must not exceed num_statements`)
  return metric(covered, total)
}

function coveragePyBranches(summary, context) {
  const hasTotal = summary.num_branches !== undefined
  const hasCovered = summary.covered_branches !== undefined
  if (!hasTotal && !hasCovered) return null
  if (!hasTotal || !hasCovered) {
    throw new Error(`${context} must include both num_branches and covered_branches`)
  }
  const covered = requireCounter(summary.covered_branches, `${context}.covered_branches`, { integer: true })
  const total = requireCounter(summary.num_branches, `${context}.num_branches`, { integer: true })
  if (covered > total) throw new Error(`${context}.covered_branches must not exceed num_branches`)
  return metric(covered, total)
}

function parseCoveragePy(data, root) {
  const totals = requireRecord(data.totals, 'Coverage.py totals')
  const lines = coveragePyLines(totals, 'Coverage.py totals')
  const branches = coveragePyBranches(totals, 'Coverage.py totals')
  const missingLinesTotal = totals.missing_lines === undefined
    ? null
    : requireCounter(totals.missing_lines, 'Coverage.py totals.missing_lines', { integer: true })
  const missingBranchesTotal = totals.missing_branches === undefined
    ? null
    : requireCounter(totals.missing_branches, 'Coverage.py totals.missing_branches', { integer: true })
  const sourceFiles = requireRecord(data.files, 'Coverage.py files')
  const files = []
  const uncovered = []
  let uncoveredCount = 0
  for (const [file, value] of Object.entries(sourceFiles)) {
    const shown = displayPath(root, file)
    const context = `Coverage.py entry "${shown}"`
    const entry = requireRecord(value, context)
    const summary = requireRecord(entry.summary, `${context}.summary`)
    const fileLines = coveragePyLines(summary, `${context}.summary`)
    const fileBranches = coveragePyBranches(summary, `${context}.summary`)
    files.push({
      file: shown,
      lines: fileLines,
      statements: fileLines,
      functions: null,
      branches: fileBranches,
      percent: fileLines?.percent ?? 0,
    })
    if (entry.missing_lines !== undefined) {
      if (!Array.isArray(entry.missing_lines)) throw new Error(`${context}.missing_lines must be an array`)
      for (const [index, line] of entry.missing_lines.entries()) {
        requirePositiveInteger(line, `${context}.missing_lines[${index}]`)
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS) uncovered.push({ file: shown, line, column: 1, kind: 'line' })
      }
    }
    if (entry.missing_branches !== undefined) {
      if (!Array.isArray(entry.missing_branches)) throw new Error(`${context}.missing_branches must be an array`)
      for (const [index, branch] of entry.missing_branches.entries()) {
        let line
        if (Array.isArray(branch)) {
          if (branch.length < 1) throw new Error(`${context}.missing_branches[${index}] must not be empty`)
          line = requirePositiveInteger(branch[0], `${context}.missing_branches[${index}][0]`)
          for (let position = 1; position < branch.length; position += 1) {
            requireCounter(branch[position], `${context}.missing_branches[${index}][${position}]`, { integer: true })
          }
        } else {
          line = requirePositiveInteger(branch, `${context}.missing_branches[${index}]`)
        }
        uncoveredCount += 1
        if (uncovered.length < MAX_UNCOVERED_LOCATIONS) uncovered.push({ file: shown, line, column: 1, kind: 'branch' })
      }
    }
  }
  if (!files.length) throw new Error('The coverage.py report does not contain any file coverage')
  if (!uncoveredCount) {
    uncoveredCount = (missingLinesTotal ?? 0) + (missingBranchesTotal ?? 0)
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

function parseLcovNumber(text, label, { integer = false } = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error(`${label} must be a non-negative ${integer ? 'integer' : 'number'}`)
  }
  return requireCounter(Number(text), label, { integer })
}

function parseLcovLine(text, label) {
  if (typeof text !== 'string' || text.trim() === '') throw new Error(`${label} must be a positive integer`)
  return requirePositiveInteger(Number(text), label)
}

function parseLcov(text, root) {
  const files = []
  const uncovered = []
  let uncoveredCount = 0
  const totals = { linesCovered: 0, linesTotal: 0, functionsCovered: 0, functionsTotal: 0, branchesCovered: 0, branchesTotal: 0 }
  let current = null

  const finish = () => {
    if (!current) return
    let linesTotal
    let linesCovered = 0
    if (current.lineHits.size) {
      if ((current.lf === null) !== (current.lh === null)) {
        throw new Error(`The LCOV file "${current.file}" must include both LF and LH`)
      }
      if (current.lf !== null && current.lh > current.lf) {
        throw new Error(`The LCOV file "${current.file}" has LH greater than LF`)
      }
      linesTotal = current.lineHits.size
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
      if (current.lf === null || current.lh === null) {
        throw new Error(`The LCOV file "${current.file}" has no line coverage data`)
      }
      if (current.lh > current.lf) {
        throw new Error(`The LCOV file "${current.file}" has LH greater than LF`)
      }
      linesTotal = current.lf
      linesCovered = current.lh
    }
    const functionsTotal = current.fnHits.size || current.fnf || 0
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
      functionsCovered = current.fnh ?? 0
    }
    let branchesCovered = current.brC
    let branchesTotal = current.brT
    if (!current.hasBranchRecords) {
      branchesCovered = current.brh ?? 0
      branchesTotal = current.brf ?? 0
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
      if (!value.trim()) throw new Error('The LCOV report contains an SF record without a file')
      finish()
      current = {
        file: displayPath(root, value), lineHits: new Map(), fnLines: new Map(), fnHits: new Map(),
        lf: null, lh: null, fnf: null, fnh: null, brf: null, brh: null, brC: 0, brT: 0, hasBranchRecords: false, uncoveredBranches: [],
      }
      continue
    }
    if (!current) continue
    if (tag === 'DA') {
      const parts = value.split(',')
      if (parts.length < 2) throw new Error(`Invalid LCOV DA record: ${JSON.stringify(line)}`)
      const lineNo = parseLcovLine(parts[0], `LCOV DA line number for "${current.file}"`)
      const hits = parseLcovNumber(parts[1], `LCOV DA hits for line ${lineNo} in "${current.file}"`)
      current.lineHits.set(lineNo, Math.max(current.lineHits.get(lineNo) ?? 0, hits))
    } else if (tag === 'FN') {
      const parts = value.split(',')
      if (parts.length < 2) throw new Error(`Invalid LCOV FN record: ${JSON.stringify(line)}`)
      const lineNo = parseLcovLine(parts[0], `LCOV FN line number for "${current.file}"`)
      // LCOV 2.x added an end line: FN:<start>,<end>,<name>. Older records use FN:<start>,<name>.
      const modern = parts.length >= 3 && /^\d+$/.test(parts[1].trim())
      const name = (modern ? parts.slice(2) : parts.slice(1)).join(',')
      if (modern) parseLcovLine(parts[1], `LCOV FN end line for "${current.file}"`)
      if (!name) throw new Error(`Invalid LCOV FN record without a function name: ${JSON.stringify(line)}`)
      current.fnLines.set(name, lineNo)
    } else if (tag === 'FNDA') {
      const comma = value.indexOf(',')
      if (comma === -1) throw new Error(`Invalid LCOV FNDA record: ${JSON.stringify(line)}`)
      const hits = parseLcovNumber(value.slice(0, comma), `LCOV FNDA hits for "${current.file}"`)
      const name = value.slice(comma + 1)
      if (!name) throw new Error(`Invalid LCOV FNDA record without a function name: ${JSON.stringify(line)}`)
      current.fnHits.set(name, hits)
    } else if (tag === 'BRDA') {
      const parts = value.split(',')
      if (parts.length < 4) throw new Error(`Invalid LCOV BRDA record: ${JSON.stringify(line)}`)
      const lineNo = parseLcovLine(parts[0], `LCOV BRDA line number for "${current.file}"`)
      current.hasBranchRecords = true
      current.brT += 1
      const taken = parts[3]
      const count = taken === '-' ? 0 : parseLcovNumber(taken, `LCOV BRDA taken count for line ${lineNo} in "${current.file}"`)
      if (count > 0) current.brC += 1
      else current.uncoveredBranches.push(lineNo)
    } else if (tag === 'LF') {
      current.lf = parseLcovNumber(value, `LCOV LF for "${current.file}"`, { integer: true })
    } else if (tag === 'LH') {
      current.lh = parseLcovNumber(value, `LCOV LH for "${current.file}"`, { integer: true })
    } else if (tag === 'FNF') {
      current.fnf = parseLcovNumber(value, `LCOV FNF for "${current.file}"`, { integer: true })
    } else if (tag === 'FNH') {
      current.fnh = parseLcovNumber(value, `LCOV FNH for "${current.file}"`, { integer: true })
    } else if (tag === 'BRF') {
      current.brf = parseLcovNumber(value, `LCOV BRF for "${current.file}"`, { integer: true })
    } else if (tag === 'BRH') {
      current.brh = parseLcovNumber(value, `LCOV BRH for "${current.file}"`, { integer: true })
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
  const ratio = file => {
    if (file?.lines) {
      return file.lines.total === 0 ? 100 : (file.lines.covered / file.lines.total) * 100
    }
    return Number(file?.percent ?? 0)
  }
  const meets = (value, percent) => {
    if (value?.lines) {
      return value.lines.total === 0 || value.lines.covered * 100 >= limit * value.lines.total
    }
    return Number(percent ?? 0) >= limit
  }
  const files = Array.isArray(parsed.files) ? parsed.files : []
  const failedFiles = perFile
    ? files
      .filter(file => !meets(file, file.percent))
      .sort((left, right) => ratio(left) - ratio(right) || left.file.localeCompare(right.file))
      .map(file => ({ file: file.file, percent: file.lines?.percent ?? file.percent ?? 0 }))
    : []
  const passed = meets({ lines: parsed.lines }, parsed.percent) && failedFiles.length === 0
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
