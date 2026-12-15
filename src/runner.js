/** Run queue, DSH conversation runner, direct unit-test runner, and PR polling. */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  SESSION_PREFIX,
  buildGeneratePrompt,
  detectTestCommand,
  findRuntimePaths,
  isTerminal,
  newRunId,
  normalizeProject,
  parseTestCounts,
  publicProject,
  resolveInside,
  stepPrTracking,
  validateTestResult,
  withExtraPath,
} from './core.js'
import { findGh, listOpenPrs } from './gh.js'
import { createPrWorktree, removeWorktree } from './git.js'

const nowIso = () => new Date().toISOString()
const LOG_CAPTURE = 4 * 1024 * 1024
const STATE_TAIL = 4000
const MAX_TITLE = 120

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function tail(text, limit = STATE_TAIL) {
  const value = String(text ?? '')
  return value.length > limit ? `…${value.slice(-limit)}` : value
}

function killTree(child) {
  if (!child || !child.pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
    return
  }
  try { process.kill(-child.pid, 'SIGKILL') } catch {
    try { child.kill('SIGKILL') } catch { /* The process may already be gone. */ }
  }
}

function capture(limit) {
  let value = ''
  let truncated = false
  return {
    append(chunk) {
      value += chunk
      if (value.length > limit) {
        value = value.slice(value.length - limit)
        truncated = true
      }
    },
    read() {
      return truncated ? `…[earlier output truncated]…\n${value}` : value
    },
  }
}

/**
 * Owns persisted state and the single active test run.
 * Generate runs create and watch a DSH conversation; verify runs execute a test command directly,
 * optionally in a detached worktree for the pull request head.
 */
export class AutoTesting {
  constructor({ ctx, store, config, logger }) {
    this.ctx = ctx
    this.store = store
    this.state = store.get()
    this.config = config
    this.logger = logger ?? {}
    this.ghPath = findGh({ env: process.env, configured: config.ghPath })
    this.lifetime = new AbortController()
    this.listeners = []
    this.waiters = new Map()
    this.watches = new Map()
    this.finalizeTimers = new Set()
    this.pendingFinalize = new Set()
    this.activeChild = null
    this.checkInFlight = null
    this.prTimer = null
    this.startupTimers = new Set()
    this.stopped = false
    this.started = false
  }

  /* ---------------------------------------------------------------- lifecycle */

  async start() {
    if (this.started) return
    this.started = true
    this.listeners.push(this.ctx.on('session/event', (session, event) => {
      if (event?.type === 'turn/end') this.onTurnEnd(session.id, Number(event.seq ?? 0))
    }))
    this.listeners.push(this.ctx.on('agent/error', ({ agent, error }) => {
      const watch = [...this.watches.values()].find(item => item.agent?.id === agent.id)
      if (!watch) return
      watch.lastAgentError = errorMessage(error)
      watch.lastAgentErrorAt = Date.now()
    }))
    await this.resume()
    this.ensurePrTimer()
    if (this.hasProject() && this.state.project.prWatch.enabled) {
      const timer = setTimeout(() => { this.startupTimers.delete(timer); void this.checkPrs('startup') }, 1500)
      if (timer.unref) timer.unref()
      this.startupTimers.add(timer)
    }
  }

  async resume() {
    const active = this.state.activeRunId ? this.findRun(this.state.activeRunId) : undefined
    if (!active) {
      if (this.state.activeRunId) { this.state.activeRunId = null }
      this.pump()
      return
    }
    if (isTerminal(active)) {
      this.state.activeRunId = null
      this.persist()
      this.pump()
      return
    }
    if (active.mode === 'generate') {
      try {
        const agent = await this.resolveAgent(active)
        this.watchGenerate(active, agent)
      } catch (error) {
        this.finishRun(active.id, { status: 'error', error: `The auto-testing conversation could not be resumed: ${errorMessage(error)}` })
      }
      return
    }
    this.finishRun(active.id, {
      status: 'error',
      summary: 'The unit test command was interrupted when auto testing stopped.',
      error: 'DSH or the auto-testing plugin stopped while this test command was running. Trigger the run again.',
    })
  }

