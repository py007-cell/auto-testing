/** Performance-benchmark plan, result and budget contracts. */

/** Version of the benchmark plan written by a generation conversation. */
export const BENCHMARK_PLAN_VERSION = 1

const MAX_METRICS = 100
const MAX_TEXT = 4000
const COMPARISONS = ['<=', '<', '>=', '>']

function parseJson(value, label) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    throw new Error(`${label} is not valid JSON`)
  }
}

function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`)
  return value
}

function optionalText(value, label, limit = MAX_TEXT) {
  if (value === undefined) return ''
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  if (value.length > limit) throw new Error(`${label} is limited to ${limit} characters`)
  return value.trim()
}

function requiredText(value, label, limit = MAX_TEXT) {
  const text = optionalText(value, label, limit)
  if (!text) throw new Error(`${label} must be a non-empty string`)
  return text
}

function stringList(value, label, limit = 100) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`${label} must be an array of strings`)
  }
  return value.slice(0, limit).map(item => item.trim()).filter(Boolean)
}

function positiveInteger(value, label) {
  if (!Number.isInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`)
  return value
}

function nonNegativeInteger(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer`)
  return value
}

function finiteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`)
  return value
}

function testCounts(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('tests must be an object')
  const passed = value.passed
  const failed = value.failed
  if (!Number.isInteger(passed) || passed < 0 || !Number.isInteger(failed) || failed < 0) {
    throw new Error('tests.passed and tests.failed must be non-negative integers')
  }
  const total = value.total === undefined ? passed + failed : value.total
  if (!Number.isInteger(total) || total < passed + failed) {
    throw new Error('tests.total must be an integer at least tests.passed + tests.failed')
  }
  return { passed, failed, total }
}

function parseMetric(value, label, { withBudget = false } = {}) {
  const metric = requireObject(value, label)
  const id = requiredText(metric.id, `${label}.id`, 160)
  if (withBudget) {
    const budget = finiteNumber(metric.budget, `${label}.budget`)
    if (!COMPARISONS.includes(metric.comparison)) {
      throw new Error(`${label}.comparison must be one of ${COMPARISONS.join(', ')}`)
    }
    const evidence = stringList(metric.evidence, `${label}.evidence`)
    if (!evidence.length) throw new Error(`${label}.evidence must name at least one piece of evidence`)
    return {
      id,
      action: requiredText(metric.action, `${label}.action`),
      measure: requiredText(metric.measure, `${label}.measure`),
      unit: requiredText(metric.unit, `${label}.unit`, 80),
      budget,
      comparison: metric.comparison,
      evidence,
    }
  }
  const parsed = {
    id,
    value: finiteNumber(metric.value, `${label}.value`),
  }
  if (metric.samples !== undefined) parsed.samples = nonNegativeInteger(metric.samples, `${label}.samples`)
  if (metric.passed !== undefined) {
    if (typeof metric.passed !== 'boolean') throw new Error(`${label}.passed must be true or false`)
    parsed.passed = metric.passed
  }
  return parsed
}

/**
 * Validate the benchmark plan written before the test command runs.
 * A plan declares the fixed workload, repeated samples and every metric with
 * its unit, comparison, budget and observable evidence.
 */
export function validateBenchmarkPlan(value) {
  const data = requireObject(parseJson(value, 'The benchmark plan'), 'The benchmark plan')
  if (data.version !== BENCHMARK_PLAN_VERSION) {
    throw new Error(`The benchmark plan version must be ${BENCHMARK_PLAN_VERSION}`)
  }
  if (data.suite !== 'benchmark') throw new Error('The benchmark plan must declare suite "benchmark"')
  const workload = requireObject(data.workload, 'workload')
  if (!Array.isArray(data.metrics) || data.metrics.length === 0) {
    throw new Error('metrics must be a non-empty array')
  }
  if (data.metrics.length > MAX_METRICS) throw new Error(`metrics is limited to ${MAX_METRICS} entries`)
  const ids = new Set()
  const metrics = data.metrics.map((item, index) => {
    const metric = parseMetric(item, `metrics[${index}]`, { withBudget: true })
    if (ids.has(metric.id)) throw new Error(`metrics contains duplicate metric id "${metric.id}"`)
    ids.add(metric.id)
    return metric
  })
  return {
    version: BENCHMARK_PLAN_VERSION,
    suite: 'benchmark',
    workload: {
      kind: requiredText(workload.kind ?? 'synthetic', 'workload.kind', 80),
      entry: requiredText(workload.entry, 'workload.entry'),
      input: requiredText(workload.input, 'workload.input'),
      notes: optionalText(workload.notes, 'workload.notes'),
    },
    samples: positiveInteger(data.samples, 'samples'),
    warmup: data.warmup === undefined ? 0 : nonNegativeInteger(data.warmup, 'warmup'),
    metrics,
    command: optionalText(data.command, 'command'),
  }
}

/**
 * Validate the benchmark result written by the generation conversation.
 * Test counts are optional because benchmark runners do not always print a
 * test summary; the plan metrics and the Host command exit code carry the gate.
 */
