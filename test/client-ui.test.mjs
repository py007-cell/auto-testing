import test from 'node:test'
import assert from 'node:assert/strict'
import { findAll, findOne, textOf, hasClass } from '../test-support/client-renderer.mjs'
import { createPanelHarness, ROUTE_KEY } from '../test-support/client-harness.mjs'

const TAB_IDS = ['overview', 'suites', 'timing', 'history', 'assets', 'settings']
  .map(page => `at-tab-${page}`)

function makeProject(overrides = {}) {
  return {
    id: 'project-1',
    name: 'Demo',
    local: true,
    directory: 'C:\\demo',
    repo: '',
    repoUrl: '',
    testCommand: 'node --test',
    integrationCommand: '',
    apiE2eCommand: '',
    apiE2eRequiredEnv: [],
    browserE2eCommand: '',
    benchmarkCommand: '',
    prWatch: { enabled: false, intervalSeconds: 60 },
    codeWatch: { enabled: false, intervalSeconds: 300, initialized: false, lastCheckAt: null, lastError: null, lastChangeAt: null },
    coverage: { enabled: false, command: '', report: '', threshold: 0, perFile: false },
    regression: {
      enabled: false, replayCommand: '', recordCommand: '', refreshCommand: '', selectCommand: '',
      fixtureDirs: [], manifest: 'regression.manifest.json', runOnPr: true,
    },
    regressionState: {
      verifiedAt: null, verifiedCommand: '', lastRunId: null, lastStatus: null, lastRunAt: null, lastMode: null,
    },
    bootstrap: {
      status: 'not_loaded', script: null,
      login: { required: false, description: '', fields: [] },
      auto: false, autoBlocked: false,
      lastRunId: null, lastRunMode: null, lastRunAt: null, lastGeneratedAt: null, lastReadyAt: null,
      lastExitCode: null, lastError: '', lastSummary: '', notes: '', observedSourceAt: null,
    },
    watcher: { ghFound: true, lastCheckAt: null, lastOpenCount: 0, lastError: null, running: false },
    codeWatchState: { initialized: false, lastCheckAt: null, lastError: null, lastChangeAt: null },
    createdAt: null,
    updatedAt: null,
    runCount: 0,
    ...overrides,
  }
}

function makeRun(overrides = {}) {
  return {
    id: 'run-1',
    projectId: 'project-1',
    title: 'Run 1',
    status: 'passed',
    mode: 'verify',
    trigger: 'sidebar',
    pr: null,
    inline: false,
    changeFiles: [],
    sessionId: null,
    focus: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    summary: '',
    error: '',
    tests: { passed: 1, failed: 0, total: 1 },
    command: 'node --test',
    coverage: null,
    coveragePath: null,
    testFiles: [],
    unitDoc: null,
    unitDocPath: null,
    codeFlow: [],
    reportPath: null,
    stdoutLogPath: null,
    stderrLogPath: null,
    testCaseTask: null,
    testCaseCatalog: null,
    ...overrides,
  }
}

function makeState({ project = makeProject(), projects, runs = [], ...overrides } = {}) {
  const list = projects ?? (project ? [project] : [])
  const selected = project ? (list.includes(project) ? project : (list.find(item => item.id === project.id) ?? project)) : null
  return {
    plugin: 'auto-testing',
    stateDir: 'C:\\state',
    platform: 'win32',
    activeRunId: null,
    selectedProjectId: selected?.id ?? null,
    projects: list,
    project: selected,
    watcher: selected?.watcher ?? { ghFound: true, lastCheckAt: null, lastOpenCount: 0, lastError: null, running: false },
    capabilities: { unit: true, integration: true, regression: true, combination: false, api_e2e: true, session_snapshot: false, browser_e2e: true, performance: true },
    projectRevision: 1,
    runs,
    ...overrides,
  }
}

function route(page, group = 'project') {
  return { [ROUTE_KEY]: JSON.stringify({ page, group }) }
}

function makeTestCase(overrides = {}) {
  return {
    id: 'case-1',
    suite: 'unit',
    module: 'config',
    title: 'rejects invalid threshold',
    description: 'Rejects an invalid coverage threshold.',
    file: 'test/config.test.js',
    testName: 'rejects invalid threshold',
    line: 12,
    preconditions: 'The coverage switch is enabled.',
    steps: ['Enter 120 as the threshold.', 'Submit the form.'],
    expected: 'The value is rejected with a validation message.',
    tags: ['error'],
    source: 'generated',
    notes: '',
    codeStatus: 'resolved',
    metadataMissing: false,
    catalog: true,
    ...overrides,
  }
}

function makeCaseView(cases, overrides = {}) {
  return {
    projectId: 'project-1',
    path: 'docs/testing/test-cases.json',
    hasCatalog: true,
    catalogHash: 'hash-1',
    cases,
    summary: {
      total: cases.length,
      catalog: cases.filter(item => item.catalog === true).length,
      discovered: cases.filter(item => item.catalog === false).length,
      metadataMissing: cases.filter(item => item.metadataMissing === true).length,
      missingFiles: cases.filter(item => item.codeStatus === 'missing').length,
      unverified: cases.filter(item => item.codeStatus === 'unverified').length,
    },
    error: '',
    catalogError: '',
    discoveryError: '',
    loadedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeProjectMapView(overrides = {}) {
  return {
    exists: true,
    status: 'ready',
    stale: false,
    path: 'docs/testing/project-map.json',
    generatedAt: '2026-01-01T00:00:00.000Z',
    sourceStamp: 'stamp-1',
    source: 'repo',
    sourceMissing: false,
    project: { name: 'Demo', summary: 'Demo project', languages: ['JavaScript'], frameworks: [] },
    areas: [{ id: 'src', name: 'Source', path: 'src', summary: '', parentId: null }],
    modules: [],
    moduleOptions: [],
    gaps: {
      modulesWithoutCatalogCases: [],
      modulesWithoutAnyCases: [],
      unmappedModules: [],
      unmappedAreas: [],
      discoveredTests: 0,
      missingTestFiles: 0,
      metadataMissing: 0,
      unverifiedCases: 0,
    },
    state: {
      status: 'ready',
      path: 'docs/testing/project-map.json',
      hash: 'hash-1',
      generatedAt: '2026-01-01T00:00:00.000Z',
      sourceStamp: 'stamp-1',
      moduleCount: 0,
      areaCount: 0,
      gapCount: 0,
      lastRunId: null,
      lastError: '',
      auto: true,
    },
    error: '',
    ...overrides,
  }
}

function tabs(harness) {
  return findAll(harness.getTree(), node => node.props?.role === 'tab')
}

function selectedTabIds(harness) {
  return tabs(harness).filter(node => node.props['aria-selected'] === true).map(node => node.props.id)
}

function byId(harness, id) {
  return findOne(harness.getTree(), node => node.props?.id === id)
}

function buttonWithText(harness, text) {
  return findOne(harness.getTree(), node => node.type === 'button' && textOf(node).includes(text))
}

function hasText(harness, text) {
  return findAll(harness.getTree(), node => textOf(node).includes(text)).length > 0
}

function jsonResponse(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    async text() { return value === undefined ? '' : JSON.stringify(value) },
  }
}

function settingsLinks(harness) {
  return findAll(harness.getTree(), node => node.type === 'button' && hasClass(node, 'at-settings-link'))
}

function historyRunIds(harness) {
  return findAll(harness.getTree(), node => node.type === 'li' && hasClass(node, 'at-run'))
    .map(node => node.props.key)
}

test('the panel opens on overview, renders the six section tabs and remembers tab changes', async t => {
  const harness = await createPanelHarness(t, { state: makeState({ runs: [makeRun()] }) })

  assert.deepEqual(tabs(harness).map(node => node.props.id), TAB_IDS)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-overview'])
  const panel = findOne(harness.getTree(), node => node.props?.role === 'tabpanel')
  assert.equal(panel.props['aria-labelledby'], 'at-tab-overview')
  assert.ok(findOne(harness.getTree(), node => node.type === 'h2' && textOf(node) === 'overview.recent'))
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'overview', group: 'project' })

  harness.click(findOne(harness.getTree(), node => node.props?.id === 'at-tab-history'))
  assert.deepEqual(selectedTabIds(harness), ['at-tab-history'])
  assert.equal(findOne(harness.getTree(), node => node.props?.role === 'tabpanel').props['aria-labelledby'], 'at-tab-history')
  assert.ok(findOne(harness.getTree(), node => node.type === 'h2' && textOf(node) === 'history.title'))
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'history', group: 'project' })
})

