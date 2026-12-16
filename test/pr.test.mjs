import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listPrFiles, normalizePr } from '../src/gh.js'
import { configureProject, createService, removeDirectory, tempDirectory } from '../test-support/helpers.mjs'

function prRow(number, headSha, extra = {}) {
  return {
    number,
    title: `PR ${number}`,
    url: `https://github.com/owner/name/pull/${number}`,
    headRefOid: headSha,
    headRefName: `feature-${number}`,
    baseRefName: 'main',
    isDraft: false,
    author: { login: 'dev' },
    updatedAt: '2026-02-01T00:00:00Z',
    ...extra,
  }
}

function selectedProject(service) {
  return service.state.projects.find(project => project.id === service.state.selectedProjectId) ?? service.state.projects[0]
}

/**
 * ghPath is the Node executable; a file named `pr` in this directory makes the fixed
 * `pr list ...` arguments run that file, so no real GitHub CLI or network is involved.
 */
function prepareFakeGh(root) {
  const directory = join(root, 'fake-gh')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'pr'), [
    "const fs = require('node:fs')",
    "const path = require('node:path')",
    'const directory = __dirname',
    "if (fs.existsSync(path.join(directory, 'fail.txt'))) { process.stderr.write('not authenticated'); process.exit(1) }",
    "process.stdout.write(fs.readFileSync(path.join(directory, 'prs.json'), 'utf8'))",
    '',
  ].join('\n'), 'utf8')
  return {
    directory,
    setPrs(rows) {
      writeFileSync(join(directory, 'prs.json'), JSON.stringify(rows), 'utf8')
    },
    setFailing(failing) {
      if (failing) writeFileSync(join(directory, 'fail.txt'), '1', 'utf8')
      else rmSync(join(directory, 'fail.txt'), { force: true })
    },
  }
}

test('PR checks baseline once, queue new or changed heads, and retrigger reopened PRs', async () => {
  const root = tempDirectory('auto-testing-pr-flow-')
  const originalDirectory = process.cwd()
  try {
    const fake = prepareFakeGh(root)
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const executed = []
    service.execute = async run => { executed.push(run.id) }
    service.ghPath = process.execPath
    process.chdir(fake.directory)

    try {
      fake.setPrs([prRow(1, 'a'), prRow(2, 'b'), prRow(3, 'c', { isDraft: true })])

      const baseline = await service.checkPrs('manual')
      assert.equal(baseline.baseline, true)
      assert.equal(baseline.open, 3)
      assert.deepEqual(baseline.newRunIds, [])
      assert.equal(baseline.error, null)
      assert.equal(selectedProject(service).pr.initialized, true)
      assert.equal(selectedProject(service).pr.lastError, null)
      assert.equal(selectedProject(service).pr.lastOpenCount, 3)
      assert.deepEqual(selectedProject(service).pr.seen, { 1: 'a', 2: 'b', 3: 'c' })
      assert.equal(service.state.runs.length, 0)
      assert.deepEqual(executed, [])

      const unchanged = await service.checkPrs('timer')
      assert.equal(unchanged.baseline, false)
      assert.deepEqual(unchanged.newRunIds, [])
      assert.equal(service.state.runs.length, 0)

      fake.setPrs([prRow(1, 'a2'), prRow(2, 'b'), prRow(4, 'd')])
      const changed = await service.checkPrs('timer')
      assert.equal(changed.baseline, false)
      assert.equal(changed.newRunIds.length, 2)
      assert.deepEqual(selectedProject(service).pr.seen, { 1: 'a2', 2: 'b', 4: 'd' })
      assert.equal(selectedProject(service).pr.lastOpenCount, 3)

      const [firstId, secondId] = changed.newRunIds
      const firstRun = service.getRun(firstId)
      assert.equal(firstRun.mode, 'verify')
      assert.equal(firstRun.trigger, 'pr')
      assert.equal(firstRun.title, 'auto-testing · PR #1 · owner/name')
      assert.equal(firstRun.pr.number, 1)
      assert.equal(firstRun.pr.headSha, 'a2')
      assert.equal(firstRun.pr.url, 'https://github.com/owner/name/pull/1')
      assert.equal(firstRun.project.repo, 'owner/name')
      assert.equal(firstRun.status, 'running')
      assert.equal(service.state.activeRunId, firstId)
      assert.equal(service.getRun(secondId).status, 'queued')
      assert.deepEqual(executed, [firstId])

      fake.setPrs([prRow(1, 'a3'), prRow(2, 'b'), prRow(4, 'd')])
      const whileBusy = await service.checkPrs('timer')
      assert.equal(whileBusy.newRunIds.length, 1)
      const busyRun = service.getRun(whileBusy.newRunIds[0])
      assert.equal(busyRun.status, 'queued')
      assert.equal(busyRun.pr.headSha, 'a3')
      assert.equal(service.state.activeRunId, firstId)
      assert.deepEqual(executed, [firstId])

      fake.setPrs([prRow(1, 'a3'), prRow(2, 'b'), prRow(4, 'd'), prRow(3, 'c', { isDraft: true })])
      const reopened = await service.checkPrs('timer')
      assert.equal(reopened.newRunIds.length, 1)
      const reopenedRun = service.getRun(reopened.newRunIds[0])
      assert.equal(reopenedRun.pr.number, 3)
      assert.equal(reopenedRun.pr.isDraft, true)
      assert.equal(reopenedRun.status, 'queued')
    } finally {
      process.chdir(originalDirectory)
    }
  } finally {
    process.chdir(originalDirectory)
    removeDirectory(root)
  }
})

