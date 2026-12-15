/** Small JSON state store with atomic replacement and recovery of a corrupt file. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { emptyState, RUN_LIMIT } from './core.js'

/** Read JSON, returning the fallback only when the file does not exist. */
export function readJsonFile(file, fallback) {
  if (!existsSync(file)) return fallback
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** Write pretty JSON through a sibling temporary file, then replace the target. */
export function writeJsonFile(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    renameSync(temporary, file)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

function sanitizeRunList(runs, activeRunId) {
  if (!Array.isArray(runs)) return []
  const kept = runs.filter(run => run && typeof run === 'object' && typeof run.id === 'string')
  if (kept.length <= RUN_LIMIT) return kept
  const active = kept.find(run => run.id === activeRunId)
  const cut = kept.slice(0, RUN_LIMIT)
  if (active && !cut.includes(active)) cut[cut.length - 1] = active
  return cut
}

/** Coerce a loaded state document into the shape this version expects. */
export function sanitizeState(value) {
  const base = emptyState()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base
  const docs = { ...base, ...value }
  if (!docs.project || typeof docs.project !== 'object') docs.project = base.project
  docs.project.prWatch = { ...base.project.prWatch, ...(docs.project.prWatch && typeof docs.project.prWatch === 'object' ? docs.project.prWatch : {}) }
  if (!docs.pr || typeof docs.pr !== 'object') docs.pr = base.pr
  docs.pr.seen = docs.pr.seen && typeof docs.pr.seen === 'object' && !Array.isArray(docs.pr.seen) ? docs.pr.seen : {}
  docs.runs = sanitizeRunList(docs.runs, docs.activeRunId)
  if (typeof docs.activeRunId !== 'string') docs.activeRunId = null
  return docs
}

export class StateStore {
  /**
   * @param {string} stateDir directory holding state.json and run artifacts
   * @param {{ logger?: { warn?: (message: string, ...args: unknown[]) => void } }} [options]
   */
  constructor(stateDir, { logger } = {}) {
    this.stateDir = stateDir
    this.file = join(stateDir, 'state.json')
    this.logger = logger
    mkdirSync(stateDir, { recursive: true })
    this.state = this.load()
  }

  load() {
    try {
      const value = readJsonFile(this.file, undefined)
      if (value === undefined) return emptyState()
      return sanitizeState(value)
    } catch (error) {
      const backup = `${this.file}.corrupt-${Date.now()}.json`
      try { copyFileSync(this.file, backup) } catch { /* The original file may have disappeared. */ }
      this.logger?.warn?.('auto-testing could not read %s; starting with empty state (%s)', this.file, String(error))
      return emptyState()
    }
  }

  save() {
    const normalized = sanitizeState(this.state)
    // Keep the same object so callers holding the state reference see later mutations.
    for (const key of Object.keys(this.state)) delete this.state[key]
    Object.assign(this.state, normalized)
    writeJsonFile(this.file, this.state)
  }

  get() {
    return this.state
  }
}
