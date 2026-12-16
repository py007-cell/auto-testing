import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildApiE2ePrompt,
  buildBenchmarkPrompt,
  buildBrowserE2ePrompt,
  detectApiE2eCommand,
  detectBenchmarkCommand,
  detectBrowserE2eCommand,
  normalizeProject,
  parseTestCountsDetailed,
  publicProject,
} from '../src/core.js'
import {
  validateSuitePlan,
  validateSuitePlanCoverage,
  validateSuiteResult,
} from '../src/integration.js'
import {
  mergeBenchmarkMetrics,
  validateBenchmarkPlan,
  validateBenchmarkPlanCoverage,
  validateBenchmarkResult,
} from '../src/benchmark.js'
import {
  configureProject, createService, nodeCommand, removeDirectory, tempDirectory,
} from '../test-support/helpers.mjs'

const API_PLAN = 'tests/api-e2e/plan.json'
const API_DOC = 'docs/testing/api-e2e-tests.md'
const API_TEST = 'tests/api-e2e/test_flow.test.mjs'
const BROWSER_PLAN = 'tests/browser-e2e/plan.json'
const BROWSER_DOC = 'docs/testing/browser-e2e-tests.md'
const BROWSER_TEST = 'tests/browser-e2e/flow.spec.ts'
const BENCH_PLAN = 'tests/benchmark/plan.json'
const BENCH_DOC = 'docs/testing/benchmark-tests.md'
const BENCH_TEST = 'tests/benchmark/startup.bench.ts'

function e2ePlan(suite, overrides = {}) {
  return {
    version: 1,
    suite,
    entry: {
      kind: suite === 'browser_e2e' ? 'browser' : 'http',
      public: true,
      boot: suite === 'browser_e2e' ? 'playwright against the real web app' : 'start the real HTTP API',
    },
    boundaries: [{ name: 'live provider', replace: 'recorded fixture', via: 'test configuration' }],
    harness: [suite === 'browser_e2e' ? 'tests/browser-e2e/support/harness.ts' : 'tests/api-e2e/support/harness.mjs'],
    scenarios: [{
      id: suite === 'browser_e2e' ? 'web-flow' : 'api-flow',
      setup: 'isolated local service and fixed data',
      action: 'drive the real public entry',
      oracle: 'the user-visible or API result and persisted state exist',
      evidence: ['response field', 'persisted row'],
    }],
    command: 'node e2e-runner.mjs',
    ...overrides,
  }
}

function e2eResult(suite, overrides = {}) {
  return {
    status: 'passed',
    command: 'node e2e-runner.mjs',
    tests: { passed: 2, failed: 0, total: 2 },
    testFiles: [suite === 'browser_e2e' ? BROWSER_TEST : API_TEST],
    suiteDoc: suite === 'browser_e2e' ? BROWSER_DOC : API_DOC,
    plan: suite === 'browser_e2e' ? BROWSER_PLAN : API_PLAN,
    scenarios: [{
      id: suite === 'browser_e2e' ? 'web-flow' : 'api-flow',
      status: 'passed',
      evidence: ['response field', 'persisted row'],
    }],
    summary: 'the flow passed',
    codeFlow: ['real entry -> assertion'],
    error: '',
    ...overrides,
  }
}

function benchmarkPlan(overrides = {}) {
  return {
    version: 1,
    suite: 'benchmark',
    workload: {
      kind: 'synthetic',
      entry: 'public request handler',
      input: 'fixed 1000-item fixture with seed 7',
      notes: 'a stable representative path',
    },
    samples: 5,
    warmup: 1,
    metrics: [{
      id: 'startup',
      action: 'cold request handling',
      measure: 'median wall time',
      unit: 'ms',
      budget: 100,
      comparison: '<=',
      evidence: ['raw samples', 'environment metadata'],
    }],
    command: 'node benchmark-runner.mjs',
    ...overrides,
  }
}

