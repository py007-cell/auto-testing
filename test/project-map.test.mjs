import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AutoTesting } from '../src/runner.js'
import {
  PROJECT_MAP_PATH,
  buildProjectMapPrompt,
  buildProjectMapSeed,
  buildProjectMapView,
  projectSourceStamp,
  validateProjectMap,
  validateProjectMapUpdate,
  writeProjectMapCache,
} from '../src/project-map.js'
import { configureProject, createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

class QueueOnly extends AutoTesting {
  async execute(run) {
    this.started = [...(this.started ?? []), run.id]
  }
}

function writeFile(root, relative, content) {
  const file = join(root, ...relative.split('/'))
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, content, 'utf8')
  return file
}

function makeModule(overrides = {}) {
  return {
    id: 'app',
    name: 'App',
    description: 'Application module.',
    parentId: null,
    paths: ['src/app.js'],
    entryPoints: [],
    docs: [],
    testSuites: ['unit'],
    ...overrides,
  }
}

function makeMap(modules = [makeModule()], areas = [{ id: 'src', name: 'Source', path: 'src', summary: '', parentId: null }]) {
  return {
    version: 1,
    project: { name: 'Demo', summary: 'Demo project', languages: ['JavaScript'], frameworks: [] },
    areas,
    modules,
  }
}

function makeProject(root) {
  writeFile(root, 'src/app.js', 'export function app() { return 1 }\n')
  writeFile(root, 'src/beta.js', 'export function beta() { return 2 }\n')
  writeFile(root, 'docs/guide.md', '# Guide\n')
  writeFile(root, 'test/unit/app.test.mjs', "import test from 'node:test'\ntest('app', () => {})\n")
}

function prepareMapRun(service) {
  const run = service.createRun({ mode: 'generate', type: 'project_map', trigger: 'sidebar', focus: 'focus the app' })
  run.status = 'running'
  run.startedAt = new Date().toISOString()
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  service.snapshotProjectMapInputs(run, service.getSelectedProject(), directory)
  service.persist()
  return { run, directory }
}

test('project map validation enforces schema, unique ids and names, parents, suites, secrets and existing paths', () => {
  const root = tempDirectory('auto-testing-project-map-validate-')
  try {
    makeProject(root)
    writeFile(root, 'node_modules/dep/index.js', 'module.exports = 1\n')
    writeFile(root, '.env', 'SECRET=1\n')
    const valid = validateProjectMap(makeMap(), { projectDir: root })
    assert.equal(valid.version, 1)
    assert.equal(valid.modules[0].id, 'app')
    assert.deepEqual(valid.modules[0].testSuites, ['unit'])

    const duplicateId = makeMap([makeModule(), makeModule({ name: 'Other' })])
    assert.throws(() => validateProjectMap(duplicateId, { projectDir: root }), /duplicated: app/i)

    const badId = makeMap([makeModule({ id: 'Bad Id' })])
    assert.throws(() => validateProjectMap(badId, { projectDir: root }), /modules\[0\]\.id must be a lowercase id.*Bad Id/)

    const duplicateName = makeMap([makeModule(), makeModule({ id: 'other', name: 'app' })])
    assert.throws(() => validateProjectMap(duplicateName, { projectDir: root }), /name is duplicated/i)

    const missing = makeMap([makeModule({ paths: ['src/missing.js'] })])
    assert.throws(() => validateProjectMap(missing, { projectDir: root }), /missing path/i)

    const ignored = makeMap([makeModule({ paths: ['node_modules/dep/index.js'] })])
    assert.throws(() => validateProjectMap(ignored, { projectDir: root }), /ignored directory/i)

    const secret = makeMap([makeModule({ paths: ['.env'] })])
    assert.throws(() => validateProjectMap(secret, { projectDir: root }), /hidden path|secret file/i)

    const badSuite = makeMap([makeModule({ testSuites: ['smoke'] })])
    assert.throws(() => validateProjectMap(badSuite, { projectDir: root }), /testSuites must use/i)

    const missingParent = makeMap([makeModule({ parentId: 'ghost' })])
    assert.throws(() => validateProjectMap(missingParent, { projectDir: root }), /unknown parent/i)

    const cycle = makeMap([
      makeModule({ id: 'a', name: 'A', parentId: 'b' }),
      makeModule({ id: 'b', name: 'B', parentId: 'a' }),
    ])
    assert.throws(() => validateProjectMap(cycle, { projectDir: root }), /cycle/i)

    const tooDeep = makeMap([
      makeModule({ id: 'a', name: 'A' }),
      makeModule({ id: 'b', name: 'B', parentId: 'a' }),
      makeModule({ id: 'c', name: 'C', parentId: 'b' }),
      makeModule({ id: 'd', name: 'D', parentId: 'c' }),
    ])
    assert.throws(() => validateProjectMap(tooDeep, { projectDir: root }), /limited to 3 levels/i)
  } finally {
    removeDirectory(root)
  }
})

