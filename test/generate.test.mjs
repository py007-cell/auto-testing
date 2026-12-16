import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { followupMessageId } from '../src/core.js'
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

function writeCoverageSummary(projectDir, covered, total = 10) {
  mkdirSync(join(projectDir, 'coverage'), { recursive: true })
  writeFileSync(join(projectDir, 'coverage', 'coverage-summary.json'), JSON.stringify({
    total: { lines: { total, covered, skipped: 0 } },
    'src/a.js': { lines: { total, covered, skipped: 0 } },
  }), 'utf8')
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
    await configureProject(service, {
      directory: projectDir,
      coverage: { enabled: true, report: 'coverage/coverage-summary.json', threshold: 80 },
    })
    writeCoverageSummary(projectDir, 9)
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
      assert.equal(run.coverageBefore[join(projectDir, 'coverage', 'coverage-summary.json')].exists, true)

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

test('startGenerate queues a plugin follow-up in the current conversation without creating a session', async () => {
  const root = tempDirectory('auto-testing-inline-start-')
  try {
    const events = []
    const followups = []
    const unexpected = []
    const agent = {
      id: 'main-conversation',
      status: 'running',
      session: { header: { cwd: root }, snapshotEvents: () => events },
      followup(message) { followups.push(message) },
    }
    const ctx = {
      sessionController: {
        create: async args => { unexpected.push('create'); return { sessionId: args.sessionId } },
        resolveAgent: async () => { unexpected.push('resolveAgent'); return { agent } },
        rename: async () => { unexpected.push('rename') },
        prompt: async () => { unexpected.push('prompt') },
      },
      workspaceRegistry: { create: async () => { unexpected.push('workspace'); return { id: 'workspace-1' } } },
      permissionPresets: { set: () => { unexpected.push('permission') } },
      agents: { get: id => (id === agent.id ? agent : undefined) },
    }
    const { service, projectDir } = createService({ root, ctx })
    await configureProject(service, { directory: projectDir })
    const project = service.getSelectedProject()
    const run = service.createRun({
      mode: 'generate', trigger: 'chat', focus: 'the inline feature', inline: true,
      sessionId: agent.id, projectId: project.id,
    })
    run.status = 'running'
    service.state.activeRunId = run.id
    mkdirSync(service.runDir(run.id), { recursive: true })
    service.persist()

    try {
      await service.startGenerate(run)

      assert.deepEqual(unexpected, [])
      assert.equal(run.sessionId, agent.id)
      assert.equal(run.markerId, followupMessageId(run.id))
      assert.equal(run.startSeq, 0)
      assert.equal(followups.length, 1)
      const message = followups[0]
      assert.equal(message.id, run.markerId)
      assert.equal(message.role, 'user')
      assert.deepEqual(message.source, { kind: 'auto-testing', form: 'relay' })
      assert.equal(message.content[0].type, 'text')
      const prompt = readFileSync(join(service.runDir(run.id), 'prompt.md'), 'utf8')
      assert.equal(message.content[0].text, prompt)
      assert.match(prompt, /the inline feature/)
      assert.match(prompt, /follow-up in the user's existing conversation/i)
      assert.match(prompt, /do not create, fork, or open another conversation/i)
      const expectedResult = join(root, '.auto-testing', run.id, 'result.json')
      assert.equal(run.resultSourceFile, expectedResult)
      assert.ok(prompt.includes(expectedResult))
      assert.equal(existsSync(join(root, '.auto-testing', run.id)), true)
      assert.equal(service.watches.has(run.id), true)

      service.onTurnEnd(agent.id, 5)
      assert.equal(service.pendingFinalize.size, 0, 'the turn that queued the task is not the task turn')
      events.push({ seq: 6, type: 'user/message', data: message })
      service.onTurnEnd(agent.id, 10)
      assert.equal(service.pendingFinalize.has(`${run.id}:0`), true)
    } finally {
      service.dispose()
    }
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate reads an inline result from the conversation workspace and copies it into run artifacts', async () => {
  const root = tempDirectory('auto-testing-inline-finalize-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const documentFile = writeUnitDocument(projectDir)
    const project = service.getSelectedProject()
    const run = service.createRun({
      mode: 'generate', trigger: 'chat', inline: true, sessionId: 'main-conversation', projectId: project.id,
    })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    const sourceFile = join(root, '.auto-testing', run.id, 'result.json')
    mkdirSync(join(root, '.auto-testing', run.id), { recursive: true })
    run.resultSourceFile = sourceFile
    writeFileSync(sourceFile, resultJson(), 'utf8')
    service.persist()

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.resultPath, join(directory, 'result.json'))
    assert.equal(run.unitDocPath, documentFile)
    assert.equal(existsSync(run.resultPath), true)
    assert.equal(existsSync(sourceFile), false)
    assert.equal(existsSync(join(root, '.auto-testing', run.id)), false)
    assert.equal(existsSync(join(stateDir, 'runs', run.id, 'report.md')), true)
  } finally {
    removeDirectory(root)
  }
})

test('a code-change run can complete with skipped when no feature needs new tests', async () => {
  const root = tempDirectory('auto-testing-change-skipped-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const project = service.getSelectedProject()
    const run = service.createRun({ mode: 'generate', trigger: 'change', focus: 'local changes', projectId: project.id })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'result.json'), JSON.stringify({
      status: 'skipped', summary: 'Only comments changed; no feature needs tests.', error: '',
    }), 'utf8')
    service.persist()

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'skipped')
    assert.equal(run.tests, null)
    assert.equal(run.command, '')
    assert.equal(run.unitDoc, null)
    assert.equal(run.unitDocPath, null)
    assert.equal(run.summary, 'Only comments changed; no feature needs tests.')
    assert.equal(run.resultPath, join(directory, 'result.json'))
    assert.equal(service.getState().activeRunId, null)
  } finally {
    removeDirectory(root)
  }
})