export function validateBenchmarkResult(value, {
  requireDoc = true, requirePlan = true, docField = 'suiteDoc',
} = {}) {
  const data = requireObject(parseJson(value, 'The result'), 'The result')
  if (!['passed', 'failed'].includes(data.status)) {
    throw new Error('The result status must be "passed" or "failed"')
  }
  const command = requiredText(data.command, 'command')
  const tests = testCounts(data.tests)
  if (tests && data.status === 'passed' && tests.failed > 0) {
    throw new Error('A passing result cannot include failed tests')
  }
  const benchmark = requireObject(data.benchmark, 'benchmark')
  if (!Array.isArray(benchmark.metrics) || benchmark.metrics.length === 0) {
    throw new Error('benchmark.metrics must be a non-empty array')
  }
  if (benchmark.metrics.length > MAX_METRICS) {
    throw new Error(`benchmark.metrics is limited to ${MAX_METRICS} entries`)
  }
  const ids = new Set()
  const metrics = benchmark.metrics.map((item, index) => {
    const metric = parseMetric(item, `benchmark.metrics[${index}]`)
    if (ids.has(metric.id)) throw new Error(`benchmark.metrics contains duplicate metric id "${metric.id}"`)
    ids.add(metric.id)
    return metric
  })
  let environment = null
  if (benchmark.environment !== undefined) {
    requireObject(benchmark.environment, 'benchmark.environment')
    if (JSON.stringify(benchmark.environment).length > 16_384) {
      throw new Error('benchmark.environment is limited to 16 KiB')
    }
    environment = benchmark.environment
  }
  if (data.status === 'passed' && metrics.some(item => item.passed === false)) {
    throw new Error('A passing result cannot include failed metrics')
  }
  const error = optionalText(data.error, 'error')
  if (data.status === 'failed' && !error && !metrics.some(item => item.passed === false) && !(tests && tests.failed > 0)) {
    throw new Error('A failed result must report a failed metric, failed tests or an error')
  }
  const plan = optionalText(data.plan, 'plan')
  if (requirePlan && !plan) throw new Error('The result must name the benchmark plan in plan')
  const doc = optionalText(data[docField], docField)
  if (requireDoc && !doc) {
    throw new Error(`The result must name the benchmark test document in ${docField}`)
  }
  const summary = optionalText(data.summary, 'summary') || (data.status === 'passed'
    ? 'Benchmark tests passed'
    : 'Benchmark tests failed')
  return {
    status: data.status,
    command,
    tests,
    testFiles: stringList(data.testFiles, 'testFiles', 200),
    [docField]: doc,
    plan,
    benchmark: { metrics, environment },
    summary,
    error: error.slice(0, MAX_TEXT),
    codeFlow: stringList(data.codeFlow, 'codeFlow', 100),
  }
}

function metricPassed(value, metric) {
  if (metric.comparison === '<=') return value <= metric.budget
  if (metric.comparison === '<') return value < metric.budget
  if (metric.comparison === '>=') return value >= metric.budget
  return value > metric.budget
}

/**
 * Compare reported metrics with the benchmark plan and enforce each budget.
 * Extra reported metrics are retained but are not treated as planned gates.
 */
export function validateBenchmarkPlanCoverage(plan, result) {
  const planned = plan.metrics.map(item => item.id)
  const actual = new Map(result.benchmark.metrics.map(item => [item.id, item]))
  const missing = planned.filter(id => !actual.has(id))
  const extra = [...actual.keys()].filter(id => !planned.includes(id))
  const byId = new Map(plan.metrics.map(item => [item.id, item]))
  const failed = []
  for (const metric of result.benchmark.metrics) {
    const definition = byId.get(metric.id)
    if (definition && !metricPassed(metric.value, definition)) failed.push(metric.id)
  }
  if (result.status === 'passed') {
    if (missing.length) {
      throw new Error(`The passing benchmark result did not account for planned metric(s): ${missing.join(', ')}`)
    }
    const unpassed = planned.filter(id => {
      const definition = byId.get(id)
      const metric = actual.get(id)
      return !definition || !metric || !metricPassed(metric.value, definition)
    })
    if (unpassed.length) {
      throw new Error(`The passing benchmark result did not meet budget for planned metric(s): ${unpassed.join(', ')}`)
    }
  }
  return {
    planned: planned.length,
    reported: actual.size,
    missing,
    extra,
    failed,
    skipped: [],
  }
}

/**
 * Merge plan definitions with observed values for reports and the sidebar.
 * Each row keeps the reported value and adds the budget/comparison verdict.
 */
export function mergeBenchmarkMetrics(plan, result) {
  const definitions = new Map(plan.metrics.map(item => [item.id, item]))
  return result.benchmark.metrics.map((metric) => {
    const definition = definitions.get(metric.id)
    return {
      ...metric,
      ...(definition ? {
        action: definition.action,
        measure: definition.measure,
        unit: definition.unit,
        budget: definition.budget,
        comparison: definition.comparison,
        passed: metricPassed(metric.value, definition),
      } : { passed: metric.passed }),
    }
  })
}
