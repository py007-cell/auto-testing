import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  COVERAGE_REPORT_CANDIDATES,
  applyCoverageGate,
  collectCoverage,
  coverageGateMessage,
  findCoverageReport,
  parseCoverageReport,
  snapshotCoverageReports,
} from '../src/coverage.js'
import { removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

function writeReport(root, relative, content) {
  const target = join(root, ...relative.split('/'))
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  return target
}

test('parseCoverageReport reads Istanbul coverage-final.json with per-file metrics and uncovered locations', () => {
  const root = tempDirectory('auto-testing-coverage-istanbul-final-')
  try {
    const report = writeReport(root, 'coverage/coverage-final.json', {
      [join(root, 'src', 'math.js')]: {
        path: join(root, 'src', 'math.js'),
        statementMap: {
          0: { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } },
          1: { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } },
        },
        s: { 0: 1, 1: 0 },
        fnMap: {
          0: { name: 'add', decl: { start: { line: 1, column: 0 } }, loc: { start: { line: 1, column: 0 } } },
          1: { name: 'sub', decl: { start: { line: 2, column: 4 } }, loc: { start: { line: 2, column: 4 } } },
        },
        f: { 0: 1, 1: 0 },
        branchMap: {
          0: {
            loc: { start: { line: 1, column: 0 } },
            locations: [{ start: { line: 1, column: 0 } }, { start: { line: 2, column: 0 } }],
          },
        },
        b: { 0: [1, 0] },
      },
    })

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'istanbul')
    assert.equal(parsed.percent, 50)
    assert.deepEqual(parsed.lines, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.statements, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.functions, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.branches, { covered: 1, total: 2, percent: 50 })
    assert.equal(parsed.files.length, 1)
    assert.equal(parsed.files[0].file, 'src/math.js')
    assert.equal(parsed.files[0].percent, 50)
    assert.equal(parsed.uncoveredCount, 3)
    assert.deepEqual(
      parsed.uncovered.map(item => [item.file, item.line, item.kind]),
      [
        ['src/math.js', 2, 'statement'],
        ['src/math.js', 2, 'function'],
        ['src/math.js', 2, 'branch'],
      ],
    )
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reads Istanbul coverage-summary.json totals and per-file entries', () => {
  const root = tempDirectory('auto-testing-coverage-istanbul-summary-')
  try {
    const report = writeReport(root, 'coverage/coverage-summary.json', {
      total: {
        lines: { total: 4, covered: 3 },
        statements: { total: 6, covered: 5 },
        functions: { total: 2, covered: 1 },
        branches: { total: 4, covered: 4 },
      },
      [join(root, 'src', 'a.js')]: {
        lines: { total: 2, covered: 1 },
        statements: { total: 2, covered: 1 },
        functions: { total: 2, covered: 0 },
        branches: { total: 2, covered: 2 },
      },
    })

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'istanbul-summary')
    assert.equal(parsed.percent, 75)
    assert.deepEqual(parsed.lines, { covered: 3, total: 4, percent: 75 })
    assert.deepEqual(parsed.statements, { covered: 5, total: 6, percent: 83.33 })
    assert.equal(parsed.files.length, 1)
    assert.equal(parsed.files[0].file, 'src/a.js')
    assert.equal(parsed.files[0].percent, 50)
    assert.deepEqual(parsed.uncovered, [])
    assert.equal(parsed.uncoveredCount, 0)
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reports no uncovered locations for Istanbul summaries with metric gaps', () => {
  const root = tempDirectory('auto-testing-coverage-istanbul-summary-gaps-')
  try {
    const report = writeReport(root, 'coverage/coverage-summary.json', {
      total: {
        lines: { total: 10, covered: 4 },
        statements: { total: 12, covered: 5 },
        functions: { total: 3, covered: 1 },
        branches: { total: 8, covered: 2 },
      },
      [join(root, 'src', 'a.js')]: {
        lines: { total: 6, covered: 2 },
        statements: { total: 7, covered: 2 },
        functions: { total: 2, covered: 0 },
        branches: { total: 4, covered: 1 },
      },
      [join(root, 'src', 'b.js')]: {
        lines: { total: 4, covered: 2 },
        statements: { total: 5, covered: 3 },
        functions: { total: 1, covered: 1 },
        branches: { total: 4, covered: 1 },
      },
    })

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'istanbul-summary')
    assert.equal(parsed.percent, 40)
    assert.deepEqual(parsed.lines, { covered: 4, total: 10, percent: 40 })
    assert.deepEqual(parsed.statements, { covered: 5, total: 12, percent: 41.67 })
    assert.deepEqual(parsed.functions, { covered: 1, total: 3, percent: 33.33 })
    assert.deepEqual(parsed.branches, { covered: 2, total: 8, percent: 25 })
    assert.deepEqual(
      parsed.files.map(file => ({ file: file.file, percent: file.percent })),
      [
        { file: 'src/a.js', percent: 33.33 },
        { file: 'src/b.js', percent: 50 },
      ],
    )
    assert.deepEqual(parsed.files[0].functions, { covered: 0, total: 2, percent: 0 })
    assert.deepEqual(parsed.files[1].lines, { covered: 2, total: 4, percent: 50 })
    assert.deepEqual(parsed.uncovered, [])
    assert.equal(parsed.uncoveredCount, 0)

    const collected = collectCoverage({ root, threshold: 50 })
    assert.deepEqual(collected.uncovered, [])
    assert.equal(collected.uncoveredCount, 0)
    assert.equal(collected.percent, 40)
    assert.equal(collected.passed, false)
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reads coverage.py coverage.json including missing lines and branches', () => {
  const root = tempDirectory('auto-testing-coverage-py-')
  try {
    const report = writeReport(root, 'coverage.json', {
      files: {
        [join(root, 'app', 'main.py')]: {
          summary: { covered_lines: 2, num_statements: 4, covered_branches: 1, num_branches: 2 },
          missing_lines: [3, 4],
          missing_branches: [[4, 0]],
        },
      },
      totals: {
        covered_lines: 2, num_statements: 4,
        covered_branches: 1, num_branches: 2,
        missing_lines: 2, missing_branches: 1,
      },
    })

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'coverage-py')
    assert.equal(parsed.percent, 50)
    assert.deepEqual(parsed.lines, { covered: 2, total: 4, percent: 50 })
    assert.deepEqual(parsed.branches, { covered: 1, total: 2, percent: 50 })
    assert.equal(parsed.files.length, 1)
    assert.equal(parsed.files[0].file, 'app/main.py')
    assert.equal(parsed.functions, null)
    assert.equal(parsed.uncoveredCount, 3)
    assert.deepEqual(
      parsed.uncovered.map(item => [item.file, item.line, item.kind]),
      [
        ['app/main.py', 3, 'line'],
        ['app/main.py', 4, 'line'],
        ['app/main.py', 4, 'branch'],
      ],
    )
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reads LCOV line, function and branch records', () => {
  const root = tempDirectory('auto-testing-coverage-lcov-')
  try {
    const report = writeReport(root, 'coverage/lcov.info', [
      'TN:',
      `SF:${join(root, 'src', 'a.js')}`,
      'FN:1,add',
      'FN:5,sub',
      'FNDA:2,add',
      'FNDA:0,sub',
      'DA:1,2',
      'DA:2,0',
      'LF:2',
      'LH:1',
      'BRDA:1,0,0,1',
      'BRDA:2,0,0,0',
      'BRF:2',
      'BRH:1',
      'FNF:2',
      'FNH:1',
      'end_of_record',
    ].join('\n'))

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'lcov')
    assert.equal(parsed.percent, 50)
    assert.deepEqual(parsed.lines, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.functions, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.branches, { covered: 1, total: 2, percent: 50 })
    assert.equal(parsed.statements, null)
    assert.equal(parsed.files[0].file, 'src/a.js')
    assert.equal(parsed.uncoveredCount, 3)
    assert.deepEqual(
      parsed.uncovered.map(item => [item.line, item.kind]),
      [[2, 'line'], [5, 'function'], [2, 'branch']],
    )
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reads LCOV FN records with an end line', () => {
  const root = tempDirectory('auto-testing-coverage-lcov-fn-end-')
  try {
    const report = writeReport(root, 'coverage/lcov.info', [
      `SF:${join(root, 'src', 'a.js')}`,
      'FN:2,2,add',
      'FN:10,10,multiply',
      'FNDA:1,add',
      'FNDA:0,multiply',
      'DA:2,1',
      'DA:10,0',
      'LF:2',
      'LH:1',
      'FNF:2',
      'FNH:1',
      'end_of_record',
    ].join('\n'))

    const parsed = parseCoverageReport(report, { root })

    assert.deepEqual(parsed.functions, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.uncovered.map(item => [item.line, item.kind]), [[10, 'line'], [10, 'function']])
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport parses LCOV function names with commas and numeric names', () => {
  const root = tempDirectory('auto-testing-coverage-lcov-fn-names-')
  try {
    const report = writeReport(root, 'coverage/lcov.info', [
      `SF:${join(root, 'src', 'a.js')}`,
      'FN:3,5,obj,method',
      'FN:8,42',
      'FN:12,9,run',
      'FNDA:0,obj,method',
      'FNDA:0,42',
      'FNDA:0,run',
      'DA:3,0',
      'DA:8,0',
      'DA:12,0',
      'LF:3',
      'LH:0',
      'FNF:3',
      'FNH:0',
      'end_of_record',
    ].join('\n'))

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.functions.covered, 0)
    assert.equal(parsed.functions.total, 3)
    assert.deepEqual(
      parsed.uncovered.map(item => [item.line, item.kind]),
      [
        [3, 'line'], [8, 'line'], [12, 'line'],
        [3, 'function'], [8, 'function'], [12, 'function'],
      ],
    )
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport falls back to LCOV LF/LH summary counters when no DA records exist', () => {
  const root = tempDirectory('auto-testing-coverage-lcov-summary-')
  try {
    const report = writeReport(root, 'lcov.info', [
      'TN:',
      `SF:${join(root, 'lib', 'b.js')}`,
      'LF:8',
      'LH:6',
      'FNF:2',
      'FNH:1',
      'BRF:4',
      'BRH:2',
      'end_of_record',
    ].join('\n'))

    const parsed = parseCoverageReport(report, { root })

    assert.equal(parsed.format, 'lcov')
    assert.equal(parsed.percent, 75)
    assert.deepEqual(parsed.lines, { covered: 6, total: 8, percent: 75 })
    assert.deepEqual(parsed.functions, { covered: 1, total: 2, percent: 50 })
    assert.deepEqual(parsed.branches, { covered: 2, total: 4, percent: 50 })
    assert.equal(parsed.uncoveredCount, 0)
  } finally {
    removeDirectory(root)
  }
})