function benchmarkResult(overrides = {}) {
  return {
    status: 'passed',
    command: 'node benchmark-runner.mjs',
    suiteDoc: BENCH_DOC,
    plan: BENCH_PLAN,
    benchmark: {
      metrics: [{ id: 'startup', value: 42.5, samples: 5 }],
      environment: { node: '24.22.3', platform: 'win32' },
    },
    testFiles: [BENCH_TEST],
    summary: 'benchmark within budget',
    codeFlow: ['request handler -> measured operation'],
    error: '',
    ...overrides,
  }
}

function prepareGenerateRun(service, type, focus = 'checkout') {
  const run = service.createRun({ mode: 'generate', trigger: 'chat', type, focus })
  run.status = 'running'
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  service.persist()
  return { run, directory }
}

function writeE2eFiles(projectDir, suite, command) {
  const plan = suite === 'browser_e2e' ? BROWSER_PLAN : API_PLAN
  const doc = suite === 'browser_e2e' ? BROWSER_DOC : API_DOC
  const testFile = suite === 'browser_e2e' ? BROWSER_TEST : API_TEST
  for (const folder of [join(projectDir, 'tests', suite === 'browser_e2e' ? 'browser-e2e' : 'api-e2e'), join(projectDir, 'docs', 'testing')]) {
    mkdirSync(folder, { recursive: true })
  }
  writeFileSync(join(projectDir, plan), JSON.stringify(e2ePlan(suite, { command }), null, 2), 'utf8')
  writeFileSync(join(projectDir, doc), '# e2e tests\n', 'utf8')
  writeFileSync(join(projectDir, testFile), '// generated e2e test\n', 'utf8')
}

function writeBenchmarkFiles(projectDir, command) {
  mkdirSync(join(projectDir, 'tests', 'benchmark'), { recursive: true })
  mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
  writeFileSync(join(projectDir, BENCH_PLAN), JSON.stringify(benchmarkPlan({ command }), null, 2), 'utf8')
  writeFileSync(join(projectDir, BENCH_DOC), '# benchmark tests\n', 'utf8')
  writeFileSync(join(projectDir, BENCH_TEST), '// generated benchmark\n', 'utf8')
}

test('suite commands and required API environment names normalize and publish', () => {
  const root = tempDirectory('auto-testing-advanced-config-')
  try {
    const project = normalizeProject({
      directory: root,
      apiE2eCommand: '  node api-runner.mjs  ',
      apiE2eRequiredEnv: ['DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY', ' PROVIDER_KEY '],
      browserE2eCommand: 'npx playwright test',
      benchmarkCommand: 'vitest bench',
    })
    assert.equal(project.apiE2eCommand, 'node api-runner.mjs')
    assert.deepEqual(project.apiE2eRequiredEnv, ['DEEPSEEK_API_KEY', 'PROVIDER_KEY'])
    assert.equal(project.browserE2eCommand, 'npx playwright test')
    assert.equal(project.benchmarkCommand, 'vitest bench')
    const published = publicProject(project)
    assert.deepEqual(published.apiE2eRequiredEnv, ['DEEPSEEK_API_KEY', 'PROVIDER_KEY'])
    assert.equal(published.apiE2eCommand, 'node api-runner.mjs')
    assert.throws(() => normalizeProject({ directory: root, apiE2eRequiredEnv: 'DEEPSEEK_API_KEY' }), /array/i)
    assert.throws(() => normalizeProject({ directory: root, apiE2eRequiredEnv: ['not valid'] }), /invalid environment variable/i)
    assert.throws(() => normalizeProject({ directory: root, apiE2eCommand: 42 }), /apiE2eCommand must be a string/i)
  } finally {
    removeDirectory(root)
  }
})

