import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateStore, writeJsonFile } from '../src/store.js'

test('StateStore keeps the same state reference while saving and reloads it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'auto-testing-store-'))
  try {
    const store = new StateStore(directory)
    const state = store.get()
    state.project.repo = 'owner/name'
    state.runs.unshift({ id: 'run-1', status: 'queued' })
    store.save()
    assert.equal(state.project.repo, 'owner/name')
    assert.equal(state.runs[0].id, 'run-1')

    state.project.directory = '/work/name'
    store.save()
    const reloaded = new StateStore(directory).get()
    assert.equal(reloaded.project.repo, 'owner/name')
    assert.equal(reloaded.project.directory, '/work/name')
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
    assert.equal(store.get().project.repo, '')
    assert.equal(warnings.length, 1)
    assert.ok(readdirSync(directory).some(name => name.startsWith('state.json.corrupt-')))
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