test('project map refresh preserves existing module ids and names', () => {
  const before = makeMap([makeModule()])
  const after = makeMap([makeModule(), makeModule({ id: 'beta', name: 'Beta', paths: ['src/beta.js'] })])
  assert.doesNotThrow(() => validateProjectMapUpdate({ before, after }))
  assert.throws(
    () => validateProjectMapUpdate({ before, after: makeMap([makeModule({ name: 'Renamed' })]) }),
    /renamed existing module/i,
  )
  assert.throws(
    () => validateProjectMapUpdate({ before, after: makeMap([makeModule({ id: 'beta', name: 'Beta', paths: ['src/beta.js'] })]) }),
    /removed existing module/i,
  )
})

test('project source stamp covers source, tests and docs but ignores the map, dependencies and secrets', () => {
  const root = tempDirectory('auto-testing-project-map-stamp-')
  try {
    makeProject(root)
    writeFile(root, PROJECT_MAP_PATH, '{}\n')
    const first = projectSourceStamp(root).stamp
    writeFile(root, PROJECT_MAP_PATH, '{"changed":true}\n')
    assert.equal(projectSourceStamp(root).stamp, first)
    writeFile(root, 'node_modules/dep/index.js', 'module.exports = 1\n')
    writeFile(root, '.env', 'SECRET=1\n')
    assert.equal(projectSourceStamp(root).stamp, first)
    writeFile(root, 'src/app.js', 'export function app() { return 2 }\n')
    const sourceChanged = projectSourceStamp(root).stamp
    assert.notEqual(sourceChanged, first)
    writeFile(root, 'docs/guide.md', '# Changed guide\n')
    assert.notEqual(projectSourceStamp(root).stamp, sourceChanged)
    const docsChanged = projectSourceStamp(root).stamp
    writeFile(root, 'test/unit/app.test.mjs', "import test from 'node:test'\ntest('changed', () => {})\n")
    assert.notEqual(projectSourceStamp(root).stamp, docsChanged)
  } finally {
    removeDirectory(root)
  }
})

test('project map seed lists source, tests, docs and manifests', () => {
  const root = tempDirectory('auto-testing-project-map-seed-')
  try {
    makeProject(root)
    writeFile(root, 'package.json', '{"name":"demo"}\n')
    const seed = buildProjectMapSeed(root)
    assert.ok(seed.files.source.includes('src/app.js'))
    assert.ok(seed.files.test.includes('test/unit/app.test.mjs'))
    assert.ok(seed.files.docs.includes('docs/guide.md'))
    assert.ok(seed.files.manifest.includes('package.json'))
    assert.ok(seed.topLevel.some(item => item.name === 'src' && item.type === 'directory'))
  } finally {
    removeDirectory(root)
  }
})

test('project map view joins case modules and reports module, area and discovery gaps', () => {
  const map = makeMap(
    [
      makeModule(),
      makeModule({ id: 'beta', name: 'Beta', paths: ['src/beta.js'] }),
    ],
    [
      { id: 'src', name: 'Source', path: 'src', summary: '', parentId: null },
      { id: 'docs', name: 'Docs', path: 'docs', summary: '', parentId: null },
    ],
  )
  const view = buildProjectMapView({
    map,
    stale: true,
    testCaseView: {
      summary: { discovered: 1, missingFiles: 0, metadataMissing: 0, unverified: 0 },
      cases: [
        { id: 'app-case', module: 'App', catalog: true },
        { id: 'external-case', module: 'External', catalog: false },
      ],
    },
  })
  assert.equal(view.status, 'stale')
  assert.equal(view.modules.find(item => item.id === 'app').caseCount, 1)
  assert.ok(view.moduleOptions.some(item => item.name === 'External' && item.inMap === false))
  assert.deepEqual(view.gaps.modulesWithoutCatalogCases, ['Beta'])
  assert.deepEqual(view.gaps.unmappedModules, ['External'])
  assert.deepEqual(view.gaps.unmappedAreas, ['Docs'])
  assert.equal(view.gaps.discoveredTests, 1)
})

