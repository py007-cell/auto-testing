import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkProjectCode,
  clearCodeSnapshot,
  codeSnapshotDirectory,
  isProductionSource,
  isWatchableSource,
} from '../src/code-watch.js'

function write(root, path, text) {
  const file = join(root, ...path.split('/'))
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text, 'utf8')
  return file
}

test('isWatchableSource keeps code and manifests and ignores tests, docs, locks and generated trees', () => {
  for (const path of [
    'src/app.py', 'src/ui/App.tsx', 'package.json', 'pyproject.toml', 'cmd/main.go', 'web/styles.css',
  ]) assert.equal(isWatchableSource(path), true, path)
  for (const path of [
    'tests/test_app.py', 'docs/readme.md', 'src/app.test.ts', 'src/app.spec.jsx', 'node_modules/pkg/index.js',
    'dist/app.js', '.auto-testing/result.json', 'package-lock.json', '.env', 'src/__pycache__/app.pyc',
    'examples/demo.py', 'src/conftest.py',
  ]) assert.equal(isWatchableSource(path), false, path)
})

test('isProductionSource excludes tests, manifests and test configuration', () => {
  for (const path of ['src/app.ts', 'src/service/handler.py', 'app/main.go']) {
    assert.equal(isProductionSource(path), true, path)
  }
  for (const path of [
    'tests/app.test.ts', 'vitest.config.ts', 'playwright.config.ts', 'package.json',
    'pyproject.toml', 'setup.py', 'src/app.test.js', 'docs/testing/integration-tests.md',
  ]) assert.equal(isProductionSource(path), false, path)
})

test('the first check is a baseline and later checks report only source additions, edits and deletions', () => {
  const root = mkdtempSync(join(tmpdir(), 'auto-testing-code-watch-'))
  try {
    const project = join(root, 'project')
    const state = join(root, 'state')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, 'package.json'), '{"name":"demo"}\n')
    write(project, 'src/app.py', 'def greet(name):\n    return "hi " + name\n')
    write(project, 'src/old.py', 'def old_feature():\n    return 1\n')
    write(project, 'tests/test_app.py', 'def test_old():\n    pass\n')
    write(project, 'docs/readme.md', '# docs\n')
    write(project, 'node_modules/pkg/index.js', 'module.exports = 1\n')

    const baseline = checkProjectCode({ directory: project, stateDir: state, projectId: 'project-demo' })
    assert.equal(baseline.baseline, true)
    assert.equal(baseline.changed, false)
    assert.equal(existsSync(codeSnapshotDirectory(state, 'project-demo')), true)

    write(project, 'src/app.py', 'def greet(name):\n    return "hello " + name\n')
    write(project, 'src/new.py', 'def new_feature():\n    return 2\n')
    rmSync(join(project, 'src/old.py'))
    write(project, 'tests/test_app.py', 'def test_changed():\n    pass\n')
    write(project, 'docs/readme.md', '# updated docs\n')
    write(project, 'node_modules/pkg/index.js', 'module.exports = 2\n')

    const changed = checkProjectCode({ directory: project, stateDir: state, projectId: 'project-demo' })
    assert.equal(changed.baseline, false)
    assert.equal(changed.changed, true)
    assert.deepEqual(changed.changes, [
      { path: 'src/app.py', status: 'modified' },
      { path: 'src/new.py', status: 'added' },
      { path: 'src/old.py', status: 'deleted' },
    ])
    assert.match(changed.focus, /Local source changes \(3 files\)/)
    assert.match(changed.summary, /- modified: src\/app\.py/)
    assert.match(changed.summary, /- added: src\/new\.py/)
    assert.match(changed.summary, /- deleted: src\/old\.py/)
    assert.match(changed.summary, /-    return "hi " \+ name/)
    assert.match(changed.summary, /\+    return "hello " \+ name/)
    assert.match(changed.summary, /\+def new_feature\(\):/)
    assert.match(changed.summary, /-def old_feature\(\):/)
    assert.doesNotMatch(changed.summary, /tests\/test_app\.py/)
    assert.doesNotMatch(changed.summary, /docs\/readme\.md/)
    assert.doesNotMatch(changed.summary, /node_modules/)

    const quiet = checkProjectCode({ directory: project, stateDir: state, projectId: 'project-demo' })
    assert.equal(quiet.baseline, false)
    assert.equal(quiet.changed, false)
    assert.deepEqual(quiet.changes, [])

    clearCodeSnapshot(state, 'project-demo')
    assert.equal(existsSync(codeSnapshotDirectory(state, 'project-demo')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the snapshot tracks file contents even when only an untracked source file changes', () => {
  const root = mkdtempSync(join(tmpdir(), 'auto-testing-code-untracked-'))
  try {
    const project = join(root, 'project')
    const state = join(root, 'state')
    mkdirSync(join(project, 'src'), { recursive: true })
    const file = write(project, 'src/config.ts', 'export const mode = "a"\n')
    checkProjectCode({ directory: project, stateDir: state, projectId: 'p1' })
    writeFileSync(file, 'export const mode = "b"\n', 'utf8')
    const changed = checkProjectCode({ directory: project, stateDir: state, projectId: 'p1' })
    assert.equal(changed.changed, true)
    assert.deepEqual(changed.changes, [{ path: 'src/config.ts', status: 'modified' }])
    const snapshot = codeSnapshotDirectory(state, 'p1')
    assert.ok(readFileSync(join(snapshot, 'manifest.json'), 'utf8').includes('src/config.ts'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