test('a failed PR check keeps the last successful head baseline and recovers', async () => {
  const root = tempDirectory('auto-testing-pr-retry-')
  const originalDirectory = process.cwd()
  try {
    const fake = prepareFakeGh(root)
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    const executed = []
    service.execute = async run => { executed.push(run.id) }
    service.ghPath = process.execPath
    process.chdir(fake.directory)

    try {
      fake.setPrs([prRow(7, 'abc')])
      const baseline = await service.checkPrs('manual')
      assert.equal(baseline.baseline, true)
      assert.deepEqual(selectedProject(service).pr.seen, { 7: 'abc' })

      writeFileSync(join(fake.directory, 'prs.json'), '{ not json', 'utf8')
      const malformed = await service.checkPrs('timer')
      assert.match(malformed.error, /malformed PR JSON/i)
      assert.deepEqual(selectedProject(service).pr.seen, { 7: 'abc' })
      assert.equal(selectedProject(service).pr.initialized, true)
      assert.match(selectedProject(service).pr.lastError, /malformed PR JSON/i)
      assert.ok(selectedProject(service).pr.lastCheckAt)
      assert.equal(service.state.runs.length, 0)

      fake.setFailing(true)
      fake.setPrs([prRow(7, 'def')])
      const failed = await service.checkPrs('timer')
      assert.match(failed.error, /GitHub CLI failed: not authenticated/i)
      assert.deepEqual(selectedProject(service).pr.seen, { 7: 'abc' })
      assert.equal(selectedProject(service).pr.initialized, true)
      assert.equal(service.state.runs.length, 0)

      fake.setFailing(false)
      const recovered = await service.checkPrs('timer')
      assert.equal(recovered.error, null)
      assert.equal(recovered.baseline, false)
      assert.equal(recovered.newRunIds.length, 1)
      assert.equal(service.getRun(recovered.newRunIds[0]).pr.headSha, 'def')
      assert.deepEqual(selectedProject(service).pr.seen, { 7: 'def' })
      assert.deepEqual(executed, recovered.newRunIds)
    } finally {
      process.chdir(originalDirectory)
    }
  } finally {
    process.chdir(originalDirectory)
    removeDirectory(root)
  }
})

test('saving project settings preserves PR tracking for the same project and resets it when repository or directory changes', async () => {
  const root = tempDirectory('auto-testing-pr-save-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir, testCommand: 'one' })
    const id = selectedProject(service).id
    const current = () => service.state.projects.find(project => project.id === id)
    const setTracking = () => {
      current().pr = {
        repo: current().repo,
        initialized: true,
        seen: { 1: 'a' },
        lastCheckAt: '2026-01-01T00:00:00.000Z',
        lastError: 'old error',
        lastOpenCount: 1,
      }
      service.persist()
    }
    setTracking()

    await service.saveProject({
      id,
      repo: 'owner/name',
      directory: projectDir,
      testCommand: 'two',
      prWatch: { enabled: false },
    })
    assert.equal(service.state.projects.length, 1)
    assert.equal(service.state.selectedProjectId, id)
    assert.equal(current().testCommand, 'two')
    assert.equal(current().pr.initialized, true)
    assert.deepEqual(current().pr.seen, { 1: 'a' })
    assert.equal(current().pr.lastCheckAt, '2026-01-01T00:00:00.000Z')
    assert.equal(current().pr.repo, 'owner/name')

    const otherDirectory = join(root, 'other-project')
    mkdirSync(otherDirectory, { recursive: true })
    await service.saveProject({
      id,
      repo: 'owner/name',
      directory: otherDirectory,
      testCommand: 'two',
      prWatch: { enabled: false },
    })
    assert.equal(service.state.projects.length, 1)
    assert.equal(current().directory, otherDirectory)
    assert.equal(current().pr.repo, 'owner/name')
    assert.equal(current().pr.initialized, false)
    assert.deepEqual(current().pr.seen, {})
    assert.equal(current().pr.lastCheckAt, null)

    current().pr = {
      repo: 'owner/name',
      initialized: true,
      seen: { 2: 'b' },
      lastCheckAt: '2026-01-01T00:00:00.000Z',
      lastError: null,
      lastOpenCount: 1,
    }
    service.persist()
    await service.saveProject({
      id,
      repo: 'other/repo',
      directory: otherDirectory,
      testCommand: 'two',
      prWatch: { enabled: false },
    })
    assert.equal(current().pr.repo, 'other/repo')
    assert.equal(current().pr.initialized, false)
    assert.deepEqual(current().pr.seen, {})

    // Another project gets its own tracking record; the first project's baseline is untouched.
    current().pr = {
      repo: 'other/repo',
      initialized: true,
      seen: { 3: 'c' },
      lastCheckAt: '2026-01-01T00:00:00.000Z',
      lastError: null,
      lastOpenCount: 1,
    }
    service.persist()
    const secondDirectory = join(root, 'second-project')
    mkdirSync(secondDirectory, { recursive: true })
    await service.saveProject({
      repo: 'second/repo',
      directory: secondDirectory,
      testCommand: 'three',
      prWatch: { enabled: false },
    })
    assert.equal(service.state.projects.length, 2)
    assert.equal(current().pr.initialized, true)
    assert.deepEqual(current().pr.seen, { 3: 'c' })
    assert.equal(selectedProject(service).id !== id, true)
  } finally {
    removeDirectory(root)
  }
})

