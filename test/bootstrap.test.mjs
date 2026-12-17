import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createService,
  removeDirectory,
  tempDirectory,
} from '../test-support/helpers.mjs'
import {
  BOOTSTRAP_MARKER_PATH,
  bootstrapFieldEnv,
  validateBootstrapResult,
} from '../src/bootstrap.js'
import { buildBootstrapPrompt } from '../src/core.js'
import { isProductionSource, scanCodeFiles } from '../src/code-watch.js'
import { readTemporaryCredentials } from '../index.js'

const isWindows = process.platform === 'win32'
const scriptRelative = isWindows
  ? 'scripts/auto-testing/bootstrap.ps1'
  : 'scripts/auto-testing/bootstrap.sh'
const scriptShell = isWindows ? 'powershell' : 'bash'

function scriptFixture() {
  if (isWindows) {
    return [
      "param([string]$ProjectRoot = '')",
      "if (-not $ProjectRoot) { $ProjectRoot = (Get-Location).Path }",
      "$dir = Join-Path $ProjectRoot '.auto-testing'",
      'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
      "$password = [Environment]::GetEnvironmentVariable('AUTO_TESTING_BOOTSTRAP_PASSWORD')",
      'if ($password) { Write-Output "password=$password" }',
      "$counter = Join-Path $dir 'bootstrap-count.txt'",
      '$count = 0',
      'if (Test-Path $counter) { $count = [int](Get-Content $counter -Raw) }',
      'Set-Content -Path $counter -Value ($count + 1) -Encoding ASCII',
      "Set-Content -Path (Join-Path $dir 'bootstrap-ready.json') -Value '{\"ok\":true}' -Encoding UTF8",
    ].join('\n')
  }
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'project_root=""',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    '    --project-root) project_root="$2"; shift 2 ;;',
    '    *) shift ;;',
    '  esac',
    'done',
    'if [ -z "$project_root" ]; then project_root="$(pwd)"; fi',
    'marker_dir="$project_root/.auto-testing"',
    'mkdir -p "$marker_dir"',
    'if [ -n "${AUTO_TESTING_BOOTSTRAP_PASSWORD:-}" ]; then echo "password=$AUTO_TESTING_BOOTSTRAP_PASSWORD"; fi',
    'counter="$marker_dir/bootstrap-count.txt"',
    'count=0',
    'if [ -f "$counter" ]; then count=$(cat "$counter"); fi',
    'echo $((count + 1)) > "$counter"',
    'printf \'{"ok":true}\\n\' > "$marker_dir/bootstrap-ready.json"',
  ].join('\n')
}

function bootstrapResult({ loginRequired = true, script = scriptRelative } = {}) {
  return {
    version: 1,
    status: 'passed',
    summary: 'Generated a reusable local loader script.',
    error: '',
    script: { path: script, platform: process.platform, shell: scriptShell },
    login: loginRequired
      ? {
          required: true,
          description: 'Local test login',
          fields: [
            { id: 'username', label: 'Local username', secret: false },
            { id: 'password', label: 'Local password', secret: true },
          ],
        }
      : { required: false, description: '', fields: [] },
    notes: 'Local test account only.',
  }
}

async function prepareGeneration({ loginRequired = true } = {}) {
  const root = tempDirectory('auto-testing-bootstrap-')
  const { service, projectDir, stateDir } = createService({ root })
  const script = scriptFixture()
  const scriptFile = join(projectDir, ...scriptRelative.split('/'))
  mkdirSync(join(scriptFile, '..'), { recursive: true })
  writeFileSync(scriptFile, script, 'utf8')
  await service.saveProject({ directory: projectDir, prWatch: { enabled: false } })
  const project = service.getSelectedProject()
  const run = service.createRun({ mode: 'generate', type: 'bootstrap', trigger: 'sidebar' })
  run.status = 'running'
  run.startedAt = new Date().toISOString()
  service.state.activeRunId = run.id
  const directory = service.runDir(run.id)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'result.json'), JSON.stringify(bootstrapResult({ loginRequired })), 'utf8')
  service.persist()
  service.finalizeGenerate(run.id)
  const finished = (await service.waitForRun(run.id, { timeoutMs: 10_000 })).run
  return {
    root, service, projectDir, stateDir, projectId: project.id,
    project: service.findProject(project.id), run, finished, script,
  }
}

