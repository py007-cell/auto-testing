import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateStore } from '../src/store.js'
import { AutoTesting } from '../src/runner.js'

function tempDirectory(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

function commandFor(script, exitCode) {
  return `"${process.execPath}" -e "${script}${exitCode ? '; process.exitCode = 1' : ''}"`
}

test('local verification runs a real command, records counts, logs and a report', async () => {
  const root = tempDirectory('auto-testing-runner-')
  const stateDir = join(root, 'state')
  const projectDir = join(root, 'project')
  try {
    mkdirSync(projectDir, { recursive: true })
    const store = new StateStore(stateDir)
    const service = new AutoTesting({
      ctx: {},
      store,
      config: { stateDir, ghPath: '', generateTimeoutMs: 60_000, verifyTimeoutMs: 30_000, runLimit: 60 },
      logger: {},
    })
    await service.saveProject({
      repo: 'owner/name', directory: projectDir, testCommand: commandFor("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0),
      prWatch: { enabled: false },
    })
    const queued = service.queueVerify({ trigger: 'sidebar' })
    const waited = await service.waitForRun(queued.id, { timeoutMs: 30_000 })
    assert.equal(waited.timedOut, false)
    assert.equal(waited.run.status, 'passed')
    assert.deepEqual(waited.run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(service.getState().activeRunId, null)
    assert.ok(existsSync(join(stateDir, 'runs', queued.id, 'stdout.log')))
    assert.ok(existsSync(join(stateDir, 'runs', queued.id, 'stderr.log')))
    assert.ok(existsSync(join(stateDir, 'runs', queued.id, 'report.md')))
    assert.match(readFileSync(join(stateDir, 'runs', queued.id, 'report.md'), 'utf8'), /Status: \*\*passed\*\*/)
    const persisted = JSON.parse(readFileSync(join(stateDir, 'runs', queued.id, 'result.json'), 'utf8'))
    assert.equal(persisted.status, 'passed')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('a failing local verification result includes the failure and preserves the exit code', async () => {
  const root = tempDirectory('auto-testing-runner-fail-')
  const stateDir = join(root, 'state')
  const projectDir = join(root, 'project')
  try {
    mkdirSync(projectDir, { recursive: true })
    const store = new StateStore(stateDir)
    const service = new AutoTesting({
      ctx: {},
      store,
      config: { stateDir, ghPath: '', generateTimeoutMs: 60_000, verifyTimeoutMs: 30_000, runLimit: 60 },
      logger: {},
    })
    await service.saveProject({
      repo: 'owner/name', directory: projectDir, testCommand: commandFor("console.log('# tests 2'); console.log('# pass 1'); console.log('# fail 1')", 1),
      prWatch: { enabled: false },
    })
    const queued = service.queueVerify({ trigger: 'sidebar' })
    const waited = await service.waitForRun(queued.id, { timeoutMs: 30_000 })
    assert.equal(waited.run.status, 'failed')
    assert.equal(waited.run.exitCode, 1)
    assert.deepEqual(waited.run.tests, { passed: 1, failed: 1, total: 2 })
    assert.equal(waited.run.error, '')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('a verification without a project is refused', () => {
  const root = tempDirectory('auto-testing-runner-empty-')
  try {
    const store = new StateStore(join(root, 'state'))
    const service = new AutoTesting({
      ctx: {}, store,
      config: { stateDir: join(root, 'state'), ghPath: '', generateTimeoutMs: 60_000, verifyTimeoutMs: 30_000, runLimit: 60 },
      logger: {},
    })
    assert.throws(() => service.queueVerify(), /Configure the GitHub repository/i)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