test('parseCoverageReport reports missing, empty, malformed and unsupported reports', () => {
  const root = tempDirectory('auto-testing-coverage-errors-')
  try {
    assert.throws(() => parseCoverageReport(join(root, 'missing.json'), { root }), /does not exist/i)
    const empty = writeReport(root, 'empty.json', '   \n')
    assert.throws(() => parseCoverageReport(empty, { root }), /empty/i)
    const malformed = writeReport(root, 'broken.json', '{ not json')
    assert.throws(() => parseCoverageReport(malformed, { root }), /not valid JSON/i)
    const unknownJson = writeReport(root, 'unknown.json', { hello: 'world' })
    assert.throws(() => parseCoverageReport(unknownJson, { root }), /Unsupported coverage report JSON/i)
    const unknownText = writeReport(root, 'unknown.txt', 'hello world')
    assert.throws(() => parseCoverageReport(unknownText, { root }), /Unsupported coverage report format/i)
    const summaryWithoutLines = writeReport(root, 'bad-summary.json', {
      total: { branches: { total: 1, covered: 1 } },
      [join(root, 'src', 'a.js')]: { branches: { total: 1, covered: 1 } },
    })
    assert.throws(() => parseCoverageReport(summaryWithoutLines, { root }), /line coverage totals/i)
    assert.throws(() => parseCoverageReport(root, { root }), /not a file/i)
  } finally {
    removeDirectory(root)
  }
})

