/** Read-only PR checkout support: fetch a pull request head and add a detached worktree. */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, relative, isAbsolute, resolve } from 'node:path'
import { getGhToken } from './gh.js'

function gitEnvironment(source = process.env) {
  const env = { ...source }
  for (const key of Object.keys(env)) {
    if (key.startsWith('GIT_CONFIG_')) delete env[key]
  }
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_PAGER = 'cat'
  env.GIT_OPTIONAL_LOCKS = '0'
  return env
}

/**
 * Run git without a shell. The worker profile may inject GIT_CONFIG_GLOBAL pointing at a
 * superagent helper; these commands intentionally use the repository's own setup and an
 * explicit GitHub token instead.
 */
export function runGit(args, { cwd, env = process.env, timeoutMs = 180_000, trim = true } = {}) {
  return new Promise((resolvePromise, reject) => {
    execFile('git', args, {
      cwd, env: gitEnvironment(env), timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr ?? '').trim().split(/\r?\n/).slice(-8).join('\n')
        reject(new Error(`git ${gitCommandName(args)} failed: ${detail || String(error.message || error)}`))
        return
      }
      const value = String(stdout ?? '')
      resolvePromise(trim ? value.trim() : value)
    })
  })
}

function gitCommandName(args) {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '-C' || arg === '-c' || arg === '--git-dir' || arg === '--work-tree') { index++; continue }
    if (arg.startsWith('-')) continue
    return arg
  }
  return 'command'
}

function networkArgs(token, sslBackend) {
  const args = ['-c', `http.sslBackend=${sslBackend}`]
  if (sslBackend === 'schannel') args.push('-c', 'http.schannelCheckRevoke=false')
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64')
    args.push('-c', `http.https://github.com/.extraheader=Authorization: Basic ${basic}`)
  }
  return args
}

async function fetchPullRef(root, repo, pr, ghPath) {
  const ref = `refs/auto-testing/pr/${pr.number}`
  const target = `+refs/pull/${pr.number}/head:${ref}`
  const token = ghPath ? await getGhToken(ghPath) : undefined
  const url = `https://github.com/${repo}.git`
  const fetchArgs = ['fetch', '--no-tags', '--force', url, target]
  try {
    await runGit(['-C', root, ...networkArgs(token, 'openssl'), ...fetchArgs])
  } catch (firstError) {
    const text = String(firstError?.message ?? firstError)
    if (!/(ssl|certificate|schannel|tls|secure)/i.test(text)) throw firstError
    // Some Windows Git installations have no usable CA store for OpenSSL but do have Schannel.
    await runGit(['-C', root, ...networkArgs(token, 'schannel'), ...fetchArgs])
  }
  const sha = await runGit(['-C', root, 'rev-parse', ref], { timeoutMs: 30_000 })
  if (pr.headSha && sha !== pr.headSha) {
    throw new Error(`Pull request #${pr.number} moved from ${pr.headSha.slice(0, 10)} to ${sha.slice(0, 10)} while it was being checked out; the next check will run the new head`)
  }
  return sha
}

/**
 * Fetch a PR head from GitHub and create a clean detached worktree for it.
 * The project directory may be a subdirectory of its repository; the returned cwd mirrors it.
 */
export async function createPrWorktree({ repo, projectDir, runId, pr, stateDir, ghPath }) {
  let root
  root = await runGit(['-C', projectDir, 'rev-parse', '--show-toplevel'], { timeoutMs: 30_000 })
  root = resolve(root)
  const relativeProject = relative(root, resolve(projectDir))
  if (relativeProject.startsWith('..') || isAbsolute(relativeProject)) throw new Error('The local directory is not inside its git repository')
  const sha = await fetchPullRef(root, repo, pr, ghPath)
  const worktrees = join(stateDir, 'worktrees')
  const worktreePath = join(worktrees, runId)
  if (existsSync(worktreePath)) throw new Error(`A worktree already exists at ${worktreePath}`)
  mkdirSync(dirname(worktreePath), { recursive: true })
  await runGit(['-C', root, 'worktree', 'add', '--detach', worktreePath, sha])
  return {
    root,
    worktreePath,
    cwd: relativeProject ? join(worktreePath, relativeProject) : worktreePath,
    headSha: sha,
  }
}

/** Remove a worktree created for a PR run. Directory junctions are never created, so removal is contained. */
export async function removeWorktree({ root, worktreePath }) {
  if (!root || !worktreePath) return false
  try {
    await runGit(['-C', root, 'worktree', 'remove', '--force', worktreePath], { timeoutMs: 60_000 })
    return true
  } catch {
    await runGit(['-C', root, 'worktree', 'prune'], { timeoutMs: 60_000 }).catch(() => {})
    return false
  }
}
