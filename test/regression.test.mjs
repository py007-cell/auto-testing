import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRegressionGeneratePrompt } from '../src/core.js'
import {
  DEFAULT_REGRESSION,
  buildSelectedRegressionCommand,
  detectRegressionSettings,
  normalizeRegressionSettings,
  readRegressionManifest,
  selectRegressionPlan,
  validateRegressionManifest,
} from '../src/regression.js'

function tempDirectory(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

function manifest(extra = {}) {
  return validateRegressionManifest({
    version: 1,
    alwaysRun: ['tests/regression/core.test.ts'],
    globalTriggers: ['package.json', 'src/schema/**'],
    ignore: ['README.md', 'docs/**'],
    capabilities: [
      {
        id: 'auth-login',
        description: 'Login flow',
        paths: ['src/auth/**'],
        tests: ['tests/regression/auth.test.ts'],
      },
    ],
    ...extra,
  })
}

function plan(changes, overrides = {}) {
  return selectRegressionPlan({
    manifest: manifest(),
    changedFiles: changes,
    verified: true,
    selectCommand: 'vitest run {tests}',
    ...overrides,
  })
}

test('regression settings default to disabled and validate commands and fixture roots', () => {
  assert.deepEqual(normalizeRegressionSettings(undefined), { ...DEFAULT_REGRESSION, fixtureDirs: [] })
  assert.throws(() => normalizeRegressionSettings({ enabled: true }), /replayCommand is required/i)
  assert.throws(() => normalizeRegressionSettings({
    enabled: true, replayCommand: 'node --test',
    recordCommand: 'node record.js',
  }), /fixtureDirs is required/i)
  assert.throws(() => normalizeRegressionSettings({
    enabled: true, replayCommand: 'node --test', fixtureDirs: ['../outside'],
  }), /inside the project/i)
  assert.throws(() => normalizeRegressionSettings({
    enabled: true, replayCommand: 'node --test', selectCommand: 'vitest run',
  }), /\{tests\}/)
  assert.throws(() => normalizeRegressionSettings({
    enabled: true, replayCommand: 'node --test', manifest: '../outside.json',
  }), /inside the project/i)
  assert.throws(() => normalizeRegressionSettings({
    enabled: true, replayCommand: 'node --test', fixtureDirs: 'C:\\absolute\\fixtures',
  }), /relative path/i)
  const settings = normalizeRegressionSettings({
    enabled: true,
    replayCommand: '  node --test  ',
    selectCommand: 'node --test {tests}',
    fixtureDirs: 'snapshots, tests/regression/fixtures',
    manifest: './regression.manifest.json',
  })
  assert.equal(settings.replayCommand, 'node --test')
  assert.deepEqual(settings.fixtureDirs, ['snapshots', 'tests/regression/fixtures'])
  assert.equal(settings.manifest, 'regression.manifest.json')
  assert.equal(settings.runOnPr, true)
})

test('detectRegressionSettings finds explicit snapshot scripts and fixture directories only', () => {
  const directory = tempDirectory('auto-testing-regression-detect-')
  try {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({
      scripts: {
        test: 'node --test',
        'test:unit': 'node --test test',
        'test:snapshot': 'vitest run --config vitest.snapshot.config.ts',
        'test:snapshot:record': 'node record.js',
        'test:snapshot:refresh': 'node refresh.js',
      },
    }))
    mkdirSync(join(directory, 'snapshots'))
    const detected = detectRegressionSettings(directory)
    assert.equal(detected.enabled, true)
    assert.equal(detected.replayCommand, 'vitest run --config vitest.snapshot.config.ts')
    assert.equal(detected.recordCommand, 'node record.js')
    assert.equal(detected.refreshCommand, 'node refresh.js')
    assert.deepEqual(detected.fixtureDirs, ['snapshots'])
    assert.equal(detected.selectCommand, 'vitest run --config vitest.snapshot.config.ts {tests}')
    assert.equal(detected.runOnPr, true)

    writeFileSync(join(directory, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }))
    const none = detectRegressionSettings(directory)
    assert.equal(none.enabled, false)
    assert.equal(none.replayCommand, '')
    assert.deepEqual(none.fixtureDirs, [])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('detection does not configure record commands when no fixture directory is known', () => {
  const directory = tempDirectory('auto-testing-regression-record-guard-')
  try {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({
      scripts: { 'test:regression': 'vitest run', 'test:regression:record': 'node record.js' },
    }))
    const detected = detectRegressionSettings(directory)
    assert.equal(detected.enabled, true)
    assert.equal(detected.recordCommand, '')
    assert.deepEqual(detected.fixtureDirs, [])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('detection adapts POSIX-style environment prefixes to Windows script commands', () => {
  const directory = tempDirectory('auto-testing-regression-env-prefix-')
  try {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({
      scripts: {
        'test:regression': 'DSH_SNAPSHOT=replay vitest run',
        'test:regression:record': 'DSH_SNAPSHOT=record vitest run',
      },
    }))
    mkdirSync(join(directory, 'snapshots'))
    const detected = detectRegressionSettings(directory, { platform: 'win32' })
    assert.equal(detected.replayCommand, 'set "DSH_SNAPSHOT=replay" && vitest run')
    assert.equal(detected.recordCommand, 'set "DSH_SNAPSHOT=record" && vitest run')
    assert.equal(detected.selectCommand, 'set "DSH_SNAPSHOT=replay" && vitest run {tests}')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('impact manifests reject unknown fields and unsupported unknown-change policy', () => {
  assert.equal(manifest().unknownChange, 'full')
  assert.throws(() => validateRegressionManifest({ version: 1, capabilities: [], extra: true }), /unknown field/i)
  assert.throws(() => validateRegressionManifest({ version: 2, capabilities: [] }), /version must equal/i)
  assert.throws(() => validateRegressionManifest({ version: 1, unknownChange: 'skip', capabilities: [] }), /unknownChange/i)
  assert.throws(() => validateRegressionManifest({
    version: 1, capabilities: [{ id: 'bad id', paths: ['src/**'], tests: ['test/a'] }],
  }), /identifier/i)
  assert.throws(() => validateRegressionManifest({
    version: 1, capabilities: [{ id: 'a', paths: [], tests: ['test/a'] }],
  }), /at least one path/i)
  assert.throws(() => validateRegressionManifest({
    version: 1, capabilities: [{ id: 'a', paths: ['src/**'], tests: [] }],
  }), /at least one test/i)
})

test('affected changes select capability tests plus always-run core regression tests', () => {
  const selected = plan(['src/auth/login.ts'])
  assert.equal(selected.mode, 'selected')
  assert.equal(selected.reasonCode, 'affected')
  assert.deepEqual(selected.selected, ['tests/regression/core.test.ts', 'tests/regression/auth.test.ts'])
  assert.deepEqual(selected.capabilities, ['auth-login'])
})

test('a changed regression test runs itself even when its source path is untouched', () => {
  const selected = plan(['tests/regression/auth.test.ts'])
  assert.equal(selected.mode, 'selected')
  assert.ok(selected.selected.includes('tests/regression/auth.test.ts'))
  assert.deepEqual(selected.unknown, [])
})

test('ignored documentation changes still run always-run core tests without full fallback', () => {
  const selected = plan(['README.md', 'docs/guide.md'])
  assert.equal(selected.mode, 'selected')
  assert.deepEqual(selected.selected, ['tests/regression/core.test.ts'])
  assert.deepEqual(selected.capabilities, [])
})

test('global triggers, unmapped changes, missing verification and missing selection all fall back to full replay', () => {
  const cases = [
    [plan(['package.json']), 'global-trigger'],
    [plan(['src/unknown.ts']), 'unmapped-change'],
    [plan(['src/auth/login.ts'], { verified: false }), 'unverified'],
    [plan(['src/auth/login.ts'], { selectCommand: '' }), 'no-select-command'],
    [plan(['src/auth/login.ts'], { manifest: null }), 'no-manifest'],
    [plan(null), 'no-changed-files'],
    [plan([]), 'no-changed-files'],
  ]
  for (const [result, reasonCode] of cases) {
    assert.equal(result.mode, 'full')
    assert.equal(result.reasonCode, reasonCode)
    assert.deepEqual(result.selected, [])
  }
})

test('an empty selected set after ignoring changes falls back to full replay', () => {
  const noAlwaysRun = manifest({ alwaysRun: [] })
  const result = selectRegressionPlan({
    manifest: noAlwaysRun,
    changedFiles: ['README.md'],
    verified: true,
    selectCommand: 'vitest run {tests}',
  })
  assert.equal(result.mode, 'full')
  assert.equal(result.reasonCode, 'no-tests')
})

test('readRegressionManifest reports missing and malformed files without throwing', () => {
  const directory = tempDirectory('auto-testing-regression-manifest-read-')
  try {
    assert.match(readRegressionManifest(directory, 'regression.manifest.json').error, /not found/i)
    writeFileSync(join(directory, 'regression.manifest.json'), JSON.stringify(manifest()))
    const loaded = readRegressionManifest(directory)
    assert.equal(loaded.ok, true)
    assert.equal(loaded.manifest.capabilities[0].id, 'auth-login')
    writeFileSync(join(directory, 'regression.manifest.json'), '{ bad json')
    assert.match(readRegressionManifest(directory).error, /invalid impact manifest/i)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('selected-test command substitution quotes selectors for the target shell', () => {
  assert.equal(
    buildSelectedRegressionCommand('vitest run {tests}', ['tests/a.test.ts', 'tests/with space.test.ts'], { platform: 'linux' }),
    "vitest run tests/a.test.ts 'tests/with space.test.ts'",
  )
  assert.equal(
    buildSelectedRegressionCommand('pytest {tests}', ['tests/with space.py'], { platform: 'win32' }),
    'pytest "tests/with space.py"',
  )
  assert.throws(() => buildSelectedRegressionCommand('vitest run', ['tests/a.test.ts']), /\{tests\}/)
  assert.throws(() => buildSelectedRegressionCommand('vitest run {tests}', []), /At least one/i)
})

test('the regression generation prompt requires a deterministic suite, manifest and no live recording', () => {
  const prompt = buildRegressionGeneratePrompt({
    project: {
      name: 'Demo',
      directory: 'C:\\demo',
      repoUrl: '',
      regression: {
        enabled: true,
        replayCommand: 'node --test tests/regression',
        recordCommand: 'node record.js',
        fixtureDirs: ['tests/regression/fixtures'],
      },
    },
    run: { id: 'rgen-1' },
    stateDir: 'C:\\state',
    focus: 'login',
    runtime: {},
    platform: 'win32',
  })
  assert.match(prompt, /regression\.manifest\.json/)
  assert.match(prompt, /Do not run or automate a record\/refresh command/)
  assert.match(prompt, /Do not call real model or external paid APIs/)
  assert.match(prompt, /docs\/testing\/regression-tests\.md/)
  assert.match(prompt, /test:regression/)
  assert.match(prompt, /regression replay command/)
})
