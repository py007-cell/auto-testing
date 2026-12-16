import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildIntegrationPrompt } from '../src/core.js'
import { isProductionSource, scanCodeFiles } from '../src/code-watch.js'
import {
  validateIntegrationPlan,
  validateIntegrationPlanCoverage,
  validateIntegrationResult,
} from '../src/integration.js'
import {
  configureProject, createService, nodeCommand, removeDirectory, tempDirectory,
} from '../test-support/helpers.mjs'

const PLAN_PATH = 'tests/integration/plan.json'
const DOC_PATH = 'docs/testing/integration-tests.md'
const TEST_FILE = 'tests/integration/test_flow.test.mjs'

function plan(overrides = {}) {
  return {
    version: 1,
    suite: 'integration',
    entry: { kind: 'cli', public: true, boot: 'node cli.js' },
    boundaries: [{ name: 'clock', replace: 'fixed clock', via: 'test configuration' }],
    harness: ['tests/integration/support/harness.mjs'],
    scenarios: [{
      id: 'int-flow', setup: 'create a temp database', action: 'run the real command',
      oracle: 'the command exits zero and persists the row', evidence: ['exit code 0', 'database row'],
    }],
    command: 'node integration-runner.mjs',
    ...overrides,
  }
}

function integrationResult(overrides = {}) {
  return {
    status: 'passed',
    command: 'node integration-runner.mjs',
    tests: { passed: 1, failed: 0, total: 1 },
    testFiles: [TEST_FILE],
    integrationDoc: DOC_PATH,
    plan: PLAN_PATH,
    scenarios: [{ id: 'int-flow', status: 'passed', evidence: ['exit code 0', 'database row'] }],
    summary: 'the integration flow passed',
    codeFlow: ['cli -> service -> repository'],
    error: '',
    ...overrides,
  }
}

function writeIntegrationFiles(projectDir, command) {
  mkdirSync(join(projectDir, 'tests', 'integration'), { recursive: true })
  mkdirSync(join(projectDir, 'tests', 'integration', 'support'), { recursive: true })
  mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
  writeFileSync(join(projectDir, PLAN_PATH), JSON.stringify({ ...plan(), command }, null, 2), 'utf8')
  writeFileSync(join(projectDir, DOC_PATH), '# integration tests\n', 'utf8')
  writeFileSync(join(projectDir, TEST_FILE), '// generated integration test\n', 'utf8')
}

function prepareGenerateRun(service) {
  const run = service.createRun({
    mode: 'generate', trigger: 'chat', type: 'integration', focus: 'checkout integration',
  })
  run.status = 'running'
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  service.persist()
  return { run, directory }
}

test('integration plan validation requires a real entry, boundaries, scenario oracles and evidence', () => {
  const valid = validateIntegrationPlan(plan())
  assert.equal(valid.suite, 'integration')
  assert.equal(valid.scenarios[0].id, 'int-flow')
  assert.equal(valid.scenarios[0].oracle, 'the command exits zero and persists the row')
  assert.throws(() => validateIntegrationPlan(plan({ suite: 'unit' })), /suite "integration"/i)
  assert.throws(() => validateIntegrationPlan(plan({
    scenarios: [{ id: 'a', oracle: 'x', evidence: [] }],
  })), /evidence/i)
  assert.throws(() => validateIntegrationPlan(plan({
    scenarios: [{ id: 'a', oracle: 'x', evidence: ['y'] }, { id: 'a', oracle: 'z', evidence: ['w'] }],
  })), /duplicate scenario id/i)
  assert.throws(() => validateIntegrationPlan(plan({ scenarios: [] })), /non-empty/i)
  assert.throws(() => validateIntegrationPlan('{ broken'), /not valid JSON/i)
})

