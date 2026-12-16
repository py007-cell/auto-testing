import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createService,
  nodeCommand,
  removeDirectory,
  tempDirectory,
  verifyOnce,
} from '../test-support/helpers.mjs'
import { snapshotCoverageReports } from '../src/coverage.js'

function summaryReport(projectDir, percent) {
  const total = 100
  const covered = Math.round((percent * total) / 100)
  return {
    total: {
      lines: { total, covered },
      statements: { total, covered },
      functions: { total, covered },
      branches: { total, covered },
    },
    [join(projectDir, 'src', 'app.js')]: {
      lines: { total, covered },
      statements: { total, covered },
      functions: { total, covered },
      branches: { total, covered },
    },
  }
}

function writeCoverageSummary(projectDir, percent, relative = 'coverage/coverage-summary.json') {
  const target = join(projectDir, ...relative.split('/'))
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, JSON.stringify(summaryReport(projectDir, percent)), 'utf8')
  return target
}

function coverageCommand(projectDir, percent, { passed = 2, failed = 0 } = {}) {
  const encoded = Buffer.from(JSON.stringify(summaryReport(projectDir, percent)), 'utf8').toString('base64')
  const script = [
    'const fs=require(\'fs\');',
    'fs.mkdirSync(\'coverage\',{recursive:true});',
    `fs.writeFileSync('coverage/coverage-summary.json',Buffer.from('${encoded}','base64').toString('utf8'));`,
    `console.log('# tests ${passed + failed}');`,
    `console.log('# pass ${passed}');`,
    `console.log('# fail ${failed}')`,
  ].join('')
  return nodeCommand(script, 0)
}

test('verification runs the configured coverage command and records a passing gate', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-pass-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    const coverageCommandValue = coverageCommand(projectDir, 90)
    const testCommand = nodeCommand("console.log('# tests 0'); console.log('# pass 0'); console.log('# fail 0')", 1)
    await service.saveProject({
      directory: projectDir,
      testCommand,
      prWatch: { enabled: false },
      coverage: {
        enabled: true,
        command: coverageCommandValue,
        report: 'coverage/coverage-summary.json',
        threshold: 80,
        perFile: false,
      },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.equal(run.command, coverageCommandValue)
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.format, 'istanbul-summary')
    assert.equal(run.coverage.report, 'coverage/coverage-summary.json')
    assert.equal(run.coverage.percent, 90)
    assert.equal(run.coverage.threshold, 80)
    assert.equal(run.coverage.passed, true)
    assert.equal(run.coverage.command, coverageCommandValue)
    assert.equal(run.coveragePath, join(stateDir, 'runs', run.id, 'coverage.json'))
    assert.ok(existsSync(run.coveragePath))
    assert.match(run.summary, /Coverage: 90% of lines/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.coverage.percent, 90)
    const report = readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8')
    assert.match(report, /## Coverage/)
    assert.match(report, /Line coverage: 90% \(90\/100\)/)
    assert.match(report, /Gate: \*\*passed\*\*/)
  } finally {
    removeDirectory(root)
  }
})

test('verification fails a passing test run when the coverage threshold is not met', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-gate-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    const testCommand = coverageCommand(projectDir, 75, { passed: 3 })
    await service.saveProject({
      directory: projectDir,
      testCommand,
      prWatch: { enabled: false },
      coverage: {
        enabled: true,
        report: 'coverage/coverage-summary.json',
        threshold: 80,
      },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.command, testCommand)
    assert.equal(run.exitCode, 0)
    assert.deepEqual(run.tests, { passed: 3, failed: 0, total: 3 })
    assert.equal(run.coverage.passed, false)
    assert.equal(run.coverage.percent, 75)
    assert.equal(run.error, 'Coverage gate failed: line coverage is 75%, below the 80% threshold.')
    assert.match(run.summary, /Coverage gate failed/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.coverage.passed, false)
    assert.match(persisted.error, /Coverage gate failed/)
    assert.equal(existsSync(run.coveragePath), true)
    const report = readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8')
    assert.match(report, /Gate: \*\*failed\*\*/)
  } finally {
    removeDirectory(root)
  }
})

