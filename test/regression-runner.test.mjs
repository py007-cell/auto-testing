import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  configureProject,
  createService,
  nodeCommand,
  removeDirectory,
  tempDirectory,
} from '../test-support/helpers.mjs'

async function configureRegression(service, projectDir, overrides = {}) {
  await service.saveProject({
    repo: '',
    directory: projectDir,
    testCommand: '',
    prWatch: { enabled: false },
    regression: {
      enabled: true,
      replayCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      fixtureDirs: ['fixtures'],
      manifest: 'regression.manifest.json',
      runOnPr: false,
      ...overrides,
    },
  })
}

async function waitFor(service, runId) {
  return (await service.waitForRun(runId, { timeoutMs: 20_000 })).run
}

function initGitProject(directory) {
  const run = args => execFileSync('git', args, { cwd: directory, stdio: 'ignore' })
  run(['init', '-q'])
  run(['config', 'user.email', 'auto-testing@example.invalid'])
  run(['config', 'user.name', 'Auto Testing'])
  run(['config', 'core.autocrlf', 'false'])
  run(['add', '.'])
  run(['commit', '-q', '-m', 'initial'])
}

test('saving a project auto-detects explicit snapshot scripts as an enabled regression suite', async () => {
  const root = tempDirectory('auto-testing-regression-save-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'snapshots'))
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({
      scripts: {
        test: 'node --test',
        'test:snapshot': 'vitest run --config vitest.snapshot.config.ts',
        'test:snapshot:record': 'node record.js',
      },
    }))
    await service.saveProject({ repo: '', directory: projectDir, testCommand: '', prWatch: { enabled: false } })
    const project = service.getSelectedProject()
    assert.equal(project.regression.enabled, true)
    assert.equal(project.regression.replayCommand, 'vitest run --config vitest.snapshot.config.ts')
    assert.equal(project.regression.recordCommand, 'node record.js')
    assert.deepEqual(project.regression.fixtureDirs, ['snapshots'])

    const state = service.getState()
    assert.equal(state.capabilities.regression, true)
    assert.equal(state.project.regression.enabled, true)
    assert.equal(state.project.regressionState.verifiedAt, null)
  } finally {
    removeDirectory(root)
  }
})

test('regression verification runs the replay command, records evidence, and verifies the full suite', async () => {
  const root = tempDirectory('auto-testing-regression-verify-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    await configureRegression(service, projectDir)
    const queued = service.queueRegressionVerify({ trigger: 'sidebar' })
    const run = await waitFor(service, queued.id)

    assert.equal(run.status, 'passed')
    assert.equal(run.type, 'regression')
    assert.equal(run.mode, 'verify')
    assert.deepEqual(run.tests, { passed: 1, failed: 0, total: 1 })
    assert.equal(run.regression.full, true)
    assert.equal(run.regression.auditMode, 'fixtures-only')
    assert.deepEqual(run.regression.selected, [])
    assert.deepEqual(run.regression.fixtureChanges, [])
    assert.equal(service.getSelectedProject().regressionState.verifiedAt !== null, true)
    assert.equal(service.getSelectedProject().regressionState.verifiedCommand, service.getSelectedProject().regression.replayCommand)
    const persisted = JSON.parse(await import('node:fs').then(fs => fs.promises.readFile(run.resultPath, 'utf8')))
    assert.equal(persisted.status, 'passed')
    assert.equal(persisted.regression.auditMode, 'fixtures-only')
    const report = await import('node:fs').then(fs => fs.promises.readFile(run.reportPath, 'utf8'))
    assert.match(report, /Suite type: regression/)
    assert.match(report, /## Regression scope/)
  } finally {
    removeDirectory(root)
  }
})

test('regression replay fails when it changes a project file, and clears verification state', async () => {
  const root = tempDirectory('auto-testing-regression-readonly-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    writeFileSync(join(projectDir, 'fixtures', 'seed.txt'), 'one\n')
    await configureRegression(service, projectDir, {
      replayCommand: nodeCommand([
        "require('node:fs').writeFileSync('fixtures/seed.txt','two')",
        "console.log('# tests 1')",
        "console.log('# pass 1')",
        "console.log('# fail 0')",
      ].join(';'), 0),
    })
    const queued = service.queueRegressionVerify({ trigger: 'sidebar' })
    const run = await waitFor(service, queued.id)

    assert.equal(run.status, 'failed')
    assert.match(run.error, /replay changed project files/i)
    assert.equal(run.regression.full, true)
    assert.equal(run.regression.unexpectedChanges.length, 1)
    assert.equal(run.regression.unexpectedChanges[0].path, 'fixtures/seed.txt')
    assert.equal(service.getSelectedProject().regressionState.verifiedAt, null)
  } finally {
    removeDirectory(root)
  }
})

test('git-backed replay catches changes outside fixture directories as well', async () => {
  const root = tempDirectory('auto-testing-regression-git-audit-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    mkdirSync(join(projectDir, 'src'))
    writeFileSync(join(projectDir, 'fixtures', 'seed.txt'), 'one\n')
    writeFileSync(join(projectDir, 'src', 'app.js'), 'export const value = 1\n')
    initGitProject(projectDir)
    await configureRegression(service, projectDir, {
      replayCommand: nodeCommand([
        "require('node:fs').writeFileSync('src/app.js','export const value = 2\\n')",
        "console.log('# tests 1')",
        "console.log('# pass 1')",
        "console.log('# fail 0')",
      ].join(';'), 0),
    })
    const queued = service.queueRegressionVerify({ trigger: 'sidebar' })
    const run = await waitFor(service, queued.id)
    assert.equal(run.status, 'failed')
    assert.equal(run.regression.auditMode, 'git')
    assert.deepEqual(run.regression.unexpectedChanges, [{ path: 'src/app.js', status: 'modified' }])
    assert.match(run.error, /read-only/i)
  } finally {
    removeDirectory(root)
  }
})

test('recording requires confirmation, changes only fixture directories and clears the verified baseline', async () => {
  const root = tempDirectory('auto-testing-regression-record-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    await configureRegression(service, projectDir, {
      recordCommand: nodeCommand("require('node:fs').writeFileSync('fixtures/recorded.txt','hello')", 0),
    })
    const first = service.queueRegressionVerify({ trigger: 'sidebar' })
    assert.equal((await waitFor(service, first.id)).status, 'passed')
    const verified = service.getSelectedProject()
    assert.ok(verified.regressionState.verifiedAt)

    assert.throws(() => service.queueRegressionMaintenance({ mode: 'record' }), /explicit confirmation/i)
    assert.throws(
      () => service.queueRegressionMaintenance({ mode: 'record', trigger: 'pr', confirm: true }),
      /only available/i,
    )
    assert.throws(
      () => service.queueRegressionMaintenance({ mode: 'refresh', trigger: 'sidebar', confirm: false }),
      /explicit confirmation/i,
    )

    const queued = service.queueRegressionMaintenance({ mode: 'record', trigger: 'sidebar', confirm: true })
    const run = await waitFor(service, queued.id)
    assert.equal(run.status, 'passed')
    assert.equal(run.type, 'regression')
    assert.equal(run.mode, 'record')
    assert.equal(run.regression.commandKind, 'record')
    assert.deepEqual(run.regression.fixtureChanges, [{ path: 'fixtures/recorded.txt', status: 'added' }])
    assert.deepEqual(run.regression.unexpectedChanges, [])
    assert.equal(service.getSelectedProject().regressionState.verifiedAt, null)
  } finally {
    removeDirectory(root)
  }
})