async function waitForVerify(service, minimum) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const runs = service.state.runs.filter(run => run.type === 'bootstrap' && run.mode === 'verify')
    if (runs.length >= minimum) {
      return (await service.waitForRun(runs[0].id, { timeoutMs: 10_000 })).run
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`Timed out waiting for bootstrap verification run ${minimum}`)
}

test('validateBootstrapResult accepts login metadata and rejects unsafe fields', () => {
  const parsed = validateBootstrapResult(bootstrapResult())
  assert.equal(parsed.status, 'passed')
  assert.equal(parsed.script.name, scriptShell === 'powershell' ? 'bootstrap.ps1' : 'bootstrap.sh')
  assert.equal(parsed.login.required, true)
  assert.equal(parsed.login.fields[0].env, bootstrapFieldEnv('username'))
  assert.equal(parsed.login.fields[1].env, bootstrapFieldEnv('password'))
  assert.equal(parsed.login.fields[1].secret, true)

  const raw = bootstrapResult()
  raw.script.path = '../outside.ps1'
  assert.throws(() => validateBootstrapResult(raw), /project-relative path/i)

  const dependency = bootstrapResult()
  dependency.script.path = 'node_modules/bootstrap.ps1'
  assert.throws(() => validateBootstrapResult(dependency), /dependency or build directory/i)

  const missing = bootstrapResult()
  delete missing.script
  assert.throws(() => validateBootstrapResult(missing), /script is required/i)

  const noFields = bootstrapResult()
  noFields.login = { required: true, fields: [] }
  assert.throws(() => validateBootstrapResult(noFields), /at least one field/i)

  const duplicate = bootstrapResult()
  duplicate.login.fields = [
    { id: 'username', label: 'One', env: 'AUTO_TESTING_BOOTSTRAP_USERNAME' },
    { id: 'username', label: 'Two', env: 'AUTO_TESTING_BOOTSTRAP_USERNAME' },
  ]
  assert.throws(() => validateBootstrapResult(duplicate), /duplicated/i)

  const badEnv = bootstrapResult()
  badEnv.login.fields[0].env = 'USERNAME'
  assert.throws(() => validateBootstrapResult(badEnv), /AUTO_TESTING_BOOTSTRAP_/i)
})

test('credentialFile accepts a UTF-8 BOM and rejects non-object files', () => {
  const directory = tempDirectory('auto-testing-bootstrap-credentials-')
  try {
    const file = join(directory, 'credentials.json')
    writeFileSync(file, `\uFEFF${JSON.stringify({ username: 'tester', password: 'secret' })}`, 'utf8')
    assert.deepEqual(readTemporaryCredentials(file), { username: 'tester', password: 'secret' })
    assert.equal(readTemporaryCredentials(''), null)

    const list = join(directory, 'list.json')
    writeFileSync(list, '["not", "an", "object"]', 'utf8')
    assert.throws(() => readTemporaryCredentials(list), /JSON object/i)

    const badValue = join(directory, 'bad-value.json')
    writeFileSync(badValue, '{"username": 1}', 'utf8')
    assert.throws(() => readTemporaryCredentials(badValue), /values must be strings/i)
  } finally {
    removeDirectory(directory)
  }
})

test('bootstrap prompt fixes the invocation contract and forbids global state residue', () => {
  const prompt = buildBootstrapPrompt({
    project: { name: 'Demo', repoUrl: '', directory: 'C:\\demo' },
    run: { id: 'bootgen-test' },
    stateDir: 'C:\\state',
    focus: 'Enable the local web login.',
    runtime: {},
    platform: 'win32',
  })
  assert.match(prompt, /powershell\.exe -NoProfile -ExecutionPolicy Bypass -File/)
  assert.match(prompt, /--project-root <project>/)
  assert.match(prompt, /AUTO_TESTING_BOOTSTRAP_USERNAME/)
  assert.match(prompt, /Do not leave permanent global state behind/)
  assert.match(prompt, /MAX_PATH/)
  assert.match(prompt, /UTF-8 without BOM/)
  assert.match(prompt, /TEMP.*TMP.*TMPDIR/)
  assert.match(prompt, /Do not perform the full install\/start\/login in this conversation/)
  assert.match(prompt, /Enable the local web login\./)

  const regeneration = buildBootstrapPrompt({
    project: {
      name: 'Demo', repoUrl: '', directory: 'C:\\demo',
      bootstrap: { script: { path: 'scripts/auto-testing/bootstrap.ps1' } },
    },
    run: { id: 'bootgen-test-2' },
    stateDir: 'C:\\state',
    runtime: {},
    platform: 'win32',
  })
  assert.match(regeneration, /Existing recorded loader script: scripts\/auto-testing\/bootstrap\.ps1/)
  assert.match(regeneration, /Regenerate the self-contained, idempotent bootstrap script in place/)
  assert.match(regeneration, /must be new unless it is the previously recorded loader script path/)
})

