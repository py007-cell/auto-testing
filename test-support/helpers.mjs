/** Shared test support: temporary project/state directories and a configured AutoTesting service. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateStore } from '../src/store.js'
import { AutoTesting } from '../src/runner.js'

export function tempDirectory(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function removeDirectory(directory) {
  rmSync(directory, { recursive: true, force: true })
}

/** Build a shell command that runs a JavaScript snippet with the Node executable running the tests. */
export function nodeCommand(script, exitCode = 0) {
  const exit = exitCode ? `; process.exitCode = ${exitCode}` : ''
  return `"${process.execPath}" -e "${script}${exit}"`
}

/**
 * Create a service with an isolated state directory and an empty project directory.
 * `serviceClass` lets a test substitute the executor while keeping the real queue logic.
 */
export function createService({ root, ctx = {}, serviceClass = AutoTesting, ...overrides } = {}) {
  const stateDir = join(root, 'state')
  const projectDir = join(root, 'project')
  mkdirSync(projectDir, { recursive: true })
  const store = new StateStore(stateDir)
  const config = {
    stateDir,
    ghPath: '',
    generateTimeoutMs: 60_000,
    verifyTimeoutMs: 30_000,
    runLimit: 60,
    projectMapAuto: false,
    ...overrides,
  }
  const service = new serviceClass({ ctx, store, config, logger: {} })
  return { service, store, stateDir, projectDir, config }
}

export async function configureProject(service, {
  directory, testCommand = '', integrationCommand = '', repo = 'owner/name', coverage,
  apiE2eCommand = '', apiE2eRequiredEnv, browserE2eCommand = '', benchmarkCommand = '',
} = {}) {
  await service.saveProject({
    repo,
    directory,
    testCommand,
    integrationCommand,
    apiE2eCommand,
    ...(apiE2eRequiredEnv === undefined ? {} : { apiE2eRequiredEnv }),
    browserE2eCommand,
    benchmarkCommand,
    ...(coverage === undefined ? {} : { coverage }),
    prWatch: { enabled: false },
  })
}

/** Queue one direct verification and wait for it to finish. */
export async function verifyOnce(service, timeoutMs = 20_000) {
  const queued = service.queueVerify({ trigger: 'chat' })
  const waited = await service.waitForRun(queued.id, { timeoutMs })
  return waited.run
}