test('integration result validation accepts scenario evidence without a parsed test count', () => {
  const valid = validateIntegrationResult(integrationResult({ tests: undefined }))
  assert.equal(valid.status, 'passed')
  assert.equal(valid.tests, null)
  assert.equal(valid.plan, PLAN_PATH)
  assert.equal(valid.integrationDoc, DOC_PATH)
  assert.throws(() => validateIntegrationResult(integrationResult({
    scenarios: [{ id: 'int-flow', status: 'passed', evidence: [] }],
  })), /evidence/i)
  assert.throws(() => validateIntegrationResult(integrationResult({ plan: '' })), /plan/i)
  assert.throws(() => validateIntegrationResult(integrationResult({ integrationDoc: '' })), /integrationDoc/i)
  assert.throws(() => validateIntegrationResult(integrationResult({
    scenarios: [{ id: 'int-flow', status: 'failed', evidence: ['error'] }],
  })), /passing result cannot include failed/i)
})

test('a passing plan requires every planned scenario; a failed result may be partial', () => {
  const fullPlan = validateIntegrationPlan(plan({
    scenarios: [
      { id: 'a', oracle: 'x', evidence: ['y'] },
      { id: 'b', oracle: 'z', evidence: ['w'] },
    ],
  }))
  const passed = validateIntegrationResult(integrationResult({
    scenarios: [{ id: 'a', status: 'passed', evidence: ['y'] }],
  }))
  assert.throws(() => validateIntegrationPlanCoverage(fullPlan, passed), /did not account/i)

  const failed = validateIntegrationResult(integrationResult({
    status: 'failed',
    scenarios: [{ id: 'a', status: 'failed', evidence: ['boom'] }],
    error: 'a failed',
  }))
  const coverage = validateIntegrationPlanCoverage(fullPlan, failed)
  assert.deepEqual(coverage.missing, ['b'])
  assert.deepEqual(coverage.failed, ['a'])
})

test('the integration prompt requires a plan, real entry and separately rerun command', () => {
  const root = tempDirectory('auto-testing-integration-prompt-')
  try {
    const project = {
      name: 'sample', repoUrl: '', directory: root, integrationCommand: 'node integration-runner.mjs',
    }
    const prompt = buildIntegrationPrompt({
      project,
      run: { id: 'gen-integration' },
      stateDir: join(root, 'state'),
      focus: 'checkout',
      platform: 'win32',
    })
    assert.match(prompt, /integration plan/i)
    assert.match(prompt, /real public entry/i)
    assert.match(prompt, /Host will independently rerun/i)
    assert.match(prompt, /integrationDoc/)
    assert.match(prompt, /node integration-runner\.mjs/)
    assert.match(prompt, /plan/, 'plan field is named')
    assert.doesNotMatch(prompt, /This run is unit tests only/i)
  } finally {
    removeDirectory(root)
  }
})

test('integration startGenerate writes the plan prompt and snapshots production sources', async () => {
  const root = tempDirectory('auto-testing-integration-start-')
  try {
    const agent = { id: 'agent-1', session: { snapshotEvents: () => [] }, status: 'idle' }
    const calls = []
    const ctx = {
      sessionController: {
        create: async args => { calls.push(['create', args]); return { sessionId: args.sessionId } },
        resolveAgent: async () => ({ agent }),
        rename: async () => {},
        prompt: async args => { calls.push(['prompt', args]) },
      },
      workspaceRegistry: { create: async () => ({ id: 'workspace-1' }) },
      permissionPresets: { set: () => {} },
      agents: { get: () => agent },
    }
    const { service, projectDir } = createService({ root, ctx })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir, integrationCommand: command, repo: '',
      coverage: { enabled: true, threshold: 100, perFile: true },
    })
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'app.mjs'), 'export const value = 1\n', 'utf8')
    const { run, directory } = prepareGenerateRun(service)

    try {
      await service.startGenerate(run)
      assert.ok(calls.some(item => item[0] === 'create'))
      const prompt = readFileSync(join(directory, 'prompt.md'), 'utf8')
      assert.match(prompt, /integration plan/i)
      assert.match(prompt, /real public entry/i)
      assert.match(prompt, /Host will independently rerun/i)
      assert.equal(run.coverageBefore, null)
      assert.ok(existsSync(run.sourceBeforePath))
      const snapshot = JSON.parse(readFileSync(run.sourceBeforePath, 'utf8'))
      assert.equal(typeof snapshot['src/app.mjs'], 'string')
    } finally {
      service.dispose()
    }
  } finally {
    removeDirectory(root)
  }
})