  dispose() {
    this.stopped = true
    this.lifetime.abort()
    if (this.prTimer) { clearInterval(this.prTimer); this.prTimer = null }
    for (const timer of this.startupTimers) clearTimeout(timer)
    this.startupTimers.clear()
    for (const watch of this.watches.values()) { if (watch.timer) clearInterval(watch.timer) }
    this.watches.clear()
    for (const timer of this.finalizeTimers) clearTimeout(timer)
    this.finalizeTimers.clear()
    if (this.activeChild) killTree(this.activeChild)
    for (const dispose of this.listeners.splice(0)) {
      try { dispose() } catch { /* The plugin context may already be unwinding. */ }
    }
    for (const [id, set] of this.waiters) {
      for (const notify of [...set]) notify()
      this.waiters.delete(id)
    }
  }

  /* ---------------------------------------------------------------- persistence */

  persist() {
    this.store.save()
  }

  hasProject() {
    return !!(this.state.project?.repo && this.state.project?.directory)
  }

  runDir(runId) {
    return join(this.config.stateDir, 'runs', runId)
  }

  findRun(id) {
    return this.state.runs.find(run => run.id === id)
  }

  /* ---------------------------------------------------------------- public state */

  summarizeRun(run) {
    return {
      id: run.id,
      mode: run.mode,
      trigger: run.trigger,
      status: run.status,
      type: 'unit',
      title: run.title,
      focus: run.focus ?? '',
      project: run.project ? {
        repo: run.project.repo,
        repoUrl: publicProject(run.project).repoUrl,
        directory: run.project.directory,
        testCommand: run.project.testCommand ?? '',
      } : null,
      pr: run.pr ?? null,
      sessionId: run.sessionId ?? null,
      createdAt: run.createdAt ?? null,
      startedAt: run.startedAt ?? null,
      finishedAt: run.finishedAt ?? null,
      summary: run.summary ?? '',
      error: run.error ?? '',
      tests: run.tests ?? null,
      command: run.command ?? '',
      testFiles: run.testFiles ?? [],
      unitDoc: run.unitDoc ?? null,
      unitDocPath: run.unitDocPath ?? null,
      codeFlow: run.codeFlow ?? [],
      reportPath: run.reportPath ?? null,
      resultPath: run.resultPath ?? null,
      worktreePath: run.worktreePath ?? null,
      worktreeRemoved: run.worktreeRemoved ?? false,
      exitCode: run.exitCode ?? null,
      timedOut: run.timedOut ?? false,
      stdoutTail: run.stdoutTail ?? '',
      stderrTail: run.stderrTail ?? '',
    }
  }

  getState() {
    let project = null
    if (this.hasProject()) {
      try { project = publicProject(this.state.project) } catch { project = null }
    }
    return {
      plugin: 'auto-testing',
      stateDir: this.config.stateDir,
      platform: process.platform,
      activeRunId: this.state.activeRunId,
      project,
      watcher: {
        enabled: project?.prWatch.enabled ?? false,
        intervalSeconds: project?.prWatch.intervalSeconds ?? 60,
        initialized: this.state.pr.initialized === true,
        lastCheckAt: this.state.pr.lastCheckAt ?? null,
        lastError: this.state.pr.lastError ?? null,
        lastOpenCount: this.state.pr.lastOpenCount ?? 0,
        running: this.checkInFlight !== null,
        ghFound: !!this.ghPath,
        ghPath: this.ghPath,
      },
      capabilities: {
        unit: true,
        combination: false,
        api_e2e: false,
        session_snapshot: false,
        browser_e2e: false,
        performance: false,
      },
      runtime: findRuntimePaths(),
      projectRevision: Number(this.state.projectRevision ?? 0),
      runs: this.state.runs.slice(0, 30).map(run => this.summarizeRun(run)),
    }
  }

  getRun(id) {
    const run = this.findRun(id)
    return run ? this.summarizeRun(run) : undefined
  }

  /* ---------------------------------------------------------------- project settings */

  async saveProject(input) {
    const normalized = normalizeProject(input, { checkFs: true })
    // Let an in-flight poll finish before resetting PR tracking for a new project.
    if (this.checkInFlight) await this.checkInFlight.catch(() => {})
    const previous = this.state.project
    const resetTracking = !previous?.repo || previous.repo !== normalized.repo || previous.directory !== normalized.directory
      || this.state.pr.repo !== normalized.repo
    this.state.project = normalized
    this.state.projectRevision = Number(this.state.projectRevision ?? 0) + 1
    if (resetTracking) {
      this.state.pr = {
        repo: normalized.repo, initialized: false, seen: {}, lastCheckAt: null, lastError: null, lastOpenCount: 0,
      }
    }
    this.state.pr.repo = normalized.repo
    this.persist()
    this.ensurePrTimer()
    if (normalized.prWatch.enabled && !this.stopped) await this.checkPrs('config')
    return this.getState()
  }

