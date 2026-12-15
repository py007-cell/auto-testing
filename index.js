/** Host half of auto-testing: sidebar API, unit-test tool, run queue, and PR watcher. */
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { PLUGIN_NAME, SESSION_PREFIX, TOOL_NAME, normalizeDirectory } from './src/core.js'
import { StateStore } from './src/store.js'
import { AutoTesting } from './src/runner.js'

export const name = PLUGIN_NAME
export const inject = ['tools', 'webServer', 'sessionController', 'workspaceRegistry', 'permissionPresets', 'agents']

class RouteError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function resolveHostConfig(raw = {}) {
  const base = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'state', 'auto-testing')
  const profileValue = process.env.DSH_PROFILE || (process.env.DSH_PROFILE_DIR ? basename(process.env.DSH_PROFILE_DIR) : '')
  const profile = /^[A-Za-z0-9._-]+$/.test(profileValue ?? '') ? profileValue : 'default'
  const stateDir = typeof raw.stateDir === 'string' && raw.stateDir.trim()
    ? normalizeDirectory(raw.stateDir, { check: false })
    : join(base, profile)
  const ghPath = typeof raw.ghPath === 'string' ? raw.ghPath.trim() : ''
  const minutes = (value, fallback, name) => {
    if (value === undefined) return fallback
    if (!Number.isFinite(value) || value < 1 || value > 240) throw new Error(`${name} must be a number of minutes from 1 to 240`)
    return value
  }
  const generateMinutes = minutes(raw.generateTimeoutMinutes, 30, 'generateTimeoutMinutes')
  const verifyMinutes = minutes(raw.verifyTimeoutMinutes, 20, 'verifyTimeoutMinutes')
  return {
    stateDir, ghPath,
    generateTimeoutMs: generateMinutes * 60_000,
    verifyTimeoutMs: verifyMinutes * 60_000,
    runLimit: 60,
  }
}

function sameOrigin(req, ctx) {
  if (req.headers['x-auto-testing-request'] !== '1') return false
  let originUrl
  try { originUrl = new URL(ctx.webServer.getOrigin()) } catch { return false }
  const port = originUrl.port || (originUrl.protocol === 'https:' ? '443' : '80')
  const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(originUrl.hostname)
  const hosts = new Set([originUrl.host])
  const origins = new Set([originUrl.origin])
  if (loopback) {
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
      hosts.add(`${host}:${port}`)
      origins.add(`${originUrl.protocol}//${host}:${port}`)
    }
  }
  const host = req.headers.host
  if (!host || !hosts.has(host)) return false
  const origin = req.headers.origin
  return origin === undefined || origins.has(origin)
}

function json(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

async function readBody(req, maxBytes = 256 * 1024) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > maxBytes) throw new RouteError(400, `Request exceeds ${maxBytes} bytes`)
    chunks.push(bytes)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new RouteError(400, 'The request body is not JSON') }
}

function apiError(res, error) {
  if (error instanceof RouteError) { json(res, error.status, { error: error.message }); return }
  const message = error instanceof Error ? error.message : String(error)
  const status = /must|required|Enter|Invalid|invalid|not found|no longer|does not exist|outside|Only github|Use the repository|the local directory/i.test(message) ? 400 : 500
  json(res, status, { error: message })
}

export function parseToolArgs(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('auto_testing arguments must be an object')
  const allowed = new Set(['action', 'focus', 'runId', 'wait', 'maxWaitSeconds', 'repo', 'directory', 'testCommand', 'prWatch'])
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new Error(`Unknown auto_testing argument: ${key}`)
  if (!['unit', 'verify', 'status', 'configure', 'check_prs'].includes(input.action)) {
    throw new Error('action must be one of: unit, verify, status, configure, check_prs')
  }
  if (input.focus !== undefined && (typeof input.focus !== 'string' || input.focus.length > 2000)) throw new Error('focus must be a string of at most 2000 characters')
  if (input.runId !== undefined && (typeof input.runId !== 'string' || input.runId.length > 160)) throw new Error('runId must be a string of at most 160 characters')
  if (input.repo !== undefined && (typeof input.repo !== 'string' || input.repo.length > 500)) throw new Error('repo must be a string of at most 500 characters')
  if (input.directory !== undefined && (typeof input.directory !== 'string' || input.directory.length > 2000)) throw new Error('directory must be a string of at most 2000 characters')
  if (input.testCommand !== undefined && (typeof input.testCommand !== 'string' || input.testCommand.length > 4000)) throw new Error('testCommand must be a string of at most 4000 characters')
  if (input.prWatch !== undefined && typeof input.prWatch !== 'boolean') throw new Error('prWatch must be true or false')
  if (input.wait !== undefined && typeof input.wait !== 'boolean') throw new Error('wait must be true or false')
  if (input.maxWaitSeconds !== undefined && (!Number.isInteger(input.maxWaitSeconds) || input.maxWaitSeconds < 5 || input.maxWaitSeconds > 600)) {
    throw new Error('maxWaitSeconds must be an integer from 5 to 600')
  }
  return {
    action: input.action,
    focus: input.focus?.trim() ?? '',
    runId: input.runId?.trim() ?? '',
    repo: input.repo?.trim() ?? '',
    directory: input.directory?.trim() ?? '',
    testCommand: input.testCommand,
    prWatch: input.prWatch,
    wait: input.wait ?? input.action !== 'unit',
    maxWaitSeconds: input.maxWaitSeconds ?? 600,
  }
}