test('integration generation records the plan and Host rerun evidence', async () => {
  const root = tempDirectory('auto-testing-integration-generate-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0),
      integrationCommand: command,
      repo: '',
      coverage: { enabled: true, threshold: 100, perFile: true },
    })
    writeIntegrationFiles(projectDir, command)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), JSON.stringify(integrationResult({ command })), 'utf8')

    service.finalizeGenerate(run.id)
    const waited = await service.waitForRun(run.id, { timeoutMs: 20_000 })
    const finished = waited.run

    assert.equal(finished.status, 'passed')
    assert.equal(finished.type, 'integration')
    assert.equal(finished.hostVerified, true)
    assert.equal(finished.command, command)
    assert.equal(finished.plan, PLAN_PATH)
    assert.equal(finished.planPath, join(projectDir, PLAN_PATH))
    assert.ok(existsSync(finished.planArtifactPath))
    assert.equal(finished.planHash.length, 64)
    assert.deepEqual(finished.planCoverage, {
      planned: 1, reported: 1, missing: [], extra: [], failed: [], skipped: [],
    })
    assert.equal(finished.integrationDoc, DOC_PATH)
    assert.equal(finished.integrationDocPath, join(projectDir, DOC_PATH))
    assert.deepEqual(finished.scenarios[0].evidence, ['exit code 0', 'database row'])
    assert.equal(finished.coverage, null)
    assert.ok(existsSync(join(directory, 'stdout.log')))
    assert.match(readFileSync(join(directory, 'stdout.log'), 'utf8'), /# pass 1/)

    const persisted = JSON.parse(readFileSync(join(directory, 'result.json'), 'utf8'))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.hostVerification.ran, true)
    assert.equal(persisted.hostVerification.passed, true)
    assert.equal(persisted.hostVerification.command, command)
    assert.equal(persisted.planHash.length, 64)
    const report = readFileSync(join(directory, 'report.md'), 'utf8')
    assert.match(report, /## Integration plan/)
    assert.match(report, /Host reran the integration command: yes/)
  } finally {
    removeDirectory(root)
  }
})

test('production source edits made during integration generation fail before the Host rerun', async () => {
  const root = tempDirectory('auto-testing-integration-source-guard-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir, integrationCommand: command, repo: '',
    })
    writeIntegrationFiles(projectDir, command)
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    const sourceFile = join(projectDir, 'src', 'app.mjs')
    writeFileSync(sourceFile, 'export const value = 1\n', 'utf8')
    const before = Object.fromEntries(scanCodeFiles(projectDir)
      .filter(file => isProductionSource(file.path))
      .map(file => [file.path, file.hash]))
    const { run, directory } = prepareGenerateRun(service)
    run.sourceBeforePath = join(directory, 'source-before.json')
    writeFileSync(run.sourceBeforePath, JSON.stringify(before), 'utf8')
    writeFileSync(sourceFile, 'export const value = 2\n', 'utf8')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(integrationResult({ command })), 'utf8')

    service.finalizeGenerate(run.id)
    const waited = await service.waitForRun(run.id, { timeoutMs: 20_000 })
    assert.equal(waited.run.status, 'error')
    assert.match(waited.run.summary, /Production source files changed/i)
    assert.match(waited.run.error, /src[\\/]app\.mjs/)
    assert.equal(waited.run.hostVerified, false)
  } finally {
    removeDirectory(root)
  }
})

test('the Host rerun turns a claimed passing result into a failure and keeps its logs', async () => {
  const root = tempDirectory('auto-testing-integration-host-fail-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 0'); console.log('# fail 1')", 1)
    await configureProject(service, {
      directory: projectDir, integrationCommand: command, repo: '',
    })
    writeIntegrationFiles(projectDir, command)
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), JSON.stringify(integrationResult({ command })), 'utf8')

    service.finalizeGenerate(run.id)
    const waited = await service.waitForRun(run.id, { timeoutMs: 20_000 })
    const finished = waited.run

    assert.equal(finished.status, 'failed')
    assert.equal(finished.hostVerified, true)
    assert.match(finished.error, /integration test command|Integration tests failed/i)
    assert.ok(existsSync(join(directory, 'stderr.log')))
    const persisted = JSON.parse(readFileSync(join(directory, 'result.json'), 'utf8'))
    assert.equal(persisted.status, 'failed')
    assert.equal(persisted.hostVerification.passed, false)
  } finally {
    removeDirectory(root)
  }
})

