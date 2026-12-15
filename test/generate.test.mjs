import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { configureProject, createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

const DOCUMENT = 'docs/testing/unit-tests.md'

function prepareGenerateRun(service, focus = 'the run lifecycle') {
  const run = service.createRun({ mode: 'generate', trigger: 'chat', focus })
  run.status = 'running'
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  service.persist()
  return { run, directory }
}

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
    testFiles: ['test/one.test.mjs', 'test/two.test.mjs'],
    unitDoc: DOCUMENT,
    summary: 'two tests passed',
    codeFlow: ['index.js apply -> AutoTesting.start', 'pump -> verifyRun'],
    error: '',
    ...overrides,
  })
}

test('finalizeGenerate accepts a valid result.json, resolves its paths and records the run', async () => {
  const root = tempDirectory('auto-testing-generate-valid-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const documentFile = writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.command, 'node --test')
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.deepEqual(run.testFiles, [
      resolve(projectDir, 'test/one.test.mjs'),
      resolve(projectDir, 'test/two.test.mjs'),
    ])
    assert.equal(run.unitDoc, DOCUMENT)
    assert.equal(run.unitDocPath, documentFile)
    assert.deepEqual(run.codeFlow, ['index.js apply -> AutoTesting.start', 'pump -> verifyRun'])
    assert.equal(run.summary, 'two tests passed')
    assert.equal(run.error, '')
    assert.equal(run.resultPath, join(directory, 'result.json'))
    assert.equal(service.getState().activeRunId, null)
    assert.equal(service.getRun(run.id).status, 'passed')

    const report = readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8')
    assert.match(report, /Status: \*\*passed\*\*/)
    assert.match(report, /Code flow/)
    assert.match(report, /index\.js apply -> AutoTesting\.start/)
    assert.match(report, /docs\/testing\/unit-tests\.md/)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate preserves a failed result that reports failed tests', async () => {
  const root = tempDirectory('auto-testing-generate-failed-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson({
      status: 'failed',
      tests: { passed: 1, failed: 1, total: 2 },
      summary: 'one test failed',
    }), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.deepEqual(run.tests, { passed: 1, failed: 1, total: 2 })
    assert.equal(run.summary, 'one test failed')
    assert.equal(run.error, '')
    assert.equal(run.resultPath, join(directory, 'result.json'))
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate rejects every invalid result.json shape without completing the run', async () => {
  const root = tempDirectory('auto-testing-generate-invalid-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    writeUnitDocument(projectDir)

    const cases = [
      {
        name: 'passing result with zero tests',
        content: resultJson({ tests: { passed: 0, failed: 0, total: 0 } }),
        expected: /at least one unit test/i,
      },
      {
        name: 'missing unitDoc',
        content: resultJson({ unitDoc: undefined }),
        expected: /unitDoc/i,
      },
      {
        name: 'unitDoc that does not exist',
        content: resultJson({ unitDoc: 'docs/testing/missing.md' }),
        expected: /does not exist/i,
      },
      {
        name: 'unitDoc outside the project',
        content: resultJson({ unitDoc: '../outside.md' }),
        expected: /leaves the project/i,
      },
      {
        name: 'malformed JSON',
        content: '{ not json',
        expected: /not valid JSON/i,
      },
      {
        name: 'failed result without failed tests or an error',
        content: resultJson({ status: 'failed', tests: { passed: 1, failed: 0, total: 1 }, error: '' }),
        expected: /failed tests or an error/i,
      },
      {
        name: 'total smaller than the reported tests',
        content: resultJson({ tests: { passed: 2, failed: 0, total: 1 } }),
        expected: /tests\.total/i,
      },
    ]

    for (const item of cases) {
      const { run, directory } = prepareGenerateRun(service)
      writeFileSync(join(directory, 'result.json'), item.content, 'utf8')

      service.finalizeGenerate(run.id)

      assert.equal(run.status, 'error', item.name)
      assert.equal(run.summary, 'The unit-test conversation returned an invalid result.', item.name)
      assert.match(run.error, item.expected, item.name)
      assert.equal(run.resultPath, null, item.name)
      assert.equal(service.getState().activeRunId, null, item.name)
      assert.ok(existsSync(join(directory, 'report.md')), item.name)
    }
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate keeps testFiles that escape the project as written', async () => {
  const root = tempDirectory('auto-testing-generate-testfiles-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    const absoluteFile = join(projectDir, 'test', 'absolute.test.mjs')
    writeFileSync(join(directory, 'result.json'), resultJson({
      testFiles: ['../outside.test.mjs', absoluteFile],
    }), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.deepEqual(run.testFiles, ['../outside.test.mjs', absoluteFile])
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate retries a missing result.json and then reports an error', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = tempDirectory('auto-testing-generate-missing-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const { run, directory } = prepareGenerateRun(service)

    service.finalizeGenerate(run.id)
    assert.equal(run.status, 'running')
    assert.equal(service.finalizeTimers.size, 1)

    t.mock.timers.tick(750)
    assert.equal(run.status, 'running')
    assert.equal(service.finalizeTimers.size, 1)

    t.mock.timers.tick(750)
    assert.equal(run.status, 'error')
    assert.equal(run.summary, 'The unit-test conversation ended without a result.')
    assert.match(run.error, /finished without writing/i)
    assert.match(run.error, /result\.json/)
    assert.equal(run.resultPath, null)
    assert.equal(service.state.activeRunId, null)
    assert.equal(existsSync(join(directory, 'result.json')), false)
  } finally {
    removeDirectory(root)
  }
})

test('startGenerate creates the conversation, writes the prompt and removes a stale result', async () => {
  const root = tempDirectory('auto-testing-generate-start-')
  try {
    const calls = []
    const agent = { id: 'agent-1', session: { snapshotEvents: () => [] }, status: 'idle' }
    const ctx = {
      sessionController: {
        create: async args => { calls.push(['create', args]); return { sessionId: args.sessionId } },
        resolveAgent: async sessionId => { calls.push(['resolve', sessionId]); return { agent } },
        rename: async args => { calls.push(['rename', args]) },
        prompt: async (args, signal) => { calls.push(['prompt', args, signal]) },
      },
      workspaceRegistry: {
        create: async directory => { calls.push(['workspace', directory]); return { id: 'workspace-1' } },
      },
      permissionPresets: {
        set: (session, preset) => { calls.push(['permission', session, preset]) },
      },
      agents: { get: () => agent },
    }
    const { service, projectDir } = createService({ root, ctx })
    await configureProject(service, { directory: projectDir })
    const { run, directory } = prepareGenerateRun(service, 'the queue lifecycle')
    writeFileSync(join(directory, 'result.json'), JSON.stringify({ stale: true }), 'utf8')

    try {
      await service.startGenerate(run)

      const call = name => calls.find(item => item[0] === name)
      const sessionId = `auto-testing-${run.id}`
      assert.deepEqual(call('workspace')[1], projectDir)
      assert.deepEqual(call('create')[1], {
        sessionId,
        workspaceId: 'workspace-1',
        agentPreset: 'standard',
      })
      assert.equal(run.sessionId, sessionId)
      assert.deepEqual(call('resolve')[1], sessionId)
      assert.deepEqual(call('permission'), ['permission', agent.session, 'danger-full-access'])
      assert.deepEqual(call('rename')[1], { sessionId, title: run.title })
      assert.equal(existsSync(join(directory, 'result.json')), false)
      const prompt = readFileSync(join(directory, 'prompt.md'), 'utf8')
      assert.match(prompt, /the queue lifecycle/)
      assert.match(prompt, /result\.json/)
      const promptCall = call('prompt')
      assert.equal(promptCall[1].requestId, `auto-testing-${run.id}`)
      assert.equal(promptCall[1].sessionId, sessionId)
      assert.equal(promptCall[1].mode, 'queue')
      assert.equal(promptCall[1].content[0].text, prompt)
      assert.ok(promptCall[2] instanceof AbortSignal)
      assert.equal(promptCall[2].aborted, false)
      assert.equal(service.watches.has(run.id), true)

      service.dispose()
      assert.equal(promptCall[2].aborted, true)
      assert.equal(service.watches.size, 0)
    } finally {
      service.dispose()
    }
  } finally {
    removeDirectory(root)
  }
})

test('startGenerate wraps a prompt submission failure', async () => {
  const root = tempDirectory('auto-testing-generate-prompt-fail-')
  try {
    const agent = { id: 'agent-1', session: { snapshotEvents: () => [] }, status: 'idle' }
    const ctx = {
      sessionController: {
        create: async args => ({ sessionId: args.sessionId }),
        resolveAgent: async () => ({ agent }),
        rename: async () => {},
        prompt: async () => { throw new Error('inbox unavailable') },
      },
      workspaceRegistry: { create: async () => ({ id: 'workspace-1' }) },
      permissionPresets: { set: () => {} },
      agents: { get: () => agent },
    }
    const { service, projectDir } = createService({ root, ctx })
    await configureProject(service, { directory: projectDir })
    const { run } = prepareGenerateRun(service)

    try {
      await assert.rejects(
        service.startGenerate(run),
        /Could not submit the prompt to the unit-test conversation: inbox unavailable/,
      )
      assert.equal(service.watches.has(run.id), false)
    } finally {
      service.dispose()
    }
  } finally {
    removeDirectory(root)
  }
})