  /* ---------------------------------------------------------------- run queue */

  createRun({ mode, trigger, focus = '', pr = null }) {
    if (!this.hasProject()) throw new Error('Configure the GitHub repository and local directory in the Auto testing sidebar first')
    const project = publicProject(this.state.project)
    const id = newRunId(mode === 'generate' ? 'gen' : 'ver')
    const repoName = project.repo
    let title
    if (pr) title = `auto-testing · PR #${pr.number} · ${repoName}`
    else title = `auto-testing · ${repoName} · ${id.slice(-6)}`
    title = title.slice(0, MAX_TITLE)
    const run = {
      id, mode, trigger, type: 'unit', status: 'queued', title,
      focus: mode === 'generate' ? (typeof focus === 'string' ? focus.trim().slice(0, 2000) : '') : '',
      project: {
        repo: project.repo, repoUrl: project.repoUrl, directory: project.directory,
        testCommand: project.testCommand, prWatch: project.prWatch,
      },
      pr: pr ? {
        number: pr.number, title: pr.title, url: pr.url, headSha: pr.headSha,
        headRefName: pr.headRefName ?? '', baseRefName: pr.baseRefName ?? '', isDraft: !!pr.isDraft,
      } : null,
      sessionId: null, createdAt: nowIso(), startedAt: null, finishedAt: null,
      summary: '', error: '', tests: null, command: '', testFiles: [], unitDoc: null, unitDocPath: null,
      codeFlow: [], reportPath: null, resultPath: null, worktreePath: null, worktreeRemoved: false,
      stdoutTail: '', stderrTail: '', exitCode: null, timedOut: false,
    }
    this.state.runs.unshift(run)
    this.pruneRuns()
    return run
  }

  pruneRuns() {
    const limit = this.config.runLimit ?? 60
    while (this.state.runs.length > limit) {
      let removeAt = -1
      for (let index = this.state.runs.length - 1; index >= 0; index--) {
        const run = this.state.runs[index]
        if (run.id !== this.state.activeRunId && isTerminal(run) && run.status !== 'queued') { removeAt = index; break }
      }
      if (removeAt === -1) break
      this.state.runs.splice(removeAt, 1)
    }
  }