test('a stored settings route is restored and its groups can be switched and remembered', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun()] }),
    storage: route('settings', 'coverage'),
  })

  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  const links = settingsLinks(harness)
  assert.deepEqual(links.map(textOf), ['settings.group.project', 'settings.group.coverage', 'settings.group.regression'])
  assert.deepEqual(links.filter(node => node.props['aria-current'] === 'page').map(textOf), ['settings.group.coverage'])
  assert.equal(byId(harness, 'at-directory'), null)
  const coverageSwitch = () => findOne(harness.getTree(), node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-coverage-label')
  assert.ok(coverageSwitch())

  harness.click(buttonWithText(harness, 'settings.group.project'))
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'settings', group: 'project' })
  assert.deepEqual(settingsLinks(harness).filter(node => node.props['aria-current'] === 'page').map(textOf), ['settings.group.project'])
  assert.ok(byId(harness, 'at-directory'))
  assert.equal(coverageSwitch(), null)

  harness.click(buttonWithText(harness, 'settings.group.coverage'))
  assert.ok(coverageSwitch())
  assert.equal(coverageSwitch().props['aria-checked'], false)
  harness.click(coverageSwitch())
  assert.equal(coverageSwitch().props['aria-checked'], true)
  assert.ok(byId(harness, 'at-coverage-command'))
  assert.ok(byId(harness, 'at-coverage-report'))
  assert.ok(byId(harness, 'at-coverage-threshold'))

  harness.click(buttonWithText(harness, 'settings.group.regression'))
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'settings', group: 'regression' })
  assert.ok(byId(harness, 'at-regression-replay'))
  assert.ok(byId(harness, 'at-regression-record'))
  assert.ok(byId(harness, 'at-regression-select'))
  assert.ok(byId(harness, 'at-regression-fixtures'))
  assert.equal(coverageSwitch(), null)

  harness.click(byId(harness, 'at-tab-history'))
  harness.click(byId(harness, 'at-tab-settings'))
  assert.deepEqual(settingsLinks(harness).filter(node => node.props['aria-current'] === 'page').map(textOf), ['settings.group.regression'])
  assert.ok(byId(harness, 'at-regression-replay'))
})

test('invalid or corrupt stored routes fall back to overview and the project group', async t => {
  const invalid = await createPanelHarness(t, {
    state: makeState(),
    storage: route('nope', 'nope'),
  })
  assert.deepEqual(selectedTabIds(invalid), ['at-tab-overview'])
  invalid.click(byId(invalid, 'at-tab-settings'))
  assert.deepEqual(settingsLinks(invalid).filter(node => node.props['aria-current'] === 'page').map(textOf), ['settings.group.project'])
  assert.ok(byId(invalid, 'at-directory'))

  const corrupt = await createPanelHarness(t, {
    state: makeState(),
    storage: { [ROUTE_KEY]: 'not-json' },
  })
  assert.deepEqual(selectedTabIds(corrupt), ['at-tab-overview'])
  assert.deepEqual(JSON.parse(corrupt.storage.getItem(ROUTE_KEY)), { page: 'overview', group: 'project' })

  const keepsGroup = await createPanelHarness(t, {
    state: makeState(),
    storage: route('nope', 'coverage'),
  })
  assert.deepEqual(selectedTabIds(keepsGroup), ['at-tab-overview'])
  keepsGroup.click(byId(keepsGroup, 'at-tab-settings'))
  assert.deepEqual(settingsLinks(keepsGroup).filter(node => node.props['aria-current'] === 'page').map(textOf), ['settings.group.coverage'])
})

