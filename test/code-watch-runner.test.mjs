import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AutoTesting } from '../src/runner.js'
import { createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

class RecordingService extends AutoTesting {
  constructor(options) {
    super(options)
    this.startedRuns = []
  }

  async execute(run) {
    this.startedRuns.push(run.id)
  }
}

test('code watch baselines on enable, opens a code-change conversation once per detected change set, and coalesces while busy', async () => {
  const root = tempDirectory('auto-testing-code-runner-')
  const { service, projectDir } = createService({ root, serviceClass: RecordingService })
  try {
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'app.py'), 'def greet():\n    return "hi"\n', 'utf8')
    await service.saveProject({
      repo: '',
      directory: projectDir,
      prWatch: { enabled: false },
      codeWatch: { enabled: true, intervalSeconds: 60 },
    })
    const project = service.getSelectedProject()
    assert.equal(project.codeWatch.enabled, true)
    assert.equal(project.codeWatch.intervalSeconds, 60)
    assert.equal(project.codeWatch.initialized, true)
    assert.equal(project.codeWatch.lastError, null)
    assert.equal(service.state.runs.length, 0)

    const state = service.getState()
    const published = state.projects.find(item => item.id === project.id)
    assert.equal(published.codeWatch.enabled, true)
    assert.equal(published.codeWatchState.initialized, true)

    writeFileSync(join(projectDir, 'src', 'app.py'), 'def greet():\n    return "hello"\n', 'utf8')
    writeFileSync(join(projectDir, 'src', 'extra.py'), 'def extra():\n    return 1\n', 'utf8')
    const first = service.checkCodeChanges(project.id, 'manual')
    assert.equal(first.changed, true)
    const run = service.findRun(first.runId)
    assert.ok(run)
    assert.equal(run.trigger, 'change')
    assert.equal(run.mode, 'generate')
    assert.equal(run.inline, false)
    assert.equal(run.status, 'running')
    assert.deepEqual(run.changeFiles.map(change => change.path).sort(), ['src/app.py', 'src/extra.py'])
    assert.match(run.changeSummary, /Local source changes since the previous check/)
    assert.match(run.changeSummary, /def extra/)
    assert.deepEqual(service.startedRuns, [run.id])
    assert.equal(project.codeWatch.lastChangeAt, first.checkedAt)

    writeFileSync(join(projectDir, 'src', 'app.py'), 'def greet():\n    return "HELLO"\n', 'utf8')
    const busy = service.checkCodeChanges(project.id, 'manual')
    assert.equal(busy.skipped, true)
    assert.equal(busy.busy, true)
    assert.equal(service.state.runs.length, 1)

    service.finishRun(run.id, { status: 'passed', summary: 'code-change conversation finished' })
    const second = service.checkCodeChanges(project.id, 'manual')
    assert.equal(second.changed, true)
    const nextRun = service.findRun(second.runId)
    assert.equal(nextRun.trigger, 'change')
    assert.deepEqual(nextRun.changeFiles, [{ path: 'src/app.py', status: 'modified' }])
    assert.match(nextRun.changeSummary, /return "HELLO"/)
    assert.equal(service.startedRuns.length, 2)
  } finally {
    service.dispose()
    removeDirectory(root)
  }
})

test('disabling code watch resets the baseline and clears the snapshot', async () => {
  const root = tempDirectory('auto-testing-code-disable-')
  const { service, projectDir } = createService({ root, serviceClass: RecordingService })
  try {
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'app.py'), 'value = 1\n', 'utf8')
    await service.saveProject({
      repo: '', directory: projectDir, prWatch: { enabled: false },
      codeWatch: { enabled: true, intervalSeconds: 60 },
    })
    const project = service.getSelectedProject()
    assert.equal(project.codeWatch.initialized, true)
    await service.saveProject({ id: project.id, codeWatch: { enabled: false } })
    assert.equal(project.codeWatch.enabled, false)
    assert.equal(project.codeWatch.initialized, false)
    assert.equal(project.codeWatch.lastCheckAt, null)
    assert.equal(project.codeWatch.lastChangeAt, null)
    assert.equal(service.watchedCodeProjects().length, 0)
    const off = service.checkCodeChanges(project.id, 'manual')
    assert.equal(off.skipped, true)
    assert.match(off.error, /disabled/i)
  } finally {
    service.dispose()
    removeDirectory(root)
  }
})

test('changing the code-watch interval preserves a running baseline', async () => {
  const root = tempDirectory('auto-testing-code-interval-')
  const { service, projectDir } = createService({ root, serviceClass: RecordingService })
  try {
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'app.py'), 'value = 1\n', 'utf8')
    await service.saveProject({ repo: '', directory: projectDir, codeWatch: { enabled: true, intervalSeconds: 60 } })
    const project = service.getSelectedProject()
    const firstCheck = project.codeWatch.lastCheckAt
    await service.saveProject({ id: project.id, codeWatch: { enabled: true, intervalSeconds: 120 } })
    assert.equal(project.codeWatch.intervalSeconds, 120)
    assert.equal(project.codeWatch.initialized, true)
    assert.equal(project.codeWatch.lastCheckAt, firstCheck)
  } finally {
    service.dispose()
    removeDirectory(root)
  }
})
