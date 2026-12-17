import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply, parseToolArgs } from '../index.js'
import { nodeCommand, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

/** Minimal Host context: records the tool and route registrations and exposes their disposers. */
function createHost() {
  const disposers = []
  const tools = new Map()
  const routes = []
  const ctx = {
    logger: { info() {}, warn() {} },
    effect(effect) {
      const dispose = effect()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    },
    on: () => () => {},
  }
  return {
    ctx,
    tools,
    routes,
    dispose() {
      for (const dispose of disposers.reverse()) dispose()
    },
  }
}

test('apply registers the auto_testing tool and the run lifecycle works through it', async () => {
  const root = tempDirectory('auto-testing-plugin-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })

    const tool = host.tools.get('auto_testing')
    assert.ok(tool, 'auto_testing tool is registered')
    assert.equal(tool.name, 'auto_testing')
    assert.equal(host.routes.length, 1)
    assert.equal(host.routes[0].path, '/auto-testing')

    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    const configured = await tool.execute({
      action: 'configure',
      repo: 'owner/name',
      directory: projectDir,
      testCommand: command,
      prWatch: false,
    }, {})
    assert.equal(configured.action, 'configure')
    assert.equal(configured.project.repo, 'owner/name')
    assert.equal(configured.project.directory, projectDir)
    assert.equal(configured.project.testCommand, command)
    assert.equal(configured.project.prWatch.enabled, false)

    const verified = await tool.execute({ action: 'verify', wait: true, maxWaitSeconds: 10 }, {})
    assert.equal(verified.action, 'verify')
    assert.equal(verified.mode, 'verify')
    assert.equal(verified.status, 'passed')
    assert.equal(verified.repository, 'owner/name')
    assert.equal(verified.command, command)
    assert.deepEqual(verified.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(verified.timedOut, false)
    assert.ok(verified.runId)

    const status = await tool.execute({ action: 'status', runId: verified.runId }, {})
    assert.equal(status.action, 'status')
    assert.equal(status.status, 'passed')
    assert.deepEqual(status.tests, { passed: 2, failed: 0, total: 2 })
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the auto_testing tool queues a project-map task', async () => {
  const root = tempDirectory('auto-testing-plugin-project-map-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  writeFileSync(join(projectDir, 'app.js'), 'export function app() { return 1 }\n', 'utf8')
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')
    const configured = await tool.execute({
      action: 'configure', directory: projectDir, repo: '', prWatch: false,
    }, {})
    const result = await tool.execute({ action: 'project_map', focus: 'Focus on app' }, {})
    assert.equal(result.action, 'project_map')
    assert.equal(result.type, 'project_map')
    assert.equal(result.mode, 'generate')
    assert.equal(result.projectId, configured.project.id)
    assert.equal(result.inline, false)
    assert.match(result.note, /project-map conversation/i)
    assert.equal(parseToolArgs({ action: 'project_map', focus: 'Focus on app' }).wait, false)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the tool refuses recursive calls and rejects invalid arguments', async () => {
  const root = tempDirectory('auto-testing-plugin-guards-')
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')

    await assert.rejects(
      tool.execute({ action: 'verify', wait: false }, { agent: { id: 'auto-testing-worker-1' } }),
      /cannot start another auto-testing run/i,
    )
    await assert.rejects(tool.execute({ action: 'nope' }), /action must be one of/i)
    await assert.rejects(tool.execute({ action: 'verify', unknown: true }), /Unknown auto_testing argument/i)
    await assert.rejects(tool.execute({ action: 'unit', maxWaitSeconds: 1 }), /maxWaitSeconds/)
    await assert.rejects(tool.execute({ action: 'status', runId: 'missing-run' }), /No auto-testing run named missing-run/i)
    await assert.rejects(tool.execute({ action: 'configure', repo: 'owner/name' }), /configure needs a directory or projectId/i)
    assert.equal(parseToolArgs({ action: 'unit' }).wait, false)
    assert.equal(parseToolArgs({ action: 'unit', wait: true }).wait, true)
    assert.equal(parseToolArgs({ action: 'verify' }).wait, true)
    const parsed = parseToolArgs({ action: 'configure', codeWatch: true, codeIntervalMinutes: 5 })
    assert.equal(parsed.codeWatch, true)
    assert.equal(parsed.codeIntervalMinutes, 5)
    const parsedCoverage = parseToolArgs({ action: 'configure', coverage: { enabled: true, threshold: 80 } })
    assert.deepEqual(parsedCoverage.coverage, { enabled: true, threshold: 80 })
    const parsedCases = parseToolArgs({
      action: 'test_cases', suite: 'unit', module: 'config', focus: 'Add boundary cases', caseIds: ['unit-1'],
    })
    assert.equal(parsedCases.wait, false)
    assert.equal(parsedCases.suite, 'unit')
    assert.equal(parsedCases.module, 'config')
    assert.deepEqual(parsedCases.caseIds, ['unit-1'])
    assert.throws(() => parseToolArgs({ action: 'test_cases', focus: 'Add cases' }), /suite is required/i)
    assert.throws(() => parseToolArgs({ action: 'test_cases', suite: 'unit' }), /focus must contain/i)
    assert.throws(() => parseToolArgs({
      action: 'test_cases', suite: 'unit', focus: 'Add cases', caseIds: Array.from({ length: 31 }, () => 'id'),
    }), /caseIds/)
    await assert.rejects(tool.execute({ action: 'configure', coverage: 'yes' }), /coverage must be an object/i)
    await assert.rejects(tool.execute({ action: 'configure', codeWatch: 'yes' }), /codeWatch must be true or false/i)
    await assert.rejects(tool.execute({ action: 'configure', codeIntervalMinutes: 0 }), /codeIntervalMinutes/i)

    const status = await tool.execute({ action: 'status' }, {})
    assert.equal(status.action, 'status')
    assert.equal(status.activeRunId, null)
    assert.equal(status.project, null)
    assert.deepEqual(status.runs, [])
    assert.equal(status.watcher.enabled, false)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the tool configures and verifies a local project without a GitHub repository', async () => {
  const root = tempDirectory('auto-testing-plugin-local-')
  const projectDir = join(root, 'local-project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)
    const configured = await tool.execute({
      action: 'configure',
      directory: projectDir,
      testCommand: command,
      codeWatch: true,
      codeIntervalMinutes: 2,
    }, {})
    assert.equal(configured.action, 'configure')
    assert.equal(configured.project.repo, '')
    assert.equal(configured.project.local, true)
    assert.equal(configured.project.prWatch.enabled, false)
    assert.equal(configured.project.codeWatch.enabled, true)
    assert.equal(configured.project.codeWatch.intervalSeconds, 120)
    assert.equal(configured.project.codeWatchState.initialized, true)
    assert.equal(configured.projects.length, 1)
    assert.equal(configured.selectedProjectId, configured.project.id)

    const verified = await tool.execute({ action: 'verify', wait: true, maxWaitSeconds: 10 }, {})
    assert.equal(verified.status, 'passed')
    assert.equal(verified.repository, '')
    assert.equal(verified.local, true)
    assert.equal(verified.projectId, configured.project.id)
    assert.deepEqual(verified.tests, { passed: 1, failed: 0, total: 1 })
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the tool configures and replays a regression suite, and requires confirmation for recording', async () => {
  const root = tempDirectory('auto-testing-plugin-regression-')
  const projectDir = join(root, 'regression-project')
  mkdirSync(join(projectDir, 'fixtures'), { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')
    const replay = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    const record = nodeCommand("require('node:fs').writeFileSync('fixtures/recorded.txt','hello')", 0)
    const configured = await tool.execute({
      action: 'configure',
      directory: projectDir,
      testCommand: '',
      prWatch: false,
      regression: {
        enabled: true,
        replayCommand: replay,
        recordCommand: record,
        fixtureDirs: ['fixtures'],
        runOnPr: false,
      },
    }, {})
    assert.equal(configured.project.regression.enabled, true)
    assert.equal(configured.project.regression.replayCommand, replay)

    const verified = await tool.execute({
      action: 'regression', mode: 'verify', wait: true, maxWaitSeconds: 10,
    }, {})
    assert.equal(verified.action, 'regression')
    assert.equal(verified.type, 'regression')
    assert.equal(verified.mode, 'verify')
    assert.equal(verified.status, 'passed')
    assert.deepEqual(verified.tests, { passed: 2, failed: 0, total: 2 })
    assert.equal(verified.regression.full, true)

    await assert.rejects(
      tool.execute({ action: 'regression', mode: 'record' }, {}),
      /confirm: true/i,
    )
    assert.equal(parseToolArgs({ action: 'regression' }).wait, undefined)
    assert.equal(parseToolArgs({ action: 'regression', mode: 'generate' }).wait, undefined)
    assert.throws(() => parseToolArgs({ action: 'regression', mode: 'nope' }), /mode must be one of/i)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the tool configures and verifies the integration suite separately from unit tests', async () => {
  const root = tempDirectory('auto-testing-plugin-integration-')
  const projectDir = join(root, 'integration-project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')
    const unitCommand = nodeCommand("console.log('# tests 9'); console.log('# pass 9')", 0)
    const integrationCommand = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    const configured = await tool.execute({
      action: 'configure',
      directory: projectDir,
      testCommand: unitCommand,
      integrationCommand,
      prWatch: false,
    }, {})
    assert.equal(configured.project.testCommand, unitCommand)
    assert.equal(configured.project.integrationCommand, integrationCommand)

    const verified = await tool.execute({
      action: 'verify', type: 'integration', wait: true, maxWaitSeconds: 10,
    }, {})
    assert.equal(verified.action, 'verify')
    assert.equal(verified.type, 'integration')
    assert.equal(verified.status, 'passed')
    assert.equal(verified.command, integrationCommand)
    assert.deepEqual(verified.tests, { passed: 2, failed: 0, total: 2 })

    await assert.rejects(tool.execute({ action: 'verify', type: 'browser' }, {}), /type must be/i)
    assert.equal(parseToolArgs({ action: 'integration' }).wait, false)
    assert.equal(parseToolArgs({ action: 'verify', type: 'integration' }).wait, true)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the tool parses and verifies the API e2e, browser e2e and benchmark suites', async () => {
  const root = tempDirectory('auto-testing-plugin-advanced-')
  const projectDir = join(root, 'advanced-project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const tool = host.tools.get('auto_testing')
    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    const configured = await tool.execute({
      action: 'configure',
      directory: projectDir,
      apiE2eCommand: command,
      apiE2eRequiredEnv: [],
      browserE2eCommand: command,
      benchmarkCommand: command,
      prWatch: false,
    }, {})
    assert.equal(configured.project.apiE2eCommand, command)
    assert.equal(configured.project.browserE2eCommand, command)
    assert.equal(configured.project.benchmarkCommand, command)
    assert.deepEqual(configured.project.apiE2eRequiredEnv, [])

    for (const type of ['api_e2e', 'browser_e2e', 'benchmark']) {
      const verified = await tool.execute({ action: 'verify', type, wait: true, maxWaitSeconds: 10 }, {})
      assert.equal(verified.action, 'verify')
      assert.equal(verified.type, type)
      assert.equal(verified.status, 'passed')
      assert.equal(verified.command, command)
      assert.deepEqual(verified.tests, { passed: 2, failed: 0, total: 2 })
    }
    for (const action of ['api_e2e', 'browser_e2e', 'benchmark']) {
      assert.equal(parseToolArgs({ action, apiE2eRequiredEnv: ['KEY'] }).wait, false)
    }
    assert.equal(parseToolArgs({ action: 'verify', type: 'benchmark' }).wait, true)
    assert.throws(() => parseToolArgs({ action: 'browser' }), /action must be one of/i)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})