test('the tab list supports arrow, Home and End navigation with wrapping', async t => {
  const harness = await createPanelHarness(t, { state: makeState() })
  const tablist = () => findOne(harness.getTree(), node => node.props?.role === 'tablist')

  assert.equal(harness.press(tablist(), 'ArrowRight'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-suites'])
  assert.equal(harness.press(tablist(), 'ArrowRight'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-timing'])
  assert.equal(harness.press(tablist(), 'ArrowLeft'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-suites'])
  assert.equal(harness.press(tablist(), 'Home'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-overview'])
  assert.equal(harness.press(tablist(), 'End'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  assert.equal(harness.press(tablist(), 'ArrowRight'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-overview'])
  assert.equal(harness.press(tablist(), 'ArrowLeft'), true)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  assert.equal(harness.press(tablist(), 'a'), false)
  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
})

test('history filters runs by passed, failed and active status for the current project', async t => {
  const statuses = ['passed', 'failed', 'error', 'running', 'queued', 'cancelled', 'skipped']
  const runs = statuses.map(status => makeRun({ id: `run-${status}`, status, title: `Run ${status}` }))
  runs.push(makeRun({ id: 'run-other', projectId: 'project-2', status: 'passed', title: 'Other project' }))
  const harness = await createPanelHarness(t, {
    state: makeState({ runs }),
    storage: route('history'),
  })

  const expectedAll = statuses.map(status => `run-${status}`)
  assert.deepEqual(historyRunIds(harness), expectedAll)

  harness.click(buttonWithText(harness, 'history.filter.failed'))
  assert.deepEqual(historyRunIds(harness), ['run-failed', 'run-error'])
  assert.equal(buttonWithText(harness, 'history.filter.failed').props['aria-pressed'], true)
  assert.equal(buttonWithText(harness, 'history.filter.all').props['aria-pressed'], false)

  harness.click(buttonWithText(harness, 'history.filter.active'))
  assert.deepEqual(historyRunIds(harness), ['run-running', 'run-queued'])

  harness.click(buttonWithText(harness, 'history.filter.passed'))
  assert.deepEqual(historyRunIds(harness), ['run-passed'])

  harness.click(buttonWithText(harness, 'history.filter.all'))
  assert.deepEqual(historyRunIds(harness), expectedAll)
})

test('history shows an empty-filter message when no run matches the active filter', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun({ id: 'run-passed', status: 'passed' })] }),
    storage: route('history'),
  })

  assert.deepEqual(historyRunIds(harness), ['run-passed'])
  harness.click(buttonWithText(harness, 'history.filter.failed'))
  assert.deepEqual(historyRunIds(harness), [])
  assert.ok(hasText(harness, 'history.filteredEmpty'))
})

test('assets show managed test cases, docs, reports and coverage data', async t => {
  const coverage = {
    percent: 80,
    lines: { covered: 8, total: 10 },
    threshold: 0,
    perFile: false,
    passed: true,
    failedFileCount: 0,
    failedFiles: [],
    uncoveredCount: 0,
    uncovered: [],
  }
  const runs = [
    makeRun({
      id: 'run-a',
      title: 'Run A',
      testFiles: ['test/a.test.mjs', 'test/a.test.mjs'],
      unitDocPath: 'docs/testing/unit-tests.md',
      unitDoc: 'Test document',
      reportPath: null,
      coveragePath: 'coverage.json',
      coverage,
    }),
    makeRun({
      id: 'run-b',
      title: 'Run B',
      testFiles: ['test/b.test.mjs'],
      reportPath: null,
      coveragePath: 'coverage.json',
      coverage,
    }),
  ]
  const cases = [
    makeTestCase({ id: 'case-unit', suite: 'unit', module: 'config', title: 'rejects invalid threshold' }),
    makeTestCase({
      id: 'case-int', suite: 'integration', module: 'http', title: 'returns 404 for an unknown route',
      file: 'test/integration/http.test.js', testName: 'returns 404 for an unknown route',
    }),
  ]
  let caseRequests = 0
  const harness = await createPanelHarness(t, {
    state: makeState({ runs }),
    storage: route('assets'),
    fetchHandler: async url => {
      if (String(url) === '/auto-testing/api/test-cases?projectId=project-1') {
        caseRequests += 1
        return jsonResponse(makeCaseView(cases))
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()

  const segments = () => findAll(harness.getTree(), node =>
    node.type === 'button' && hasClass(node, 'at-segment') && textOf(node).startsWith('assets.'))
  assert.deepEqual(segments().map(textOf), [
    'assets.loaderScripts 0',
    'assets.testCases 2',
    'assets.testDocs 1',
    'assets.plan 0',
    'assets.reports 0',
    'assets.coverage 1',
  ])
  assert.equal(caseRequests, 1)
  const segment = text => findOne(harness.getTree(), node => node.type === 'button' && hasClass(node, 'at-segment') && textOf(node) === text)
  const assetPaths = () => findAll(harness.getTree(), node => node.type === 'code' && hasClass(node, 'at-asset-path')).map(textOf)

  assert.equal(segment('assets.testCases 2').props['aria-pressed'], true)
  assert.deepEqual(findAll(harness.getTree(), node => hasClass(node, 'at-case-name')).map(textOf), [
    'rejects invalid threshold', 'returns 404 for an unknown route',
  ])

  harness.click(segment('assets.coverage 1'))
  assert.equal(segment('assets.coverage 1').props['aria-pressed'], true)
  assert.equal(segment('assets.testCases 2').props['aria-pressed'], false)
  assert.deepEqual(assetPaths(), ['coverage.json'])
  const coverageLabel = findOne(harness.getTree(), node => hasClass(node, 'at-asset-name'))
  assert.match(textOf(coverageLabel), /Run A/)

  harness.click(segment('assets.testDocs 1'))
  assert.deepEqual(assetPaths(), ['docs/testing/unit-tests.md'])
  assert.deepEqual(findAll(harness.getTree(), node => hasClass(node, 'at-asset-name')).map(textOf), ['Test document'])

  harness.click(segment('assets.reports 0'))
  assert.deepEqual(assetPaths(), [])
  assert.ok(hasText(harness, 'assets.categoryEmpty'))
})

test('assets start with an empty test-case library and show category empty messages', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun()] }),
    storage: route('assets'),
    fetchHandler: async url => {
      if (String(url).includes('/api/test-cases?projectId=project-1')) return jsonResponse(makeCaseView([]))
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()
  assert.ok(findOne(harness.getTree(), node => hasClass(node, 'at-case-manager')))
  assert.ok(hasText(harness, 'cases.empty'))
  harness.click(findOne(harness.getTree(), node => node.type === 'button' && hasClass(node, 'at-segment') && textOf(node).startsWith('assets.reports')))
  assert.ok(hasText(harness, 'assets.categoryEmpty'))
})

test('assets are gated by project selection', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState({ project: null, projects: [] }),
    storage: route('assets'),
  })
  await harness.settle()

  const picker = findOne(harness.getTree(), node => node.props?.id === 'at-assets-project')
  assert.ok(picker)
  assert.equal(picker.props.disabled, true)
  assert.equal(findAll(harness.getTree(), node =>
    node.type === 'button' && hasClass(node, 'at-segment')).length, 0)
  assert.ok(hasText(harness, 'assets.noProjects'))
  assert.ok(hasText(harness, 'assets.goSettings'))
})

test('project loading starts from one click and queues the first load', async t => {
  const requests = []
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [] }),
    storage: route('assets'),
    fetchHandler: async (url, init) => {
      const path = String(url)
      if (path.includes('/api/test-cases?')) return jsonResponse(makeCaseView([]))
      if (path.endsWith('/api/bootstrap/run') && init.method === 'POST') {
        requests.push(JSON.parse(init.body))
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()

  const load = buttonWithText(harness, 'bootstrap.load')
  assert.ok(load)
  assert.equal(load.props.disabled, false)
  harness.click(load)
  await harness.settle()

  assert.deepEqual(requests, [{ projectId: 'project-1', action: 'generate' }])
})

test('a saved loader script is a project asset and asks for local login credentials', async t => {
  const bootstrap = {
    status: 'awaiting_login',
    script: {
      name: 'bootstrap.ps1', path: 'scripts/auto-testing/bootstrap.ps1',
      platform: 'win32', shell: 'powershell', hash: 'hash', size: 120, generatedAt: null,
    },
    login: {
      required: true,
      description: 'Local web account',
      fields: [
        { id: 'username', label: 'Username', secret: false, env: 'AUTO_TESTING_BOOTSTRAP_USERNAME' },
        { id: 'password', label: 'Password', secret: true, env: 'AUTO_TESTING_BOOTSTRAP_PASSWORD' },
      ],
    },
    auto: true, autoBlocked: false,
    lastRunId: null, lastRunMode: null, lastRunAt: null, lastGeneratedAt: null, lastReadyAt: null,
    lastExitCode: null, lastError: '', lastSummary: '', notes: '', observedSourceAt: null,
  }
  const requests = []
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [], project: makeProject({ bootstrap }) }),
    storage: route('assets'),
    fetchHandler: async (url, init) => {
      const path = String(url)
      if (path.includes('/api/test-cases?')) return jsonResponse(makeCaseView([]))
      if (path.endsWith('/api/bootstrap/run') && init.method === 'POST') {
        requests.push(JSON.parse(init.body))
        return jsonResponse({ ok: true })
      }
      if (path.includes('/api/bootstrap?projectId=')) {
        return jsonResponse({
          script: { name: 'bootstrap.ps1', path: 'scripts/auto-testing/bootstrap.ps1', content: 'Write-Host ready', truncated: false },
        })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()

  const segment = text => findOne(harness.getTree(), node =>
    node.type === 'button' && hasClass(node, 'at-segment') && textOf(node) === text)
  assert.ok(segment('assets.loaderScripts 1'))
  harness.click(segment('assets.loaderScripts 1'))
  await harness.settle()
  assert.deepEqual(findAll(harness.getTree(), node =>
    node.type === 'code' && hasClass(node, 'at-asset-path')).map(textOf), [
    'scripts/auto-testing/bootstrap.ps1',
  ])

  const username = findOne(harness.getTree(), node => node.props?.id === 'at-bootstrap-credential-username')
  const password = findOne(harness.getTree(), node => node.props?.id === 'at-bootstrap-credential-password')
  assert.ok(username)
  assert.ok(password)
  assert.equal(username.props.type, 'text')
  assert.equal(password.props.type, 'password')
  username.props.onChange({ target: { value: 'tester' } })
  await harness.settle()
  findOne(harness.getTree(), node => node.props?.id === 'at-bootstrap-credential-password')
    .props.onChange({ target: { value: 'local-test-password' } })
  await harness.settle()
  const form = findOne(harness.getTree(), node => hasClass(node, 'at-bootstrap-login'))
  assert.ok(form)
  form.props.onSubmit({ preventDefault() {} })
  await harness.settle()
  assert.deepEqual(requests, [{
    projectId: 'project-1', action: 'verify',
    credentials: { username: 'tester', password: 'local-test-password' },
  }])
  assert.ok(buttonWithText(harness, 'bootstrap.viewScript'))
  harness.click(buttonWithText(harness, 'bootstrap.viewScript'))
  await harness.settle()
  assert.ok(hasText(harness, 'Write-Host ready'))
})

test('test cases group by suite or module and reveal code location, logic and expected output', async t => {
  const cases = [
    makeTestCase({ id: 'case-unit-config', suite: 'unit', module: 'config', title: 'rejects invalid threshold' }),
    makeTestCase({
      id: 'case-unit-http', suite: 'unit', module: 'http', title: 'retries a timed-out request',
      file: 'test/http.test.js', testName: 'retries a timed-out request', line: 22,
      description: 'Retries a timed-out HTTP request.',
      steps: ['Return a timeout once.', 'Retry the request.'],
      expected: 'The request succeeds after a retry.',
    }),
    makeTestCase({
      id: 'case-int-http', suite: 'integration', module: 'http', title: 'returns 404 for an unknown route',
      file: 'test/integration/http.test.js', testName: 'returns 404 for an unknown route',
      description: 'Returns 404 for an unknown route.',
    }),
  ]
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun()] }),
    storage: route('assets'),
    fetchHandler: async url => {
      if (String(url).includes('/api/test-cases?projectId=project-1')) return jsonResponse(makeCaseView(cases))
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()

  const groupTitles = () => findAll(harness.getTree(), node => hasClass(node, 'at-case-group'))
    .map(group => textOf(findOne(group, node => node.type === 'h3')))
  const subgroupTitles = () => findAll(harness.getTree(), node => hasClass(node, 'at-case-subgroup'))
    .map(group => textOf(findOne(group, node => node.type === 'h4')))
  assert.deepEqual(groupTitles(), ['type.unit', 'type.integration'])
  assert.deepEqual(subgroupTitles(), ['config', 'http', 'http'])
  assert.deepEqual(findAll(harness.getTree(), node => hasClass(node, 'at-case-name')).map(textOf), [
    'rejects invalid threshold', 'retries a timed-out request', 'returns 404 for an unknown route',
  ])

  harness.click(findOne(harness.getTree(), node => node.type === 'button' && textOf(node) === 'cases.byModule'))
  await harness.settle()
  assert.deepEqual(groupTitles(), ['config', 'http'])
  assert.deepEqual(subgroupTitles(), ['type.unit', 'type.unit', 'type.integration'])

  const toggle = findOne(harness.getTree(), node =>
    node.type === 'button' && hasClass(node, 'at-case-toggle') && textOf(node).includes('rejects invalid threshold'))
  assert.ok(toggle)
  harness.click(toggle)
  await harness.settle()
  const detail = findOne(harness.getTree(), node => hasClass(node, 'at-case-detail'))
  assert.ok(detail)
  assert.match(textOf(detail), /test\/config\.test\.js:12/)
  assert.match(textOf(detail), /cases\.codeLocation/)
  assert.match(textOf(detail), /cases\.preconditions/)
  assert.match(textOf(detail), /cases\.steps/)
  assert.match(textOf(detail), /cases\.expected/)
  assert.match(textOf(detail), /The value is rejected with a validation message\./)

  byId(harness, 'at-case-search').props.onChange({ target: { value: '404' } })
  await harness.settle()
  assert.deepEqual(findAll(harness.getTree(), node => hasClass(node, 'at-case-name')).map(textOf), [
    'returns 404 for an unknown route',
  ])
})

test('the test-case AI composer submits explicit or model-resolved generation and selected-case modification', async t => {
  const requests = []
  const cases = [
    makeTestCase({ id: 'case-1' }),
    makeTestCase({
      id: 'case-2', title: 'retries a timeout', module: 'http', file: 'test/http.test.js',
      testName: 'retries a timeout', description: 'Retries a timeout.',
    }),
    makeTestCase({
      id: 'case-3', title: 'handles a missing field', metadataMissing: true, catalog: false,
      source: 'discovered', description: '', expected: '', preconditions: '', steps: [], tags: [],
    }),
  ]
  const harness = await createPanelHarness(t, {
    state: makeState({
      runs: [makeRun({
        status: 'running',
        testCaseTask: { kind: 'generate', suite: 'unit', module: 'config', prompt: 'Add cases', caseIds: [], targets: [] },
      })],
    }),
    storage: route('assets'),
    fetchHandler: async (url, init) => {
      if (String(url).includes('/api/test-cases?projectId=project-1') && init.method === 'GET') {
        return jsonResponse(makeCaseView(cases))
      }
      if (String(url).endsWith('/api/test-cases/run') && init.method === 'POST') {
        requests.push(JSON.parse(init.body))
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()
  assert.ok(hasText(harness, 'cases.activeTask'))

  harness.click(buttonWithText(harness, 'cases.ai'))
  await harness.settle()
  assert.ok(byId(harness, 'at-case-ai-module'))
  byId(harness, 'at-case-ai-module').props.onChange({ target: { value: 'config' } })
  byId(harness, 'at-case-ai-prompt').props.onChange({ target: { value: 'Add a boundary case for the threshold.' } })
  await harness.settle()
  findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-case-ai-form'))
    .props.onSubmit({ preventDefault() {} })
  await harness.settle()
  assert.deepEqual(requests, [{
    projectId: 'project-1',
    suite: 'unit',
    mode: 'generate',
    module: 'config',
    caseIds: [],
    prompt: 'Add a boundary case for the threshold.',
  }])
  assert.equal(hasText(harness, 'cases.aiTitle'), false)

  harness.click(buttonWithText(harness, 'cases.ai'))
  await harness.settle()
  byId(harness, 'at-case-ai-prompt').props.onChange({
    target: { value: 'Locate the new conversation module and add browser tests.' },
  })
  await harness.settle()
  findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-case-ai-form'))
    .props.onSubmit({ preventDefault() {} })
  await harness.settle()
  assert.deepEqual(requests[1], {
    projectId: 'project-1',
    suite: 'unit',
    mode: 'generate',
    module: '',
    caseIds: [],
    prompt: 'Locate the new conversation module and add browser tests.',
  })

  harness.click(buttonWithText(harness, 'cases.ai'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'cases.aiModeModify'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'cases.aiSelectMissing'))
  await harness.settle()
  byId(harness, 'at-case-ai-prompt').props.onChange({ target: { value: 'Rewrite the assertion for the error branch.' } })
  await harness.settle()
  findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-case-ai-form'))
    .props.onSubmit({ preventDefault() {} })
  await harness.settle()
  assert.equal(requests.length, 3)
  assert.deepEqual(requests[2], {
    projectId: 'project-1',
    suite: 'unit',
    mode: 'modify',
    module: '',
    caseIds: ['case-3'],
    prompt: 'Rewrite the assertion for the error branch.',
  })
})

test('the project-map card shows map modules and gaps, filters the catalog and posts a focused map request', async t => {
  const requests = []
  const cases = [
    makeTestCase({ id: 'case-config', module: 'config', title: 'rejects invalid threshold' }),
    makeTestCase({ id: 'case-http', module: 'http', title: 'retries a timeout', file: 'test/http.test.js' }),
    makeTestCase({
      id: 'case-agent-tools', module: 'agents / tools', mapModule: 'agent tools', title: 'runs a tool',
      file: 'tests/unit/agents/tools/test_tools.py', catalog: false, source: 'discovered', metadataMissing: true,
    }),
  ]
  const mapModules = [
    {
      id: 'config', name: 'config', description: 'Configuration module.', parentId: null,
      paths: ['src/config.js'], entryPoints: [], docs: [], testSuites: ['unit'],
      inMap: true, catalogCases: 1, discoveredCases: 0, caseCount: 1,
    },
    {
      id: 'new-conversation', name: 'new-conversation', description: 'New conversation module.',
      parentId: null, paths: ['src/new-conversation.js'], entryPoints: [], docs: [],
      testSuites: [], inMap: true, catalogCases: 0, discoveredCases: 0, caseCount: 0,
    },
    {
      id: 'agent-tools', name: 'agent tools', description: 'Agent tools module.',
      parentId: null, paths: ['tests/unit/agents/tools'], entryPoints: [], docs: [],
      testSuites: ['unit'], inMap: true, catalogCases: 0, discoveredCases: 1, caseCount: 1,
    },
  ]
  const moduleOptions = [
    { id: 'config', name: 'config', parentId: null, inMap: true, catalogCases: 1, discoveredCases: 0, caseCount: 1 },
    { id: 'new-conversation', name: 'new-conversation', parentId: null, inMap: true, catalogCases: 0, discoveredCases: 0, caseCount: 0 },
    { id: 'agent-tools', name: 'agent tools', parentId: null, inMap: true, catalogCases: 0, discoveredCases: 1, caseCount: 1 },
    { id: '', name: 'http', parentId: null, inMap: false, catalogCases: 1, discoveredCases: 0, caseCount: 1 },
  ]
  const projectMap = makeProjectMapView({
    modules: mapModules,
    moduleOptions,
    gaps: {
      modulesWithoutCatalogCases: ['new-conversation', 'agent tools'],
      modulesWithoutAnyCases: ['new-conversation'],
      unmappedModules: ['http'],
      unmappedAreas: ['docs'],
      discoveredTests: 0,
      missingTestFiles: 0,
      metadataMissing: 0,
      unverifiedCases: 0,
    },
  })
  const harness = await createPanelHarness(t, {
    state: makeState(),
    storage: route('assets'),
    fetchHandler: async (url, init) => {
      const path = String(url)
      if (path.includes('/api/test-cases?projectId=project-1') && init.method === 'GET') {
        return jsonResponse(makeCaseView(cases, { projectMap, modules: moduleOptions }))
      }
      if (path.endsWith('/api/project-map/run') && init.method === 'POST') {
        requests.push(JSON.parse(init.body))
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()

  assert.ok(hasText(harness, 'cases.mapTitle'))
  assert.ok(hasText(harness, 'cases.mapStatus.ready'))
  assert.ok(hasText(harness, 'cases.mapRefresh'))
  assert.ok(hasText(harness, 'cases.mapModulesWithoutCases'))
  assert.ok(hasText(harness, 'cases.mapUnmappedModules'))
  assert.ok(hasText(harness, 'cases.mapUnmappedAreas'))
  const mapModuleTexts = findAll(harness.getTree(), node => hasClass(node, 'at-project-map-module')).map(textOf)
  assert.ok(mapModuleTexts.some(text => text.includes('new-conversation')))
  assert.ok(mapModuleTexts.some(text => text.includes('src/new-conversation.js')))

  const moduleSelect = byId(harness, 'at-case-module-filter')
  const moduleNames = findAll(moduleSelect, node => node.type === 'option').map(node => node.props.value)
  assert.ok(moduleNames.includes('config'))
  assert.ok(moduleNames.includes('new-conversation'))
  assert.ok(moduleNames.includes('http'))
  assert.deepEqual(moduleNames.filter(name => name !== 'all'), ['config', 'new-conversation', 'agent tools', 'http'])
  assert.equal(moduleNames.includes('agents / tools'), false)
  assert.deepEqual(
    findAll(moduleSelect, node => node.type === 'optgroup').map(node => node.props.label),
    ['cases.mapModulesGroup', 'cases.otherModulesGroup'],
  )
  moduleSelect.props.onChange({ target: { value: 'new-conversation' } })
  await harness.settle()
  assert.equal(findAll(harness.getTree(), node => hasClass(node, 'at-case-name')).length, 0)
  assert.ok(hasText(harness, 'cases.moduleEmpty'))
  byId(harness, 'at-case-module-filter').props.onChange({ target: { value: 'all' } })
  await harness.settle()
  byId(harness, 'at-case-module-filter').props.onChange({ target: { value: 'agent tools' } })
  await harness.settle()
  assert.deepEqual(findAll(harness.getTree(), node => hasClass(node, 'at-case-name')).map(textOf), ['runs a tool'])
  byId(harness, 'at-case-module-filter').props.onChange({ target: { value: 'all' } })
  await harness.settle()

  harness.click(buttonWithText(harness, 'cases.ai'))
  await harness.settle()
  assert.equal(byId(harness, 'at-case-ai-module').props.list, 'at-case-ai-module-list')
  const datalist = findOne(harness.getTree(), node => node.props?.id === 'at-case-ai-module-list')
  const datalistValues = findAll(datalist, node => node.type === 'option').map(node => node.props.value)
  assert.ok(datalistValues.includes('config'))
  assert.ok(datalistValues.includes('new-conversation'))
  assert.ok(datalistValues.includes('agent tools'))
  assert.ok(datalistValues.includes('http'))
  assert.equal(datalistValues.includes('agents / tools'), false)

  byId(harness, 'at-case-map-prompt').props.onChange({ target: { value: 'focus on settings' } })
  await harness.settle()
  findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-project-map-form'))
    .props.onSubmit({ preventDefault() {} })
  await harness.settle()
  assert.deepEqual(requests, [{ projectId: 'project-1', focus: 'focus on settings' }])
})

test('a running project-map task is shown as generating and disables another map request', async t => {
  const projectMap = makeProjectMapView({
    exists: false,
    status: 'missing',
    modules: [],
    areas: [],
    moduleOptions: [],
    state: {
      status: 'generating',
      path: 'docs/testing/project-map.json',
      hash: null,
      generatedAt: null,
      sourceStamp: null,
      moduleCount: 0,
      areaCount: 0,
      gapCount: 0,
      lastRunId: 'run-map',
      lastError: '',
      auto: true,
    },
  })
  const harness = await createPanelHarness(t, {
    state: makeState({
      runs: [makeRun({
        id: 'run-map', type: 'project_map', status: 'running', trigger: 'load', title: 'Project map',
      })],
    }),
    storage: route('assets'),
    fetchHandler: async url => {
      if (String(url).includes('/api/test-cases?projectId=project-1')) {
        return jsonResponse(makeCaseView([], { projectMap, modules: [] }))
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })
  await harness.settle()
  assert.ok(hasText(harness, 'cases.mapStatus.generating'))
  const mapButton = findOne(harness.getTree(), node =>
    node.type === 'button' && textOf(node) === 'cases.mapReading')
  assert.ok(mapButton)
  assert.equal(mapButton.props.disabled, true)
  assert.equal(byId(harness, 'at-case-map-prompt').props.disabled, true)
})

test('overview shows attention items and routes them to timing and settings', async t => {
  const project = makeProject({
    codeWatch: { enabled: true, intervalSeconds: 300, initialized: true, lastCheckAt: '2026-01-01T00:00:00.000Z', lastError: 'boom', lastChangeAt: null },
    codeWatchState: { initialized: true, lastCheckAt: '2026-01-01T00:00:00.000Z', lastError: 'boom', lastChangeAt: null },
  })
  const harness = await createPanelHarness(t, { state: makeState({ project, runs: [makeRun()] }) })

  assert.ok(findOne(harness.getTree(), node => node.type === 'h2' && textOf(node) === 'overview.attention'))
  assert.ok(hasText(harness, 'codeWatch.error'))
  assert.equal(hasText(harness, 'overview.unsaved'), false)
  harness.click(buttonWithText(harness, 'overview.configureTiming'))
  assert.deepEqual(selectedTabIds(harness), ['at-tab-timing'])
  assert.ok(findOne(harness.getTree(), node => node.type === 'h2' && textOf(node) === 'timing.title'))
  assert.equal(byId(harness, 'at-code-interval').props.value, '5')
  const codeSwitch = findOne(harness.getTree(), node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-code-watch-label')
  assert.equal(codeSwitch.props['aria-checked'], true)

  harness.click(byId(harness, 'at-tab-settings'))
  const directory = byId(harness, 'at-directory')
  directory.props.onChange({ target: { value: 'C:\\changed' } })
  assert.ok(hasText(harness, 'save.dirty'))
  harness.click(byId(harness, 'at-tab-overview'))
  assert.ok(hasText(harness, 'overview.unsaved'))
  harness.click(buttonWithText(harness, 'overview.unsavedAction'))
  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  assert.equal(byId(harness, 'at-directory').props.value, 'C:\\changed')
})

test('overview lists three recent runs and opening one routes to its expanded history entry', async t => {
  const runs = ['run-1', 'run-2', 'run-3', 'run-4', 'run-5'].map((id, index) => makeRun({
    id,
    title: `Run ${index + 1}`,
    startedAt: `2026-01-0${index + 1}T00:00:00.000Z`,
    finishedAt: `2026-01-0${index + 1}T00:00:01.000Z`,
  }))
  const harness = await createPanelHarness(t, { state: makeState({ runs }) })

  const recent = findAll(harness.getTree(), node => node.type === 'li' && hasClass(node, 'at-run'))
  assert.equal(recent.length, 3)
  assert.deepEqual(recent.map(node => node.props.key), ['run-1', 'run-2', 'run-3'])
  assert.ok(buttonWithText(harness, 'overview.viewAll'))

  harness.click(findOne(recent[0], node => node.type === 'button' && hasClass(node, 'at-run-toggle')))
  assert.deepEqual(selectedTabIds(harness), ['at-tab-history'])
  assert.equal(historyRunIds(harness).length, 5)
  const expanded = findAll(harness.getTree(), node => node.type === 'button' && hasClass(node, 'at-run-toggle') && node.props['aria-expanded'] === true)
  assert.equal(expanded.length, 1)
  assert.match(textOf(expanded[0]), /Run 1/)
})

test('timing switches code-watch and PR inspection, disabling PR checks without a repository', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState(),
    storage: route('timing'),
  })
  const switchFor = labelId => findOne(harness.getTree(), node => node.props?.role === 'switch' && node.props['aria-labelledby'] === labelId)
  const codeSwitch = () => switchFor('at-code-watch-label')
  const prSwitch = () => switchFor('at-pr-watch-label')

  assert.equal(codeSwitch().props['aria-checked'], false)
  assert.equal(codeSwitch().props.disabled, false)
  assert.equal(prSwitch().props['aria-checked'], false)
  assert.equal(prSwitch().props.disabled, true)
  assert.ok(hasText(harness, 'prWatch.local'))
  assert.equal(byId(harness, 'at-code-interval'), null)

  harness.click(codeSwitch())
  assert.equal(codeSwitch().props['aria-checked'], true)
  assert.equal(byId(harness, 'at-code-interval').props.value, '5')
  assert.ok(hasText(harness, 'save.dirty'))

  harness.click(codeSwitch())
  assert.equal(codeSwitch().props['aria-checked'], false)
  assert.equal(byId(harness, 'at-code-interval'), null)
})

test('timing shows PR status for a GitHub project and disables checking when gh is missing', async t => {
  const watcher = { ghFound: false, lastCheckAt: null, lastOpenCount: 0, lastError: null, running: false }
  const project = makeProject({
    local: false,
    repo: 'owner/name',
    repoUrl: 'https://github.com/owner/name',
    prWatch: { enabled: true, intervalSeconds: 60 },
    watcher,
  })
  const harness = await createPanelHarness(t, {
    state: makeState({ project, projects: [project] }),
    storage: route('timing'),
  })
  const prSwitch = findOne(harness.getTree(), node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-pr-watch-label')

  assert.equal(prSwitch.props['aria-checked'], true)
  assert.equal(prSwitch.props.disabled, false)
  assert.ok(hasText(harness, 'watcher.ghMissing'))
  assert.equal(hasText(harness, 'prWatch.local'), false)
  const check = buttonWithText(harness, 'watcher.check')
  assert.ok(check)
  assert.equal(check.props.disabled, true)
})

test('overview without a project offers to create one and opens the empty settings form', async t => {
  const harness = await createPanelHarness(t, { state: makeState({ project: null, projects: [], runs: [] }) })

  assert.deepEqual(selectedTabIds(harness), ['at-tab-overview'])
  assert.ok(hasText(harness, 'overview.noProject'))
  assert.equal(hasText(harness, 'overview.recent'), false)
  harness.click(buttonWithText(harness, 'overview.createProject'))
  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  assert.ok(hasText(harness, 'settings.newDescription'))
  assert.equal(byId(harness, 'at-directory').props.value, '')
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'settings', group: 'project' })
})

test('suites shows all implemented suites and starts generate and verify runs', async t => {
  const runRequests = []
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun()] }),
    storage: route('suites'),
    fetchHandler: async (url, init) => {
      if (String(url).endsWith('/api/run')) {
        runRequests.push({ url: String(url), init, body: JSON.parse(init.body) })
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  const suites = findAll(harness.getTree(), node => hasClass(node, 'at-suite'))
  assert.equal(suites.length, 6)
  const suite = suites[0]
  assert.ok(suite)
  assert.ok(textOf(suite).includes('suites.unit'))
  assert.equal(textOf(findOne(suite, node => node.type === 'code')), 'node --test')
  assert.ok(textOf(suites[1]).includes('suites.integration'))
  assert.ok(textOf(suites[1]).includes('suites.integrationCommandAuto'))
  assert.ok(textOf(suites[2]).includes('suites.e2eApi'))
  assert.ok(textOf(suites[2]).includes('suites.apiE2eNoRequiredEnv'))
  assert.ok(textOf(suites[3]).includes('suites.e2eBrowser'))
  assert.ok(textOf(suites[4]).includes('suites.benchmark'))
  assert.ok(textOf(suites[5]).includes('suites.regression'))
  const future = findAll(harness.getTree(), node => hasClass(node, 'at-future-item'))
  assert.equal(future.length, 0)
  assert.equal(buttonWithText(harness, 'run.generate').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verify').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateIntegration').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyIntegration').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateApiE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyApiE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateBrowserE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyBrowserE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateBenchmark').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyBenchmark').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateApiE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyApiE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateBrowserE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyBrowserE2e').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateBenchmark').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyBenchmark').props.disabled, false)

  const focus = byId(harness, 'at-focus')
  focus.props.onChange({ target: { value: 'cover the parser' } })
  assert.equal(byId(harness, 'at-focus').props.value, 'cover the parser')
  harness.click(buttonWithText(harness, 'run.generate'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.verify'))
  await harness.settle()
  assert.equal(byId(harness, 'at-integration-focus').props.value, 'cover the parser')
  harness.click(buttonWithText(harness, 'run.generateIntegration'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.verifyIntegration'))
  await harness.settle()
  assert.equal(byId(harness, 'at-api-e2e-focus').props.value, 'cover the parser')
  harness.click(buttonWithText(harness, 'run.generateApiE2e'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.verifyApiE2e'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.generateBrowserE2e'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.verifyBrowserE2e'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.generateBenchmark'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'run.verifyBenchmark'))
  await harness.settle()

  assert.equal(runRequests.length, 10)
  assert.ok(runRequests.every(request => request.url === '/auto-testing/api/run'))
  assert.ok(runRequests.every(request => request.init.method === 'POST'))
  assert.ok(runRequests.every(request => request.init.headers['x-auto-testing-request'] === '1'))
  assert.deepEqual(runRequests.map(request => request.body), [
    { action: 'generate', focus: 'cover the parser', projectId: 'project-1' },
    { action: 'verify', focus: '', projectId: 'project-1' },
    { action: 'generate', type: 'integration', focus: 'cover the parser', projectId: 'project-1' },
    { action: 'verify', type: 'integration', focus: '', projectId: 'project-1' },
    { action: 'generate', type: 'api_e2e', focus: 'cover the parser', projectId: 'project-1' },
    { action: 'verify', type: 'api_e2e', focus: '', projectId: 'project-1' },
    { action: 'generate', type: 'browser_e2e', focus: 'cover the parser', projectId: 'project-1' },
    { action: 'verify', type: 'browser_e2e', focus: '', projectId: 'project-1' },
    { action: 'generate', type: 'benchmark', focus: 'cover the parser', projectId: 'project-1' },
    { action: 'verify', type: 'benchmark', focus: '', projectId: 'project-1' },
  ])
})

test('suites reports unsaved settings and disables starting a run while dirty', async t => {
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [makeRun()] }),
    storage: route('settings'),
  })
  harness.click(byId(harness, 'at-tab-suites'))

  assert.deepEqual(selectedTabIds(harness), ['at-tab-suites'])
  assert.equal(buttonWithText(harness, 'run.generate').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verify').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.generateIntegration').props.disabled, false)
  assert.equal(buttonWithText(harness, 'run.verifyIntegration').props.disabled, false)

  harness.click(byId(harness, 'at-tab-settings'))
  byId(harness, 'at-test-command').props.onChange({ target: { value: 'npm test' } })
  harness.click(byId(harness, 'at-tab-suites'))

  assert.ok(hasText(harness, 'run.dirty'))
  assert.equal(buttonWithText(harness, 'run.generate').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.verify').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.generateIntegration').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.verifyIntegration').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.generateApiE2e').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.verifyApiE2e').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.generateBrowserE2e').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.verifyBrowserE2e').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.generateBenchmark').props.disabled, true)
  assert.equal(buttonWithText(harness, 'run.verifyBenchmark').props.disabled, true)
  assert.equal(byId(harness, 'at-focus').props.disabled, false)
  assert.equal(byId(harness, 'at-integration-focus').props.disabled, false)
  assert.equal(byId(harness, 'at-api-e2e-focus').props.disabled, false)
  assert.equal(byId(harness, 'at-browser-e2e-focus').props.disabled, false)
  assert.equal(byId(harness, 'at-benchmark-focus').props.disabled, false)
})