test('checkPrs is single-flight and records a missing GitHub CLI', async () => {
  const root = tempDirectory('auto-testing-pr-singleflight-')
  try {
    const { service, projectDir } = createService({ root })
    await configureProject(service, { directory: projectDir })
    service.ghPath = null

    const first = service.checkPrs('timer')
    const second = service.checkPrs('timer')
    assert.equal(first, second)
    const result = await first
    assert.match(result.error, /GitHub CLI \(gh\) was not found/i)
    assert.equal(selectedProject(service).pr.lastError, result.error)
    assert.equal(selectedProject(service).pr.initialized, false)
    assert.ok(selectedProject(service).pr.lastCheckAt)
    assert.equal(service.prChecks.size, 0)
  } finally {
    removeDirectory(root)
  }
})

test('checkPrs skips before a project is configured', async () => {
  const root = tempDirectory('auto-testing-pr-noproject-')
  try {
    const { service } = createService({ root })
    const result = await service.checkPrs('manual')
    assert.equal(result.skipped, true)
    assert.match(result.error, /Configure a project first/i)
    assert.equal(service.state.projects.length, 0)
  } finally {
    removeDirectory(root)
  }
})

test('normalizePr maps GitHub CLI rows and rejects rows without a head commit', () => {
  assert.deepEqual(normalizePr({
    number: '7',
    title: 'Fix',
    url: 'https://github.com/owner/name/pull/7',
    headRefOid: 'abc',
    headRefName: 'feature',
    baseRefName: 'main',
    isDraft: true,
    author: { login: 'dev' },
    updatedAt: '2026-02-01T00:00:00Z',
  }), {
    number: 7,
    title: 'Fix',
    url: 'https://github.com/owner/name/pull/7',
    headSha: 'abc',
    headRefName: 'feature',
    baseRefName: 'main',
    isDraft: true,
    author: 'dev',
    updatedAt: '2026-02-01T00:00:00Z',
  })

  const minimal = normalizePr({ number: 8, headRefOid: 'def' })
  assert.equal(minimal.title, 'PR #8')
  assert.equal(minimal.url, '')
  assert.equal(minimal.isDraft, false)
  assert.equal(minimal.updatedAt, null)
  assert.equal(normalizePr({ number: 9, headRefOid: 'ghi', isDraft: 'yes', author: 'login' }).isDraft, false)
  assert.equal(normalizePr({ number: 9, headRefOid: 'ghi', isDraft: 'yes', author: 'login' }).author, 'login')

  assert.throws(() => normalizePr(null), /invalid pull request/i)
  assert.throws(() => normalizePr({ number: 0, headRefOid: 'x' }), /valid number/i)
  assert.throws(() => normalizePr({ number: 1 }), /no head commit/i)
})

test('listPrFiles reads the PR diff names and normalizes paths, line endings and duplicates', async () => {
  const root = tempDirectory('auto-testing-pr-files-')
  const originalDirectory = process.cwd()
  try {
    const directory = join(root, 'fake-gh')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'pr'), "process.stdout.write('src\\\\auth\\\\login.ts\\r\\nsrc/auth/login.ts\\nREADME.md\\n')")
    process.chdir(directory)
    const files = await listPrFiles(process.execPath, 'owner/name', 12)
    assert.deepEqual(files, ['src/auth/login.ts', 'README.md'])
  } finally {
    process.chdir(originalDirectory)
    removeDirectory(root)
  }
})
