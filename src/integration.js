/** Integration-suite plan and result contracts. */

/** Version of the integration plan written by the generation conversation. */
export const INTEGRATION_PLAN_VERSION = 1

const MAX_SCENARIOS = 200
const MAX_FILES = 200
const MAX_TEXT = 4000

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

function stringList(value, label, limit = MAX_FILES) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`${label} must be an array of strings`)
  }
  return value.slice(0, limit).map(item => item.trim()).filter(Boolean)
}

function testCounts(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('tests must be an object')
  const nonNegative = candidate => Number.isInteger(candidate) && candidate >= 0 ? candidate : undefined
  const passed = nonNegative(value.passed)
  const failed = nonNegative(value.failed)
  if (passed === undefined || failed === undefined) {
    throw new Error('tests.passed and tests.failed must be non-negative integers')
  }
  const total = value.total === undefined ? passed + failed : nonNegative(value.total)
  if (total === undefined || total < passed + failed) {
    throw new Error('tests.total must be an integer at least tests.passed + tests.failed')
  }
  return { passed, failed, total }
}

function scenarioStatus(value, label) {
  if (!['passed', 'failed', 'skipped'].includes(value)) {
    throw new Error(`${label}.status must be "passed", "failed", or "skipped"`)
  }
  return value
}

function parseResultScenarios(value, label) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must be a non-empty array`)
  if (value.length > MAX_SCENARIOS) throw new Error(`${label} is limited to ${MAX_SCENARIOS} scenarios`)
  const seen = new Set()
  return value.map((item, index) => {
    const scenario = requireObject(item, `${label}[${index}]`)
    const id = requiredText(scenario.id, `${label}[${index}].id`, 160)
    if (seen.has(id)) throw new Error(`${label} contains duplicate scenario id "${id}"`)
    seen.add(id)
    return {
      id,
      status: scenarioStatus(scenario.status, `${label}[${index}]`),
      evidence: stringList(scenario.evidence, `${label}[${index}].evidence`),
      note: optionalText(scenario.note, `${label}[${index}].note`),
    }
  })
}

function parsePlanScenarios(value, label) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must be a non-empty array`)
  if (value.length > MAX_SCENARIOS) throw new Error(`${label} is limited to ${MAX_SCENARIOS} scenarios`)
  const seen = new Set()
  return value.map((item, index) => {
    const scenario = requireObject(item, `${label}[${index}]`)
    const id = requiredText(scenario.id, `${label}[${index}].id`, 160)
    if (seen.has(id)) throw new Error(`${label} contains duplicate scenario id "${id}"`)
    seen.add(id)
    const evidence = stringList(scenario.evidence, `${label}[${index}].evidence`)
    if (!evidence.length) throw new Error(`${label}[${index}].evidence must name at least one observable result`)
    return {
      id,
      setup: optionalText(scenario.setup, `${label}[${index}].setup`),
      action: optionalText(scenario.action, `${label}[${index}].action`),
      oracle: requiredText(scenario.oracle, `${label}[${index}].oracle`),
      evidence,
    }
  })
}

/**
 * Validate the machine-readable plan written before integration tests.
 * The plan names the public entry, the replaced external boundaries and every
 * scenario with its oracle and required evidence.
 */
export function validateIntegrationPlan(value) {
  const data = requireObject(parseJson(value, 'The integration plan'), 'The integration plan')
  if (data.version !== INTEGRATION_PLAN_VERSION) {
    throw new Error(`The integration plan version must be ${INTEGRATION_PLAN_VERSION}`)
  }
  if (data.suite !== 'integration') throw new Error('The integration plan must declare suite "integration"')
  const entry = requireObject(data.entry, 'entry')
  if (entry.public !== undefined && typeof entry.public !== 'boolean') throw new Error('entry.public must be true or false')
  const boundaries = data.boundaries === undefined ? [] : data.boundaries
  if (!Array.isArray(boundaries)) throw new Error('boundaries must be an array')
  if (boundaries.length > 50) throw new Error('boundaries is limited to 50 entries')
  const scenarios = parsePlanScenarios(data.scenarios, 'scenarios')
  // Plans are written by the test agent and consumed by the Host, so validate every
  // string that can reach a prompt, a report, or a test-runner argument.
  return {
    version: INTEGRATION_PLAN_VERSION,
    suite: 'integration',
    entry: {
      kind: requiredText(entry.kind, 'entry.kind', 40),
      public: entry.public === undefined ? true : entry.public === true,
      boot: requiredText(entry.boot, 'entry.boot'),
      note: optionalText(entry.note, 'entry.note'),
    },
    boundaries: boundaries.map((item, index) => {
      const boundary = requireObject(item, `boundaries[${index}]`)
      return {
        name: requiredText(boundary.name, `boundaries[${index}].name`, 200),
        replace: requiredText(boundary.replace, `boundaries[${index}].replace`),
        via: optionalText(boundary.via, `boundaries[${index}].via`),
      }
    }),
    harness: stringList(data.harness, 'harness'),
    scenarios,
    command: optionalText(data.command, 'command'),
  }
}