test('project map view assigns discovered tests by name, test path and hierarchy while catalog modules stay explicit', () => {
  const map = makeMap([
    makeModule({ id: 'browser', name: 'browser', paths: ['src/browser'] }),
    makeModule({ id: 'browser-sdk', name: 'browser / sdk', paths: ['src/browser/sdk'] }),
    makeModule({ id: 'agent-tools', name: 'agent tools', paths: ['tests/unit/agents/tools'] }),
    makeModule({ id: 'agents', name: 'agents', paths: ['src/agents'] }),
  ])
  const view = buildProjectMapView({
    map,
    testCaseView: {
      summary: { discovered: 4, missingFiles: 0, metadataMissing: 0, unverified: 0 },
      cases: [
        { id: 'sdk', module: 'browser / sdk', catalog: false, file: 'tests/unit/browser/sdk/test_sdk.py' },
        { id: 'tools', module: 'agents / tools', catalog: false, file: 'tests/unit/agents/tools/test_tools.py' },
        { id: 'context', module: 'agents / context', catalog: false, file: 'tests/unit/agents/context/test_context.py' },
        { id: 'extra', module: 'browser / extra', catalog: false, file: 'src/browser/extra/test_extra.py' },
        { id: 'config', module: 'config', catalog: true, file: 'src/browser/config.test.js' },
      ],
    },
  })
  const count = name => view.modules.find(module => module.name === name).discoveredCases
  assert.equal(count('browser'), 1)
  assert.equal(count('browser / sdk'), 1)
  assert.equal(count('agent tools'), 1)
  assert.equal(count('agents'), 1)
  assert.equal(view.modules.find(module => module.name === 'browser').catalogCases, 0)
  assert.deepEqual(view.gaps.unmappedModules, ['config'])
  assert.deepEqual(view.gaps.modulesWithoutAnyCases, [])
  assert.deepEqual(view.gaps.modulesWithoutCatalogCases, ['browser', 'browser / sdk', 'agent tools', 'agents'])
  assert.ok(view.moduleOptions.some(item => item.name === 'config' && item.inMap === false && item.catalogCases === 1))
  assert.equal(view.moduleOptions.filter(item => item.name === 'browser / sdk').length, 1)
  assert.equal(view.moduleOptions.filter(item => item.name === 'agents / tools').length, 0)
})

test('test-case views annotate discovered tests with their functional map module', async () => {
  const root = tempDirectory('auto-testing-project-map-case-link-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    writeFile(projectDir, 'src/app.js', 'export const app = true\n')
    writeFile(projectDir, 'tests/unit/agents/tools/test_tools.py', 'def test_runs_tool():\n    assert True\n')
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap([
      makeModule({ id: 'agent-tools', name: 'Agent Tools', paths: ['tests/unit/agents/tools'] }),
    ], [{ id: 'tests', name: 'Tests', path: 'tests', summary: '', parentId: null }]), null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const view = service.getTestCases(service.getSelectedProject().id)
    const discovered = view.cases.find(item => item.file === 'tests/unit/agents/tools/test_tools.py')
    assert.ok(discovered)
    assert.equal(discovered.mapModule, 'Agent Tools')
    assert.equal(discovered.mapModuleId, 'agent-tools')
    assert.ok(view.projectMap.modules.some(item => item.id === 'agent-tools' && item.discoveredCases === 1))
    assert.ok(view.modules.some(item => item.name === 'Agent Tools' && item.inMap === true && item.discoveredCases === 1))
  } finally {
    removeDirectory(root)
  }
})

