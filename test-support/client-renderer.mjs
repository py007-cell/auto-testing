/**
 * Minimal React runtime for unit-testing the browser panel without a browser.
 * It supports the hook subset the client uses (useState/useEffect/useRef/useCallback),
 * renders host nodes as plain objects and drains state updates synchronously.
 */
export function createTestReact() {
  const instances = new Map()
  const pendingEffects = []
  let current = null
  let rootElement = null
  let tree = null
  let queued = false
  let rendering = false
  let flushing = false

  function flatten(value, out) {
    if (Array.isArray(value)) {
      for (const item of value) flatten(item, out)
      return out
    }
    if (value === null || value === undefined || typeof value === 'boolean') return out
    out.push(value)
    return out
  }

  function createElement(type, props, ...children) {
    const nextProps = props ? { ...props } : {}
    const passed = children.length ? children : nextProps.children
    const hasChildren = children.length > 0 || nextProps.children !== undefined
    const rendered = hasChildren ? flatten(passed, []) : []
    if (hasChildren) nextProps.children = rendered
    return { type, props: nextProps, children: rendered }
  }

  function hook(record, kind) {
    const index = record.index++
    let entry = record.hooks[index]
    if (!entry) {
      entry = { kind, initialized: false }
      record.hooks[index] = entry
    }
    if (entry.kind !== kind) throw new Error(`Hook order changed at ${record.path}#${index}`)
    return entry
  }

  function useState(initial) {
    const entry = hook(current, 'state')
    if (!entry.initialized) {
      entry.value = typeof initial === 'function' ? initial() : initial
      entry.initialized = true
    }
    const setState = value => {
      const next = typeof value === 'function' ? value(entry.value) : value
      if (Object.is(next, entry.value)) return
      entry.value = next
      schedule()
    }
    return [entry.value, setState]
  }

  function useRef(initial) {
    const entry = hook(current, 'ref')
    if (!entry.initialized) {
      entry.ref = { current: initial }
      entry.initialized = true
    }
    return entry.ref
  }

  function useEffect(effect, deps) {
    const entry = hook(current, 'effect')
    const changed = !entry.initialized
      || deps === undefined
      || !entry.deps
      || deps.length !== entry.deps.length
      || deps.some((dep, index) => !Object.is(dep, entry.deps[index]))
    if (!changed) return
    entry.initialized = true
    entry.deps = deps
    pendingEffects.push({ entry, effect })
  }

  function useCallback(callback) {
    return callback
  }

  function renderNode(node, path) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map((item, index) => renderNode(item, `${path}[${index}]`))
    if (typeof node.type === 'function') {
      const key = `${path}:${node.type.name || 'component'}`
      let hooks = instances.get(key)
      if (!hooks) {
        hooks = []
        instances.set(key, hooks)
      }
      const record = { hooks, index: 0, path: key }
      const previous = current
      current = record
      let output
      try {
        output = node.type(node.props)
      } finally {
        current = previous
      }
      return renderNode(output, key)
    }
    const host = {
      type: node.type,
      props: node.props,
      children: node.children.flatMap((child, index) => {
        const rendered = renderNode(child, `${path}/${index}`)
        if (rendered === null) return []
        return Array.isArray(rendered) ? rendered : [rendered]
      }),
      focus() {},
      scrollIntoView() {},
      querySelector() { return null },
    }
    const ref = node.props?.ref
    if (typeof ref === 'function') ref(host)
    else if (ref && typeof ref === 'object') ref.current = host
    return host
  }

  function flushEffects() {
    if (flushing) return
    flushing = true
    let guard = 0
    try {
      while (pendingEffects.length) {
        if (guard++ > 200) throw new Error('Effect loop did not settle')
        const batch = pendingEffects.splice(0)
        for (const { entry, effect } of batch) {
          if (typeof entry.cleanup === 'function') entry.cleanup()
          entry.cleanup = undefined
          const result = effect()
          if (typeof result === 'function') entry.cleanup = result
        }
      }
    } finally {
      flushing = false
    }
  }

  function drain() {
    let guard = 0
    while (queued) {
      if (guard++ > 100) throw new Error('Render loop did not settle')
      queued = false
      rendering = true
      try {
        tree = rootElement ? renderNode(rootElement, 'root') : null
      } finally {
        rendering = false
      }
      flushEffects()
    }
  }

  function schedule() {
    queued = true
    if (rendering || flushing) return
    drain()
  }

  function mount(element) {
    rootElement = element
    queued = true
    drain()
  }

  function unmount() {
    for (const hooks of instances.values()) {
      for (const entry of hooks) {
        if (entry.kind === 'effect' && typeof entry.cleanup === 'function') entry.cleanup()
        entry.cleanup = undefined
      }
    }
    instances.clear()
    rootElement = null
    tree = null
  }

  async function settle() {
    for (let round = 0; round < 3; round += 1) {
      await new Promise(resolve => setImmediate(resolve))
    }
    drain()
  }

  return {
    React: { createElement, useState, useEffect, useRef, useCallback },
    mount,
    unmount,
    settle,
    getTree: () => tree,
  }
}

export function findAll(node, predicate, out = []) {
  if (node === null || node === undefined || typeof node === 'string') return out
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, predicate, out)
    return out
  }
  if (predicate(node)) out.push(node)
  for (const child of node.children) findAll(child, predicate, out)
  return out
}

export function findOne(node, predicate) {
  return findAll(node, predicate)[0] ?? null
}

export function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('')
  return node.children.map(textOf).join('')
}

export function hasClass(node, name) {
  return String(node?.props?.className ?? '').split(/\s+/).includes(name)
}