test('regeneration may replace the recorded loader script without tripping the source guard', async () => {
  const root = tempDirectory('auto-testing-bootstrap-regenerate-')
  const { service, projectDir } = createService({ root })
  try {
    const scriptFile = join(projectDir, ...scriptRelative.split('/'))
    mkdirSync(join(scriptFile, '..'), { recursive: true })
    writeFileSync(scriptFile, 'old bootstrap script', 'utf8')
    const sourceFile = join(projectDir, 'src', 'app.py')
    mkdirSync(join(sourceFile, '..'), { recursive: true })
    writeFileSync(sourceFile, 'print("unchanged")\n', 'utf8')
    await service.saveProject({ directory: projectDir, prWatch: { enabled: false } })
    const project = service.getSelectedProject()
    project.bootstrap.script = {
      name: isWindows ? 'bootstrap.ps1' : 'bootstrap.sh',
      path: scriptRelative, platform: process.platform, shell: scriptShell,
      hash: 'old-hash', size: 20, generatedAt: new Date().toISOString(),
    }
    project.bootstrap.status = 'ready'
    project.bootstrap.auto = true

    const run = service.createRun({ mode: 'generate', type: 'bootstrap', trigger: 'sidebar' })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    const before = Object.fromEntries(scanCodeFiles(projectDir)
      .filter(file => isProductionSource(file.path))
      .map(file => [file.path, file.hash]))
    run.sourceBeforePath = join(directory, 'source-before.json')
    writeFileSync(run.sourceBeforePath, `${JSON.stringify(before, null, 2)}\n`, 'utf8')
    writeFileSync(scriptFile, scriptFixture(), 'utf8')
    writeFileSync(join(directory, 'result.json'), JSON.stringify(bootstrapResult({ loginRequired: true })), 'utf8')
    service.persist()
    service.finalizeGenerate(run.id)
    const finished = (await service.waitForRun(run.id, { timeoutMs: 10_000 })).run

    assert.equal(finished.status, 'passed')
    const current = service.findProject(project.id)
    assert.equal(current.bootstrap.script.path, scriptRelative)
    assert.equal(current.bootstrap.status, 'awaiting_login')
    assert.notEqual(current.bootstrap.script.hash, 'old-hash')
    assert.equal(readFileSync(scriptFile, 'utf8'), scriptFixture())
  } finally {
    service.dispose()
    removeDirectory(root)
  }
})

test('project loader finalization stores a script asset and verify runs it with redacted credentials', async () => {
  const prepared = await prepareGeneration({ loginRequired: true })
  try {
    const { service, projectDir, stateDir, projectId, project, run, script } = prepared
    const secret = 'bootstrap-local-secret'
    assert.equal(run.status, 'passed')
    assert.equal(project.bootstrap.status, 'awaiting_login')
    assert.equal(project.bootstrap.auto, true)
    assert.equal(project.bootstrap.login.required, true)
    assert.equal(project.bootstrap.script.path, scriptRelative)
    assert.ok(project.bootstrap.script.hash)
    assert.ok(project.bootstrap.script.size > 0)
    assert.equal(project.bootstrap.lastRunId, run.id)

    const view = service.getBootstrap(projectId)
    assert.equal(view.bootstrap.status, 'awaiting_login')
    assert.equal(view.script.content, script)
    assert.equal(view.script.path, scriptRelative)
    assert.equal(service.bootstrapCredentials.size, 0)

    assert.throws(() => service.queueBootstrapExecute({ projectId }), /Credential/i)
    assert.equal(project.bootstrap.status, 'awaiting_login')

    const mapTriggers = []
    service.maybeQueueProjectMapAfterLoad = record => {
      mapTriggers.push(record?.id ?? null)
      return null
    }
    const queued = service.queueBootstrapExecute({
      projectId, credentials: { username: 'tester', password: secret, ignored: 'value' },
    })
    const finished = (await service.waitForRun(queued.id, { timeoutMs: 10_000 })).run
    assert.equal(finished.status, 'passed')
    assert.equal(finished.type, 'bootstrap')
    assert.equal(finished.mode, 'verify')
    assert.ok(finished.durationMs >= 0)
    assert.equal(service.bootstrapCredentials.size, 0)
    const current = service.findProject(projectId)
    assert.equal(current.bootstrap.status, 'ready')
    assert.equal(current.bootstrap.lastExitCode, 0)
    assert.equal(current.bootstrap.autoBlocked, false)
    assert.equal(current.bootstrap.login.required, true)
    assert.deepEqual(mapTriggers, [projectId])

    const marker = join(projectDir, ...BOOTSTRAP_MARKER_PATH.split('/'))
    assert.ok(existsSync(marker))
    assert.equal(readFileSync(join(projectDir, '.auto-testing', 'bootstrap-count.txt'), 'utf8').trim(), '1')
    assert.equal(service.getBootstrap(projectId).markerExists, true)

    assert.match(finished.stdoutTail, /password=\*\*\*/)
    assert.ok(!finished.stdoutTail.includes(secret))
    assert.ok(!readFileSync(finished.stdoutLogPath, 'utf8').includes(secret))
    assert.ok(!readFileSync(finished.resultPath, 'utf8').includes(secret))
    assert.ok(!JSON.stringify(service.getState()).includes(secret))
    assert.ok(!JSON.stringify(service.getBootstrap(projectId)).includes(secret))
    assert.ok(existsSync(join(stateDir, 'bootstrap', projectId)))
  } finally {
    prepared.service.dispose()
    removeDirectory(prepared.root)
  }
})

