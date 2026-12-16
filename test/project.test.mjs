import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { toolDefinition } from '../index.js'
import { createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

test('resolveProjectTarget registers local projects from the conversation workspace and rejects unrelated workspaces', async () => {
  const root = tempDirectory('auto-testing-local-target-')
  try {
    const { service } = createService({ root })
    const firstDirectory = join(root, 'project-a')
    const secondDirectory = join(root, 'project-b')
    mkdirSync(firstDirectory)
    mkdirSync(secondDirectory)
    writeFileSync(join(firstDirectory, 'pyproject.toml'), '[project]\nname = "a"\n')
    writeFileSync(join(secondDirectory, 'package.json'), '{ "name": "b" }\n')
    await service.saveProject({
      repo: 'owner/name',
      directory: firstDirectory,
      testCommand: 'node --test',
      prWatch: { enabled: false },
    })
    const first = service.getSelectedProject()

    const fallback = await service.resolveProjectTarget({ cwd: root })
    assert.equal(fallback.id, first.id)
    assert.equal(service.state.projects.length, 1)

    const created = await service.resolveProjectTarget({ cwd: secondDirectory })
    assert.equal(created.repo, '')
    assert.equal(service.state.projects.length, 2)
    assert.equal(service.state.selectedProjectId, created.id)
    const state = service.getState()
    assert.equal(state.project.id, created.id)
    assert.equal(state.project.name, 'project-b')
    assert.equal(state.project.local, true)
    assert.equal(state.project.repo, '')
    assert.equal(state.project.prWatch.enabled, false)

    const nested = join(secondDirectory, 'src', 'nested')
    mkdirSync(nested, { recursive: true })
    const nestedTarget = await service.resolveProjectTarget({ cwd: nested })
    assert.equal(nestedTarget.id, created.id)
    assert.equal(service.state.projects.length, 2)

    const unrelated = join(root, 'unrelated')
    mkdirSync(unrelated)
    await assert.rejects(
      service.resolveProjectTarget({ cwd: unrelated }),
      /does not contain the selected project|not a registered project/i,
    )
  } finally {
    removeDirectory(root)
  }
})

test('a new local project can be registered explicitly without a GitHub repository', async () => {
  const root = tempDirectory('auto-testing-local-explicit-')
  try {
    const { service } = createService({ root })
    const directory = join(root, 'local-app')
    mkdirSync(directory)
    const project = await service.resolveProjectTarget({ directory })
    assert.equal(project.repo, '')
    assert.equal(project.name, 'local-app')
    assert.equal(service.state.projects.length, 1)
    assert.equal(service.getState().project.local, true)
    assert.equal(service.getState().project.prWatch.enabled, false)
    const result = await service.checkPrs('manual', project.id)
    assert.equal(result.skipped, true)
    assert.match(result.error, /Local projects do not have pull requests/i)
  } finally {
    removeDirectory(root)
  }
})

test('the unit tool targets the current conversation workspace and queues the task in the current conversation', async () => {
  const root = tempDirectory('auto-testing-local-tool-')
  try {
    const directory = join(root, 'local-feature')
    const project = {
      id: 'project-local',
      name: 'local-feature',
      repo: '',
      repoUrl: '',
      directory,
      testCommand: '',
      local: true,
      prWatch: { enabled: false, intervalSeconds: 60 },
    }
    const calls = []
    const fakeService = {
      async resolveProjectTarget(options) {
        calls.push({ kind: 'resolve', options })
        return project
      },
      queueGenerate(options) {
        calls.push({ kind: 'queue', options })
        return {
          id: 'gen-local',
          mode: 'generate',
          trigger: 'chat',
          status: 'queued',
          inline: true,
          sessionId: options.sessionId,
          title: 'auto-testing · local-feature · gen-local',
          projectId: project.id,
          project,
          focus: options.focus,
        }
      },
    }
    const tool = toolDefinition(fakeService)
    const result = await tool.execute({
      action: 'unit',
      focus: 'the local feature I just wrote',
      wait: true,
    }, {
      agent: { id: 'main-agent', session: { header: { cwd: directory } } },
    })
    assert.equal(calls[0].kind, 'resolve')
    assert.equal(calls[0].options.cwd, directory)
    assert.equal(calls[0].options.directory, undefined)
    assert.equal(calls[1].kind, 'queue')
    assert.equal(calls[1].options.projectId, project.id)
    assert.equal(calls[1].options.focus, 'the local feature I just wrote')
    assert.equal(calls[1].options.inline, true)
    assert.equal(calls[1].options.sessionId, 'main-agent')
    assert.equal(result.action, 'unit')
    assert.equal(result.runId, 'gen-local')
    assert.equal(result.status, 'queued')
    assert.equal(result.projectId, project.id)
    assert.equal(result.projectName, 'local-feature')
    assert.equal(result.directory, directory)
    assert.equal(result.inline, true)
    assert.equal(result.newConversation, false)
    assert.equal(result.sessionId, 'main-agent')
  } finally {
    removeDirectory(root)
  }
})

test('the integration tool queues integration work in the current conversation', async () => {
  const root = tempDirectory('auto-testing-integration-tool-')
  try {
    const directory = join(root, 'integration-feature')
    const project = {
      id: 'project-integration',
      name: 'integration-feature',
      repo: '',
      repoUrl: '',
      directory,
      testCommand: '',
      integrationCommand: 'node integration-runner.mjs',
      local: true,
      prWatch: { enabled: false, intervalSeconds: 60 },
    }
    const calls = []
    const fakeService = {
      async resolveProjectTarget(options) {
        calls.push({ kind: 'resolve', options })
        return project
      },
      queueGenerate(options) {
        calls.push({ kind: 'queue', options })
        return {
          id: 'gen-integration',
          mode: 'generate',
          type: 'integration',
          trigger: 'chat',
          status: 'queued',
          inline: true,
          sessionId: options.sessionId,
          title: 'auto-testing · integration-feature · integration · gen-integration',
          projectId: project.id,
          project,
          focus: options.focus,
        }
      },
    }
    const tool = toolDefinition(fakeService)
    const result = await tool.execute({
      action: 'integration',
      focus: 'checkout wiring',
      directory,
    }, { agent: { id: 'main-agent', session: { header: { cwd: directory } } } })
    assert.equal(calls[0].kind, 'resolve')
    assert.equal(calls[1].kind, 'queue')
    assert.equal(calls[1].options.type, 'integration')
    assert.equal(calls[1].options.inline, true)
    assert.equal(calls[1].options.sessionId, 'main-agent')
    assert.equal(result.action, 'integration')
    assert.equal(result.type, 'integration')
    assert.equal(result.runId, 'gen-integration')
  } finally {
    removeDirectory(root)
  }
})

test('the advanced suite tools queue API e2e, browser e2e and benchmark work in the current conversation', async () => {
  const root = tempDirectory('auto-testing-advanced-tool-')
  try {
    for (const type of ['api_e2e', 'browser_e2e', 'benchmark']) {
      const directory = join(root, type)
      const project = {
        id: `project-${type}`,
        name: `${type}-feature`,
        repo: '', repoUrl: '', directory, local: true,
        apiE2eCommand: 'node api-e2e.mjs',
        apiE2eRequiredEnv: ['PROVIDER_API_KEY'],
        browserE2eCommand: 'playwright test',
        benchmarkCommand: 'vitest bench',
        prWatch: { enabled: false, intervalSeconds: 60 },
      }
      const calls = []
      const fakeService = {
        async resolveProjectTarget(options) {
          calls.push({ kind: 'resolve', options })
          return project
        },
        queueGenerate(options) {
          calls.push({ kind: 'queue', options })
          return {
            id: `gen-${type}`, mode: 'generate', type, trigger: 'chat', status: 'queued',
            inline: true, sessionId: options.sessionId,
            title: `auto-testing · ${project.name} · ${type} · ${type}`,
            projectId: project.id, project, focus: options.focus,
          }
        },
      }
      const tool = toolDefinition(fakeService)
      const result = await tool.execute({
        action: type,
        focus: 'the new user path',
        directory,
        apiE2eCommand: 'node api-e2e.mjs',
        apiE2eRequiredEnv: ['PROVIDER_API_KEY'],
        browserE2eCommand: 'playwright test',
        benchmarkCommand: 'vitest bench',
      }, { agent: { id: 'main-agent', session: { header: { cwd: directory } } } })
      assert.equal(calls[0].kind, 'resolve')
      assert.equal(calls[0].options.apiE2eRequiredEnv[0], 'PROVIDER_API_KEY')
      assert.equal(calls[0].options.browserE2eCommand, 'playwright test')
      assert.equal(calls[0].options.benchmarkCommand, 'vitest bench')
      assert.equal(calls[1].kind, 'queue')
      assert.equal(calls[1].options.type, type)
      assert.equal(calls[1].options.inline, true)
      assert.equal(calls[1].options.sessionId, 'main-agent')
      assert.equal(result.action, type)
      assert.equal(result.type, type)
      assert.equal(result.runId, `gen-${type}`)
    }
  } finally {
    removeDirectory(root)
  }
})

test('runs and recorded test assets stay grouped by project', () => {
  const root = tempDirectory('auto-testing-local-assets-')
  try {
    const { service } = createService({ root })
    const firstDirectory = join(root, 'first')
    const secondDirectory = join(root, 'second')
    mkdirSync(firstDirectory)
    mkdirSync(secondDirectory)
    service.state.projects.push(
      {
        id: 'project-first', name: 'first', repo: '', repoUrl: '', directory: firstDirectory,
        testCommand: '', prWatch: { enabled: false, intervalSeconds: 60 },
        pr: { repo: '', initialized: false, seen: {}, lastCheckAt: null, lastError: null, lastOpenCount: 0 },
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'project-second', name: 'second', repo: '', repoUrl: '', directory: secondDirectory,
        testCommand: '', prWatch: { enabled: false, intervalSeconds: 60 },
        pr: { repo: '', initialized: false, seen: {}, lastCheckAt: null, lastError: null, lastOpenCount: 0 },
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      },
    )
    service.state.selectedProjectId = 'project-second'

    const testFile = join(firstDirectory, 'tests', 'local.test.mjs')
    const unitDoc = join(firstDirectory, 'docs', 'testing', 'unit-tests.md')
    mkdirSync(join(firstDirectory, 'tests'), { recursive: true })
    mkdirSync(join(firstDirectory, 'docs', 'testing'), { recursive: true })
    writeFileSync(testFile, 'test("local", () => {})\n', 'utf8')
    writeFileSync(unitDoc, '# local tests\n', 'utf8')

    const firstRun = service.createRun({ mode: 'generate', trigger: 'chat', projectId: 'project-first', focus: 'first' })
    firstRun.status = 'passed'
    firstRun.finishedAt = '2026-01-01T00:00:00.000Z'
    firstRun.tests = { passed: 1, failed: 0, total: 1 }
    firstRun.testFiles = [testFile]
    firstRun.unitDoc = 'docs/testing/unit-tests.md'
    firstRun.unitDocPath = unitDoc
    const secondRun = service.createRun({ mode: 'generate', trigger: 'chat', projectId: 'project-second', focus: 'second' })
    secondRun.status = 'passed'
    secondRun.finishedAt = '2026-01-02T00:00:00.000Z'
    secondRun.tests = { passed: 1, failed: 0, total: 1 }
    service.persist()

    const state = service.getState()
    assert.equal(state.projects.length, 2)
    assert.equal(state.selectedProjectId, 'project-second')
    assert.equal(state.projects.find(project => project.id === 'project-first').runCount, 1)
    const firstSummary = state.runs.find(run => run.id === firstRun.id)
    assert.equal(firstSummary.projectId, 'project-first')
    assert.equal(firstSummary.projectName, 'first')
    assert.equal(firstSummary.local, true)
    assert.equal(firstSummary.directory, firstDirectory)
    assert.equal(service.findRun(secondRun.id).projectId, 'project-second')

    assert.match(service.getRunAsset(firstRun.id, testFile).content, /test\("local"/)
    assert.match(service.getRunAsset(firstRun.id, unitDoc).content, /# local tests/)
    assert.throws(() => service.getRunAsset(secondRun.id, testFile), /not a test asset/i)
    assert.throws(() => service.getRunAsset(firstRun.id, join(firstDirectory, 'package.json')), /not a test asset/i)
  } finally {
    removeDirectory(root)
  }
})

test('getState returns every retained run so per-project assets are not hidden by a global page', async () => {
  const root = tempDirectory('auto-testing-project-retained-')
  try {
    const { service, projectDir } = createService({ root, runLimit: 40 })
    await service.saveProject({ directory: projectDir, testCommand: '' })
    const project = service.getSelectedProject()
    for (let index = 0; index < 33; index++) {
      const run = service.createRun({
        mode: 'generate', trigger: 'chat', focus: `run ${index}`, projectId: project.id,
      })
      run.status = 'passed'
      run.finishedAt = `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`
    }
    const state = service.getState()
    assert.equal(state.runs.length, 33)
    assert.equal(state.runs.every(run => run.projectId === project.id), true)
  } finally {
    removeDirectory(root)
  }
})
