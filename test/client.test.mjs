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
  const dynamic = ['status.queued', 'status.running', 'status.passed', 'status.failed', 'status.error', 'status.cancelled',
    'mode.generate', 'mode.verify']
  for (const key of new Set([...used, ...dynamic])) {
    assert.ok(Object.hasOwn(zh, key), `missing zh locale key ${key}`)
    assert.ok(Object.hasOwn(en, key), `missing en locale key ${key}`)
  }
})
