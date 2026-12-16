import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateStore, writeJsonFile } from '../src/store.js'

test('StateStore keeps the same state reference while saving and reloads it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'auto-testing-store-'))
  try {
    const store = new StateStore(directory)
    const state = store.get()
    const projectDir = join(directory, 'work')
    mkdirSync(projectDir)
    state.projects.push({
      id: 'project-1',
      name: 'work',
      repo: 'owner/name',
      repoUrl: 'https://github.com/owner/name',
      directory: projectDir,
      testCommand: '',
      integrationCommand: 'node integration-runner.mjs',
      apiE2eCommand: 'node api-e2e.mjs',
      apiE2eRequiredEnv: ['PROVIDER_API_KEY'],
      browserE2eCommand: 'playwright test',
      benchmarkCommand: 'vitest bench',
      prWatch: { enabled: false, intervalSeconds: 60 },
      pr: { repo: 'owner/name', initialized: false, seen: {}, lastCheckAt: null, lastError: null, lastOpenCount: 0 },
      codeWatch: {
        enabled: true, intervalSeconds: 120, initialized: true,
        lastCheckAt: '2026-01-01T00:00:00.000Z', lastError: null, lastChangeAt: '2026-01-01T01:00:00.000Z',
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    state.selectedProjectId = 'project-1'
    state.runs.unshift({ id: 'run-1', status: 'queued', projectId: 'project-1' })
    store.save()
    assert.equal(state.projects[0].repo, 'owner/name')
    assert.equal(state.runs[0].id, 'run-1')

    const otherDir = join(directory, 'other')
    mkdirSync(otherDir)
    state.projects[0].directory = otherDir
    store.save()
    const reloaded = new StateStore(directory).get()
    assert.equal(reloaded.projects[0].repo, 'owner/name')
    assert.equal(reloaded.projects[0].directory, otherDir)
    assert.equal(reloaded.projects[0].integrationCommand, 'node integration-runner.mjs')
    assert.equal(reloaded.projects[0].apiE2eCommand, 'node api-e2e.mjs')
    assert.deepEqual(reloaded.projects[0].apiE2eRequiredEnv, ['PROVIDER_API_KEY'])
    assert.equal(reloaded.projects[0].browserE2eCommand, 'playwright test')
    assert.equal(reloaded.projects[0].benchmarkCommand, 'vitest bench')
    assert.equal(reloaded.projects[0].codeWatch.enabled, true)
    assert.equal(reloaded.projects[0].codeWatch.initialized, true)
    assert.equal(reloaded.projects[0].codeWatch.intervalSeconds, 120)
    assert.equal(reloaded.projects[0].codeWatch.lastChangeAt, '2026-01-01T01:00:00.000Z')
    assert.equal(reloaded.selectedProjectId, 'project-1')
    assert.equal(reloaded.runs.length, 1)
    assert.ok(!readdirSync(directory).some(name => name.endsWith('.tmp')))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('StateStore backs up a corrupt state file and starts empty', () => {
  const directory = mkdtempSync(join(tmpdir(), 'auto-testing-store-bad-'))
  try {
    writeFileSync(join(directory, 'state.json'), '{ not json')
    const warnings = []
    const store = new StateStore(directory, { logger: { warn: message => warnings.push(message) } })
    assert.deepEqual(store.get().runs, [])
    assert.deepEqual(store.get().projects, [])
    assert.equal(store.get().selectedProjectId, null)
    assert.equal(warnings.length, 1)
    assert.ok(readdirSync(directory).some(name => name.startsWith('state.json.corrupt-')))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('StateStore migrates legacy single-project state and keeps one project per run directory', () => {
  const directory = mkdtempSync(join(tmpdir(), 'auto-testing-store-legacy-'))
  try {
    const first = join(directory, 'first')
    const second = join(directory, 'second')
    mkdirSync(first)
    mkdirSync(second)
    writeFileSync(join(directory, 'state.json'), JSON.stringify({
      version: 1,
      projectRevision: 3,
      project: {
        repo: 'owner/name',
        directory: first,
        testCommand: 'npm test',
        prWatch: { enabled: true, intervalSeconds: 30 },
      },
      pr: { repo: 'owner/name', initialized: true, seen: { 1: 'a' }, lastCheckAt: '2026-01-01T00:00:00.000Z', lastError: null, lastOpenCount: 1 },
      runs: [
        { id: 'run-a', project: { repo: 'owner/name', directory: first }, status: 'passed' },
        { id: 'run-b', project: { repo: '', directory: second }, status: 'passed' },
      ],
      activeRunId: null,
    }), 'utf8')

    const loaded = new StateStore(directory).get()
    assert.equal(loaded.version, 3)
    assert.equal(loaded.projects.length, 2)
    assert.equal(loaded.projects.length === new Set(loaded.projects.map(project => project.id)).size, true)
    assert.equal(loaded.selectedProjectId, loaded.projects.find(project => project.directory === first).id)
    const selected = loaded.projects.find(project => project.directory === first)
    assert.equal(selected.pr.initialized, true)
    assert.equal(selected.integrationCommand, '')
    assert.deepEqual(selected.pr.seen, { 1: 'a' })
    assert.equal(loaded.projects.find(project => project.directory === second).repo, '')
    assert.equal(loaded.projects.find(project => project.directory === first).codeWatch.enabled, false)
    assert.equal(loaded.projects.find(project => project.directory === first).regression.enabled, false)
    assert.equal(loaded.runs.find(run => run.id === 'run-a').projectId, selected.id)
    assert.equal(loaded.runs.find(run => run.id === 'run-b').projectId, loaded.projects.find(project => project.directory === second).id)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('writeJsonFile replaces the target and leaves no temporary file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'auto-testing-json-'))
  try {
    const file = join(directory, 'nested', 'value.json')
    writeJsonFile(file, { one: 1 })
    writeJsonFile(file, { two: 2 })
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { two: 2 })
    assert.deepEqual(readdirSync(join(directory, 'nested')), ['value.json'])
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
