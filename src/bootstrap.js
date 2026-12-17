import { basename, join } from 'node:path'

export const BOOTSTRAP_MARKER_PATH = '.auto-testing/bootstrap-ready.json'
export const BOOTSTRAP_ENV_PREFIX = 'AUTO_TESTING_BOOTSTRAP_'
export const BOOTSTRAP_STATUSES = [
  'not_loaded', 'generating', 'script_ready', 'awaiting_login', 'running', 'ready', 'failed', 'source_missing',
]
export const BOOTSTRAP_PLATFORMS = ['win32', 'linux', 'darwin']
export const BOOTSTRAP_SHELLS = ['powershell', 'bash', 'sh']
const DENIED_SCRIPT_DIRS = new Set([
  '.git', 'node_modules', '.venv', 'venv', 'env', '__pycache__', 'dist', 'build', 'out',
  'target', 'vendor', 'coverage', '.next', '.nuxt', '.cache',
])

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

function text(value, label, maxLength, { required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${label} is required`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const normalized = value.trim()
  if (required && !normalized) throw new Error(`${label} is required`)
  if (normalized.length > maxLength) throw new Error(`${label} is limited to ${maxLength} characters`)
  if (normalized.includes('\0')) throw new Error(`${label} contains an invalid character`)
  return normalized
}

function timestamp(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function normalizeScriptPath(value, label = 'script.path') {
  const file = text(value, label, 1000)
  if (/^[A-Za-z]:/.test(file) || file.startsWith('/') || file.split(/[\\/]/).includes('..')) {
    throw new Error(`${label} must be a project-relative path without ".."`)
  }
  const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalized) throw new Error(`${label} is required`)
  const parts = normalized.split('/')
  if (parts.some(part => DENIED_SCRIPT_DIRS.has(part))) {
    throw new Error(`${label} must not point inside a dependency or build directory`)
  }
  return normalized
}

export function bootstrapFieldEnv(id) {
  const normalized = String(id).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return `${BOOTSTRAP_ENV_PREFIX}${normalized}`
}

function normalizeLoginFields(value, { strict = true } = {}) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    if (strict) throw new Error('login.fields must be an array')
    return []
  }
  if (value.length > 12) {
    if (strict) throw new Error('login.fields is limited to 12 fields')
    return value.slice(0, 12).map(() => null).filter(Boolean)
  }
  const ids = new Set()
  const envs = new Set()
  const fields = []
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index]
    try {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('must be an object')
      const id = text(item.id, `login.fields[${index}].id`, 60)
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,59}$/.test(id)) {
        throw new Error('must start with a letter and contain only letters, digits, "_" or "-"')
      }
      if (ids.has(id)) throw new Error(`is duplicated: ${id}`)
      const label = text(item.label, `login.fields[${index}].label`, 120, { required: false }) || id
      const env = item.env === undefined ? bootstrapFieldEnv(id) : text(item.env, `login.fields[${index}].env`, 120)
      if (!env.startsWith(BOOTSTRAP_ENV_PREFIX) || !/^AUTO_TESTING_BOOTSTRAP_[A-Z0-9_]+$/.test(env)) {
        throw new Error('must use the AUTO_TESTING_BOOTSTRAP_ prefix and uppercase letters/digits/underscores')
      }
      if (envs.has(env)) throw new Error(`is duplicated: ${env}`)
      ids.add(id)
      envs.add(env)
      fields.push({
        id,
        label,
        secret: item.secret === true,
        env,
      })
    } catch (error) {
      if (strict) throw new Error(`login.fields[${index}] ${message(error)}`)
    }
  }
  return fields
}

function normalizeLogin(value, { strict = true } = {}) {
  if (value === undefined || value === null) return { required: false, description: '', fields: [] }
  if (typeof value !== 'object' || Array.isArray(value)) {
    if (strict) throw new Error('login must be an object')
    return { required: false, description: '', fields: [] }
  }
  const required = value.required === true
  const fields = normalizeLoginFields(value.fields, { strict })
  if (strict && required && !fields.length) throw new Error('login.fields must declare at least one field when login.required is true')
  return {
    required: required && fields.length > 0,
    description: text(value.description, 'login.description', 1000, { required: false }),
    fields,
  }
}

export function emptyBootstrapState() {
  return {
    status: 'not_loaded',
    script: null,
    login: { required: false, description: '', fields: [] },
    auto: false,
    autoBlocked: false,
    lastRunId: null,
    lastRunMode: null,
    lastRunAt: null,
    lastGeneratedAt: null,
    lastReadyAt: null,
    lastExitCode: null,
    lastError: '',
    lastSummary: '',
    notes: '',
    observedSourceAt: null,
  }
}

function normalizeScript(value, { strict = true } = {}) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) {
    if (strict) throw new Error('script must be an object')
    return null
  }
  try {
    const path = normalizeScriptPath(value.path)
    const platform = text(value.platform, 'script.platform', 20)
    if (!BOOTSTRAP_PLATFORMS.includes(platform)) {
      throw new Error(`script.platform must be one of: ${BOOTSTRAP_PLATFORMS.join(', ')}`)
    }
    const shell = text(value.shell, 'script.shell', 20)
    if (!BOOTSTRAP_SHELLS.includes(shell)) {
      throw new Error(`script.shell must be one of: ${BOOTSTRAP_SHELLS.join(', ')}`)
    }
    const extension = path.toLowerCase().split('.').at(-1)
    if (shell === 'powershell' && extension !== 'ps1') throw new Error('script.path must end in .ps1 for powershell')
    if ((shell === 'bash' || shell === 'sh') && extension !== 'sh') throw new Error('script.path must end in .sh for bash or sh')
    const hash = text(value.hash, 'script.hash', 128, { required: false })
    const size = value.size === undefined ? null : value.size
    if (size !== null && (!Number.isInteger(size) || size < 0)) throw new Error('script.size must be a non-negative integer')
    return {
      name: basename(path),
      path,
      platform,
      shell,
      hash,
      size,
      generatedAt: timestamp(value.generatedAt),
    }
  } catch (error) {
    if (strict) throw error
    return null
  }
}

/**
 * Validate the structured result written by the bootstrap conversation.
 * The script is only a path here; the runner resolves and stores its contents.
 */
export function validateBootstrapResult(input) {
  let value = input
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { throw new Error('The bootstrap result is not valid JSON') }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The bootstrap result must be an object')
  if (value.version !== 1) throw new Error('The bootstrap result version must be 1')
  const status = text(value.status, 'status', 20)
  if (!['passed', 'failed'].includes(status)) throw new Error('status must be passed or failed')
  const summary = text(value.summary, 'summary', 4000)
  const error = text(value.error, 'error', 8000, { required: false })
  const script = normalizeScript(value.script, { strict: status === 'passed' })
  if (status === 'passed' && !script) throw new Error('script is required for a passed bootstrap result')
  const login = normalizeLogin(value.login, { strict: status === 'passed' })
  const notes = text(value.notes, 'notes', 4000, { required: false })
  return {
    version: 1,
    status,
    summary,
    error: status === 'failed' && !error ? summary : error,
    script,
    login,
    notes,
  }
}

export function sanitizeBootstrapState(value) {
  const base = emptyBootstrapState()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base
  const script = normalizeScript(value.script, { strict: false })
  const login = normalizeLogin(value.login, { strict: false })
  let status = typeof value.status === 'string' && BOOTSTRAP_STATUSES.includes(value.status)
    ? value.status
    : 'not_loaded'
  if (!script && ['script_ready', 'awaiting_login', 'running', 'ready'].includes(status)) status = 'not_loaded'
  if (status === 'awaiting_login' && !(login.required && login.fields.length)) status = script ? 'script_ready' : 'not_loaded'
  return {
    status,
    script,
    login,
    auto: value.auto === true,
    autoBlocked: value.autoBlocked === true,
    lastRunId: typeof value.lastRunId === 'string' && value.lastRunId ? value.lastRunId.slice(0, 200) : null,
    lastRunMode: ['generate', 'verify'].includes(value.lastRunMode) ? value.lastRunMode : null,
    lastRunAt: timestamp(value.lastRunAt),
    lastGeneratedAt: timestamp(value.lastGeneratedAt),
    lastReadyAt: timestamp(value.lastReadyAt),
    lastExitCode: Number.isInteger(value.lastExitCode) ? value.lastExitCode : null,
    lastError: typeof value.lastError === 'string' ? value.lastError.slice(0, 8000) : '',
    lastSummary: typeof value.lastSummary === 'string' ? value.lastSummary.slice(0, 4000) : '',
    notes: typeof value.notes === 'string' ? value.notes.slice(0, 4000) : '',
    observedSourceAt: timestamp(value.observedSourceAt),
  }
}

export function bootstrapScriptStatePath(stateDir, projectId, scriptName) {
  const safeProject = String(projectId ?? '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)
  const safeName = basename(String(scriptName ?? 'bootstrap.ps1')).replace(/[^A-Za-z0-9._-]/g, '_')
  return join(stateDir, 'bootstrap', safeProject, safeName || 'bootstrap.ps1')
}

export function bootstrapCredentialsEnv(login, credentials) {
  const env = {}
  const secrets = []
  if (!login?.required) return { env, secrets }
  if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) {
    throw new Error(`This script requires credentials: ${login.fields.map(field => field.label).join(', ')}`)
  }
  for (const field of login.fields) {
    const value = credentials[field.id]
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error(`Credential ${field.label || field.id} is required`)
    }
    env[field.env] = value
    if (field.secret) secrets.push(value)
  }
  return { env, secrets }
}

export function redactBootstrapSecrets(value, secrets) {
  let output = String(value ?? '')
  for (const secret of secrets ?? []) {
    if (typeof secret !== 'string' || !secret) continue
    output = output.split(secret).join('***')
  }
  return output
}