test('opening a run report from history switches to assets and loads its content', async t => {
  const assetRequests = []
  const run = makeRun({
    reportPath: 'runs/run-1/report.md',
    stdoutLogPath: 'runs/run-1/stdout.log',
  })
  const harness = await createPanelHarness(t, {
    state: makeState({ runs: [run] }),
    storage: route('history'),
    fetchHandler: async (url, init) => {
      assetRequests.push({ url: String(url), init })
      if (String(url).includes('/api/runs/run-1/asset?')) {
        return jsonResponse({ path: 'runs/run-1/report.md', content: '# Report\npassed', truncated: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  harness.click(findOne(harness.getTree(), node => node.type === 'button' && hasClass(node, 'at-run-toggle')))
  const viewReport = buttonWithText(harness, 'run.viewReport')
  assert.ok(viewReport)
  harness.click(viewReport)
  await harness.settle()

  assert.equal(assetRequests.length, 1)
  assert.equal(assetRequests[0].url, '/auto-testing/api/runs/run-1/asset?path=runs%2Frun-1%2Freport.md')
  assert.equal(assetRequests[0].init.method, 'GET')
  assert.equal(assetRequests[0].init.headers['x-auto-testing-request'], '1')
  assert.deepEqual(selectedTabIds(harness), ['at-tab-assets'])
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'assets', group: 'project' })
  assert.equal(textOf(findOne(harness.getTree(), node => node.type === 'pre' && hasClass(node, 'at-pre'))), '# Report\npassed')
  assert.ok(findOne(harness.getTree(), node => hasClass(node, 'at-asset-viewer')))
  assert.ok(hasText(harness, 'assets.truncated'))

  harness.click(buttonWithText(harness, 'assets.back'))
  assert.equal(findOne(harness.getTree(), node => hasClass(node, 'at-asset-viewer')), null)
  harness.click(buttonWithText(harness, 'assets.reports 1'))
  assert.deepEqual(findAll(harness.getTree(), node => node.type === 'code' && hasClass(node, 'at-asset-path')).map(textOf), [
    'runs/run-1/report.md',
  ])
})

test('choosing the new project option opens an empty project settings form', async t => {
  const harness = await createPanelHarness(t, { state: makeState({ runs: [makeRun()] }) })

  assert.equal(byId(harness, 'at-project-select').props.value, 'project-1')
  byId(harness, 'at-project-select').props.onChange({ target: { value: '__new__' } })

  assert.deepEqual(selectedTabIds(harness), ['at-tab-settings'])
  assert.deepEqual(JSON.parse(harness.storage.getItem(ROUTE_KEY)), { page: 'settings', group: 'project' })
  assert.ok(hasText(harness, 'settings.newDescription'))
  assert.equal(byId(harness, 'at-directory').props.value, '')
  assert.equal(byId(harness, 'at-project-select').props.value, '__new__')
  assert.ok(hasText(harness, 'save.dirty'))
})

test('saving settings from the coverage group sends the normalized coverage and watch payload', async t => {
  const projectRequests = []
  const harness = await createPanelHarness(t, {
    state: makeState(),
    storage: route('settings', 'coverage'),
    fetchHandler: async (url, init) => {
      if (String(url).endsWith('/api/project') && init.method === 'PUT') {
        const body = JSON.parse(init.body)
        projectRequests.push({ url: String(url), init, body })
        return jsonResponse({
          projectRevision: 2,
          selectedProjectId: 'project-1',
          project: makeProject({
            directory: body.directory,
            repoUrl: body.repo,
            testCommand: body.testCommand,
            coverage: body.coverage,
            prWatch: body.prWatch,
            codeWatch: { ...makeProject().codeWatch, ...body.codeWatch },
          }),
        })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  const coverageSwitch = () => findOne(harness.getTree(), node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-coverage-label')
  harness.click(coverageSwitch())
  byId(harness, 'at-coverage-command').props.onChange({ target: { value: 'npm run coverage' } })
  byId(harness, 'at-coverage-report').props.onChange({ target: { value: 'coverage/coverage-summary.json' } })
  byId(harness, 'at-coverage-threshold').props.onChange({ target: { value: '75' } })

  const form = findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-page-content'))
  form.props.onSubmit({ preventDefault() {} })
  await harness.settle()

  assert.equal(projectRequests.length, 1)
  assert.equal(projectRequests[0].url, '/auto-testing/api/project')
  assert.equal(projectRequests[0].init.method, 'PUT')
  assert.deepEqual(projectRequests[0].body, {
    id: 'project-1',
    repo: '',
    directory: 'C:\\demo',
    testCommand: 'node --test',
    integrationCommand: '',
    apiE2eCommand: '',
    apiE2eRequiredEnv: [],
    browserE2eCommand: '',
    benchmarkCommand: '',
    coverage: {
      enabled: true,
      command: 'npm run coverage',
      report: 'coverage/coverage-summary.json',
      threshold: 75,
      perFile: false,
    },
    regression: {
      enabled: false,
      replayCommand: '',
      recordCommand: '',
      refreshCommand: '',
      selectCommand: '',
      fixtureDirs: [],
      manifest: 'regression.manifest.json',
      runOnPr: true,
    },
    prWatch: { enabled: false, intervalSeconds: 60 },
    codeWatch: { enabled: false, intervalSeconds: 300 },
  })
  assert.ok(hasText(harness, 'save.saved'))
  assert.equal(byId(harness, 'at-test-command'), null)
  assert.equal(coverageSwitch().props['aria-checked'], true)
})

test('saving project settings sends the API e2e, browser e2e and benchmark commands', async t => {
  const projectRequests = []
  const harness = await createPanelHarness(t, {
    state: makeState(),
    storage: route('settings', 'project'),
    fetchHandler: async (url, init) => {
      if (String(url).endsWith('/api/project') && init.method === 'PUT') {
        const body = JSON.parse(init.body)
        projectRequests.push({ body })
        return jsonResponse({
          projectRevision: 2,
          selectedProjectId: 'project-1',
          project: makeProject({
            apiE2eCommand: body.apiE2eCommand,
            apiE2eRequiredEnv: body.apiE2eRequiredEnv,
            browserE2eCommand: body.browserE2eCommand,
            benchmarkCommand: body.benchmarkCommand,
          }),
        })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  byId(harness, 'at-api-e2e-command').props.onChange({ target: { value: 'node api-e2e.mjs' } })
  byId(harness, 'at-api-e2e-required-env').props.onChange({ target: { value: 'KEY_A, KEY_B\nKEY_C' } })
  byId(harness, 'at-browser-e2e-command').props.onChange({ target: { value: 'playwright test' } })
  byId(harness, 'at-benchmark-command').props.onChange({ target: { value: 'vitest bench' } })
  const form = findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-page-content'))
  form.props.onSubmit({ preventDefault() {} })
  await harness.settle()

  assert.equal(projectRequests.length, 1)
  assert.equal(projectRequests[0].body.apiE2eCommand, 'node api-e2e.mjs')
  assert.deepEqual(projectRequests[0].body.apiE2eRequiredEnv, ['KEY_A', 'KEY_B', 'KEY_C'])
  assert.equal(projectRequests[0].body.browserE2eCommand, 'playwright test')
  assert.equal(projectRequests[0].body.benchmarkCommand, 'vitest bench')
  assert.ok(hasText(harness, 'save.saved'))
})

test('saving regression settings sends commands, fixture roots and the PR switch', async t => {
  const projectRequests = []
  const harness = await createPanelHarness(t, {
    state: makeState(),
    storage: route('settings', 'regression'),
    fetchHandler: async (url, init) => {
      if (String(url).endsWith('/api/project') && init.method === 'PUT') {
        const body = JSON.parse(init.body)
        projectRequests.push({ body })
        return jsonResponse({
          projectRevision: 2,
          selectedProjectId: 'project-1',
          project: makeProject({ regression: body.regression }),
        })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  const regressionSwitch = () => findOne(harness.getTree(),
    node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-regression-label')
  assert.ok(byId(harness, 'at-regression-replay'))
  harness.click(regressionSwitch())
  byId(harness, 'at-regression-replay').props.onChange({ target: { value: 'pnpm test:regression' } })
  byId(harness, 'at-regression-record').props.onChange({ target: { value: 'pnpm test:regression:record' } })
  byId(harness, 'at-regression-refresh').props.onChange({ target: { value: 'pnpm test:regression:refresh' } })
  byId(harness, 'at-regression-select').props.onChange({ target: { value: 'vitest run {tests}' } })
  byId(harness, 'at-regression-fixtures').props.onChange({ target: { value: 'snapshots, tests/fixtures' } })
  harness.click(findOne(harness.getTree(),
    node => node.props?.role === 'switch' && node.props['aria-labelledby'] === 'at-regression-pr-label'))

  const form = findOne(harness.getTree(), node => node.type === 'form' && hasClass(node, 'at-page-content'))
  form.props.onSubmit({ preventDefault() {} })
  await harness.settle()

  assert.equal(projectRequests.length, 1)
  assert.deepEqual(projectRequests[0].body.regression, {
    enabled: true,
    replayCommand: 'pnpm test:regression',
    recordCommand: 'pnpm test:regression:record',
    refreshCommand: 'pnpm test:regression:refresh',
    selectCommand: 'vitest run {tests}',
    fixtureDirs: ['snapshots', 'tests/fixtures'],
    manifest: 'regression.manifest.json',
    runOnPr: false,
  })
})

test('the regression suite starts replay, generation and confirmed recording runs', async t => {
  const runRequests = []
  const project = makeProject({
    regression: {
      enabled: true,
      replayCommand: 'pnpm test:regression',
      recordCommand: 'pnpm test:regression:record',
      refreshCommand: 'pnpm test:regression:refresh',
      selectCommand: 'vitest run {tests}',
      fixtureDirs: ['snapshots'],
      manifest: 'regression.manifest.json',
      runOnPr: true,
    },
    regressionState: {
      verifiedAt: '2026-01-01T00:00:00.000Z', verifiedCommand: 'pnpm test:regression',
      lastRunId: 'run-1', lastStatus: 'passed', lastRunAt: '2026-01-01T00:00:00.000Z', lastMode: 'verify',
    },
  })
  const harness = await createPanelHarness(t, {
    state: makeState({ project, projects: [project], runs: [makeRun()] }),
    storage: route('suites'),
    fetchHandler: async (url, init) => {
      if (String(url).endsWith('/api/run')) {
        runRequests.push(JSON.parse(init.body))
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: `unexpected ${url}` }, 404)
    },
  })

  const regressionSuite = () => findAll(harness.getTree(), node => hasClass(node, 'at-suite'))
    .find(node => textOf(node).includes('suites.regression'))
  assert.ok(regressionSuite())
  assert.ok(textOf(regressionSuite()).includes('regression.verified'))

  harness.click(buttonWithText(harness, 'regression.run'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'regression.generate'))
  await harness.settle()
  harness.click(buttonWithText(harness, 'regression.record'))
  assert.equal(hasText(harness, 'regression.recordConfirm'), true)
  assert.equal(runRequests.length, 2)
  harness.click(buttonWithText(harness, 'regression.confirm'))
  await harness.settle()

  assert.equal(runRequests.length, 3)
  assert.deepEqual(runRequests[0], {
    action: 'verify', focus: '', projectId: 'project-1', type: 'regression',
  })
  assert.deepEqual(runRequests[1], {
    action: 'generate', focus: '', projectId: 'project-1', type: 'regression',
  })
  assert.deepEqual(runRequests[2], {
    action: 'record', focus: '', projectId: 'project-1', type: 'regression', confirm: true,
  })
})