test('suite command detection distinguishes API, browser and benchmark lanes', () => {
  const root = tempDirectory('auto-testing-advanced-detect-')
  try {
    const apiDir = join(root, 'api')
    mkdirSync(apiDir, { recursive: true })
    writeFileSync(join(apiDir, 'package.json'), JSON.stringify({
      scripts: { 'test:api-e2e': 'node api-e2e.mjs', 'test:e2e': 'node generic.mjs' },
    }), 'utf8')
    assert.equal(detectApiE2eCommand(apiDir)?.command, 'node api-e2e.mjs')

    const dshDir = join(root, 'dsh-like')
    mkdirSync(dshDir, { recursive: true })
    writeFileSync(join(dshDir, 'package.json'), JSON.stringify({
      scripts: { 'test:web': 'playwright test', 'test:e2e': 'vitest run --config vitest.e2e.config.ts' },
      devDependencies: { '@playwright/test': '^1.50.0' },
    }), 'utf8')
    assert.equal(detectApiE2eCommand(dshDir)?.command, 'vitest run --config vitest.e2e.config.ts')
    assert.equal(detectBrowserE2eCommand(dshDir)?.command, 'playwright test')

    const browserDir = join(root, 'browser')
    mkdirSync(browserDir, { recursive: true })
    writeFileSync(join(browserDir, 'package.json'), JSON.stringify({
      scripts: { 'test:e2e': 'playwright test' },
      devDependencies: { '@playwright/test': '^1.50.0' },
    }), 'utf8')
    assert.equal(detectBrowserE2eCommand(browserDir)?.command, 'playwright test')
    assert.equal(detectApiE2eCommand(browserDir), null)

    const benchDir = join(root, 'bench')
    mkdirSync(benchDir, { recursive: true })
    writeFileSync(join(benchDir, 'package.json'), JSON.stringify({
      scripts: { 'test:bench': 'vitest bench' },
    }), 'utf8')
    assert.equal(detectBenchmarkCommand(benchDir)?.command, 'vitest bench')

    const dshBench = join(root, 'dsh-bench')
    mkdirSync(join(dshBench, 'benchmarks'), { recursive: true })
    writeFileSync(join(dshBench, 'package.json'), JSON.stringify({
      devDependencies: { vitest: '^3.0.0' },
    }), 'utf8')
    assert.equal(detectBenchmarkCommand(dshBench)?.command, 'vitest bench')
  } finally {
    removeDirectory(root)
  }
})

test('test-count parsing exposes skipped tests so all-skipped runs cannot look green', () => {
  assert.deepEqual(parseTestCountsDetailed('# tests 2\n# pass 0\n# fail 0\n# skipped 2\n'), {
    passed: 0, failed: 0, skipped: 2, total: 2,
  })
  assert.deepEqual(parseTestCountsDetailed('2 skipped in 0.02s'), {
    passed: 0, failed: 0, skipped: 2, total: 2,
  })
  assert.deepEqual(parseTestCountsDetailed('Tests  1 skipped (1)'), {
    passed: 0, failed: 0, skipped: 1, total: 1,
  })
})

test('API and browser e2e plan/result contracts carry suite and scenario evidence', () => {
  for (const suite of ['api_e2e', 'browser_e2e']) {
    const plan = validateSuitePlan(e2ePlan(suite), { suite })
    assert.equal(plan.suite, suite)
    const result = validateSuiteResult(e2eResult(suite), { suite })
    assert.equal(result.suiteDoc, suite === 'browser_e2e' ? BROWSER_DOC : API_DOC)
    assert.deepEqual(result.scenarios[0].evidence, ['response field', 'persisted row'])
    const coverage = validateSuitePlanCoverage(plan, result, { suite })
    assert.equal(coverage.planned, 1)
    assert.equal(coverage.reported, 1)
  }
  assert.throws(() => validateSuitePlan(e2ePlan('api_e2e'), { suite: 'browser_e2e' }), /suite "browser_e2e"/i)
  assert.throws(() => validateSuiteResult(e2eResult('api_e2e', { suiteDoc: '' }), { suite: 'api_e2e' }), /suiteDoc/i)
  const fullPlan = validateSuitePlan(e2ePlan('api_e2e', {
    scenarios: [
      { id: 'a', oracle: 'x', evidence: ['y'] },
      { id: 'b', oracle: 'z', evidence: ['w'] },
    ],
  }), { suite: 'api_e2e' })
  const partial = validateSuiteResult(e2eResult('api_e2e', {
    scenarios: [{ id: 'a', status: 'passed', evidence: ['y'] }],
  }), { suite: 'api_e2e' })
  assert.throws(() => validateSuitePlanCoverage(fullPlan, partial, { suite: 'api_e2e' }), /did not account/i)
})

