/** GitHub CLI location, authenticated read operations and PR normalization. */
import { execFile } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function isExecutable(file, platform) {
  try {
    if (!statSync(file).isFile()) return false
    if (platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch { return false }
}

/**
 * Find a real GitHub CLI executable. On Windows a plain `gh` on PATH may be a POSIX
 * shim (as created by superagent workers), so candidates are restricted to `gh.exe`.
 */
export function findGh({ env = process.env, platform = process.platform, home = homedir(), configured = '' } = {}) {
  const candidates = []
  if (typeof configured === 'string' && configured.trim()) candidates.push(configured.trim())
  if (env.AUTO_TESTING_GH) candidates.push(env.AUTO_TESTING_GH)
  const pathKey = Object.keys(env).find(name => name.toLowerCase() === 'path')
  const pathValue = pathKey ? env[pathKey] : ''
  const separator = platform === 'win32' ? ';' : ':'
  for (const directory of String(pathValue ?? '').split(separator).filter(Boolean)) {
    candidates.push(join(directory, platform === 'win32' ? 'gh.exe' : 'gh'))
  }
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    candidates.push(
      join(local, 'Programs', 'gh', 'bin', 'gh.exe'),
      join(env.ProgramFiles ?? 'C:/Program Files', 'GitHub CLI', 'gh.exe'),
      join(env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'GitHub CLI', 'gh.exe'),
    )
  } else {
    candidates.push('/usr/local/bin/gh', '/opt/homebrew/bin/gh', '/usr/bin/gh')
  }
  const seen = new Set()
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue
    seen.add(candidate)
    if (existsSync(candidate) && isExecutable(candidate, platform)) return candidate
  }
  return null
}

/**
 * Run a GitHub CLI command without a shell and return stdout.
 * @param {string} ghPath
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} [options]
 */
export function runGh(ghPath, args, { cwd, env = process.env, timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(ghPath, args, {
      cwd, env, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr ?? '').trim().split(/\r?\n/).slice(-5).join('\n')
        const message = detail || String(error.message || error)
        reject(new Error(`GitHub CLI failed: ${message}`))
        return
      }
      resolve(String(stdout ?? '').trim())
    })
  })
}

/** Normalize the JSON shape returned by `gh pr list`. */
export function normalizePr(value) {
  if (!value || typeof value !== 'object') throw new Error('GitHub returned an invalid pull request')
  const number = Number(value.number)
  if (!Number.isInteger(number) || number <= 0) throw new Error('GitHub returned a pull request without a valid number')
  if (typeof value.headRefOid !== 'string' || !value.headRefOid) throw new Error(`Pull request #${number} has no head commit`)
  return {
    number,
    title: typeof value.title === 'string' ? value.title : `PR #${number}`,
    url: typeof value.url === 'string' ? value.url : '',
    headSha: value.headRefOid,
    headRefName: typeof value.headRefName === 'string' ? value.headRefName : '',
    baseRefName: typeof value.baseRefName === 'string' ? value.baseRefName : '',
    isDraft: value.isDraft === true,
    author: typeof value.author === 'object' && value.author ? String(value.author.login ?? '') : String(value.author ?? ''),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
  }
}

/** List open pull requests for a repository. Drafts are included so every push is tested. */
export async function listOpenPrs(ghPath, repo, { timeoutMs = 30_000 } = {}) {
  const stdout = await runGh(ghPath, [
    'pr', 'list', '-R', repo, '--state', 'open', '--limit', '100',
    '--json', 'number,title,url,headRefOid,headRefName,baseRefName,isDraft,author,updatedAt',
  ], { timeoutMs })
  let rows
  try { rows = JSON.parse(stdout || '[]') } catch { throw new Error('GitHub CLI returned malformed PR JSON') }
  if (!Array.isArray(rows)) throw new Error('GitHub CLI returned an unexpected PR list')
  return rows.map(normalizePr)
}

/** List project-relative paths changed by one pull request, newest head first. */
export async function listPrFiles(ghPath, repo, number, { timeoutMs = 30_000 } = {}) {
  const stdout = await runGh(ghPath, [
    'pr', 'diff', String(number), '-R', repo, '--name-only',
  ], { timeoutMs })
  return [...new Set(String(stdout ?? '')
    .split(/\r?\n/)
    .map(line => line.trim().replaceAll('\\', '/').replace(/^\.\//, ''))
    .filter(Boolean))]
}

/** Read a token from the installed GitHub CLI; callers must never log or persist it. */
export async function getGhToken(ghPath, { timeoutMs = 15_000 } = {}) {
  try {
    const token = await runGh(ghPath, ['auth', 'token'], { timeoutMs })
    return token.trim() || undefined
  } catch { return undefined }
}