test('project map prompt includes the output path, existing modules, test modules and the user focus', () => {
  const prompt = buildProjectMapPrompt({
    project: { name: 'Demo' },
    focus: 'focus on the settings area',
    mapFile: PROJECT_MAP_PATH,
    existingMap: makeMap(),
    existingError: 'bad json',
    testCaseModules: [{ name: 'App', caseCount: 3, catalogCases: 2, discoveredCases: 1 }],
    seed: { files: { source: ['src/app.js'] } },
  })
  assert.match(prompt, /docs\/testing\/project-map\.json/)
  assert.match(prompt, /Existing project-map modules/)
  assert.match(prompt, /app \| App/)
  assert.match(prompt, /focus on the settings area/)
  assert.match(prompt, /App — 3 tests \(2 catalog, 1 discovered\)/)
  assert.match(prompt, /bad json/)
  assert.match(prompt, /Do not modify production code/i)
  assert.match(prompt, /api-server/)
  assert.match(prompt, /Prefer adding the test paths/)
})

test('queuing a project-map task records a focused generate run and avoids duplicates', async () => {
  const root = tempDirectory('auto-testing-project-map-queue-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    await configureProject(service, { directory: projectDir, repo: '' })
    const run = service.queueProjectMap({ trigger: 'load', focus: 'focus the app' })
    assert.equal(run.type, 'project_map')
    assert.equal(run.mode, 'generate')
    assert.equal(run.trigger, 'load')
    assert.equal(run.focus, 'focus the app')
    assert.match(run.title, /project map/i)
    assert.equal(service.getSelectedProject().projectMap.status, 'generating')
    assert.equal(service.getSelectedProject().projectMap.lastRunId, run.id)
    const duplicate = service.queueProjectMap({ trigger: 'sidebar' })
    assert.equal(duplicate.id, run.id)
    assert.equal(service.state.runs.filter(item => item.type === 'project_map').length, 1)
  } finally {
    removeDirectory(root)
  }
})

test('project-map finalization validates the file, preserves modules, writes artifacts and updates the sidebar data', async () => {
  const root = tempDirectory('auto-testing-project-map-finalize-')
  try {
    const { service, projectDir, stateDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap(), null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const { run } = prepareMapRun(service)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap([
      makeModule(),
      makeModule({ id: 'beta', name: 'Beta', paths: ['src/beta.js'] }),
    ]), null, 2)}\n`)
    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    assert.match(run.summary, /2 modules, 1 code areas/)
    assert.equal(run.projectMap.moduleCount, 2)
    assert.equal(run.projectMap.areaCount, 1)
    assert.ok(existsSync(run.projectMap.artifactPath))
    assert.ok(existsSync(join(stateDir, 'project-map', `${service.getSelectedProject().id}.json`)))
    const saved = JSON.parse(readFileSync(join(projectDir, ...PROJECT_MAP_PATH.split('/')), 'utf8'))
    assert.deepEqual(saved.modules.map(item => item.id), ['app', 'beta'])
    assert.ok(saved.source.stamp)
    assert.ok(saved.source.generatedAt)
    assert.equal(service.getSelectedProject().projectMap.status, 'ready')
    assert.equal(service.getSelectedProject().projectMap.lastRunId, run.id)
    const publicProject = service.getState().projects[0]
    assert.equal(publicProject.projectMap.status, 'ready')
    assert.equal(publicProject.projectMap.moduleCount, 2)
    const map = service.getProjectMap(service.getSelectedProject().id)
    assert.deepEqual(map.modules.map(item => item.id), ['app', 'beta'])
    assert.ok(Array.isArray(map.gaps.modulesWithoutCatalogCases))
  } finally {
    removeDirectory(root)
  }
})

test('project-map finalization rejects removed modules and restores the previous map', async () => {
  const root = tempDirectory('auto-testing-project-map-stable-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    const original = makeMap()
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(original, null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const { run } = prepareMapRun(service)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap([
      makeModule({ id: 'beta', name: 'Beta', paths: ['src/beta.js'] }),
    ]), null, 2)}\n`)
    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'error')
    assert.match(run.error, /removed existing module/i)
    const restored = JSON.parse(readFileSync(join(projectDir, ...PROJECT_MAP_PATH.split('/')), 'utf8'))
    assert.deepEqual(restored.modules.map(item => item.id), ['app'])
    assert.equal(service.getSelectedProject().projectMap.status, 'failed')
  } finally {
    removeDirectory(root)
  }
})

