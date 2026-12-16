/**
 * Loads client.js in a browser-like environment and mounts the main panel
 * against a fixed state payload. No real DOM, timers or network are used.
 */
import { readFileSync } from 'node:fs'
import { createTestReact } from './client-renderer.mjs'

const SOURCE = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
export const ROUTE_KEY = 'auto-testing/route'

// Values are stacked so several harnesses can be mounted at once (for example
// when a test compares a stored route with its fallback) and still restore the
// original globals regardless of cleanup order.
const globalBases = new Map()
const globalValues = new Map()

function patchGlobal(name, value) {
  if (!globalBases.has(name)) {
    globalBases.set(name, {
      had: Object.prototype.hasOwnProperty.call(globalThis, name),
      previous: globalThis[name],
    })
  }
  const values = globalValues.get(name) ?? []
  values.push(value)
  globalValues.set(name, values)
  globalThis[name] = value
  return () => {
    const list = globalValues.get(name) ?? []
    const index = list.lastIndexOf(value)
    if (index !== -1) list.splice(index, 1)
    if (list.length) {
      globalThis[name] = list[list.length - 1]
      return
    }
    const base = globalBases.get(name)
    if (base?.had) globalThis[name] = base.previous
    else delete globalThis[name]
    globalBases.delete(name)
    globalValues.delete(name)
  }
}

function jsonResponse(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    async text() {
      return value === undefined ? '' : JSON.stringify(value)
    },
  }
}

function createSessionStorage(initial) {
  const entries = new Map(Object.entries(initial))
  return {
    getItem(key) { return entries.has(key) ? entries.get(key) : null },
    setItem(key, value) { entries.set(key, String(value)) },
    removeItem(key) { entries.delete(key) },
    clear() { entries.clear() },
    entries() { return Object.fromEntries(entries) },
  }
}

function eventTarget() {
  const listeners = new Map()
  return {
    listeners,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
  }
}

export async function createPanelHarness(t, { state, storage = {}, fetchHandler } = {}) {
  const restore = []
  const storageObject = createSessionStorage(storage)
  const documentObject = { hidden: false, ...eventTarget() }
  const windowObject = eventTarget()
  const fetchCalls = []

  restore.push(patchGlobal('document', documentObject))
  restore.push(patchGlobal('sessionStorage', storageObject))
  restore.push(patchGlobal('requestAnimationFrame', callback => { callback(0); return 1 }))
  restore.push(patchGlobal('setTimeout', () => 0))
  restore.push(patchGlobal('clearTimeout', () => {}))
  restore.push(patchGlobal('fetch', async (url, init) => {
    fetchCalls.push({ url, init })
    if (String(url).endsWith('/api/state')) return jsonResponse(state)
    if (fetchHandler) return fetchHandler(url, init)
    return jsonResponse({ error: `unexpected request ${url}` }, 404)
  }))

  const listeners = []
  const runtime = createTestReact()
  const moduleWindow = {
    __ModuleLoader__: { load(definition) { listeners.push(definition) } },
    ...windowObject,
  }
  new Function('window', SOURCE)(moduleWindow)
  const definition = listeners[0]
  if (!definition) throw new Error('client module did not register with the loader')

  const plugin = definition.factory(id => {
    if (id === 'react') return runtime.React
    throw new Error(`Unexpected client import: ${id}`)
  })

  const dictionaries = {}
  const registrations = []
  const ctx = {
    effect(effect) { return effect() },
    locale: {
      register(namespace, dicts) { dictionaries[namespace] = dicts; return () => {} },
      bind() { return key => key },
    },
    sessions: {
      list: { getSnapshot: () => ({ phase: 'ready', byId: {} }) },
      refresh: async () => ({}),
    },
    uiWorkspace: { pickDirectory: async () => null, openSession() {} },
    slots: {
      inject(_name, callback) { callback(); return () => {} },
      register(registration, component) { registrations.push({ registration, component }); return () => {} },
    },
  }
  plugin.apply(ctx)

  const main = registrations.find(entry => entry.registration.name === 'main')
  if (!main) throw new Error('main panel was not registered')

  runtime.mount(runtime.React.createElement(main.component, { t: key => key }))
  await runtime.settle()

  t.after(() => {
    runtime.unmount()
    for (const undo of restore.reverse()) undo()
  })

  return {
    runtime,
    dictionaries,
    registrations,
    storage: storageObject,
    document: documentObject,
    window: windowObject,
    fetchCalls,
    getTree: runtime.getTree,
    settle: () => runtime.settle(),
    click(node, event) {
      if (!node?.props?.onClick) throw new Error('node has no onClick handler')
      return node.props.onClick(event ?? { preventDefault() {}, target: {} })
    },
    press(node, key) {
      if (!node?.props?.onKeyDown) throw new Error('node has no onKeyDown handler')
      let prevented = false
      node.props.onKeyDown({ key, preventDefault() { prevented = true } })
      return prevented
    },
  }
}