test('findCoverageReport prefers known candidates and honours a configured relative path', () => {
  const root = tempDirectory('auto-testing-coverage-find-')
  try {
    assert.equal(findCoverageReport(root), null)
    writeReport(root, 'coverage/lcov.info', 'TN:\n')
    assert.deepEqual(findCoverageReport(root), {
      path: join(root, 'coverage', 'lcov.info'),
      relative: 'coverage/lcov.info',
    })
    writeReport(root, 'coverage.json', '{}')
    assert.equal(findCoverageReport(root).relative, 'coverage.json')
    assert.equal(findCoverageReport(root, 'coverage/lcov.info').relative, 'coverage/lcov.info')
    assert.equal(findCoverageReport(root, 'missing.json'), null)
    assert.throws(() => findCoverageReport(root, '../outside.json'), /must stay inside the project directory/i)
    assert.throws(() => findCoverageReport(root, resolve(root, '..', 'outside.json')), /must stay inside the project directory/i)
  } finally {
    removeDirectory(root)
  }
})

test('applyCoverageGate applies an optional total or per-file threshold', () => {
  const parsed = {
    percent: 75,
    files: [
      { file: 'src/b.ts', percent: 90 },
      { file: 'src/a.ts', percent: 50 },
      { file: 'src/c.ts', percent: 100 },
    ],
  }

  assert.deepEqual(applyCoverageGate(parsed), { passed: null, failedFiles: [], failedFileCount: 0 })
  assert.deepEqual(applyCoverageGate(parsed, { threshold: 0, perFile: true }), {
    passed: null, failedFiles: [], failedFileCount: 0,
  })

  const totalPass = applyCoverageGate(parsed, { threshold: 75 })
  assert.equal(totalPass.passed, true)
  assert.deepEqual(totalPass.failedFiles, [])

  const totalFail = applyCoverageGate(parsed, { threshold: 80 })
  assert.equal(totalFail.passed, false)
  assert.equal(totalFail.failedFileCount, 0)

  const perFileFail = applyCoverageGate(parsed, { threshold: 80, perFile: true })
  assert.equal(perFileFail.passed, false)
  assert.deepEqual(perFileFail.failedFiles, [{ file: 'src/a.ts', percent: 50 }])
  assert.equal(perFileFail.failedFileCount, 1)

  const perFilePass = applyCoverageGate(parsed, { threshold: 50, perFile: true })
  assert.equal(perFilePass.passed, true)
  assert.deepEqual(perFilePass.failedFiles, [])
})

