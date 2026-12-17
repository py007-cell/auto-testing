import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AutoTesting } from '../src/runner.js'
import {
  TEST_CASE_CATALOG_PATH,
  auditTestCaseCatalogUpdate,
  buildTestInventory,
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

test('Python discovery ignores fixtures, docstrings and local helpers while recording qualified parametrized declarations', () => {
  const root = tempDirectory('auto-testing-case-python-')
  try {
    writeFile(root, 'tests/unit/example/test_declarations.py', [
      '"""Doc example:',
      'def test_docstring_example():',
      '    pass',
      '"""',
      '',
      'import pytest',
      '',
      '@pytest.fixture()',
      'def test_fixture_helper():',
      '    pass',
      '',
      'def helper():',
      '    def test_local_helper():',
      '        pass',
      '',
      'class TestWidget:',
      '    def test_renders(self):',
      '        pass',
      '',
      '    @pytest.mark.parametrize("value", [1, 2])',
      '    def test_scales(self, value):',
      '        pass',
      '',
      '@pytest.mark.api_e2e',
      'def test_marked_api():',
      '    pass',
      '',
      'def test_plain():',
      '    pass',
    ].join('\n'))
    const view = buildTestCaseView(root)
    const discovered = view.cases.filter(item => item.catalog === false)
    assert.deepEqual(discovered.map(item => item.testName), ['test_renders', 'test_scales', 'test_marked_api', 'test_plain'])
    const byName = name => discovered.find(item => item.testName === name)
    assert.equal(byName('test_renders').qualifiedName, 'TestWidget::test_renders')
    assert.equal(byName('test_renders').title, 'TestWidget::test_renders')
    assert.equal(byName('test_renders').suite, 'unit')
    assert.equal(byName('test_renders').parametrized, undefined)
    assert.equal(byName('test_scales').qualifiedName, 'TestWidget::test_scales')
    assert.equal(byName('test_scales').parametrized, true)
    assert.equal(byName('test_scales').suite, 'unit')
    assert.equal(view.summary.parametrized, 1)
    assert.equal(byName('test_marked_api').suite, 'api_e2e')
    assert.equal(byName('test_marked_api').inferredSuite, false)
    assert.ok(byName('test_marked_api').markers.includes('api_e2e'))
    assert.equal(byName('test_plain').suite, 'unit')
    assert.equal(byName('test_plain').inferredSuite, true)
    assert.equal(view.summary.incomplete, false)
    assert.equal(view.scan.complete, true)
    const inventory = buildTestInventory(view.cases)
    assert.equal(inventory.kind, 'project')
    assert.equal(inventory.count, 4)
    const moduleNode = inventory.children.find(node => node.kind === 'module' && node.title === 'example')
    assert.ok(moduleNode)
    const classNode = moduleNode.children[0].children.find(node => node.kind === 'class')
    assert.equal(classNode.title, 'TestWidget')
    assert.equal(classNode.count, 2)
    assert.deepEqual(classNode.children.map(node => node.testName), ['test_renders', 'test_scales'])
    assert.equal(classNode.children[1].parametrized, true)
  } finally {
    removeDirectory(root)
  }
})

test('suite inference prefers an explicit test tier and retains usable module names', () => {
  const root = tempDirectory('auto-testing-case-tier-')
  try {
    writeFile(root, 'tests/unit/browser/test_ui.py', 'def test_unit_browser_component():\n    pass\n')
    writeFile(root, 'tests/contract/browser/test_static.py', 'def test_contract_browser_surface():\n    pass\n')
    writeFile(root, 'tests/integration/browser/test_journey.py', 'def test_integration_browser_journey():\n    pass\n')
    writeFile(root, 'e2e/test_checkout.py', 'def test_checkout_flow():\n    pass\n')
    writeFile(root, 'plugins/demo/backend/tests/api/test_route.py', 'def test_route_contract():\n    pass\n')
    const view = buildTestCaseView(root)
    const suiteOf = name => view.cases.find(item => item.testName === name).suite
    assert.equal(suiteOf('test_unit_browser_component'), 'unit')
    assert.equal(suiteOf('test_contract_browser_surface'), 'unit')
    assert.equal(suiteOf('test_integration_browser_journey'), 'integration')
    assert.equal(suiteOf('test_checkout_flow'), 'browser_e2e')
    // Keep the historical module value used by the existing sidebar grouping;
    // richer hierarchy is exposed separately as inventory rather than renaming modules.
    assert.equal(view.cases.find(item => item.testName === 'test_route_contract').module, 'plugins / demo / backend / tests / api')
  } finally {
    removeDirectory(root)
  }
})

test('discovery reports truncation and skipped files instead of silently returning a partial list', () => {
  const root = tempDirectory('auto-testing-case-limits-')
  try {
    for (const name of ['a', 'b', 'c']) {
      writeFile(root, `tests/${name}/test_${name}.py`, `def test_${name}():\n    pass\n`)
    }
    const complete = buildTestCaseView(root)
    assert.equal(complete.summary.total, 3)
    assert.equal(complete.summary.truncated, false)
    assert.equal(complete.summary.incomplete, false)
    assert.equal(complete.scan.complete, true)
    assert.ok(complete.summary.scannedFiles >= 3)

    const fileLimited = buildTestCaseView(root, { limits: { maxFiles: 2 } })
    assert.equal(fileLimited.summary.total, 2)
    assert.equal(fileLimited.summary.truncated, true)
    assert.equal(fileLimited.summary.incomplete, true)
    assert.equal(fileLimited.scan.truncated, true)
    assert.equal(fileLimited.scan.filesVisited, 2)
    assert.ok(fileLimited.scan.reasons.includes('file-limit'))
    assert.equal(fileLimited.error, '')

    writeFile(root, 'tests/many/test_many.py', 'def test_one():\n    pass\n\n\ndef test_two():\n    pass\n')
    const caseLimited = buildTestCaseView(root, { limits: { maxCases: 1 } })
    assert.equal(caseLimited.summary.discovered, 1)
    assert.equal(caseLimited.summary.truncated, true)
    assert.equal(caseLimited.summary.incomplete, true)
    assert.ok(caseLimited.scan.reasons.includes('case-limit'))

    const skipped = buildTestCaseView(root, { limits: { maxFileBytes: 5 } })
    assert.equal(skipped.summary.discovered, 0)
    assert.equal(skipped.summary.incomplete, true)
    assert.ok(skipped.scan.skippedLargeFiles >= 1)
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
      projectId: project.id, suite: 'unit', prompt: 'add tests',
    }), /module is required/i)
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

    const record = service.findProject(project.id)
    const scopedPrompt = service.generationPrompt(service.getRun(generated.id), record, {})
    assert.match(scopedPrompt, /docs\/testing\/test-cases\.json/)
    assert.match(scopedPrompt, /This is a scoped test-case task/)
    assert.match(scopedPrompt, /Target module: config/)
    assert.match(scopedPrompt, /Add boundary cases\./)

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