test('benchmark plans, results and budgets require fixed workloads and enforce comparisons', () => {
  const plan = validateBenchmarkPlan(benchmarkPlan())
  assert.equal(plan.suite, 'benchmark')
  assert.equal(plan.samples, 5)
  assert.equal(plan.metrics[0].budget, 100)
  const result = validateBenchmarkResult(benchmarkResult())
  assert.equal(result.benchmark.metrics[0].value, 42.5)
  const coverage = validateBenchmarkPlanCoverage(plan, result)
  assert.deepEqual(coverage.failed, [])
  const merged = mergeBenchmarkMetrics(plan, result)
  assert.equal(merged[0].budget, 100)
  assert.equal(merged[0].comparison, '<=')
  assert.equal(merged[0].passed, true)

  const over = validateBenchmarkResult(benchmarkResult({
    benchmark: { metrics: [{ id: 'startup', value: 150, samples: 5 }], environment: {} },
  }))
  assert.throws(() => validateBenchmarkPlanCoverage(plan, over), /did not meet budget/i)
  const missing = validateBenchmarkResult(benchmarkResult({
    benchmark: { metrics: [{ id: 'other', value: 1 }], environment: {} },
  }))
  assert.throws(() => validateBenchmarkPlanCoverage(plan, missing), /did not account/i)
  assert.throws(() => validateBenchmarkPlan(benchmarkPlan({
    metrics: [{ ...benchmarkPlan().metrics[0], evidence: [] }],
  })), /evidence/i)
  assert.throws(() => validateBenchmarkPlan(benchmarkPlan({
    metrics: [{ ...benchmarkPlan().metrics[0], comparison: '==' }],
  })), /comparison/i)
  assert.throws(() => validateBenchmarkResult(benchmarkResult({
    benchmark: { metrics: [{ id: 'startup', value: 'slow' }] },
  })), /finite number/i)
})

test('suite prompts require plans, real entries, suite documents and independent Host reruns', () => {
  const root = tempDirectory('auto-testing-advanced-prompt-')
  try {
    const project = {
      name: 'sample', repoUrl: '', directory: root,
      apiE2eCommand: 'node api-e2e.mjs', apiE2eRequiredEnv: ['PROVIDER_KEY'],
      browserE2eCommand: 'playwright test', benchmarkCommand: 'vitest bench',
    }
    const common = { project, run: { id: 'gen-advanced' }, stateDir: join(root, 'state'), platform: 'win32' }
    const api = buildApiE2ePrompt(common)
    assert.match(api, /API e2e plan/i)
    assert.match(api, /real public API/i)
    assert.match(api, /PROVIDER_KEY/)
    assert.match(api, /suiteDoc/)
    assert.match(api, /Host will independently rerun/i)
    const browser = buildBrowserE2ePrompt(common)
    assert.match(browser, /browser e2e plan/i)
    assert.match(browser, /entry\.kind.*browser/i)
    assert.match(browser, /real browser/i)
    assert.match(browser, /Host will independently rerun/i)
    const benchmark = buildBenchmarkPrompt(common)
    assert.match(benchmark, /benchmark plan/i)
    assert.match(benchmark, /fixed synthetic inputs/i)
    assert.match(benchmark, /budget/i)
    assert.match(benchmark, /"benchmark": \{ "metrics"/)
    assert.match(benchmark, /Host relies on that exit status/i)
  } finally {
    removeDirectory(root)
  }
})

test('API e2e generation records the plan, suite document and Host rerun evidence', async () => {
  const root = tempDirectory('auto-testing-api-e2e-generate-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    await configureProject(service, {
      directory: projectDir, apiE2eCommand: command, repo: '',
      coverage: { enabled: true, threshold: 100, perFile: true },
    })
    writeE2eFiles(projectDir, 'api_e2e', command)
    const { run, directory } = prepareGenerateRun(service, 'api_e2e')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(e2eResult('api_e2e', { command })), 'utf8')

    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.type, 'api_e2e')
    assert.equal(finished.status, 'passed')
    assert.equal(finished.hostVerified, true)
    assert.equal(finished.suiteDoc, API_DOC)
    assert.equal(finished.suiteDocPath, join(projectDir, API_DOC))
    assert.equal(finished.plan, API_PLAN)
    assert.equal(finished.planHash.length, 64)
    assert.equal(finished.coverage, null)
    assert.equal(finished.tests.total, 2)
    assert.ok(existsSync(finished.planArtifactPath))
    assert.match(readFileSync(finished.planArtifactPath, 'utf8'), /"suite": "api_e2e"/)
  } finally {
    removeDirectory(root)
  }
})

