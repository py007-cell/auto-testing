import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  configureProject,
  createService,
  nodeCommand,
  removeDirectory,
  tempDirectory,
  verifyOnce,
} from '../test-support/helpers.mjs'

test('a zero exit code still fails when the parsed counts report failures', async () => {
  const root = tempDirectory('auto-testing-verify-counts-fail-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 2'); console.log('# pass 1'); console.log('# fail 1')", 0),
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.exitCode, 0)
    assert.deepEqual(run.tests, { passed: 1, failed: 1, total: 2 })
    assert.equal(run.error, '')
    assert.match(run.summary, /1 failed, 1 passed/)
    assert.match(run.command, /-e/)

    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.deepEqual(persisted.tests, { passed: 1, failed: 1, total: 2 })
    assert.equal(persisted.command, run.command)
    assert.ok(existsSync(join(service.config.stateDir, 'runs', run.id, 'stdout.log')))
  } finally {
    removeDirectory(root)
  }
})

test('a zero-test summary fails a verification even with a zero exit code', async () => {
  const root = tempDirectory('auto-testing-verify-counts-zero-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 0'); console.log('# pass 0'); console.log('# fail 0')", 0),
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.exitCode, 0)
    assert.deepEqual(run.tests, { passed: 0, failed: 0, total: 0 })
    assert.match(run.error, /reported zero tests/i)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.deepEqual(persisted.tests, { passed: 0, failed: 0, total: 0 })
    assert.match(persisted.error, /reported zero tests/i)
  } finally {
    removeDirectory(root)
  }
})

test('a non-zero exit code without a test summary is failed and keeps the exit code', async () => {
  const root = tempDirectory('auto-testing-verify-counts-exit-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('no test summary here')", 2),
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.exitCode, 2)
    assert.equal(run.tests, null)
    assert.match(run.error, /exited with code 2/i)
    assert.match(run.summary, /exit code 2/i)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.tests, null)
    assert.match(persisted.error, /exited with code 2/i)
  } finally {
    removeDirectory(root)
  }
})

test('test counts written to stderr are still parsed', async () => {
  const root = tempDirectory('auto-testing-verify-counts-stderr-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.error('# tests 1'); console.error('# pass 1'); console.error('# fail 0')", 0),
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.deepEqual(run.tests, { passed: 1, failed: 0, total: 1 })
    assert.equal(run.stdoutTail, '')
    assert.match(run.stderrTail, /# tests 1/)
    const stderrLog = readFileSync(join(service.config.stateDir, 'runs', run.id, 'stderr.log'), 'utf8')
    assert.match(stderrLog, /# pass 1/)
  } finally {
    removeDirectory(root)
  }
})

test('verification discovers a package.json test:unit script when no command is configured', async () => {
  const root = tempDirectory('auto-testing-verify-detect-')
  try {
    const { service, projectDir } = createService({ root })
    const scriptFile = join(projectDir, 'unit-script.cjs')
    writeFileSync(scriptFile, "console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')\n", 'utf8')
    const command = `"${process.execPath}" "${scriptFile}"`
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({ scripts: { 'test:unit': command } }), 'utf8')
    await configureProject(service, { directory: projectDir, testCommand: '' })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.equal(run.command, command)
    assert.deepEqual(run.tests, { passed: 1, failed: 0, total: 1 })
  } finally {
    removeDirectory(root)
  }
})

test('a configured command wins over the command detected from the project', async () => {
  const root = tempDirectory('auto-testing-verify-precedence-')
  try {
    const { service, projectDir } = createService({ root })
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({
      scripts: { test: nodeCommand("console.log('# tests 1'); console.log('# pass 0'); console.log('# fail 1')", 1) },
    }), 'utf8')
    const configured = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    await configureProject(service, { directory: projectDir, testCommand: configured })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.equal(run.command, configured)
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
  } finally {
    removeDirectory(root)
  }
})