test('collectCoverage reads the report, records the gate and exposes the relative report path', () => {
  const root = tempDirectory('auto-testing-coverage-collect-')
  try {
    writeReport(root, 'coverage/coverage-summary.json', {
      total: {
        lines: { total: 4, covered: 3 },
        statements: { total: 4, covered: 3 },
        functions: { total: 2, covered: 2 },
        branches: { total: 2, covered: 2 },
      },
      [join(root, 'src', 'a.js')]: {
        lines: { total: 4, covered: 3 },
        statements: { total: 4, covered: 3 },
        functions: { total: 2, covered: 2 },
        branches: { total: 2, covered: 2 },
      },
    })

    const coverage = collectCoverage({ root, threshold: 80, command: 'npm run coverage' })

    assert.equal(coverage.format, 'istanbul-summary')
    assert.equal(coverage.report, 'coverage/coverage-summary.json')
    assert.equal(coverage.percent, 75)
    assert.equal(coverage.threshold, 80)
    assert.equal(coverage.perFile, false)
    assert.equal(coverage.passed, false)
    assert.deepEqual(coverage.failedFiles, [])
    assert.equal(coverage.failedFileCount, 0)
    assert.equal(coverage.uncoveredCount, 0)
    assert.equal(coverage.command, 'npm run coverage')

    const recordedOnly = collectCoverage({ root, threshold: 0 })
    assert.equal(recordedOnly.passed, null)
    assert.equal(recordedOnly.command, '')

    assert.throws(
      () => collectCoverage({ root, report: 'coverage/missing.json' }),
      /was not found at coverage\/missing\.json/i,
    )
    const emptyRoot = tempDirectory('auto-testing-coverage-empty-')
    try {
      assert.throws(() => collectCoverage({ root: emptyRoot }), /no supported coverage report was found/i)
    } finally {
      removeDirectory(emptyRoot)
    }
  } finally {
    removeDirectory(root)
  }
})

test('collectCoverage rejects a coverage report that was not created or updated after the snapshot', () => {
  const root = tempDirectory('auto-testing-coverage-fresh-')
  try {
    const before = snapshotCoverageReports(root)
    writeReport(root, 'coverage/coverage-summary.json', {
      total: {
        lines: { total: 4, covered: 3 },
        statements: { total: 4, covered: 3 },
      },
      [join(root, 'src', 'a.js')]: {
        lines: { total: 4, covered: 3 },
        statements: { total: 4, covered: 3 },
      },
    })

    assert.equal(collectCoverage({ root, threshold: 80, before }).percent, 75)

    const stale = snapshotCoverageReports(root)
    assert.throws(
      () => collectCoverage({ root, report: 'coverage/coverage-summary.json', threshold: 80, before: stale }),
      /coverage report at coverage\/coverage-summary\.json was not updated by this run/i,
    )
  } finally {
    removeDirectory(root)
  }
})