test('browser e2e generation enforces a browser entry and rejects an all-skipped Host rerun', async () => {
  const root = tempDirectory('auto-testing-browser-e2e-generate-')
  try {
    const { service, projectDir } = createService({ root })
    const skipped = nodeCommand("console.log('# tests 1'); console.log('# pass 0'); console.log('# fail 0'); console.log('# skipped 1')", 0)
    await configureProject(service, { directory: projectDir, browserE2eCommand: skipped, repo: '' })
    writeE2eFiles(projectDir, 'browser_e2e', skipped)
    const invalidPlan = prepareGenerateRun(service, 'browser_e2e')
    writeFileSync(join(projectDir, BROWSER_PLAN), JSON.stringify(e2ePlan('browser_e2e', { entry: { kind: 'cli', public: true, boot: 'not a browser' } }), null, 2), 'utf8')
    writeFileSync(join(invalidPlan.directory, 'result.json'), JSON.stringify(e2eResult('browser_e2e', { command: skipped })), 'utf8')
    service.finalizeGenerate(invalidPlan.run.id)
    const invalid = (await service.waitForRun(invalidPlan.run.id, { timeoutMs: 20_000 })).run
    assert.equal(invalid.status, 'error')
    assert.match(invalid.error, /entry\.kind "browser"/i)

    writeE2eFiles(projectDir, 'browser_e2e', skipped)
    const { run, directory } = prepareGenerateRun(service, 'browser_e2e')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(e2eResult('browser_e2e', { command: skipped })), 'utf8')
    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.status, 'failed')
    assert.match(finished.error, /skipped every test/i)
    assert.equal(finished.hostVerified, true)
  } finally {
    removeDirectory(root)
  }
})

test('benchmark generation records merged metric budgets and Host rerun evidence', async () => {
  const root = tempDirectory('auto-testing-benchmark-generate-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('bench complete')", 0)
    await configureProject(service, { directory: projectDir, benchmarkCommand: command, repo: '' })
    writeBenchmarkFiles(projectDir, command)
    const { run, directory } = prepareGenerateRun(service, 'benchmark')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(benchmarkResult({ command })), 'utf8')

    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.status, 'passed')
    assert.equal(finished.type, 'benchmark')
    assert.equal(finished.hostVerified, true)
    assert.equal(finished.suiteDoc, BENCH_DOC)
    assert.equal(finished.plan, BENCH_PLAN)
    assert.equal(finished.planCoverage.failed.length, 0)
    assert.equal(finished.benchmark.metrics[0].id, 'startup')
    assert.equal(finished.benchmark.metrics[0].value, 42.5)
    assert.equal(finished.benchmark.metrics[0].budget, 100)
    assert.equal(finished.benchmark.metrics[0].passed, true)
    assert.equal(finished.benchmark.environment.node, '24.22.3')
  } finally {
    removeDirectory(root)
  }
})

test('a failed benchmark Host rerun overrides a claimed passing result', async () => {
  const root = tempDirectory('auto-testing-benchmark-host-failure-')
  try {
    const { service, projectDir } = createService({ root })
    const failing = nodeCommand("console.log('benchmark budget failed')", 1)
    await configureProject(service, { directory: projectDir, benchmarkCommand: failing, repo: '' })
    writeBenchmarkFiles(projectDir, failing)
    const { run, directory } = prepareGenerateRun(service, 'benchmark')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(benchmarkResult({ command: failing })), 'utf8')

    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.status, 'failed')
    assert.match(finished.error, /exited with code 1/i)
    assert.equal(finished.hostVerified, true)
    assert.equal(finished.benchmark.metrics[0].passed, true)
  } finally {
    removeDirectory(root)
  }
})