test('a loaded script is reused automatically after the checkout is removed and recreated', async () => {
  const prepared = await prepareGeneration({ loginRequired: false })
  try {
    const { service, projectDir, projectId } = prepared
    assert.equal(prepared.finished.status, 'passed')
    assert.equal(service.findProject(projectId).bootstrap.auto, true)
    assert.equal(service.findProject(projectId).bootstrap.script.path, scriptRelative)

    const first = await waitForVerify(service, 1)
    assert.equal(first.status, 'passed')
    assert.equal(first.trigger, 'auto')
    assert.equal(service.findProject(projectId).bootstrap.status, 'ready')
    assert.equal(readFileSync(join(projectDir, '.auto-testing', 'bootstrap-count.txt'), 'utf8').trim(), '1')

    removeDirectory(projectDir)
    service.checkBootstrapProjects()
    assert.equal(service.findProject(projectId).bootstrap.status, 'source_missing')
    mkdirSync(projectDir, { recursive: true })
    service.checkBootstrapProjects()
    assert.equal(service.findProject(projectId).bootstrap.status, 'script_ready')
    assert.ok(service.findProject(projectId).bootstrap.observedSourceAt)
    service.findProject(projectId).bootstrap.observedSourceAt = new Date(Date.now() - 4_000).toISOString()
    service.checkBootstrapProjects()

    const second = await waitForVerify(service, 2)
    assert.equal(second.status, 'passed')
    assert.equal(second.trigger, 'auto')
    assert.equal(service.findProject(projectId).bootstrap.status, 'ready')
    assert.equal(readFileSync(join(projectDir, '.auto-testing', 'bootstrap-count.txt'), 'utf8').trim(), '1')
    assert.ok(existsSync(join(projectDir, ...BOOTSTRAP_MARKER_PATH.split('/'))))
  } finally {
    prepared.service.dispose()
    removeDirectory(prepared.root)
  }
})

test('loader runs settle when the script exits even if its service keeps inherited pipes open', async () => {
  const root = tempDirectory('auto-testing-bootstrap-detach-')
  const { service } = createService({ root })
  const launcher = join(root, 'launch.mjs')
  const pidFile = join(root, 'grandchild.pid')
  writeFileSync(launcher, [
    "import { spawn } from 'node:child_process'",
    "import { writeFileSync } from 'node:fs'",
    "const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], {",
    "  stdio: ['ignore', 'inherit', 'inherit'],",
    '})',
    `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid))`,
    'process.exit(0)',
  ].join('\n'), 'utf8')
  try {
    const started = Date.now()
    const result = await service.runCommand(process.execPath, root, process.env, 20_000, {
      args: [launcher], resolveOnExit: true,
    })
    const elapsed = Date.now() - started
    assert.equal(result.code, 0)
    assert.equal(result.timedOut, false)
    assert.ok(elapsed < 5000, `the loader waited ${elapsed}ms for its detached service`)
  } finally {
    if (existsSync(pidFile)) {
      const pid = Number(readFileSync(pidFile, 'utf8'))
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 'SIGKILL') } catch { /* The grandchild may already have exited. */ }
      }
    }
    service.dispose()
    removeDirectory(root)
  }
})
