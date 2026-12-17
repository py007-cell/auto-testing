import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply } from '../index.js'
import { nodeCommand, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

const ORIGIN = 'http://127.0.0.1:49976'
const GOOD_HEADERS = {
  host: '127.0.0.1:49976',
  origin: ORIGIN,
  'x-auto-testing-request': '1',
}

/** Minimal Host context exposing only what `apply` registers. */
function createHost() {
  const disposers = []
  const tools = new Map()
  const routes = []
  const agent = {
    id: 'api-test-agent',
    session: { header: { cwd: '' }, snapshotEvents: () => [] },
    status: 'idle',
  }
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
      getOrigin: () => ORIGIN,
      register(route) {
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    },
    sessionController: {
      create: async args => ({ sessionId: args.sessionId }),
      resolveAgent: async () => ({ agent }),
      rename: async () => {},
      prompt: async () => {},
    },
    workspaceRegistry: { create: async () => ({ id: 'workspace-1' }) },
    permissionPresets: { set: () => {} },
    agents: { get: () => agent },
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

function request(method, url, body, headers = GOOD_HEADERS) {
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8')
  const req = { method, url, headers }
  req[Symbol.asyncIterator] = async function* () {
    if (payload) yield payload
  }
  return req
}

function response() {
  let complete
  const finished = new Promise(resolve => { complete = resolve })
  const res = {
    statusCode: 0,
    body: '',
    writeHead(status) { this.statusCode = status },
    end(body = '') {
      this.body = String(body)
      complete(this)
    },
  }
  return { res, finished }
}

async function call(route, method, path, body, headers = GOOD_HEADERS) {
  const { res, finished } = response()
  await route.handler(request(method, path, body, headers), res)
  await finished
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : undefined }
}

async function routeFor(context) {
  return context.routes.find(route => route.path === '/auto-testing')
}

test('the management API rejects requests without the same-origin signal', async () => {
  const root = tempDirectory('auto-testing-api-guard-')
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const noHeader = await call(route, 'GET', '/auto-testing/api/state', undefined, { host: '127.0.0.1:49976' })
    assert.equal(noHeader.status, 403)
    const wrongHost = await call(route, 'GET', '/auto-testing/api/state', undefined, {
      ...GOOD_HEADERS, host: 'evil.example:49976',
    })
    assert.equal(wrongHost.status, 403)
    const wrongOrigin = await call(route, 'POST', '/auto-testing/api/run', { action: 'verify' }, {
      ...GOOD_HEADERS, origin: 'http://evil.example',
    })
    assert.equal(wrongOrigin.status, 403)
    // A loopback spelling of the same origin is accepted on this local management API.
    const localhost = await call(route, 'GET', '/auto-testing/api/state', undefined, {
      host: 'localhost:49976', origin: 'http://localhost:49976', 'x-auto-testing-request': '1',
    })
    assert.equal(localhost.status, 200)
    assert.equal(localhost.json.project, null)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API saves a project, starts verification and exposes its result', async () => {
  const root = tempDirectory('auto-testing-api-flow-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      repo: 'https://github.com/owner/name',
      directory: projectDir,
      testCommand: command,
      prWatch: { enabled: false },
      codeWatch: { enabled: true, intervalSeconds: 120 },
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.project.repo, 'owner/name')
    assert.equal(saved.json.project.directory, projectDir)
    assert.equal(saved.json.project.testCommand, command)
    assert.equal(saved.json.project.codeWatch.enabled, true)
    assert.equal(saved.json.project.codeWatch.intervalSeconds, 120)
    assert.equal(saved.json.project.codeWatchState.initialized, true)

    const started = await call(route, 'POST', '/auto-testing/api/run', { action: 'verify' })
    assert.equal(started.status, 200)
    assert.equal(started.json.run.mode, 'verify')
    assert.equal(started.json.run.status, 'running')

    let final
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await call(route, 'GET', '/auto-testing/api/state')
      assert.equal(state.status, 200)
      final = state.json.runs[0]
      if (final.status === 'passed' && state.json.activeRunId === null) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(final.status, 'passed')
    assert.deepEqual(final.tests, { passed: 1, failed: 0, total: 1 })
    assert.equal(final.command, command)

    const run = await call(route, 'GET', `/auto-testing/api/runs/${encodeURIComponent(final.id)}`)
    assert.equal(run.status, 200)
    assert.equal(run.json.run.id, final.id)
    const missing = await call(route, 'GET', '/auto-testing/api/runs/does-not-exist')
    assert.equal(missing.status, 404)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API starts the integration suite separately from unit verification', async () => {
  const root = tempDirectory('auto-testing-api-integration-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const unitCommand = nodeCommand("console.log('# tests 9'); console.log('# pass 9')", 0)
    const integrationCommand = nodeCommand("console.log('# tests 2'); console.log('# pass 2')", 0)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir,
      testCommand: unitCommand,
      integrationCommand,
    })
    assert.equal(saved.json.project.integrationCommand, integrationCommand)

    const started = await call(route, 'POST', '/auto-testing/api/run', {
      action: 'verify', type: 'integration',
    })
    assert.equal(started.status, 200)
    assert.equal(started.json.run.type, 'integration')

    let final
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await call(route, 'GET', '/auto-testing/api/state')
      final = state.json.runs[0]
      if (final.status === 'passed' && state.json.activeRunId === null) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(final.type, 'integration')
    assert.equal(final.status, 'passed')
    assert.equal(final.command, integrationCommand)
    assert.deepEqual(final.tests, { passed: 2, failed: 0, total: 2 })

    const invalid = await call(route, 'POST', '/auto-testing/api/run', {
      action: 'verify', type: 'browser',
    })
    assert.equal(invalid.status, 400)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API verifies API e2e, browser e2e and benchmark suites', async () => {
  const root = tempDirectory('auto-testing-api-advanced-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir,
      apiE2eCommand: command,
      apiE2eRequiredEnv: [],
      browserE2eCommand: command,
      benchmarkCommand: command,
    })
    assert.equal(saved.json.project.apiE2eCommand, command)
    assert.equal(saved.json.project.browserE2eCommand, command)
    assert.equal(saved.json.project.benchmarkCommand, command)

    for (const type of ['api_e2e', 'browser_e2e', 'benchmark']) {
      const started = await call(route, 'POST', '/auto-testing/api/run', { action: 'verify', type })
      assert.equal(started.status, 200)
      assert.equal(started.json.run.type, type)
      let final
      for (let attempt = 0; attempt < 100; attempt++) {
        const state = await call(route, 'GET', '/auto-testing/api/state')
        final = state.json.runs[0]
        if (final.status === 'passed' && state.json.activeRunId === null) break
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      assert.equal(final.type, type)
      assert.equal(final.status, 'passed')
      assert.equal(final.command, command)
      assert.deepEqual(final.tests, { passed: 2, failed: 0, total: 2 })
    }
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API registers local projects, switches projects and serves run assets', async () => {
  const root = tempDirectory('auto-testing-api-local-')
  const firstDir = join(root, 'first')
  const secondDir = join(root, 'second')
  mkdirSync(firstDir)
  mkdirSync(secondDir)
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)

    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: firstDir,
      testCommand: command,
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.project.repo, '')
    assert.equal(saved.json.project.local, true)
    assert.equal(saved.json.project.prWatch.enabled, false)
    assert.equal(saved.json.projects.length, 1)
    const firstId = saved.json.project.id
    assert.equal(saved.json.selectedProjectId, firstId)

    const savedSecond = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: secondDir,
      testCommand: command,
    })
    assert.equal(savedSecond.status, 200)
    assert.equal(savedSecond.json.projects.length, 2)
    assert.equal(savedSecond.json.project.directory, secondDir)
    assert.notEqual(savedSecond.json.selectedProjectId, firstId)

    const selected = await call(route, 'POST', '/auto-testing/api/project/select', { projectId: firstId })
    assert.equal(selected.status, 200)
    assert.equal(selected.json.selectedProjectId, firstId)
    assert.equal(selected.json.project.directory, firstDir)

    const started = await call(route, 'POST', '/auto-testing/api/run', { action: 'verify', projectId: firstId })
    assert.equal(started.status, 200)
    assert.equal(started.json.run.projectId, firstId)

    let final
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await call(route, 'GET', '/auto-testing/api/state')
      final = state.json.runs[0]
      if (final.status === 'passed' && state.json.activeRunId === null) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(final.status, 'passed')
    assert.equal(final.projectId, firstId)
    assert.equal(final.directory, firstDir)

    const report = await call(route, 'GET', `/auto-testing/api/runs/${encodeURIComponent(final.id)}/asset?path=${encodeURIComponent(final.reportPath)}`)
    assert.equal(report.status, 200)
    assert.match(report.json.content, /Auto testing run/)
    const stdout = await call(route, 'GET', `/auto-testing/api/runs/${encodeURIComponent(final.id)}/asset?path=${encodeURIComponent(final.stdoutLogPath)}`)
    assert.equal(stdout.status, 200)
    assert.match(stdout.json.content, /# tests 1/)

    const privateFile = join(firstDir, 'not-an-asset.txt')
    writeFileSync(privateFile, 'not part of the run', 'utf8')
    const denied = await call(route, 'GET', `/auto-testing/api/runs/${encodeURIComponent(final.id)}/asset?path=${encodeURIComponent(privateFile)}`)
    assert.equal(denied.status, 400)
    assert.match(denied.json.error, /not a test asset/i)

    const missingPath = await call(route, 'GET', `/auto-testing/api/runs/${encodeURIComponent(final.id)}/asset`)
    assert.equal(missingPath.status, 400)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API saves coverage settings and rejects invalid thresholds', async () => {
  const root = tempDirectory('auto-testing-api-coverage-')
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const projectDir = join(root, 'project')
    mkdirSync(projectDir, { recursive: true })

    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir,
      testCommand: 'node --test',
      coverage: {
        enabled: true,
        command: '  node --test --experimental-test-coverage  ',
        report: '  coverage/coverage-summary.json  ',
        threshold: 80,
        perFile: true,
      },
    })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.json.project.coverage, {
      enabled: true,
      command: 'node --test --experimental-test-coverage',
      report: 'coverage/coverage-summary.json',
      threshold: 80,
      perFile: true,
    })

    const updated = await call(route, 'PUT', '/auto-testing/api/project', {
      id: saved.json.project.id,
      directory: projectDir,
      coverage: { threshold: 90 },
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.json.project.coverage.enabled, true)
    assert.equal(updated.json.project.coverage.command, 'node --test --experimental-test-coverage')
    assert.equal(updated.json.project.coverage.threshold, 90)
    assert.equal(updated.json.project.coverage.perFile, true)

    const invalid = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir,
      coverage: { threshold: 101 },
    })
    assert.equal(invalid.status, 400)
    assert.match(invalid.json.error, /coverage\.threshold/)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API configures regression replay, runs it and requires confirmation for recording', async () => {
  const root = tempDirectory('auto-testing-api-regression-')
  const projectDir = join(root, 'project')
  mkdirSync(join(projectDir, 'fixtures'), { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const replay = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)
    const record = nodeCommand("require('node:fs').writeFileSync('fixtures/recorded.txt','hello')", 0)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      repo: '',
      directory: projectDir,
      testCommand: 'node --test',
      prWatch: { enabled: false },
      regression: {
        enabled: true,
        replayCommand: replay,
        recordCommand: record,
        fixtureDirs: ['fixtures'],
        runOnPr: false,
      },
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.project.regression.enabled, true)
    assert.equal(saved.json.project.regression.replayCommand, replay)
    assert.equal(saved.json.project.regression.selectCommand, '')

    const started = await call(route, 'POST', '/auto-testing/api/run', {
      action: 'verify', type: 'regression',
    })
    assert.equal(started.status, 200)
    assert.equal(started.json.run.type, 'regression')
    assert.equal(started.json.run.mode, 'verify')
    let final
    for (let attempt = 0; attempt < 150; attempt++) {
      const state = await call(route, 'GET', '/auto-testing/api/state')
      final = state.json.runs[0]
      if (final.status === 'passed' && state.json.activeRunId === null) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(final.status, 'passed')
    assert.equal(final.type, 'regression')
    assert.equal(final.regression.full, true)

    const refused = await call(route, 'POST', '/auto-testing/api/run', {
      action: 'record', type: 'regression',
    })
    assert.equal(refused.status, 400)
    assert.match(refused.json.error, /explicit confirmation/i)

    const recorded = await call(route, 'POST', '/auto-testing/api/run', {
      action: 'record', type: 'regression', confirm: true,
    })
    assert.equal(recorded.status, 200)
    assert.equal(recorded.json.run.mode, 'record')
    let recordFinal
    let recordState
    for (let attempt = 0; attempt < 150; attempt++) {
      const state = await call(route, 'GET', '/auto-testing/api/state')
      recordState = state.json
      recordFinal = state.json.runs[0]
      if (recordFinal.status === 'passed' && state.json.activeRunId === null) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(recordFinal.status, 'passed')
    assert.deepEqual(recordFinal.regression.fixtureChanges, [{ path: 'fixtures/recorded.txt', status: 'added' }])
    assert.equal(recordState.project.regressionState.verifiedAt, null)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API lists test cases and queues scoped test-case tasks', async () => {
  const root = tempDirectory('auto-testing-api-cases-')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir, testCommand: 'node --test', repo: '',
    })
    assert.equal(saved.status, 200)

    mkdirSync(join(projectDir, 'test', 'unit'), { recursive: true })
    writeFileSync(join(projectDir, 'test', 'unit', 'config.test.mjs'), [
      "import test from 'node:test'",
      "test('rejects invalid threshold', () => {})",
      "test('handles a missing field', () => {})",
    ].join('\n'), 'utf8')
    mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
    writeFileSync(join(projectDir, 'docs', 'testing', 'test-cases.json'), JSON.stringify({
      version: 1,
      cases: [{
        id: 'unit-config-threshold',
        suite: 'unit',
        module: 'config',
        title: 'rejects invalid threshold',
        description: 'Rejects an invalid coverage threshold.',
        file: 'test/unit/config.test.mjs',
        testName: 'rejects invalid threshold',
        expected: 'The value is rejected with a validation message.',
        source: 'generated',
      }],
    }, null, 2), 'utf8')

    const listed = await call(route, 'GET', '/auto-testing/api/test-cases')
    assert.equal(listed.status, 200)
    assert.equal(listed.json.path, 'docs/testing/test-cases.json')
    assert.equal(listed.json.hasCatalog, true)
    assert.ok(listed.json.cases.some(item => item.id === 'unit-config-threshold' && item.codeStatus === 'resolved'))
    assert.ok(listed.json.cases.some(item => item.testName === 'handles a missing field' && item.metadataMissing === true))

    const generated = await call(route, 'POST', '/auto-testing/api/test-cases/run', {
      suite: 'unit', module: 'config', prompt: 'Add boundary cases.',
    })
    assert.equal(generated.status, 200)
    assert.equal(generated.json.run.type, 'unit')
    assert.equal(generated.json.run.mode, 'generate')
    assert.equal(generated.json.run.testCaseTask.kind, 'generate')
    assert.equal(generated.json.run.testCaseTask.module, 'config')
    assert.equal(generated.json.run.testCaseTask.prompt, 'Add boundary cases.')

    const unmoduled = await call(route, 'POST', '/auto-testing/api/test-cases/run', {
      suite: 'unit', prompt: 'Locate the functional module and add tests.',
    })
    assert.equal(unmoduled.status, 200)
    assert.equal(unmoduled.json.run.testCaseTask.module, '')

    const caseId = listed.json.cases.find(item => item.id === 'unit-config-threshold').id
    const modified = await call(route, 'POST', '/auto-testing/api/test-cases/run', {
      suite: 'unit', mode: 'modify', caseIds: [caseId], prompt: 'Tighten the assertion.',
    })
    assert.equal(modified.status, 200)
    assert.equal(modified.json.run.testCaseTask.kind, 'modify')
    assert.equal(modified.json.run.testCaseTask.targets[0].id, caseId)
    assert.equal(modified.json.run.testCaseTask.targets[0].catalog, true)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})