/**
 * Validate the integration-test result written by the generation conversation.
 * Scenario levels replace the unit runner's test-count requirement so a project
 * can use a framework or a plain command as its integration runner.
 */
export function validateIntegrationResult(value, { requireDoc = true, requirePlan = true } = {}) {
  const data = requireObject(parseJson(value, 'The result'), 'The result')
  if (!['passed', 'failed'].includes(data.status)) {
    throw new Error('The result status must be "passed" or "failed"')
  }
  const command = requiredText(data.command, 'command')
  const tests = testCounts(data.tests)
  if (tests && data.status === 'passed' && tests.failed > 0) {
    throw new Error('A passing result cannot include failed tests')
  }
  if (tests && data.status === 'passed' && tests.total === 0) {
    throw new Error('A passing integration result must run at least one test or scenario')
  }
  const scenarios = parseResultScenarios(data.scenarios, 'scenarios')
  if (data.status === 'passed' && scenarios.some(item => item.status !== 'passed')) {
    throw new Error('A passing result cannot include failed or skipped scenarios')
  }
  if (data.status === 'passed' && scenarios.some(item => item.evidence.length === 0)) {
    throw new Error('Every scenario in a passing result must record at least one piece of evidence')
  }
  const error = optionalText(data.error, 'error')
  if (data.status === 'failed' && !scenarios.some(item => item.status === 'failed') && !error) {
    throw new Error('A failed result must report a failed scenario or an error')
  }
  const plan = optionalText(data.plan, 'plan')
  if (requirePlan && !plan) throw new Error('The result must name the integration plan in plan')
  const integrationDoc = optionalText(data.integrationDoc, 'integrationDoc')
  if (requireDoc && !integrationDoc) {
    throw new Error('The result must name the integration test document in integrationDoc')
  }
  const testFiles = stringList(data.testFiles, 'testFiles')
  const codeFlow = stringList(data.codeFlow, 'codeFlow', 100)
  const summary = optionalText(data.summary, 'summary') || (data.status === 'passed'
    ? 'Integration tests passed'
    : 'Integration tests failed')
  const defaultError = data.status === 'failed' && !error
    ? 'One or more integration scenarios failed'
    : ''
  return {
    status: data.status,
    command,
    tests,
    testFiles,
    integrationDoc,
    plan,
    scenarios,
    summary,
    error: (error || defaultError).slice(0, MAX_TEXT),
    codeFlow,
  }
}

/**
 * Compare a plan with the scenario rows reported by the generated tests.
 * A passing result must account for every planned scenario; a failed result
 * may be partial, because its first failing case can stop the run.
 */
export function validateIntegrationPlanCoverage(plan, result) {
  const planned = plan.scenarios.map(item => item.id)
  const actual = new Map(result.scenarios.map(item => [item.id, item]))
  const missing = planned.filter(id => !actual.has(id))
  const extra = [...actual.keys()].filter(id => !planned.includes(id))
  const failed = [...actual.values()].filter(item => item.status === 'failed').map(item => item.id)
  const skipped = [...actual.values()].filter(item => item.status === 'skipped').map(item => item.id)
  if (result.status === 'passed') {
    if (missing.length) {
      throw new Error(`The passing integration result did not account for planned scenario(s): ${missing.join(', ')}`)
    }
    const unpassed = planned.filter(id => actual.get(id)?.status !== 'passed')
    if (unpassed.length) {
      throw new Error(`The passing integration result did not pass planned scenario(s): ${unpassed.join(', ')}`)
    }
  }
  return {
    planned: planned.length,
    reported: actual.size,
    missing,
    extra,
    failed,
    skipped,
  }
}

/** Human-readable label used by the runner for suite-specific messages. */
export function suiteLabel(type) {
  return type === 'integration' ? 'integration test' : 'unit test'
}