test('a successful regression generation can install auto-detected or returned suite settings', async () => {
  const root = tempDirectory('auto-testing-regression-generate-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir, testCommand: '' })
    mkdirSync(join(projectDir, 'docs', 'testing'), { recursive: true })
    writeFileSync(join(projectDir, 'docs', 'testing', 'regression-tests.md'), '# regression\n')
    mkdirSync(join(projectDir, 'tests', 'regression'), { recursive: true })
    const run = service.createRun({ mode: 'generate', type: 'regression', trigger: 'chat', focus: 'login' })
    run.status = 'running'
    service.state.activeRunId = run.id
    const directory = service.runDir(run.id)
    mkdirSync(directory, { recursive: true })
    service.persist()
    writeFileSync(join(directory, 'result.json'), JSON.stringify({
      status: 'passed',
      command: 'node --test tests/regression',
      tests: { passed: 1, failed: 0, total: 1 },
      testFiles: ['tests/regression/smoke.test.mjs'],
      unitDoc: 'docs/testing/regression-tests.md',
      summary: 'regression suite ready',
      codeFlow: [],
      error: '',
      regression: {
        enabled: true,
        replayCommand: 'node --test tests/regression',
        selectCommand: 'node --test {tests}',
        fixtureDirs: ['tests/regression/fixtures'],
        manifest: 'regression.manifest.json',
        runOnPr: true,
      },
    }))

    service.finalizeGenerate(run.id)

    assert.equal(run.status, 'passed')
    const project = service.getSelectedProject()
    assert.equal(project.regression.enabled, true)
    assert.equal(project.regression.replayCommand, 'node --test tests/regression')
    assert.equal(project.regression.selectCommand, 'node --test {tests}')
    assert.deepEqual(project.regression.fixtureDirs, ['tests/regression/fixtures'])
    assert.equal(project.regressionState.lastMode, 'generate')
    assert.equal(project.regressionState.lastStatus, 'passed')
  } finally {
    removeDirectory(root)
  }
})