test('the management API exposes the project map and queues a focused map run', async () => {
  const root = tempDirectory('auto-testing-api-project-map-')
  const projectDir = join(root, 'project')
  mkdirSync(join(projectDir, 'src'), { recursive: true })
  writeFileSync(join(projectDir, 'src', 'runtime.js'), 'export const runtime = true\n', 'utf8')
  mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
  writeFileSync(join(projectDir, 'docs', 'testing', 'project-map.json'), JSON.stringify({
    version: 1,
    project: { name: 'Demo', summary: 'Demo project', languages: ['JavaScript'], frameworks: [] },
    areas: [{ id: 'src', name: 'Source', path: 'src', summary: '', parentId: null }],
    modules: [{
      id: 'runtime', name: 'Runtime', description: 'Runtime module.', parentId: null,
      paths: ['src/runtime.js'], entryPoints: [], docs: [], testSuites: [],
    }],
  }, null, 2), 'utf8')
  const host = createHost()
  try {
    await apply(host.ctx, { stateDir: join(root, 'state'), ghPath: '' })
    const route = await routeFor(host)
    const saved = await call(route, 'PUT', '/auto-testing/api/project', {
      directory: projectDir, testCommand: 'node --test', repo: '',
    })
    assert.equal(saved.status, 200)

    const map = await call(route, 'GET', '/auto-testing/api/project-map')
    assert.equal(map.status, 200)
    assert.equal(map.json.path, 'docs/testing/project-map.json')
    assert.equal(map.json.exists, true)
    assert.equal(map.json.status, 'stale')
    assert.ok(map.json.modules.some(item => item.id === 'runtime' && item.name === 'Runtime'))
    assert.ok(map.json.moduleOptions.some(item => item.name === 'Runtime'))

    const cases = await call(route, 'GET', '/auto-testing/api/test-cases')
    assert.equal(cases.status, 200)
    assert.equal(cases.json.projectMap.exists, true)
    assert.ok(cases.json.modules.some(item => item.name === 'Runtime'))

    const queued = await call(route, 'POST', '/auto-testing/api/project-map/run', {
      focus: 'Focus on the runtime module',
    })
    assert.equal(queued.status, 200)
    assert.equal(queued.json.run.type, 'project_map')
    assert.equal(queued.json.run.mode, 'generate')
    assert.equal(queued.json.run.trigger, 'sidebar')
    assert.equal(queued.json.run.focus, 'Focus on the runtime module')
    assert.equal(queued.json.state.project.projectMap.status, 'generating')
    assert.equal(queued.json.state.project.projectMap.lastRunId, queued.json.run.id)
  } finally {
    host.dispose()
    removeDirectory(root)
  }
})
