import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * Load the browser module without rendering it: this checks its factory contract,
 * slot registrations and locale coverage, not the visual result.
 */
function loadClient() {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  const window = {
    __ModuleLoader__: {
      load(value) { definition = value },
    },
  }
  new Function('window', source)(window)
  assert.ok(definition, 'the module loader was called')
  assert.equal(definition.id, 'auto-testing')

  const React = {
    createElement() { return {} },
    useState() { return [undefined, () => {}] },
    useEffect() {},
    useRef() { return { current: undefined } },
    useCallback(fn) { return fn },
  }
  const plugin = definition.factory(id => {
    if (id === 'react') return React
    throw new Error(`Unexpected client import: ${id}`)
  })
  const dictionaries = {}
  const injections = []
  const registrations = []
  const ctx = {
    effect(effect) { return effect() },
    locale: {
      register(namespace, dicts) { dictionaries[namespace] = dicts; return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(name, callback) {
        injections.push(name)
        callback()
        return () => {}
      },
      register(registration) {
        registrations.push(registration)
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  return { plugin, dictionaries, injections, registrations, source }
}

test('the client module registers both slots and every static locale key exists in zh and en', () => {
  const { plugin, dictionaries, injections, registrations, source } = loadClient()
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'sessions', 'uiWorkspace'])
  assert.deepEqual(injections, ['main', 'sidebar.panellist'])
  assert.deepEqual(registrations.map(entry => [entry.name, entry.key ?? entry.id]), [
    ['main', 'auto-testing'],
    ['sidebar.panellist', 'auto-testing'],
  ])
  const { zh, en } = dictionaries.autoTesting
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const used = [...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1])
  const dynamic = ['status.queued', 'status.running', 'status.passed', 'status.failed', 'status.error', 'status.cancelled', 'status.skipped',
    'mode.generate', 'mode.verify',
    'mode.record', 'mode.refresh',
    'type.unit', 'type.regression',
    'tab.overview', 'tab.suites', 'tab.timing', 'tab.history', 'tab.assets', 'tab.settings',
    'settings.group.project', 'settings.group.coverage', 'settings.group.regression',
    'history.filter.all', 'history.filter.passed', 'history.filter.failed', 'history.filter.active',
    'suites.integration', 'suites.integrationDescription',
    'suites.e2eApi', 'suites.e2eApiDescription',
    'suites.e2eBrowser', 'suites.e2eBrowserDescription',
    'suites.benchmark', 'suites.benchmarkDescription',
    'timing.schedule', 'timing.scheduleDescription',
    'timing.regression', 'timing.regressionDescription']
  for (const key of new Set([...used, ...dynamic])) {
    assert.ok(Object.hasOwn(zh, key), `missing zh locale key ${key}`)
    assert.ok(Object.hasOwn(en, key), `missing en locale key ${key}`)
  }
})

test('client CSS only references host theme tokens or provides a fallback', () => {
  const { source } = loadClient()
  const supported = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary', '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary', '--dsw-specific-sidebar-fill',
  ])
  const tokens = new Set([...source.matchAll(/--dsw-alias-[a-z0-9-]+/g)].map(match => match[0]))
  for (const token of tokens) {
    if (supported.has(token)) continue
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const unbacked = [...source.matchAll(new RegExp(`var\\(${escaped}(?!\\s*,)`, 'g'))]
    assert.equal(unbacked.length, 0, `${token} must have a fallback to a host token`)
  }
})