test('project-map finalization rejects source changes during generation and restores the previous map', async () => {
  const root = tempDirectory('auto-testing-project-map-source-guard-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap(), null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const { run } = prepareMapRun(service)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap(), null, 2)}\n`)
    writeFile(projectDir, 'src/app.js', 'export function app() { return 3 }\n')
    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'error')
    assert.match(run.error, /source changed/i)
    const restored = JSON.parse(readFileSync(join(projectDir, ...PROJECT_MAP_PATH.split('/')), 'utf8'))
    assert.deepEqual(restored.modules.map(item => item.id), ['app'])
    assert.equal(service.getSelectedProject().projectMap.status, 'failed')
  } finally {
    removeDirectory(root)
  }
})

test('project-map finalization fails after retries when the conversation did not write the map', async () => {
  const root = tempDirectory('auto-testing-project-map-missing-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap(), null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const { run } = prepareMapRun(service)
    rmSync(join(projectDir, ...PROJECT_MAP_PATH.split('/')), { force: true })
    service.finalizeGenerate(run.id, 2)
    assert.equal(run.status, 'error')
    assert.match(run.error, /ended without writing/i)
    assert.equal(service.getSelectedProject().projectMap.status, 'failed')
    const restored = JSON.parse(readFileSync(join(projectDir, ...PROJECT_MAP_PATH.split('/')), 'utf8'))
    assert.deepEqual(restored.modules.map(item => item.id), ['app'])
  } finally {
    removeDirectory(root)
  }
})

test('automatic load-time map generation queues once, and a current cached map is restored without AI work', async () => {
  const root = tempDirectory('auto-testing-project-map-auto-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly, projectMapAuto: true })
    makeProject(projectDir)
    await configureProject(service, { directory: projectDir, repo: '' })
    const project = service.getSelectedProject()
    const queued = service.maybeQueueProjectMapAfterLoad(project)
    assert.equal(queued.type, 'project_map')
    assert.equal(queued.trigger, 'load')
    assert.equal(project.projectMap.status, 'generating')

    const secondRoot = tempDirectory('auto-testing-project-map-auto-cache-')
    try {
      const { service: secondService, projectDir: secondDir, stateDir } = createService({
        root: secondRoot, serviceClass: QueueOnly, projectMapAuto: true,
      })
      makeProject(secondDir)
      await configureProject(secondService, { directory: secondDir, repo: '' })
      const secondProject = secondService.getSelectedProject()
      const stamp = projectSourceStamp(secondDir).stamp
      const cachedMap = makeMap()
      cachedMap.source = { stamp, generatedAt: '2026-01-01T00:00:00.000Z' }
      writeProjectMapCache(stateDir, secondProject.id, cachedMap)
      assert.equal(secondService.maybeQueueProjectMapAfterLoad(secondProject), null)
      assert.equal(secondService.state.runs.filter(item => item.type === 'project_map').length, 0)
      assert.ok(existsSync(join(secondDir, ...PROJECT_MAP_PATH.split('/'))))
      assert.equal(secondProject.projectMap.status, 'ready')
    } finally {
      removeDirectory(secondRoot)
    }
  } finally {
    removeDirectory(root)
  }
})

test('project-map generation prompt is built from the current map and test-case modules', async () => {
  const root = tempDirectory('auto-testing-project-map-prompt-')
  try {
    const { service, projectDir } = createService({ root, serviceClass: QueueOnly })
    makeProject(projectDir)
    writeFile(projectDir, PROJECT_MAP_PATH, `${JSON.stringify(makeMap(), null, 2)}\n`)
    await configureProject(service, { directory: projectDir, repo: '' })
    const run = service.createRun({
      mode: 'generate', type: 'project_map', trigger: 'sidebar', focus: 'focus on src',
    })
    const prompt = service.generationPrompt(run, service.getSelectedProject(), {}, {})
    assert.match(prompt, /docs\/testing\/project-map\.json/)
    assert.match(prompt, /Existing project-map modules/)
    assert.match(prompt, /app \| App/)
    assert.match(prompt, /focus on src/)
    assert.match(prompt, /Project structure seed/)
  } finally {
    removeDirectory(root)
  }
})