test('snapshotCoverageReports records snapshots for configured or candidate report files', () => {
  const root = tempDirectory('auto-testing-coverage-snapshot-')
  try {
    writeReport(root, 'coverage/lcov.info', 'TN:\n')

    const all = snapshotCoverageReports(root)
    const candidates = COVERAGE_REPORT_CANDIDATES.map(candidate => join(root, candidate))
    assert.deepEqual(Object.keys(all).sort(), [...candidates].sort())
    const existing = all[join(root, 'coverage', 'lcov.info')]
    assert.equal(existing.exists, true)
    assert.equal(typeof existing.mtimeMs, 'number')
    assert.ok(existing.size > 0)
    assert.deepEqual(all[join(root, 'lcov.info')], { exists: false })
    assert.deepEqual(all[join(root, 'coverage.json')], { exists: false })

    const configured = snapshotCoverageReports(root, 'reports/custom.json')
    const target = join(root, 'reports', 'custom.json')
    assert.deepEqual(Object.keys(configured), [target])
    assert.deepEqual(configured[target], { exists: false })
    assert.throws(
      () => snapshotCoverageReports(root, '../outside.json'),
      /must stay inside the project directory/i,
    )
  } finally {
    removeDirectory(root)
  }
})

test('collectCoverage accepts an existing report updated after the snapshot', () => {
  const root = tempDirectory('auto-testing-coverage-updated-')
  try {
    const content = JSON.stringify({
      total: { lines: { total: 4, covered: 3 }, statements: { total: 4, covered: 3 } },
      [join(root, 'src', 'a.js')]: {
        lines: { total: 4, covered: 3 },
        statements: { total: 4, covered: 3 },
      },
    })
    const report = writeReport(root, 'coverage/coverage-summary.json', content)
    const fixed = new Date('2024-01-01T00:00:00.000Z')
    utimesSync(report, fixed, fixed)

    const unchanged = snapshotCoverageReports(root, 'coverage/coverage-summary.json')
    writeFileSync(report, content, 'utf8')
    utimesSync(report, fixed, fixed)
    assert.throws(
      () => collectCoverage({ root, report: 'coverage/coverage-summary.json', before: unchanged }),
      /was not updated by this run/i,
    )

    const beforeSize = snapshotCoverageReports(root, 'coverage/coverage-summary.json')
    writeFileSync(report, `${content}\n`, 'utf8')
    assert.equal(
      collectCoverage({ root, report: 'coverage/coverage-summary.json', before: beforeSize }).percent,
      75,
    )

    const beforeTime = snapshotCoverageReports(root, 'coverage/coverage-summary.json')
    const later = new Date('2024-06-01T00:00:00.000Z')
    utimesSync(report, later, later)
    assert.equal(
      collectCoverage({ root, report: 'coverage/coverage-summary.json', before: beforeTime }).percent,
      75,
    )
  } finally {
    removeDirectory(root)
  }
})

test('coverageGateMessage describes total and per-file failures', () => {
  assert.equal(coverageGateMessage(null), '')
  assert.equal(coverageGateMessage({ passed: null, percent: 50, threshold: 80 }), '')
  assert.equal(coverageGateMessage({ passed: true, percent: 90, threshold: 80 }), '')

  assert.equal(
    coverageGateMessage({ passed: false, perFile: false, percent: 75.5, threshold: 80 }),
    'Coverage gate failed: line coverage is 75.5%, below the 80% threshold.',
  )

  const failedFiles = Array.from({ length: 7 }, (_, index) => ({
    file: `src/file-${index + 1}.js`,
    percent: 10 + index,
  }))
  assert.equal(
    coverageGateMessage({ passed: false, perFile: true, threshold: 80, failedFiles, failedFileCount: 7 }),
    'Coverage gate failed: 7 file(s) are below the 80% line threshold: src/file-1.js (10%), src/file-2.js (11%), src/file-3.js (12%), src/file-4.js (13%), src/file-5.js (14%), and 2 more.',
  )
  assert.equal(
    coverageGateMessage({ passed: false, perFile: true, threshold: 80, failedFiles: [], failedFileCount: 0 }),
    'Coverage gate failed: 0 file(s) are below the 80% line threshold.',
  )
})