test('a skipped result is rejected for an ordinary chat generation run', async () => {
  const root = tempDirectory('auto-testing-chat-skipped-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), JSON.stringify({
      status: 'skipped', summary: 'not allowed for a direct test request',
    }), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'error')
    assert.match(run.error, /status must be "passed" or "failed"/i)
  } finally {
    removeDirectory(root)
  }
})

test('startGenerate for a code-change run opens a new conversation with the diff and skip instructions', async () => {
  const root = tempDirectory('auto-testing-change-start-')
  try {
    const calls = []
    const agent = { id: 'agent-change', session: { snapshotEvents: () => [] }, status: 'idle' }
    const ctx = {
      sessionController: {
        create: async args => { calls.push(['create', args]); return { sessionId: args.sessionId } },
        resolveAgent: async sessionId => { calls.push(['resolve', sessionId]); return { agent } },
        rename: async args => { calls.push(['rename', args]) },
        prompt: async (args, signal) => { calls.push(['prompt', args, signal]) },
      },
      workspaceRegistry: { create: async directory => { calls.push(['workspace', directory]); return { id: 'workspace-change' } } },
      permissionPresets: { set: (session, preset) => { calls.push(['permission', session, preset]) } },
      agents: { get: () => agent },
    }
    const { service, projectDir } = createService({ root, ctx })
    await configureProject(service, { directory: projectDir })
    const project = service.getSelectedProject()
    const run = service.createRun({
      mode: 'generate', trigger: 'change', focus: 'Local source changes (1 file): modified src/app.py',
      changeSummary: 'Local source changes since the previous check (1 file):\n- modified: src/app.py\n\n-return "hi"\n+return "hello"',
      projectId: project.id,
    })
    run.status = 'running'
    service.state.activeRunId = run.id
    mkdirSync(service.runDir(run.id), { recursive: true })
    service.persist()

    try {
      await service.startGenerate(run)

      assert.equal(run.sessionId, `auto-testing-${run.id}`)
      assert.equal(run.inline, false)
      const prompt = readFileSync(join(service.runDir(run.id), 'prompt.md'), 'utf8')
      assert.match(prompt, /## Local source changes/)
      assert.match(prompt, /- modified: src\/app\.py/)
      assert.match(prompt, /"status": "skipped"/)
      assert.match(prompt, /When in doubt, add focused tests/)
      assert.equal(calls.find(call => call[0] === 'create')[1].sessionId, `auto-testing-${run.id}`)
      assert.equal(calls.find(call => call[0] === 'prompt')[1].content[0].text, prompt)
    } finally {
      service.dispose()
    }
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate attaches host-parsed coverage and writes it to result.json and the report', async () => {
  const root = tempDirectory('auto-testing-generate-coverage-pass-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      coverage: { enabled: true, threshold: 80 },
    })
    writeUnitDocument(projectDir)
    writeCoverageSummary(projectDir, 9)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.coverage.format, 'istanbul-summary')
    assert.equal(run.coverage.report, 'coverage/coverage-summary.json')
    assert.equal(run.coverage.percent, 90)
    assert.equal(run.coverage.passed, true)
    assert.equal(run.coveragePath, join(directory, 'coverage.json'))
    assert.equal(existsSync(run.coveragePath), true)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.coverage.percent, 90)
    assert.equal(persisted.coverage.passed, true)
    const report = readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8')
    assert.match(report, /## Coverage/)
    assert.match(report, /Line coverage: 90% \(9\/10\)/)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate turns a passing result into a failed coverage gate', async () => {
  const root = tempDirectory('auto-testing-generate-coverage-fail-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      coverage: { enabled: true, threshold: 80 },
    })
    writeUnitDocument(projectDir)
    writeCoverageSummary(projectDir, 5)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.deepEqual(run.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(run.coverage.passed, false)
    assert.match(run.error, /Coverage gate failed: line coverage is 50%, below the 80% threshold/)
    assert.match(run.summary, /Coverage gate failed/)
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.coverage.passed, false)
    assert.match(persisted.error, /Coverage gate failed/)
    assert.match(readFileSync(join(stateDir, 'runs', run.id, 'report.md'), 'utf8'), /Gate: \*\*failed\*\*/)
  } finally {
    removeDirectory(root)
  }
})

test('finalizeGenerate fails a passing result when an enabled coverage report is missing', async () => {
  const root = tempDirectory('auto-testing-generate-coverage-missing-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      coverage: { enabled: true, threshold: 80 },
    })
    writeUnitDocument(projectDir)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), resultJson(), 'utf8')

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'failed')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
    assert.match(run.error, /Coverage is enabled but no supported coverage report was found/)
    assert.equal(run.summary, 'The unit tests passed, but coverage could not be measured.')
    const persisted = JSON.parse(readFileSync(run.resultPath, 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.match(persisted.error, /no supported coverage report was found/)
    assert.equal(persisted.coverage, undefined)
  } finally {
    removeDirectory(root)
  }
})

test('a skipped code-change result does not require coverage', async () => {
  const root = tempDirectory('auto-testing-generate-coverage-skipped-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, {
      directory: projectDir,
      coverage: { enabled: true, threshold: 80 },
    })
    const run = service.createRun({ mode: 'generate', trigger: 'change', focus: 'local changes' })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'result.json'), JSON.stringify({
      status: 'skipped', summary: 'Only comments changed.', error: '',
    }), 'utf8')
    service.persist()

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'skipped')
    assert.equal(run.coverage, null)
    assert.equal(run.coveragePath, null)
  } finally {
    removeDirectory(root)
  }
})