test('verification without any runnable command ends in error and writes no result', async () => {
  const root = tempDirectory('auto-testing-verify-nocommand-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir, testCommand: '' })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'error')
    assert.match(run.error, /No unit test command was configured or detected/i)
    assert.equal(run.resultPath, null)
    assert.equal(existsSync(join(service.config.stateDir, 'runs', run.id, 'result.json')), false)
  } finally {
    removeDirectory(root)
  }
})

function coverageSummary(projectDir, covered, total = 10) {
  return {
    total: { lines: { total, covered, skipped: 0, pct: (covered / total) * 100 } },
    'src/a.js': { lines: { total, covered, skipped: 0, pct: (covered / total) * 100 } },
  }
}

function coverageCommand(projectDir, covered, total = 10, { passed = 2, failed = 0 } = {}) {
  const encoded = Buffer.from(JSON.stringify(coverageSummary(projectDir, covered, total)), 'utf8').toString('base64')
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

test('verification records structured coverage and a passing gate', async () => {
  const root = tempDirectory('auto-testing-verify-coverage-pass-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: coverageCommand(projectDir, 9),
      coverage: { enabled: true, threshold: 80, perFile: false },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'passed')
    assert.equal(run.coverage.format, 'istanbul-summary')
    assert.equal(run.coverage.report, 'coverage/coverage-summary.json')
    assert.equal(run.coverage.percent, 90)
    assert.equal(run.coverage.passed, true)
    assert.equal(run.coverage.threshold, 80)
    assert.deepEqual(run.coverage.lines, { covered: 9, total: 10, percent: 90 })
    assert.match(run.summary, /Coverage: 90% of lines/)
    assert.ok(existsSync(run.coveragePath))
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.coverage.percent, 90)
    assert.match(readFileSync(run.reportPath, 'utf8'), /## Coverage/)
    assert.match(readFileSync(run.reportPath, 'utf8'), /Line coverage: 90% \(9\/10\)/)
    assert.match(service.getRunAsset(run.id, run.coveragePath).content, /"percent": 90/)
  } finally {
    removeDirectory(root)
  }
})

test('verification fails the coverage gate even when the tests pass', async () => {
  const root = tempDirectory('auto-testing-verify-coverage-fail-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: coverageCommand(projectDir, 5),
      coverage: { enabled: true, threshold: 80 },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.exitCode, 0)
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.passed, false)
    assert.equal(run.coverage.percent, 50)
    assert.match(run.error, /Coverage gate failed: line coverage is 50%, below the 80% threshold/)
    assert.match(run.summary, /Coverage gate failed/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.match(persisted.error, /Coverage gate failed/)
    assert.equal(persisted.coverage.passed, false)
    assert.match(readFileSync(run.reportPath, 'utf8'), /Gate: \*\*failed\*\*/)
  } finally {
    removeDirectory(root)
  }
})

test('verification prefers the coverage command over the test command', async () => {
  const root = tempDirectory('auto-testing-verify-coverage-command-')
  try {
    const { service, projectDir } = createService({ root })
    const coverageCommandValue = coverageCommand(projectDir, 9, 10, { passed: 3 })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('no test summary here')", 1),
      coverage: { enabled: true, command: coverageCommandValue, threshold: 80 },
    })

    const run = await verifyOnce(service)

    assert.equal(run.command, coverageCommandValue)
    assert.equal(run.status, 'passed')
    assert.deepEqual(run.tests, { passed: 3, failed: 0, total: 3 })
  } finally {
    removeDirectory(root)
  }
})

test('verification fails with an actionable error when an enabled coverage report is missing', async () => {
  const root = tempDirectory('auto-testing-verify-coverage-missing-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      coverage: { enabled: true, threshold: 80 },
    })

    const run = await verifyOnce(service)

    assert.equal(run.status, 'failed')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /Coverage is enabled but no supported coverage report was found/)
    assert.match(run.summary, /Coverage could not be measured/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.match(persisted.error, /no supported coverage report was found/)
    assert.equal(persisted.coverage, undefined)
  } finally {
    removeDirectory(root)
  }
})