function runResult(action, run, extra = {}) {
  return {
    action,
    runId: run?.id ?? null,
    mode: run?.mode ?? null,
    status: run?.status ?? null,
    title: run?.title ?? null,
    sessionId: run?.sessionId ?? null,
    newConversation: Boolean(run?.sessionId),
    repository: run?.project?.repo ?? null,
    tests: run?.tests ?? null,
    command: run?.command || null,
    summary: run?.summary ?? '',
    error: run?.error ?? '',
    unitDoc: run?.unitDoc ?? null,
    unitDocPath: run?.unitDocPath ?? null,
    reportPath: run?.reportPath ?? null,
    ...extra,
  }
}

function toolDefinition(service) {
  return {
    name: TOOL_NAME,
    description: [
      'Automated unit testing for the project configured in the Auto testing sidebar.',
      "Use action 'unit' when the user asks to write or generate unit tests for a local feature:",
      'it creates a separate DSH conversation that reads the project docs and code, adds and runs unit tests,',
      'writes the test document, and returns the result. Use action \'verify\' to run the configured or detected',
      'unit-test command on the current local tree without a new conversation. Use action \'status\' to check a run.',
      'Use action \'configure\' with a GitHub repo and absolute local directory when the user asks to point Auto testing at a project;',
      'use action \'check_prs\' to check pull requests immediately.',
      'A unit call returns immediately after starting the new conversation by default, so the main conversation stays interactive; pass wait=true to block up to 600 seconds. A verify call waits by default; pass wait=false to return after queueing.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['unit', 'verify', 'status', 'configure', 'check_prs'], description: 'The operation to perform.' },
        focus: { type: 'string', description: 'unit only: optional feature, changed files, behaviour, or a request such as measuring coverage.' },
        runId: { type: 'string', description: 'status only: the run to inspect. Omit to list the active and recent runs.' },
        repo: { type: 'string', description: 'configure only: GitHub repository link or owner/name.' },
        directory: { type: 'string', description: 'configure only: absolute path to the local checkout.' },
        testCommand: { type: 'string', description: 'configure only: optional unit-test command; omit to keep the current command.' },
        prWatch: { type: 'boolean', description: 'configure only: turn pull-request watching on or off; omit to keep the current setting.' },
        wait: { type: 'boolean', description: 'unit: wait for completion (default false). verify: wait for completion (default true).' },
        maxWaitSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'unit/verify: maximum wait in seconds (default 600).' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 660_000,
    async execute(rawArgs, exec) {
      const args = parseToolArgs(rawArgs)
      if (exec?.agent?.id?.startsWith(SESSION_PREFIX)) {
        throw new Error('An auto-testing conversation cannot start another auto-testing run. Complete the current run instead.')
      }
      if (args.action === 'status') {
        if (args.runId) {
          const run = service.getRun(args.runId)
          if (!run) throw new Error(`No auto-testing run named ${args.runId}`)
          return runResult('status', run)
        }
        const state = service.getState()
        return {
          action: 'status',
          activeRunId: state.activeRunId,
          project: state.project ? { repo: state.project.repo, directory: state.project.directory } : null,
          watcher: { enabled: state.watcher.enabled, lastCheckAt: state.watcher.lastCheckAt, lastError: state.watcher.lastError },
          runs: state.runs.slice(0, 10).map(run => runResult('status', run)),
        }
      }
      if (args.action === 'configure') {
        if (!args.repo || !args.directory) throw new Error('configure needs both repo and directory')
        const current = service.getState().project
        const state = await service.saveProject({
          repo: args.repo,
          directory: args.directory,
          testCommand: args.testCommand === undefined ? (current?.testCommand ?? '') : args.testCommand,
          prWatch: {
            enabled: args.prWatch === undefined ? (current?.prWatch?.enabled ?? true) : args.prWatch,
            intervalSeconds: current?.prWatch?.intervalSeconds ?? 60,
          },
        })
        return {
          action: 'configure',
          project: state.project,
          watcher: state.watcher,
          runs: state.runs.slice(0, 5),
          note: 'Project settings saved. Use action unit to generate unit tests or verify to run the existing unit-test command.',
        }
      }
      if (args.action === 'check_prs') {
        const result = await service.checkPrs('tool')
        if (result.error) throw new Error(result.error)
        const runs = (result.newRunIds ?? []).map(id => service.getRun(id)).filter(Boolean)
        return {
          action: 'check_prs',
          baseline: !!result.baseline,
          checkedAt: result.checkedAt,
          open: result.open ?? null,
          newRuns: runs.map(run => runResult('verify', run)),
          note: result.baseline
            ? 'Open PRs were recorded as a baseline. Future PR heads will trigger unit-test runs.'
            : runs.length ? 'New PR heads were queued.' : 'No new PR heads were found.',
        }
      }
      if (args.action === 'unit') {
        const queued = service.queueGenerate({ trigger: 'chat', focus: args.focus })
        if (!queued) throw new Error('Could not queue a unit-test run')
        if (!args.wait) return runResult('unit', queued, {
          note: 'The test-generation work runs asynchronously in a new conversation; the main conversation stays available. Use action status with runId to get the sessionId and result.',
        })
        const waited = await service.waitForRun(queued.id, { timeoutMs: args.maxWaitSeconds * 1000, signal: exec?.signal })
        const run = waited.run ?? service.getRun(queued.id)
        return runResult('unit', run, {
          timedOut: waited.timedOut,
          note: run?.sessionId ? 'The test-generation work runs in the conversation identified by sessionId. Use action status for updates if this call timed out.' : '',
        })
      }
      const queued = service.queueVerify({ trigger: 'chat' })
      if (!queued) throw new Error('Could not queue a unit-test verification run')
      if (!args.wait) return runResult('verify', queued, { note: 'The run is queued. Use action status with runId to check it.' })
      const waited = await service.waitForRun(queued.id, { timeoutMs: args.maxWaitSeconds * 1000, signal: exec?.signal })
      const run = waited.run ?? service.getRun(queued.id)
      return runResult('verify', run, { timedOut: waited.timedOut })
    },
  }
}

export async function apply(ctx, rawConfig = {}) {
  const config = resolveHostConfig(rawConfig && typeof rawConfig === 'object' ? rawConfig : {})
  mkdirSync(config.stateDir, { recursive: true })
  const store = new StateStore(config.stateDir, { logger: ctx.logger })
  const service = new AutoTesting({ ctx, store, config, logger: ctx.logger })

  ctx.effect(() => () => service.dispose())
  ctx.effect(() => {
    const dispose = ctx.tools.register(toolDefinition(service))
    return () => dispose()
  })
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/auto-testing',
    handler: async (req, res) => {
      try {
        if (!sameOrigin(req, ctx)) { json(res, 403, { error: 'Same-origin Auto testing API request required' }); return }
        const url = new URL(req.url ?? '/', 'http://localhost')
        const rest = url.pathname.replace(/^\/auto-testing/, '')
        const parts = rest.split('/').filter(Boolean)
        if (parts[0] !== 'api') { json(res, 404, { error: 'Unknown Auto testing endpoint' }); return }
        const tailPath = parts.slice(1)
        const method = (req.method ?? 'GET').toUpperCase()
        if (method === 'GET' && tailPath.length === 1 && tailPath[0] === 'state') {
          json(res, 200, service.getState()); return
        }
        if (method === 'PUT' && tailPath.length === 1 && tailPath[0] === 'project') {
          const body = await readBody(req)
          const state = await service.saveProject(body)
          json(res, 200, state); return
        }
        if (method === 'POST' && tailPath.length === 1 && tailPath[0] === 'run') {
          const body = await readBody(req)
          const action = body?.action ?? 'generate'
          if (action !== 'generate' && action !== 'verify') throw new RouteError(400, 'action must be generate or verify')
          const run = action === 'generate'
            ? service.queueGenerate({ trigger: 'sidebar', focus: typeof body.focus === 'string' ? body.focus : '' })
            : service.queueVerify({ trigger: 'sidebar' })
          json(res, 200, { run, state: service.getState() }); return
        }
        if (method === 'POST' && tailPath.length === 2 && tailPath[0] === 'pr' && tailPath[1] === 'check') {
          const result = await service.checkPrs('manual')
          json(res, 200, { result, state: service.getState() }); return
        }
        if (method === 'GET' && tailPath.length === 2 && tailPath[0] === 'runs') {
          const run = service.getRun(decodeURIComponent(tailPath[1]))
          if (!run) throw new RouteError(404, 'Run not found')
          json(res, 200, { run }); return
        }
        json(res, 404, { error: 'Unknown Auto testing endpoint' })
      } catch (error) {
        apiError(res, error)
      }
    },
  }))

  await service.start()
  ctx.logger.info('auto-testing ready: sidebar "Auto testing"; state directory %s', config.stateDir)
}