test('verification fails a passing test run when coverage is enabled but no report exists', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-missing-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      prWatch: { enabled: false },
      coverage: { enabled: true, threshold: 80 },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.deepEqual(run.tests, { passed: 1, failed: 0, total: 1 })
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /no supported coverage report was found/i)
    assert.match(run.summary, /coverage could not be measured/i)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal('coverage' in persisted, false)
  } finally {
    removeDirectory(root)
  }
})

test('verification rejects a coverage report left by an earlier run', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-stale-')
  try {
    const { service, projectDir } = createService({ root })
    writeCoverageSummary(projectDir, 90)
    await service.saveProject({
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      prWatch: { enabled: false },
      coverage: {
        enabled: true,
        report: 'coverage/coverage-summary.json',
        threshold: 80,
      },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.deepEqual(run.tests, { passed: 1, failed: 0, total: 1 })
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /coverage report at coverage\/coverage-summary\.json was not updated by this run/i)
    assert.match(run.summary, /Coverage could not be measured/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.coverage, undefined)
  } finally {
    removeDirectory(root)
  }
})

test('verification accepts an existing coverage report refreshed by the coverage command', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-refresh-')
  try {
    const { service, projectDir } = createService({ root })
    // Write the earlier report with different formatting so its size differs from the fresh one.
    const staleReport = writeCoverageSummary(projectDir, 40)
    writeFileSync(staleReport, JSON.stringify(summaryReport(projectDir, 40), null, 2), 'utf8')
    const coverageCommandValue = coverageCommand(projectDir, 95)
    await service.saveProject({
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 0'); console.log('# fail 1')", 1),
      prWatch: { enabled: false },
      coverage: {
        enabled: true,
        command: coverageCommandValue,
        report: 'coverage/coverage-summary.json',
        threshold: 80,
      },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.percent, 95)
    assert.equal(run.coverage.threshold, 80)
    assert.equal(run.coverage.passed, true)
    assert.equal(run.coverage.command, coverageCommandValue)
  } finally {
    removeDirectory(root)
  }
})

test('a disabled coverage setting is ignored even when its report is missing', async () => {
  const root = tempDirectory('auto-testing-coverage-verify-disabled-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      prWatch: { enabled: false },
      coverage: { enabled: false, report: 'coverage/missing.json', threshold: 99 },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.equal(existsSync(join(stateDir, 'runs', run.id, 'coverage.json')), false)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal('coverage' in persisted, false)
  } finally {
    removeDirectory(root)
  }
})

function writeUnitDocument(projectDir) {
  const file = join(projectDir, 'docs', 'testing', 'unit-tests.md')
  mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
  writeFileSync(file, '# unit tests\n', 'utf8')
  return file
}

function resultJson(overrides = {}) {
  return JSON.stringify({
    status: 'passed',
    command: 'node --test',
    tests: { passed: 2, failed: 0, total: 2 },
    testFiles: ['test/one.test.mjs'],
    unitDoc: 'docs/testing/unit-tests.md',
    summary: 'two tests passed',
    codeFlow: ['index.js apply -> AutoTesting.start'],
    error: '',
    ...overrides,
  })
}

function prepareGenerateRun(service, trigger = 'chat') {
  const run = service.createRun({ mode: 'generate', trigger, focus: 'the run lifecycle' })
  run.status = 'running'
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  service.persist()
  return { run, directory }
}