test('PR checks queue unit and regression verification runs for each new head', async () => {
  const root = tempDirectory('auto-testing-regression-pr-')
  try {
    const fakeGh = join(root, 'fake-gh')
    mkdirSync(fakeGh, { recursive: true })
    writeFileSync(join(fakeGh, 'pr'), [
      "const fs = require('node:fs')",
      "process.stdout.write(fs.readFileSync(require('node:path').join(__dirname, 'prs.json'), 'utf8'))",
    ].join('\n'))
    const prs = [{ number: 1, title: 'PR 1', url: 'https://github.com/owner/name/pull/1', headRefOid: 'a', headRefName: 'x', baseRefName: 'main', isDraft: false, author: { login: 'dev' } }]
    writeFileSync(join(fakeGh, 'prs.json'), JSON.stringify(prs))
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    await service.saveProject({
      repo: 'owner/name',
      directory: projectDir,
      testCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
      prWatch: { enabled: false },
      regression: {
        enabled: true,
        replayCommand: nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0),
        fixtureDirs: ['fixtures'],
        runOnPr: true,
      },
    })
    const executed = []
    service.execute = async run => { executed.push(run.id) }
    service.ghPath = process.execPath
    const previous = process.cwd()
    process.chdir(fakeGh)
    try {
      await service.checkPrs('manual')
      const row = JSON.parse(JSON.stringify(prs))
      row[0].headRefOid = 'b'
      writeFileSync(join(fakeGh, 'prs.json'), JSON.stringify(row))
      const changed = await service.checkPrs('timer')
      assert.equal(changed.newRunIds.length, 2)
      assert.deepEqual(changed.newRunIds.map(id => service.getRun(id).type ?? 'unit'), ['unit', 'regression'])
      assert.equal(service.getRun(changed.newRunIds[1]).pr.headSha, 'b')
    } finally {
      process.chdir(previous)
    }
  } finally {
    removeDirectory(root)
  }
})

test('PR regression runs full first, then selects affected tests after that full baseline passes', async () => {
  const root = tempDirectory('auto-testing-regression-pr-select-')
  try {
    const { service, projectDir } = createService({ root })
    mkdirSync(join(projectDir, 'fixtures'))
    mkdirSync(join(projectDir, 'src', 'auth'), { recursive: true })
    writeFileSync(join(projectDir, 'src', 'auth', 'login.js'), 'export function login() {}\n')
    writeFileSync(join(projectDir, 'fixtures', 'seed.txt'), 'one\n')
    writeFileSync(join(projectDir, 'regression.manifest.json'), JSON.stringify({
      version: 1,
      alwaysRun: ['tests/regression/core.test.ts'],
      globalTriggers: ['package.json'],
      ignore: [],
      capabilities: [{ id: 'auth-login', paths: ['src/auth/**'], tests: ['tests/regression/auth.test.ts'] }],
      unknownChange: 'full',
    }))
    initGitProject(projectDir)
    const full = nodeCommand("console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0')", 0)
    const selected = `${nodeCommand("console.log('# tests 2'); console.log('# pass 2'); console.log('# fail 0')", 0)} {tests}`
    await configureRegression(service, projectDir, {
      replayCommand: full,
      selectCommand: selected,
      runOnPr: true,
    })
    service.checkoutPullRequest = async run => ({
      root: null, worktreePath: null, cwd: projectDir, headSha: run.pr.headSha,
    })
    service.pullRequestFiles = async () => ['src/auth/login.ts']
    const fakePr = {
      number: 9, title: 'PR 9', url: 'https://github.com/owner/name/pull/9',
      headSha: 'a', headRefName: 'change', baseRefName: 'main', isDraft: false,
    }

    const fullRun = service.createRun({
      mode: 'verify', type: 'regression', trigger: 'pr', pr: fakePr, projectId: service.getSelectedProject().id,
    })
    fullRun.status = 'running'
    service.state.activeRunId = fullRun.id
    service.persist()
    await service.verifyRegressionRun(fullRun)
    assert.equal(fullRun.status, 'passed')
    assert.equal(fullRun.regression.full, true)
    assert.deepEqual(fullRun.tests, { passed: 1, failed: 0, total: 1 })
    assert.ok(service.getSelectedProject().regressionState.verifiedAt)

    const selectedRun = service.createRun({
      mode: 'verify', type: 'regression', trigger: 'pr', pr: { ...fakePr, headSha: 'b' },
      projectId: service.getSelectedProject().id,
    })
    selectedRun.status = 'running'
    service.state.activeRunId = selectedRun.id
    service.persist()
    await service.verifyRegressionRun(selectedRun)
    assert.equal(selectedRun.status, 'passed')
    assert.equal(selectedRun.regression.full, false)
    assert.equal(selectedRun.regression.reasonCode, 'affected')
    assert.deepEqual(selectedRun.regression.selected, [
      'tests/regression/core.test.ts',
      'tests/regression/auth.test.ts',
    ])
    assert.deepEqual(selectedRun.regression.capabilities, ['auth-login'])
    assert.deepEqual(selectedRun.tests, { passed: 2, failed: 0, total: 2 })
    assert.match(selectedRun.command, /tests\/regression\/auth\.test\.ts/)
    assert.ok(service.getSelectedProject().regressionState.verifiedAt)
  } finally {
    removeDirectory(root)
  }
})