test('a generation result that omits a planned scenario is rejected before the Host rerun', async () => {
  const root = tempDirectory('auto-testing-integration-plan-gap-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir, integrationCommand: command, repo: '',
    })
    writeIntegrationFiles(projectDir, command)
    const twoScenarios = plan({
      scenarios: [
        { id: 'int-flow', oracle: 'x', evidence: ['y'] },
        { id: 'int-second', oracle: 'z', evidence: ['w'] },
      ],
      command,
    })
    writeFileSync(join(projectDir, PLAN_PATH), JSON.stringify(twoScenarios, null, 2), 'utf8')
    const { run, directory } = prepareGenerateRun(service)
    writeFileSync(join(directory, 'result.json'), JSON.stringify(integrationResult({ command })), 'utf8')

    service.finalizeGenerate(run.id)
    const waited = await service.waitForRun(run.id, { timeoutMs: 20_000 })
    assert.equal(waited.run.status, 'error')
    assert.match(waited.run.error, /did not account for planned scenario/i)
    assert.equal(waited.run.hostVerified, false)
  } finally {
    removeDirectory(root)
  }
})

test('an inline integration generation is copied into run artifacts and cleaned up', async () => {
  const root = tempDirectory('auto-testing-integration-inline-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir, integrationCommand: command, repo: '',
    })
    writeIntegrationFiles(projectDir, command)
    const run = service.createRun({
      mode: 'generate', trigger: 'chat', type: 'integration', inline: true,
      sessionId: 'main-conversation', focus: 'checkout integration',
    })
    run.status = 'running'
    service.state.activeRunId = run.id
    mkdirSync(service.runDir(run.id), { recursive: true })
    const sourceDirectory = join(projectDir, '.auto-testing', run.id)
    mkdirSync(sourceDirectory, { recursive: true })
    const sourceFile = join(sourceDirectory, 'result.json')
    run.resultSourceFile = sourceFile
    writeFileSync(sourceFile, JSON.stringify(integrationResult({ command })), 'utf8')
    service.persist()

    service.finalizeGenerate(run.id)
    const waited = await service.waitForRun(run.id, { timeoutMs: 20_000 })
    assert.equal(waited.run.status, 'passed', waited.run.error || waited.run.summary)
    assert.equal(waited.run.inline, true)
    assert.equal(waited.run.hostVerified, true)
    assert.ok(existsSync(join(service.runDir(run.id), 'result.json')))
    assert.equal(existsSync(sourceFile), false)
  } finally {
    removeDirectory(root)
  }
})

test('direct integration verification uses the integration command and ignores the unit coverage gate', async () => {
  const root = tempDirectory('auto-testing-integration-verify-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 9'); console.log('# pass 9')", 0),
      integrationCommand: command,
      repo: '',
      coverage: { enabled: true, threshold: 100, perFile: true },
    })

    const queued = service.queueVerify({ trigger: 'chat', type: 'integration' })
    const waited = await service.waitForRun(queued.id, { timeoutMs: 20_000 })
    const finished = waited.run
    assert.equal(finished.type, 'integration')
    assert.equal(finished.status, 'passed')
    assert.equal(finished.command, command)
    assert.equal(finished.coverage, null)
    assert.equal(finished.tests.total, 1)
  } finally {
    removeDirectory(root)
  }
})

test('direct integration verification can detect a package.json test:integration script', async () => {
  const root = tempDirectory('auto-testing-integration-detect-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2')", 0)
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({
      scripts: { 'test:integration': command },
    }), 'utf8')
    await configureProject(service, { directory: projectDir, repo: '' })

    const queued = service.queueVerify({ trigger: 'chat', type: 'integration' })
    const waited = await service.waitForRun(queued.id, { timeoutMs: 20_000 })
    assert.equal(waited.run.status, 'passed')
    assert.equal(waited.run.command, command)
  } finally {
    removeDirectory(root)
  }
})