test('API e2e preflight fails before a generation conversation when required environment is missing', async () => {
  const root = tempDirectory('auto-testing-api-e2e-preflight-')
  const envName = 'AUTO_TESTING_MISSING_API_KEY_TEST'
  const previous = process.env[envName]
  delete process.env[envName]
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, {
      directory: projectDir, apiE2eCommand: command, apiE2eRequiredEnv: [envName], repo: '',
    })
    const { run } = prepareGenerateRun(service, 'api_e2e')
    await service.startGenerate(run)
    const failed = service.getRun(run.id)
    assert.equal(failed.status, 'error')
    assert.match(failed.error, new RegExp(envName))
    assert.equal(failed.hostVerified, false)

    const verify = service.queueVerify({ trigger: 'sidebar', type: 'api_e2e' })
    const verified = (await service.waitForRun(verify.id, { timeoutMs: 20_000 })).run
    assert.equal(verified.status, 'error')
    assert.match(verified.error, new RegExp(envName))
  } finally {
    if (previous === undefined) delete process.env[envName]
    else process.env[envName] = previous
    removeDirectory(root)
  }
})

test('direct verification dispatches API e2e, browser e2e and benchmark commands without unit coverage', async () => {
  const root = tempDirectory('auto-testing-advanced-verify-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)
    await configureProject(service, {
      directory: projectDir, testCommand: command,
      apiE2eCommand: command, browserE2eCommand: command, benchmarkCommand: command,
      repo: '', coverage: { enabled: true, threshold: 100, perFile: true },
    })
    for (const type of ['api_e2e', 'browser_e2e', 'benchmark']) {
      const queued = service.queueVerify({ trigger: 'chat', type })
      const finished = (await service.waitForRun(queued.id, { timeoutMs: 20_000 })).run
      assert.equal(finished.type, type)
      assert.equal(finished.status, 'passed', finished.error)
      assert.equal(finished.command, command)
      assert.equal(finished.coverage, null)
      assert.equal(finished.tests.total, 2)
    }
  } finally {
    removeDirectory(root)
  }
})

test('direct API e2e verification rejects a zero-exit all-skipped run', async () => {
  const root = tempDirectory('auto-testing-api-e2e-skipped-')
  try {
    const { service, projectDir } = createService({ root })
    const skipped = nodeCommand("console.log('# tests 1'); console.log('# pass 0'); console.log('# fail 0'); console.log('# skipped 1')", 0)
    await configureProject(service, { directory: projectDir, apiE2eCommand: skipped, repo: '' })
    const queued = service.queueVerify({ trigger: 'chat', type: 'api_e2e' })
    const finished = (await service.waitForRun(queued.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.status, 'failed')
    assert.match(finished.error, /skipped every test/i)
  } finally {
    removeDirectory(root)
  }
})

test('API e2e generation blocks production source changes before the Host rerun', async () => {
  const root = tempDirectory('auto-testing-api-e2e-source-guard-')
  try {
    const { service, projectDir } = createService({ root })
    const command = nodeCommand("console.log('# tests 1'); console.log('# pass 1')", 0)
    await configureProject(service, { directory: projectDir, apiE2eCommand: command, repo: '' })
    writeE2eFiles(projectDir, 'api_e2e', command)
    mkdirSync(join(projectDir, 'src'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'app.mjs'), 'export const approved = true\n', 'utf8')
    const { run, directory } = prepareGenerateRun(service, 'api_e2e')
    run.sourceBeforePath = join(directory, 'source-before.json')
    writeFileSync(run.sourceBeforePath, JSON.stringify({ 'src/app.mjs': 'hash-before-edit' }), 'utf8')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(e2eResult('api_e2e', { command })), 'utf8')

    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 20_000 })).run
    assert.equal(finished.status, 'error')
    assert.match(finished.error, /src[\\/]app\.mjs/)
    assert.equal(finished.hostVerified, false)
  } finally {
    removeDirectory(root)
  }
})
