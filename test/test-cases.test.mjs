import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AutoTesting } from '../src/runner.js'
import {
  TEST_CASE_CATALOG_PATH,
  auditTestCaseCatalogUpdate,
  buildTestCaseView,
  readTestCaseCache,
  validateTestCaseCatalog,
  writeTestCaseCache,
} from '../src/test-cases.js'
import { configureProject, createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

function makeCase(overrides = {}) {
  return {
    id: 'unit-config-threshold',
    suite: 'unit',
    module: 'config',
    title: 'rejects invalid threshold',
    description: 'Rejects an invalid coverage threshold.',
    file: 'test/unit/config/threshold.test.mjs',
    testName: 'rejects invalid threshold',
    line: 2,
    preconditions: 'The coverage switch is enabled.',
    steps: ['Enter an invalid value.', 'Submit the form.'],
    expected: 'The value is rejected with a validation message.',
    tags: ['error', 'boundary'],
    source: 'generated',
    notes: '',
    ...overrides,
  }
}

function makeCatalog(cases = [makeCase()]) {
  return { version: 1, cases }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function writeFile(projectDir, relative, content) {
  const file = join(projectDir, ...relative.split('/'))
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, content, 'utf8')
  return file
}

function writeCatalog(projectDir, cases) {
  return writeFile(projectDir, TEST_CASE_CATALOG_PATH, `${JSON.stringify(makeCatalog(cases), null, 2)}\n`)
}

function writeUnitDocument(projectDir) {
  return writeFile(projectDir, 'docs/testing/unit-tests.md', '# Unit tests\n')
}

function unitResult(overrides = {}) {
  return {
    status: 'passed',
    command: 'node --test',
    tests: { passed: 2, failed: 0, total: 2 },
    testFiles: ['test/unit/config/threshold.test.mjs'],
    unitDoc: 'docs/testing/unit-tests.md',
    summary: 'two tests passed',
    codeFlow: [],
    error: '',
    ...overrides,
  }
}

test('the test-case catalog requires rich, unique and safe entries', () => {
  assert.doesNotThrow(() => validateTestCaseCatalog(JSON.stringify(makeCatalog())))
  const valid = validateTestCaseCatalog(makeCatalog())
  assert.equal(valid.cases[0].source, 'generated')
  assert.deepEqual(valid.cases[0].steps, ['Enter an invalid value.', 'Submit the form.'])

  const invalid = (mutate, pattern) => {
    const catalog = clone(makeCatalog())
    mutate(catalog)
    assert.throws(() => validateTestCaseCatalog(catalog), pattern)
  }
  invalid(catalog => { catalog.cases[0].description = '   ' }, /description is required/i)
  invalid(catalog => { catalog.cases[0].expected = '' }, /expected is required/i)
  invalid(catalog => { catalog.cases[0].id = 'x'; catalog.cases.push({ ...catalog.cases[0] }) }, /duplicated/i)
  invalid(catalog => { catalog.cases[0].suite = 'browser' }, /suite must be one of/i)
  invalid(catalog => { catalog.cases[0].file = '../outside.test.js' }, /project-relative path/i)
  invalid(catalog => { catalog.cases[0].file = 'C:\\absolute\\test.js' }, /project-relative path/i)
  invalid(catalog => { catalog.cases[0].line = 0 }, /positive integer/i)
  invalid(catalog => { catalog.version = 2 }, /version must be 1/i)
})

test('discovery merges catalog metadata with tests across supported languages and suites', () => {
  const root = tempDirectory('auto-testing-case-view-')
  try {
    writeFile(root, 'test/unit/config/threshold.test.mjs', [
      "import test from 'node:test'",
      "test('rejects invalid threshold', () => {})",
      "test('accepts a valid threshold', () => {})",
    ].join('\n'))
    writeFile(root, 'test/unit/http/client.test.mjs', [
      "import test from 'node:test'",
      "test('retries a timeout', () => {})",
    ].join('\n'))
    writeFile(root, 'test/integration/http/route.test.js', "test('returns 404 for an unknown route', () => {})\n")
    writeFile(root, 'test/browser-e2e/login.spec.ts', "test('logs in', () => {})\n")
    writeFile(root, 'test/api-e2e/users.test.mjs', "test('creates a user', () => {})\n")
    writeFile(root, 'test/benchmark/requests.bench.mjs', "test('serves requests within budget', () => {})\n")
    writeFile(root, 'tests/python/test_config.py', 'def test_loads_config():\n    pass\n')
    writeFile(root, 'test/unit/go/foo_test.go', 'func TestHello(t *testing.T) {}\n')
    writeFile(root, 'test/unit/rust/lib_test.rs', '#[test]\nfn adds() {}\n')
    writeFile(root, 'checks/special.js', "test('special check', () => {})\n")

    const before = [
      makeCase(),
      makeCase({
        id: 'integration-route', suite: 'integration', module: 'http',
        title: 'returns 404 for an unknown route', description: 'Returns 404 for an unknown route.',
        file: 'test/integration/http/route.test.js', testName: 'returns 404 for an unknown route', line: 1,
        expected: 'The response status is 404.',
      }),
      makeCase({
        id: 'unit-missing', suite: 'unit', module: 'config',
        file: 'test/unit/config/missing.test.mjs', testName: 'missing case',
      }),
      makeCase({ id: 'unit-unverified', testName: 'not declared' }),
    ]
    writeCatalog(root, before)
    const view = buildTestCaseView(root, {
      knownFiles: ['checks/special.js'],
      knownSuites: new Map([['checks/special.js', 'integration']]),
    })
    assert.equal(view.hasCatalog, true)
    assert.equal(view.path, TEST_CASE_CATALOG_PATH)
    assert.equal(view.summary.total, 13)
    assert.equal(view.summary.catalog, 4)
    assert.equal(view.summary.discovered, 9)
    assert.equal(view.summary.metadataMissing, 9)
    assert.equal(view.summary.missingFiles, 1)
    assert.equal(view.summary.unverified, 1)
    assert.equal(view.error, '')

    const byId = id => view.cases.find(item => item.id === id)
    assert.equal(byId('unit-config-threshold').line, 2)
    assert.equal(byId('unit-config-threshold').codeStatus, 'resolved')
    assert.equal(byId('integration-route').codeStatus, 'resolved')
    assert.equal(byId('unit-missing').codeStatus, 'missing')
    assert.equal(byId('unit-unverified').codeStatus, 'unverified')

    const discovered = item => view.cases.find(entry => entry.catalog === false && entry.testName === item)
    assert.ok(discovered('accepts a valid threshold'))
    assert.equal(discovered('accepts a valid threshold').module, 'config')
    assert.equal(discovered('accepts a valid threshold').suite, 'unit')
    assert.equal(discovered('accepts a valid threshold').metadataMissing, true)
    assert.match(discovered('accepts a valid threshold').id, /^discovered:/)
    assert.equal(discovered('logs in').suite, 'browser_e2e')
    assert.equal(discovered('creates a user').suite, 'api_e2e')
    assert.equal(discovered('serves requests within budget').suite, 'benchmark')
    assert.equal(discovered('test_loads_config').suite, 'unit')
    assert.equal(discovered('TestHello').suite, 'unit')
    assert.equal(discovered('adds').line, 2)
    assert.equal(discovered('special check').suite, 'integration')

    writeFile(root, TEST_CASE_CATALOG_PATH, '{ broken')
    const broken = buildTestCaseView(root)
    assert.equal(broken.hasCatalog, true)
    assert.match(broken.catalogError, /invalid/i)
    assert.equal(broken.cases.length, 10)
    assert.equal(broken.cases.every(item => item.catalog === false), true)

    rmSync(join(root, ...TEST_CASE_CATALOG_PATH.split('/')))
    const missing = buildTestCaseView(root)
    assert.equal(missing.hasCatalog, false)
    assert.equal(missing.error, '')
    assert.equal(missing.cases.length, 10)
  } finally {
    removeDirectory(root)
  }
})

test('suite inference uses the outermost explicit suite directory', () => {
  const root = tempDirectory('auto-testing-suite-inference-')
  try {
    writeFile(root, 'tests/unit/browser/control_link/test_adapter.py', 'def test_unit_browser_module():\n    pass\n')
    writeFile(root, 'tests/unit/web/test_web_unit.py', 'def test_unit_web_module():\n    pass\n')
    writeFile(root, 'tests/contract/browser/test_isolation.py', 'def test_contract_browser_module():\n    pass\n')
    writeFile(root, 'tests/contract/browser/isolation.mjs', "test('contract directory discovery', () => {})\n")
    writeFile(root, 'tests/unit/playwright/test_unit_playwright.py', 'def test_unit_playwright_module():\n    pass\n')
    writeFile(root, 'tests/unit/api-e2e/test_unit_api_client.py', 'def test_unit_api_client_module():\n    pass\n')
    writeFile(root, 'tests/integration/browser/test_integration_flow.py', 'def test_integration_browser_module():\n    pass\n')
    writeFile(root, 'tests/e2e/browser/test_browser_flow.py', 'def test_e2e_browser_flow():\n    pass\n')
    writeFile(root, 'tests/browser/login.spec.ts', "test('browser directory fallback', () => {})\n")

    const view = buildTestCaseView(root)
    const suiteOf = name => view.cases.find(item => item.testName === name)?.suite
    assert.equal(suiteOf('test_unit_browser_module'), 'unit')
    assert.equal(suiteOf('test_unit_web_module'), 'unit')
    assert.equal(suiteOf('test_contract_browser_module'), 'unit')
    assert.equal(suiteOf('contract directory discovery'), 'unit')
    assert.equal(view.cases.find(item => item.testName === 'contract directory discovery')?.module, 'browser')
    assert.equal(suiteOf('test_unit_playwright_module'), 'unit')
    assert.equal(suiteOf('test_unit_api_client_module'), 'unit')
    assert.equal(suiteOf('test_integration_browser_module'), 'integration')
    assert.equal(suiteOf('test_e2e_browser_flow'), 'browser_e2e')
    assert.equal(suiteOf('browser directory fallback'), 'browser_e2e')
  } finally {
    removeDirectory(root)
  }
})

test('the state cache stores a parsed test-case view', () => {
  const root = tempDirectory('auto-testing-case-cache-')
  try {
    const view = { path: TEST_CASE_CATALOG_PATH, hasCatalog: false, cases: [], summary: { total: 0 }, error: '' }
    const stateDir = join(root, 'state')
    const file = writeTestCaseCache(stateDir, 'project-1', view)
    assert.equal(existsSync(file), true)
    const cached = readTestCaseCache(stateDir, 'project-1')
    assert.equal(cached.projectId, 'project-1')
    assert.equal(cached.path, TEST_CASE_CATALOG_PATH)
    assert.equal(cached.cases.length, 0)
    assert.equal(readTestCaseCache(stateDir, 'missing'), null)
  } finally {
    removeDirectory(root)
  }
})

test('discovery includes a known run test file even when its name is not test-like', async () => {
  const root = tempDirectory('auto-testing-case-known-')
  try {
    const { service, projectDir, stateDir } = createService({ root })
    await configureProject(service, { directory: projectDir, repo: '' })
    writeFile(projectDir, 'checks/special.js', "test('special check', () => {})\n")
    const project = service.getState().project
    const run = service.createRun({ mode: 'verify', type: 'integration', trigger: 'chat' })
    run.testFiles = [join(projectDir, 'checks', 'special.js')]
    service.persist()

    const view = service.getTestCases()
    assert.equal(view.projectId, project.id)
    const special = view.cases.find(item => item.testName === 'special check')
    assert.ok(special)
    assert.equal(special.suite, 'integration')
    assert.equal(existsSync(join(stateDir, 'test-cases', `${project.id}.json`)), true)
    assert.equal(readTestCaseCache(stateDir, project.id).cases.length, view.cases.length)
  } finally {
    removeDirectory(root)
  }
})

class QueueOnly extends AutoTesting {
  async execute(run) {
    this.started = [...(this.started ?? []), run.id]
  }
}

test('test-case tasks resolve selected cases, validate scope and include the task in prompts', async () => {
  const root = tempDirectory('auto-testing-case-queue-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    await configureProject(service, { directory: projectDir, repo: '' })
    writeFile(projectDir, 'test/unit/config.test.mjs', [
      "import test from 'node:test'",
      "test('rejects invalid threshold', () => {})",
      "test('handles a missing field', () => {})",
    ].join('\n'))
    writeCatalog(projectDir, [makeCase({
      id: 'unit-config-threshold', file: 'test/unit/config.test.mjs', testName: 'rejects invalid threshold',
    })])
    const project = service.getState().project

    assert.throws(() => service.queueTestCaseTask({
      projectId: project.id, suite: 'unit', prompt: '   ', module: 'config',
    }), /prompt is required/i)
    assert.throws(() => service.queueTestCaseTask({
      projectId: project.id, suite: 'integration', caseIds: ['unit-config-threshold'], prompt: 'change it',
    }), /belongs to unit/i)

    const generated = service.queueTestCaseTask({
      projectId: project.id, suite: 'unit', module: 'config', prompt: 'Add boundary cases.',
      trigger: 'chat', inline: true, sessionId: 'agent-current',
    })
    assert.equal(generated.type, 'unit')
    assert.equal(generated.mode, 'generate')
    assert.equal(generated.testCaseTask.kind, 'generate')
    assert.equal(generated.testCaseTask.module, 'config')
    assert.equal(generated.testCaseTask.prompt, 'Add boundary cases.')
    assert.equal(service.getRun(generated.id).testCaseTask.kind, 'generate')

    const unmoduled = service.queueTestCaseTask({
      projectId: project.id, suite: 'unit', prompt: 'Locate the functional module and add tests.',
    })
    assert.equal(unmoduled.testCaseTask.kind, 'generate')
    assert.equal(unmoduled.testCaseTask.module, '')

    const record = service.findProject(project.id)
    const scopedPrompt = service.generationPrompt(service.getRun(generated.id), record, {})
    assert.match(scopedPrompt, /docs\/testing\/test-cases\.json/)
    assert.match(scopedPrompt, /This is a scoped test-case task/)
    assert.match(scopedPrompt, /Target module: config/)
    assert.match(scopedPrompt, /Add boundary cases\./)

    const unmoduledPrompt = service.generationPrompt(service.getRun(unmoduled.id), record, {})
    assert.match(unmoduledPrompt, /Target module: not specified/)
    assert.match(unmoduledPrompt, /inspect the relevant production code/i)
    assert.match(unmoduledPrompt, /single most appropriate functional module/i)
    assert.match(unmoduledPrompt, /Do not ask the user for a module name/i)

    const normal = service.queueGenerate({
      trigger: 'chat', projectId: project.id, inline: true, sessionId: 'agent-current', focus: 'Add more tests',
    })
    const normalPrompt = service.generationPrompt(service.getRun(normal.id), record, {})
    assert.match(normalPrompt, /docs\/testing\/test-cases\.json/)
    assert.doesNotMatch(normalPrompt, /This is a scoped test-case task/)

    const view = service.getTestCases(project.id)
    const discovered = view.cases.find(item => item.testName === 'handles a missing field')
    assert.ok(discovered)
    const modified = service.queueTestCaseTask({
      projectId: project.id, suite: 'unit', caseIds: [discovered.id], prompt: 'Tighten the assertion.',
      trigger: 'chat', inline: true, sessionId: 'agent-current',
    })
    assert.equal(modified.testCaseTask.kind, 'modify')
    assert.equal(modified.testCaseTask.targets.length, 1)
    assert.equal(modified.testCaseTask.targets[0].catalog, false)
    assert.equal(modified.testCaseTask.targets[0].testName, 'handles a missing field')
    assert.match(service.getState().runs.find(run => run.id === modified.id).testCaseTask.prompt, /Tighten the assertion/)
  } finally {
    removeDirectory(root)
  }
})

test('the catalog audit preserves other suites and enforces scoped task targets', () => {
  const unit = makeCase()
  const integration = makeCase({
    id: 'integration-route', suite: 'integration', module: 'http',
    file: 'test/integration/route.test.js', testName: 'returns 404',
  })
  const before = makeCatalog([unit, integration])
  const minimal = catalog => auditTestCaseCatalogUpdate({
    before, beforeExisted: true, after: catalog, type: 'unit', resultStatus: 'passed',
  })
  assert.doesNotThrow(() => minimal(makeCatalog([unit, integration])))
  assert.throws(() => minimal(makeCatalog([unit])), /dropped existing cases/i)
  assert.throws(() => auditTestCaseCatalogUpdate({
    before, beforeExisted: true, after: null, type: 'unit', resultStatus: 'passed',
  }), /existed before/i)
  assert.throws(() => auditTestCaseCatalogUpdate({
    before: null, beforeExisted: false,
    after: makeCatalog([makeCase({ id: 'unit-http', module: 'http' })]),
    type: 'unit',
    caseTask: { kind: 'generate', suite: 'unit', module: 'config', targets: [] },
  }), /did not add or update cases/i)
  assert.throws(() => auditTestCaseCatalogUpdate({
    before: null, beforeExisted: false, after: null, type: 'unit', resultStatus: 'passed',
    caseTask: { kind: 'generate', suite: 'unit', module: 'config', targets: [] },
  }), /did not produce a valid/i)

  const catalogTarget = { id: unit.id, suite: 'unit', file: unit.file, testName: unit.testName, catalog: true }
  assert.throws(() => auditTestCaseCatalogUpdate({
    before: makeCatalog([unit, integration]), beforeExisted: true,
    after: makeCatalog([integration]), type: 'unit', resultStatus: 'passed',
    caseTask: { kind: 'modify', suite: 'unit', module: 'config', targets: [catalogTarget] },
  }), /dropped existing cases/i)
  const discoveredTarget = {
    id: 'discovered:abc', suite: 'unit', file: 'test/unit/config.test.mjs',
    testName: 'handles a missing field', module: 'config', catalog: false,
  }
  assert.throws(() => auditTestCaseCatalogUpdate({
    before: null, beforeExisted: false,
    after: makeCatalog([makeCase({ id: 'different', file: 'test/unit/config.test.mjs', testName: 'other' })]),
    type: 'unit', resultStatus: 'passed',
    caseTask: { kind: 'modify', suite: 'unit', module: 'config', targets: [discoveredTarget] },
  }), /was not added to docs\/testing\/test-cases\.json/i)
  assert.doesNotThrow(() => auditTestCaseCatalogUpdate({
    before: null, beforeExisted: false,
    after: makeCatalog([makeCase({
      id: 'config-missing-field', module: 'config', file: discoveredTarget.file,
      testName: discoveredTarget.testName,
    })]),
    type: 'unit', resultStatus: 'passed',
    caseTask: { kind: 'modify', suite: 'unit', module: 'config', targets: [discoveredTarget] },
  }))
})

test('module-less generation infers one module from catalog changes and rejects ambiguity or empty changes', () => {
  const config = makeCase()
  const conversation = makeCase({
    id: 'unit-new-conversation',
    module: 'conversation',
    title: 'creates a new conversation',
    file: 'test/unit/conversation.test.mjs',
    testName: 'creates a new conversation',
    description: 'Creates a new conversation from the composer.',
    expected: 'The conversation is created and selected.',
  })
  const task = { kind: 'generate', suite: 'unit', module: '', prompt: 'Locate the module and add cases.', targets: [] }
  const inferred = auditTestCaseCatalogUpdate({
    before: makeCatalog([config]),
    beforeExisted: true,
    after: makeCatalog([config, conversation]),
    type: 'unit',
    resultStatus: 'passed',
    caseTask: task,
  })
  assert.equal(inferred, 'conversation')

  const settings = makeCase({
    id: 'unit-new-settings',
    module: 'settings',
    title: 'persists the selected settings tab',
    file: 'test/unit/settings.test.mjs',
    testName: 'persists the selected settings tab',
    description: 'Persists the selected settings tab.',
    expected: 'The selected tab survives a reload.',
  })
  assert.throws(() => auditTestCaseCatalogUpdate({
    before: makeCatalog([config]),
    beforeExisted: true,
    after: makeCatalog([config, conversation, settings]),
    type: 'unit',
    resultStatus: 'passed',
    caseTask: task,
  }), /multiple functional modules/i)

  assert.throws(() => auditTestCaseCatalogUpdate({
    before: makeCatalog([config]),
    beforeExisted: true,
    after: makeCatalog([config]),
    type: 'unit',
    resultStatus: 'passed',
    caseTask: task,
  }), /could not be inferred/i)

  assert.throws(() => auditTestCaseCatalogUpdate({
    before: makeCatalog([config]),
    beforeExisted: true,
    after: makeCatalog([{ ...config, line: 99 }]),
    type: 'unit',
    resultStatus: 'passed',
    caseTask: task,
  }), /could not be inferred/i)
})

test('unit generation finalization records the test-case catalog and rejects unrelated removals', async () => {
  const root = tempDirectory('auto-testing-case-finalize-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir, repo: '', testCommand: 'node --test' })
    writeUnitDocument(projectDir)
    const unit = makeCase()
    const integration = makeCase({
      id: 'integration-route', suite: 'integration', module: 'http',
      file: 'test/integration/route.test.js', testName: 'returns 404',
    })
    const before = [unit, integration]
    writeCatalog(projectDir, before)

    const prepared = () => {
      const project = service.getSelectedProject()
      const run = service.createRun({ mode: 'generate', type: 'unit', trigger: 'chat', focus: 'unit cases', projectId: project.id })
      run.status = 'running'
      service.state.activeRunId = run.id
      const directory = service.runDir(run.id)
      mkdirSync(directory, { recursive: true })
      run.testCasesBeforeExisted = true
      run.testCasesBeforePath = join(directory, 'test-cases-before.json')
      writeFileSync(run.testCasesBeforePath, `${JSON.stringify(makeCatalog(before), null, 2)}\n`, 'utf8')
      writeFileSync(join(directory, 'result.json'), `${JSON.stringify(unitResult(), null, 2)}\n`, 'utf8')
      writeCatalog(projectDir, [unit, integration])
      service.persist()
      return { run, directory }
    }

    const accepted = prepared()
    service.finalizeGenerate(accepted.run.id)
    assert.equal(accepted.run.status, 'passed')
    assert.equal(accepted.run.testCaseCatalog.path, TEST_CASE_CATALOG_PATH)
    assert.equal(accepted.run.testCaseCatalog.count, 2)
    assert.equal(existsSync(join(accepted.directory, 'test-cases.json')), true)

    const rejected = prepared()
    writeCatalog(projectDir, [unit])
    service.finalizeGenerate(rejected.run.id)
    assert.equal(rejected.run.status, 'error')
    assert.equal(rejected.run.summary, 'The test-case catalog could not be verified.')
    assert.match(rejected.run.error, /dropped existing cases/i)
  } finally {
    removeDirectory(root)
  }
})

test('module-less test-case finalization records the inferred module', async () => {
  const root = tempDirectory('auto-testing-case-resolved-module-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir, repo: '', testCommand: 'node --test' })
    writeUnitDocument(projectDir)
    const config = makeCase()
    const conversation = makeCase({
      id: 'unit-new-conversation',
      module: 'conversation',
      title: 'creates a new conversation',
      file: 'test/unit/conversation.test.mjs',
      testName: 'creates a new conversation',
      description: 'Creates a new conversation from the composer.',
      expected: 'The conversation is created and selected.',
    })
    writeCatalog(projectDir, [config])
    const project = service.getSelectedProject()
    const run = service.createRun({
      mode: 'generate',
      type: 'unit',
      trigger: 'sidebar',
      projectId: project.id,
      testCaseTask: {
        kind: 'generate',
        suite: 'unit',
        module: '',
        prompt: 'Locate the functional module and add cases.',
        caseIds: [],
        targets: [],
      },
    })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    run.testCasesBeforeExisted = true
    run.testCasesBeforePath = join(directory, 'test-cases-before.json')
    writeFileSync(run.testCasesBeforePath, `${JSON.stringify(makeCatalog([config]), null, 2)}\n`, 'utf8')
    writeFileSync(join(directory, 'result.json'), `${JSON.stringify(unitResult(), null, 2)}\n`, 'utf8')
    writeCatalog(projectDir, [config, conversation])
    service.persist()
    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.testCaseTask.kind, 'generate')
    assert.equal(run.testCaseTask.module, 'conversation')
    assert.equal(run.testCaseTask.moduleAuto, true)
    assert.equal(run.testCaseCatalog.count, 2)
  } finally {
    removeDirectory(root)
  }
})