  queueGenerate({ trigger = 'sidebar', focus = '' } = {}) {
    const run = this.createRun({ mode: 'generate', trigger, focus })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  queueVerify({ trigger = 'sidebar' } = {}) {
    const run = this.createRun({ mode: 'verify', trigger })
    this.persist()
    this.pump()
    return this.getRun(run.id)
  }

  pump() {
    if (this.stopped) return
    if (this.state.activeRunId) {
      const active = this.findRun(this.state.activeRunId)
      if (active && !isTerminal(active)) return
      this.state.activeRunId = null
    }
    const queued = this.state.runs
      .map((run, index) => ({ run, index }))
      .filter(item => item.run.status === 'queued')
      .sort((a, b) => String(a.run.createdAt).localeCompare(String(b.run.createdAt)) || b.index - a.index)
    const next = queued[0]?.run
    if (!next) {
      if (this.state.activeRunId) { this.state.activeRunId = null; this.persist() }
      return
    }
    this.state.activeRunId = next.id
    next.status = 'running'
    next.startedAt = nowIso()
    this.persist()
    void this.execute(next).catch(error => {
      this.finishRun(next.id, {
        status: 'error', summary: 'The auto-testing run failed before it could finish.',
        error: errorMessage(error),
      })
    })
  }

  async execute(run) {
    if (this.stopped) return
    if (run.mode === 'generate') await this.startGenerate(run)
    else await this.verifyRun(run)
  }

  finishRun(runId, patch) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run)) return run
    Object.assign(run, patch)
    if (!run.finishedAt) run.finishedAt = nowIso()
    if (this.state.activeRunId === runId) this.state.activeRunId = null
    try {
      const directory = this.runDir(runId)
      mkdirSync(directory, { recursive: true })
      run.reportPath = join(directory, 'report.md')
      writeFileSync(run.reportPath, this.reportMarkdown(run), 'utf8')
    } catch (error) {
      this.logger?.warn?.('auto-testing could not write a run report: %s', errorMessage(error))
    }
    try { this.persist() } catch (error) {
      this.logger?.warn?.('auto-testing could not save state: %s', errorMessage(error))
    }
    this.notifyWaiters(runId)
    this.pump()
    return run
  }

  /* ---------------------------------------------------------------- waiting and tool helpers */

  notifyWaiters(runId) {
    const set = this.waiters.get(runId)
    if (!set) return
    for (const notify of [...set]) notify()
  }

  waitForRun(runId, { timeoutMs = 600_000, signal } = {}) {
    const initial = this.findRun(runId)
    if (!initial) return Promise.reject(new Error(`No auto-testing run named ${runId}`))
    if (isTerminal(initial)) return Promise.resolve({ run: this.getRun(runId), timedOut: false })
    return new Promise((resolvePromise, reject) => {
      let settled = false
      let timer
      let set
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        if (set) { set.delete(notify); if (!set.size) this.waiters.delete(runId) }
        if (signal) signal.removeEventListener('abort', onAbort)
      }
      const finish = (timedOut) => {
        if (settled) return
        settled = true
        cleanup()
        const run = this.findRun(runId)
        resolvePromise({ run: run ? this.summarizeRun(run) : undefined, timedOut })
      }
      const notify = () => {
        if (isTerminal(this.findRun(runId)) || this.stopped) finish(false)
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('The wait for the auto-testing run was cancelled; the run itself continues'))
      }
      timer = setTimeout(() => finish(true), Math.max(1000, timeoutMs))
      if (timer.unref) timer.unref()
      if (signal) {
        if (signal.aborted) { onAbort(); return }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      set = this.waiters.get(runId)
      if (!set) { set = new Set(); this.waiters.set(runId, set) }
      set.add(notify)
    })
  }

  /* ---------------------------------------------------------------- PR watcher */

  ensurePrTimer() {
    if (this.prTimer) { clearInterval(this.prTimer); this.prTimer = null }
    if (this.stopped || !this.hasProject() || !this.state.project.prWatch.enabled) return
    const seconds = this.state.project.prWatch.intervalSeconds ?? 60
    this.prTimer = setInterval(() => { void this.checkPrs('timer') }, seconds * 1000)
    if (this.prTimer.unref) this.prTimer.unref()
  }

  checkPrs(trigger = 'timer') {
    if (this.checkInFlight) return this.checkInFlight
    const promise = this.runPrCheck(trigger).finally(() => { this.checkInFlight = null })
    this.checkInFlight = promise
    return promise
  }

  async runPrCheck(trigger) {
    const checkedAt = nowIso()
    if (!this.hasProject()) {
      return { checkedAt, skipped: true, error: 'Configure a repository and local directory first' }
    }
    if (!this.ghPath) {
      this.state.pr.lastCheckAt = checkedAt
      this.state.pr.lastError = 'GitHub CLI (gh) was not found. Install it and sign in, or set ghPath in the plugin config, then reload the plugin.'
      try { this.persist() } catch { /* An unsaved diagnostic is not worth breaking a poll. */ }
      return { checkedAt, error: this.state.pr.lastError }
    }
    const project = publicProject(this.state.project)
    let prs
    try {
      prs = await listOpenPrs(this.ghPath, project.repo)
    } catch (error) {
      this.state.pr.lastCheckAt = checkedAt
      this.state.pr.lastError = errorMessage(error)
      try { this.persist() } catch { /* Keep the previous durable state. */ }
      this.logger?.warn?.('auto-testing PR check failed: %s', this.state.pr.lastError)
      return { checkedAt, error: this.state.pr.lastError }
    }
    if (this.stopped) return { checkedAt, skipped: true }
    const step = stepPrTracking(this.state.pr, prs)
    this.state.pr = {
      ...this.state.pr,
      ...step.tracking,
      lastCheckAt: checkedAt,
      lastError: null,
    }
    const newRunIds = []
    for (const pr of step.newPrs) {
      const run = this.createRun({ mode: 'verify', trigger: 'pr', pr })
      newRunIds.push(run.id)
    }
    try { this.persist() } catch (error) {
      this.logger?.warn?.('auto-testing could not save a PR check: %s', errorMessage(error))
    }
    if (newRunIds.length) this.pump()
    return {
      checkedAt, open: prs.length, baseline: step.baseline, newRunIds,
      error: null, trigger,
    }
  }

  /* ---------------------------------------------------------------- generate conversation */

  async resolveAgent(run) {
    const result = await this.ctx.sessionController.resolveAgent(run.sessionId)
    if (result?.error) throw new Error(result.error.message ?? result.error.code ?? 'session could not be resolved')
    if (!result?.agent) throw new Error('The session did not return an agent')
    return result.agent
  }

  async startGenerate(run) {
    const project = run.project
    if (!existsSync(project.directory) || !statSync(project.directory).isDirectory()) {
      throw new Error(`The local directory no longer exists: ${project.directory}`)
    }
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    const runtime = findRuntimePaths()
    const generated = await this.ctx.sessionController.create({
      sessionId: `${SESSION_PREFIX}${run.id}`,
      workspaceId: (await this.ctx.workspaceRegistry.create(project.directory)).id,
      agentPreset: 'standard',
    })
    run.sessionId = generated?.sessionId ?? `${SESSION_PREFIX}${run.id}`
    this.persist()
    const agent = await this.resolveAgent(run)
    try { this.ctx.permissionPresets.set(agent.session, 'danger-full-access') } catch (error) {
      this.logger?.warn?.('auto-testing could not set test-session permissions: %s', errorMessage(error))
    }
    try { await this.ctx.sessionController.rename({ sessionId: run.sessionId, title: run.title }) } catch { /* The title is cosmetic. */ }
    const startSeq = Number(agent.session.snapshotEvents().at(-1)?.seq ?? 0)
    run.startSeq = startSeq
    const prompt = buildGeneratePrompt({
      project: { ...publicProject(project) }, run, stateDir: this.config.stateDir, focus: run.focus,
      runtime, platform: process.platform, configCommand: project.testCommand,
    })
    writeFileSync(join(directory, 'prompt.md'), prompt, 'utf8')
    const resultFile = join(directory, 'result.json')
    rmSync(resultFile, { force: true })
    this.persist()
    if (this.stopped) return
    try {
      await this.ctx.sessionController.prompt({
        requestId: `auto-testing-${run.id}`,
        sessionId: run.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: prompt }],
      }, this.lifetime.signal)
    } catch (error) {
      throw new Error(`Could not submit the prompt to the unit-test conversation: ${errorMessage(error)}`)
    }
    if (this.stopped) return
    this.watchGenerate(run, agent)
  }

  watchGenerate(run, agent) {
    if (this.watches.has(run.id)) return
    const watch = {
      agent, startSeq: Number(run.startSeq ?? 0), lastAgentError: '', lastAgentErrorAt: 0,
      startedAt: Date.now(), timer: null,
    }
    watch.timer = setInterval(() => this.tickGenerate(run.id), 2000)
    if (watch.timer.unref) watch.timer.unref()
    this.watches.set(run.id, watch)
  }

  unwatchGenerate(runId) {
    const watch = this.watches.get(runId)
    if (!watch) return
    if (watch.timer) clearInterval(watch.timer)
    this.watches.delete(runId)
  }

  onTurnEnd(sessionId, seq) {
    const entry = [...this.watches.entries()].find(([, watch]) => watch.agent?.id === sessionId)
    if (!entry) return
    const [runId, watch] = entry
    if (seq > watch.startSeq) this.scheduleGenerateFinalize(runId, 250, 0)
  }

  tickGenerate(runId) {
    const watch = this.watches.get(runId)
    const run = this.findRun(runId)
    if (!watch || !run || isTerminal(run)) { this.unwatchGenerate(runId); return }
    if (this.stopped) { this.unwatchGenerate(runId); return }
    let events = []
    try { events = watch.agent.session.snapshotEvents() } catch { events = [] }
    if (events.some(event => Number(event.seq) > watch.startSeq && event.type === 'turn/end')) {
      this.scheduleGenerateFinalize(runId, 250, 0)
      return
    }
    if (!this.ctx.agents.get(run.sessionId)) {
      // The agent may have been disposed after it finished; the result file decides what happened.
      this.scheduleGenerateFinalize(runId, 250, 0)
      return
    }
    if (watch.lastAgentError && Date.now() - watch.lastAgentErrorAt > 5000 && watch.agent.status === 'idle') {
      this.unwatchGenerate(runId)
      this.finishRun(runId, {
        status: 'error', summary: 'The unit-test conversation failed.',
        error: `The agent reported an error: ${watch.lastAgentError}`,
      })
      return
    }
    if (Date.now() - watch.startedAt > this.config.generateTimeoutMs) {
      this.unwatchGenerate(runId)
      try { watch.agent.cancel({ kind: 'user' }, { keepInbox: false }) } catch { /* Ignore a stale agent. */ }
      this.finishRun(runId, {
        status: 'error', summary: 'The unit-test conversation timed out.',
        error: `The conversation did not finish within ${Math.round(this.config.generateTimeoutMs / 60_000)} minutes and was cancelled.`,
      })
    }
  }

  scheduleGenerateFinalize(runId, delay, attempt) {
    const key = `${runId}:${attempt}`
    if (this.pendingFinalize.has(key) || this.stopped) return
    this.pendingFinalize.add(key)
    const timer = setTimeout(() => {
      this.finalizeTimers.delete(timer)
      this.pendingFinalize.delete(key)
      this.finalizeGenerate(runId, attempt)
    }, delay)
    if (timer.unref) timer.unref()
    this.finalizeTimers.add(timer)
  }

  finalizeGenerate(runId, attempt = 0) {
    const run = this.findRun(runId)
    if (!run || isTerminal(run) || this.stopped) return
    const directory = this.runDir(runId)
    const resultFile = join(directory, 'result.json')
    if (!existsSync(resultFile)) {
      if (attempt < 2) { this.scheduleGenerateFinalize(runId, 750, attempt + 1); return }
      const watch = this.watches.get(runId)
      const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
      this.unwatchGenerate(runId)
      this.finishRun(runId, {
        status: 'error',
        summary: 'The unit-test conversation ended without a result.',
        error: `The session finished without writing ${resultFile}.${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
      })
      return
    }
    try {
      const value = validateTestResult(readFileSync(resultFile, 'utf8'), { requireCounts: true, requireUnitDoc: true })
      const unitDocPath = resolveInside(run.project.directory, value.unitDoc)
      if (!existsSync(unitDocPath) || !statSync(unitDocPath).isFile()) {
        throw new Error(`The test document named in unitDoc does not exist: ${unitDocPath}`)
      }
      const testFiles = value.testFiles.map(file => {
        try { return resolveInside(run.project.directory, file) } catch { return file }
      })
      this.unwatchGenerate(runId)
      this.finishRun(runId, {
        status: value.status,
        command: value.command,
        tests: value.tests,
        testFiles,
        unitDoc: value.unitDoc.replace(/\\/g, '/'),
        unitDocPath,
        codeFlow: value.codeFlow,
        summary: value.summary,
        error: value.error,
        resultPath: resultFile,
      })
    } catch (error) {
      const watch = this.watches.get(runId)
      const response = watch?.agent ? this.lastAssistantText(watch.agent) : ''
      this.unwatchGenerate(runId)
      this.finishRun(runId, {
        status: 'error',
        summary: 'The unit-test conversation returned an invalid result.',
        error: `${errorMessage(error)}${response ? `\n\nLast assistant message:\n${tail(response, 3000)}` : ''}`,
      })
    }
  }

  lastAssistantText(agent) {
    try {
      const events = agent.session.snapshotEvents()
      for (let index = events.length - 1; index >= 0; index--) {
        const event = events[index]
        if (event.type !== 'assistant/message') continue
        const blocks = event.data?.message?.content
        if (!Array.isArray(blocks)) continue
        const text = blocks.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n').trim()
        if (text) return text
      }
    } catch { /* A diagnostic is best effort. */ }
    return ''
  }

  /* ---------------------------------------------------------------- direct verification */

  async verifyRun(run) {
    const directory = this.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    let worktree = null
    let command = ''
    let outcome = null
    let failure = null
    try {
      let cwd = run.project.directory
      if (run.pr) {
        worktree = await createPrWorktree({
          repo: run.project.repo, projectDir: run.project.directory, runId: run.id, pr: run.pr,
          stateDir: this.config.stateDir, ghPath: this.ghPath,
        })
        cwd = worktree.cwd
        run.worktreePath = worktree.worktreePath
        run.worktreeRoot = worktree.root
        run.worktreeRemoved = false
        run.pr = { ...run.pr, headSha: worktree.headSha }
        this.persist()
      }
      const detected = detectTestCommand(cwd)
      command = run.project.testCommand || detected?.command || ''
      if (!command) {
        throw new Error('No unit test command was configured or detected. Add scripts.test:unit or scripts.test to package.json, or set a test command in the Auto testing sidebar.')
      }
      run.command = command
      this.persist()
      const nodeModulesBin = join(cwd, 'node_modules', '.bin')
      const runtime = this.findRuntime()
      const env = withExtraPath(process.env, [nodeModulesBin, ...runtime.paths])
      const started = Date.now()
      const result = await this.runCommand(command, cwd, env, this.config.verifyTimeoutMs)
      const stdoutLog = join(directory, 'stdout.log')
      const stderrLog = join(directory, 'stderr.log')
      writeFileSync(stdoutLog, result.stdout, 'utf8')
      writeFileSync(stderrLog, result.stderr, 'utf8')
      if (result.spawnError) throw new Error(`The test process could not start: ${result.spawnError}`)
      const tests = parseTestCounts(`${result.stdout}\n${result.stderr}`)
      const noTests = !!tests && tests.total === 0
      const status = !result.timedOut && result.code === 0 && !(tests && tests.failed > 0) && !noTests ? 'passed' : 'failed'
      let error = ''
      if (result.timedOut) error = `The unit test command did not finish within ${Math.round(this.config.verifyTimeoutMs / 60_000)} minutes.`
      else if (noTests) error = 'The unit test command reported zero tests.'
      else if (status === 'failed' && !(tests && tests.failed > 0)) {
        error = `The unit test command exited with code ${result.code ?? 'unknown'}${result.signal ? ` (signal ${result.signal})` : ''}.`
      }
      const summary = result.timedOut ? 'The unit test command timed out.'
        : status === 'passed'
          ? (tests ? `Unit tests passed: ${tests.passed}/${tests.total} tests.` : 'The unit test command completed successfully.')
          : tests && tests.failed > 0
            ? `Unit tests failed: ${tests.failed} failed, ${tests.passed} passed.`
            : `The unit test command failed${result.code !== null ? ` with exit code ${result.code}` : ''}.`
      outcome = {
        status, command, tests, summary, error, testFiles: [], unitDoc: '', codeFlow: [],
        stdout: result.stdout, stderr: result.stderr, exitCode: result.code, signal: result.signal,
        timedOut: result.timedOut, durationMs: Date.now() - started, stdoutLog, stderrLog,
      }
    } catch (error) {
      failure = error
    } finally {
      if (worktree) {
        try {
          run.worktreeRemoved = await removeWorktree(worktree)
        } catch (error) {
          this.logger?.warn?.('auto-testing could not remove its PR worktree: %s', errorMessage(error))
        }
      }
    }
    if (this.stopped) return
    if (failure) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The unit test command could not run.',
        error: errorMessage(failure), command: command || run.command || '',
      })
      return
    }
    try {
      const validated = validateTestResult({
        status: outcome.status, command: outcome.command, tests: outcome.tests,
        testFiles: outcome.testFiles, unitDoc: outcome.unitDoc, summary: outcome.summary,
        error: outcome.error, codeFlow: outcome.codeFlow,
      })
      const resultPath = join(directory, 'result.json')
      writeFileSync(resultPath, `${JSON.stringify(validated, null, 2)}\n`, 'utf8')
      this.finishRun(run.id, {
        status: validated.status, command: validated.command, tests: validated.tests,
        testFiles: validated.testFiles, unitDoc: validated.unitDoc || null, unitDocPath: null,
        summary: validated.summary, error: validated.error, resultPath,
        exitCode: outcome.exitCode, timedOut: outcome.timedOut, durationMs: outcome.durationMs,
        stdoutTail: tail(outcome.stdout), stderrTail: tail(outcome.stderr),
        stdoutLogPath: outcome.stdoutLog, stderrLogPath: outcome.stderrLog,
        worktreeRemoved: worktree ? run.worktreeRemoved : false,
      })
    } catch (error) {
      this.finishRun(run.id, {
        status: 'error', summary: 'The unit test result could not be recorded.',
        error: errorMessage(error),
      })
    }
  }

  findRuntime() {
    const runtime = findRuntimePaths()
    this.runtime = runtime
    return runtime
  }

  runCommand(command, cwd, env, timeoutMs) {
    return new Promise((resolvePromise) => {
      const isWindows = process.platform === 'win32'
      const started = Date.now()
      const stdout = capture(LOG_CAPTURE)
      const stderr = capture(LOG_CAPTURE)
      let child
      let settled = false
      let timedOut = false
      let timer
      let hardTimer
      const finish = (result) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (hardTimer) clearTimeout(hardTimer)
        if (this.activeChild === child) this.activeChild = null
        resolvePromise({
          code: result.code ?? null, signal: result.signal ?? null, spawnError: result.spawnError ?? null,
          timedOut, stdout: stdout.read(), stderr: stderr.read(), durationMs: Date.now() - started,
        })
      }
      try {
        // Node builds the platform shell invocation and quotes the command correctly for cmd.exe.
        child = spawn(command, { cwd, env, shell: true, windowsHide: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (error) {
        resolvePromise({ code: null, signal: null, spawnError: errorMessage(error), timedOut: false, stdout: '', stderr: '', durationMs: 0 })
        return
      }
      this.activeChild = child
      child.stdout.on('data', chunk => stdout.append(String(chunk)))
      child.stderr.on('data', chunk => stderr.append(String(chunk)))
      child.on('error', error => finish({ spawnError: errorMessage(error) }))
      child.on('close', (code, signal) => finish({ code, signal }))
      timer = setTimeout(() => {
        timedOut = true
        killTree(child)
        hardTimer = setTimeout(() => finish({ code: null, signal: 'SIGKILL' }), 15_000)
        if (hardTimer.unref) hardTimer.unref()
      }, timeoutMs)
      if (timer.unref) timer.unref()
    })
  }

  /* ---------------------------------------------------------------- reports */

  reportMarkdown(run) {
    const lines = [
      `# Auto testing run ${run.id}`, '',
      `- Status: **${run.status}**`,
      `- Mode: ${run.mode === 'generate' ? 'generate unit tests in a new conversation' : 'run the unit-test command'}`,
      `- Trigger: ${run.trigger}`,
      `- Repository: ${run.project?.repo ?? ''}`,
      `- Directory: ${run.project?.directory ?? ''}`,
      `- Created: ${run.createdAt ?? ''}`,
      `- Started: ${run.startedAt ?? ''}`,
      `- Finished: ${run.finishedAt ?? ''}`,
    ]
    if (run.pr) {
      lines.push(`- Pull request: [#${run.pr.number}](${run.pr.url}) — \`${run.pr.headSha}\``)
      if (run.worktreePath) lines.push(`- PR worktree: \`${run.worktreePath}\`${run.worktreeRemoved ? ' (removed after the run)' : ''}`)
    }
    if (run.sessionId) lines.push(`- Conversation: \`${run.sessionId}\``)
    if (run.command) lines.push(`- Command: \`${run.command}\``)
    if (run.tests) lines.push(`- Tests: ${run.tests.passed} passed, ${run.tests.failed} failed, ${run.tests.total} total`)
    if (run.durationMs !== undefined) lines.push(`- Duration: ${Math.round(Number(run.durationMs) / 1000)}s`)
    if (run.exitCode !== null && run.exitCode !== undefined) lines.push(`- Exit code: ${run.exitCode}${run.timedOut ? ' (timed out)' : ''}`)
    lines.push('', '## Summary', '', run.summary || run.error || '(none)', '')
    if (run.error) lines.push('## Error', '', '```text', run.error, '```', '')
    if (run.codeFlow?.length) {
      lines.push('## Code flow', '')
      for (const step of run.codeFlow) lines.push(`- ${step}`)
      lines.push('')
    }
    if (run.testFiles?.length) {
      lines.push('## Test files', '')
      for (const file of run.testFiles) lines.push(`- \`${file}\``)
      lines.push('')
    }
    if (run.unitDoc) lines.push('## Unit test document', '', `- \`${run.unitDoc}\`${run.unitDocPath ? ` (${run.unitDocPath})` : ''}`, '')
    if (run.stdoutTail) lines.push('## Standard output (tail)', '', '```text', run.stdoutTail, '```', '')
    if (run.stderrTail) lines.push('## Standard error (tail)', '', '```text', run.stderrTail, '```', '')
    return `${lines.join('\n')}\n`
  }
}