test('finalizeGenerate records coverage for a generated run and renders it in the report', async () => {
  const root = tempDirectory('auto-testing-coverage-generate-pass-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      coverage: { enabled: true, report: 'coverage/coverage-summary.json', threshold: 80 },
    })
    const documentFile = writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    run.coverageBefore = snapshotCoverageReports(projectDir, 'coverage/coverage-summary.json')
    writeCoverageSummary(projectDir, 85)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.unitDocPath, documentFile)
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.percent, 85)
    assert.equal(run.coverage.passed, true)
    assert.equal(run.coveragePath, join(directory, 'coverage.json'))
    assert.ok(existsSync(run.coveragePath))
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.coverage.percent, 85)
    const report = readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8')
    assert.match(report, /## Coverage/)
    assert.match(report, /Gate: \*\*passed\*\*/)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate turns a passing generated result into failed when the coverage gate fails', async () => {
  const root = tempDirectory('auto-testing-coverage-generate-gate-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      coverage: { enabled: true, report: 'coverage/coverage-summary.json', threshold: 80 },
    })
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    run.coverageBefore = snapshotCoverageReports(projectDir, 'coverage/coverage-summary.json')
    writeCoverageSummary(projectDir, 40)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.passed, false)
    assert.match(run.error, /Coverage gate failed: line coverage is 40%, below the 80% threshold/)
    assert.match(run.summary, /two tests passed/)
    assert.match(run.summary, /Coverage gate failed/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.coverage.passed, false)
    assert.match(persisted.error, /Coverage gate failed/)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate rejects a coverage report left by an earlier run', async () => {
  const root = tempDirectory('auto-testing-coverage-generate-stale-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      coverage: { enabled: true, report: 'coverage/coverage-summary.json', threshold: 80 },
    })
    writeCoverageSummary(projectDir, 85)
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    run.coverageBefore = snapshotCoverageReports(projectDir, 'coverage/coverage-summary.json')
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /coverage report at coverage\/coverage-summary\.json was not updated by this run/i)
    assert.match(run.summary, /coverage could not be measured/i)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.coverage, undefined)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate fails a passing generated result when the configured report is missing', async () => {
  const root = tempDirectory('auto-testing-coverage-generate-missing-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      coverage: { enabled: true, report: 'coverage/coverage-summary.json', threshold: 80 },
    })
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /was not found at coverage\/coverage-summary\.json/)
    assert.equal(run.summary, 'The unit tests passed, but coverage could not be measured.')
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal('coverage' in persisted, false)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate skips coverage measurement for a skipped code-change result', async () => {
  const root = tempDirectory('auto-testing-coverage-generate-skipped-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      coverage: { enabled: true, report: 'coverage/missing.json', threshold: 80 },
    })
    const { run, directory } = prepareGenerateRun(service, 'change')
    writeFileSync(join(directory, 'result.json'), JSON.stringify({
      status: 'skipped',
      summary: 'only comments changed',
      error: '',
    }), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'skipped')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.equal(existsSync(join(directory, 'coverage.json')), false)
  } finally {
    removeDirectory(root)
  }
})

test('saving a project merges partial coverage settings and publishes the normalized values', async () => {
  const root = tempDirectory('auto-testing-coverage-save-')
  try {
    const { service, projectDir } = createService({ root })
    await service.saveProject({
      directory: projectDir,
      coverage: {
        enabled: true,
        command: '  npm run coverage  ',
        report: '  coverage/lcov.info  ',
        threshold: 80.456,
        perFile: true,
      },
    })
    let project = service.getSelectedProject()
    assert.deepEqual(project.coverage, {
      enabled: true,
      command: 'npm run coverage',
      report: 'coverage/lcov.info',
      threshold: 80.46,
      perFile: true,
    })

    await service.saveProject({ id: project.id, coverage: { threshold: 90 } })
    project = service.getSelectedProject()
    assert.deepEqual(project.coverage, {
      enabled: true,
      command: 'npm run coverage',
      report: 'coverage/lcov.info',
      threshold: 90,
      perFile: true,
    })
    assert.deepEqual(service.getState().project.coverage, project.coverage)

    await service.saveProject({ id: project.id, coverage: { enabled: false } })
    project = service.getSelectedProject()
    assert.equal(project.coverage.enabled, false)
    assert.equal(project.coverage.threshold, 90)

    await assert.rejects(
      service.saveProject({ id: project.id, coverage: { threshold: 101 } }),
      /coverage\.threshold must be a number from 0 to 100/i,
    )
    await assert.rejects(
      service.saveProject({ id: project.id, coverage: { report: '../outside.json' } }),
      /coverage\.report must be a relative path/i,
    )
  } finally {
    removeDirectory(root)
  }
})
