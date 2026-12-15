import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AutoTesting } from '../src/runner.js'
import { configureProject, createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

/** Records which run the real queue picks, without spawning a test command. */
class RecordingService extends AutoTesting {
  constructor(options) {
    super(options)
    this.startedRuns = []
  }

  async execute(run) {
    this.startedRuns.push(run.id)
  }
}

test('queued runs execute one at a time in creation order', async () => {
  const root = tempDirectory('auto-testing-queue-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: RecordingService })
    await configureProject(service, { directory: projectDir })

    const first = service.queueVerify({ trigger: 'sidebar' })
    const second = service.queueVerify({ trigger: 'chat' })
    const third = service.queueVerify({ trigger: 'pr' })

    assert.equal(first.status, 'running')
    assert.equal(second.status, 'queued')
    assert.equal(third.status, 'queued')
    assert.equal(service.getState().activeRunId, first.id)
    assert.deepEqual(service.startedRuns, [first.id])

    const finishedFirst = service.finishRun(first.id, { status: 'passed', summary: 'first' })
    assert.equal(finishedFirst.status, 'passed')
    assert.equal(service.findRun(second.id).status, 'running')
    assert.equal(service.findRun(third.id).status, 'queued')
    assert.equal(service.getState().activeRunId, second.id)
    assert.deepEqual(service.startedRuns, [first.id, second.id])

    service.finishRun(second.id, { status: 'failed', summary: 'second' })
    assert.equal(service.findRun(third.id).status, 'running')
    assert.deepEqual(service.startedRuns, [first.id, second.id, third.id])

    service.finishRun(third.id, { status: 'passed', summary: 'third' })
    assert.equal(service.getState().activeRunId, null)
    assert.deepEqual(service.startedRuns, [first.id, second.id, third.id])

    // Runs stay newest first; the next run never starts before the active one finishes.
    assert.deepEqual(service.getState().runs.map(run => ({ id: run.id, status: run.status })), [
      { id: third.id, status: 'passed' },
      { id: second.id, status: 'failed' },
      { id: first.id, status: 'passed' },
    ])
    assert.ok(service.findRun(second.id).finishedAt <= service.findRun(third.id).startedAt)
  } finally {
    removeDirectory(root)
  }
})

test('waitForRun resolves when the run finishes and cancels cleanly through an AbortSignal', async () => {
  const root = tempDirectory('auto-testing-queue-wait-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: RecordingService })
    await configureProject(service, { directory: projectDir })

    const first = service.queueVerify({ trigger: 'sidebar' })
    let settled = false
    const waiter = service.waitForRun(first.id, { timeoutMs: 5_000 })
    const tracked = waiter.then(value => {
      settled = true
      return value
    })
    await Promise.resolve()
    assert.equal(settled, false)

    service.finishRun(first.id, { status: 'passed' })
    const waited = await tracked
    assert.equal(waited.timedOut, false)
    assert.equal(waited.run.status, 'passed')
    assert.equal(service.waiters.size, 0)

    const second = service.queueVerify({ trigger: 'sidebar' })
    const controller = new AbortController()
    const cancelled = service.waitForRun(second.id, { timeoutMs: 5_000, signal: controller.signal })
    const assertion = assert.rejects(cancelled, /wait for the auto-testing run was cancelled/i)
    controller.abort()
    await assertion
    assert.equal(service.waiters.size, 0)
    // The run itself is not cancelled by the wait; it still finishes normally.
    assert.equal(service.findRun(second.id).status, 'running')
    service.finishRun(second.id, { status: 'passed' })
  } finally {
    removeDirectory(root)
  }
})

test('run history is trimmed while active and queued runs are preserved', async () => {
  const root = tempDirectory('auto-testing-queue-prune-')
  try {
    const { service, projectDir } = createService({ root, runLimit: 1 })
    await configureProject(service, { directory: projectDir })

    const active = service.createRun({ mode: 'verify', trigger: 'sidebar' })
    active.status = 'running'
    service.state.activeRunId = active.id

    const queued = service.createRun({ mode: 'verify', trigger: 'sidebar' })
    assert.deepEqual(new Set(service.state.runs.map(run => run.id)), new Set([active.id, queued.id]))

    // Once they are terminal, only the newest run survives the history cap.
    service.state.activeRunId = null
    active.status = 'passed'
    queued.status = 'passed'
    const newest = service.createRun({ mode: 'verify', trigger: 'sidebar' })
    assert.deepEqual(service.state.runs.map(run => run.id), [newest.id])
    assert.equal(newest.status, 'queued')
  } finally {
    removeDirectory(root)
  }
})

test('resume marks an interrupted verification as error and starts the next queued run', async () => {
  const root = tempDirectory('auto-testing-queue-resume-')
  try {
    const { service, projectDir, stateDir } = createService({ root, serviceClass: RecordingService })
    await configureProject(service, { directory: projectDir })

    const interrupted = service.createRun({ mode: 'verify', trigger: 'sidebar' })
    interrupted.status = 'running'
    interrupted.startedAt = new Date().toISOString()
    service.state.activeRunId = interrupted.id
    service.persist()
    const queued = service.createRun({ mode: 'verify', trigger: 'timer' })

    await service.resume()

    assert.equal(interrupted.status, 'error')
    assert.match(interrupted.summary, /interrupted when auto testing stopped/i)
    assert.match(interrupted.error, /stopped while this test command was running/i)
    assert.equal(service.findRun(queued.id).status, 'running')
    assert.equal(service.getState().activeRunId, queued.id)
    assert.deepEqual(service.startedRuns, [queued.id])
    assert.ok(existsSync(join(service.runDir(interrupted.id), 'report.md')))

    const persisted = JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8'))
    assert.equal(persisted.runs.find(run => run.id === interrupted.id).status, 'error')
    service.finishRun(queued.id, { status: 'passed' })
  } finally {
    removeDirectory(root)
  }
})

test('resume marks a generation run that cannot be reattached as error', async () => {
  const root = tempDirectory('auto-testing-queue-resume-generate-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })

    const run = service.createRun({ mode: 'generate', trigger: 'chat' })
    run.status = 'running'
    run.sessionId = 'auto-testing-missing-session'
    service.state.activeRunId = run.id

    await service.resume()

    assert.equal(run.status, 'error')
    assert.match(run.error, /could not be resumed/i)
    assert.equal(service.getState().activeRunId, null)
  } finally {
    removeDirectory(root)
  }
})
