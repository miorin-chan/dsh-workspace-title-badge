import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Capture the module registration the browser module loader would receive. */
let registration
const intervals = new Map()
let nextInterval = 1
const windowListeners = new Map()

/**
 * The page's localStorage, seeded per test.
 * @param seed - initial key/value pairs.
 */
function fakeStorage(seed = {}) {
  const data = new Map(Object.entries(seed))
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: key => { data.delete(key) },
  }
}

globalThis.window = {
  __ModuleLoader__: {
    load(entry) {
      registration = entry
    },
  },
  localStorage: fakeStorage(),
  setInterval(callback, delay) {
    const id = nextInterval
    nextInterval += 1
    intervals.set(id, { callback, delay })
    return id
  },
  clearInterval(id) {
    intervals.delete(id)
  },
  addEventListener(type, listener) {
    const bucket = windowListeners.get(type) ?? new Set()
    bucket.add(listener)
    windowListeners.set(type, bucket)
  },
  removeEventListener(type, listener) {
    windowListeners.get(type)?.delete(listener)
  },
  // Desktop pointer by default; `mount` can override per test.
  matchMedia(query) {
    return { media: query, matches: true }
  },
}
await import('../client.js')

/** Values passed to React state setters during one test, in call order. */
const stateCalls = []
let stateFrame
const React = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props, children }),
  useEffect: () => {},
  useRef: initial => ({ current: initial }),
  useState(initial) {
    const frame = stateFrame
    const index = frame === undefined ? 0 : frame.next++
    return [frame?.values[index] ?? (typeof initial === 'function' ? initial() : initial), value => {
      stateCalls.push(value)
      if (frame !== undefined) frame.values[index] = value
    }]
  },
}

/** Re-render one entry with the state left by its previous event handlers. */
function renderSequence(fake, options) {
  const values = []
  return () => {
    stateFrame = { values, next: 0 }
    try { return render(fake, options) } finally { stateFrame = undefined }
  }
}
/** Marker standing in for the shared folder icon component. */
const FOLDER_ICON = function IconFolderCloseRegular() { return null }
/** Marker standing in for the shared ellipsis glyph. */
const ELLIPSIS_ICON = function IconEllipsisOutlineRegular() { return null }
const PRIMITIVES = { IconFolderCloseRegular: FOLDER_ICON, IconEllipsisOutlineRegular: ELLIPSIS_ICON }
const load = ({ primitives = PRIMITIVES } = {}) => registration.factory(moduleName => {
  if (moduleName === 'react') return React
  if (moduleName === '@deepseek-ai/dsh-client-ui-primitives') {
    if (primitives === undefined || primitives === null) throw new Error('missing shared icon module')
    return primitives
  }
  throw new Error('unexpected module ' + moduleName)
})

assert.equal(registration.id, '@miorin/dsh-workspace-title-badge')

/** A minimal observable, matching the shape the renderer binds as a hook. */
function fakeSignal(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get subscriberCount() { return listeners.size },
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * A stand-in for the Client context-menu service. Its `resolve()` returns one
 * occurrence view list and records selection and disposal.
 * @param options.views - the resolved action views.
 * @param options.ready - settles when the sidebar providers finish.
 */
function fakeMenus({ views = [], ready = Promise.resolve() } = {}) {
  const calls = { registered: [], resolved: [], opened: [], selected: [], disposed: 0, unregistered: 0, closed: 0 }
  const active = fakeSignal(null)
  const byId = new Map()
  const index = list => {
    for (const view of list) {
      byId.set(view.id, view)
      if (Array.isArray(view.children)) index(view.children)
    }
  }
  index(views)
  const inner = {
    ready,
    source: { getSnapshot: () => views, subscribe: () => () => {} },
    select(id) {
      calls.selected.push(id)
      byId.get(id)?.run?.()
      this.dispose()
    },
    dispose() { calls.disposed += 1 },
  }
  const contextMenus = {
    active,
    registeredKinds: fakeSignal(['workspace']),
    register(contribution) {
      calls.registered.push(contribution)
      return () => { calls.unregistered += 1 }
    },
    resolve(target) {
      calls.resolved.push(target)
      return inner
    },
    open(target, point) {
      calls.opened.push({ target, point })
      active.set(target)
    },
    close() { calls.closed += 1; active.set(null) },
    notify() {},
    calls,
  }
  return contextMenus
}

/**
 * A minimal host: recorded effects, locale namespaces, slot entries, and an
 * optional context-menu service.
 * @param options.menus - the Client context-menu service, or undefined.
 */
function fakeContext({ menus, browsers = [] } = {}) {
  const effects = []
  const namespaces = new Map()
  const entries = []
  const services = new Map()
  const sidebar = fakeSignal(browsers)
  const ctx = {
    provide(name, value) {
      assert.equal(services.has(name), false)
      services.set(name, value)
      return () => { services.delete(name) }
    },
    effect(install, label) {
      const dispose = install()
      effects.push({ label, dispose })
      return dispose
    },
    locale: {
      register(namespace, labels) {
        namespaces.set(namespace, labels)
        return () => { namespaces.delete(namespace) }
      },
    },
    slots: {
      entriesOfSlot(name) {
        assert.equal(name, 'sidebar.workspaces')
        return sidebar.getSnapshot()
      },
      subscribe(name, listener) {
        assert.equal(name, 'sidebar.workspaces')
        return sidebar.subscribe(listener)
      },
      inject(name, callback) {
        assert.equal(name, 'conversation.session.header.actions')
        return callback()
      },
      register(descriptor, Component) {
        const entry = { descriptor, Component }
        entries.push(entry)
        return () => {
          const index = entries.indexOf(entry)
          if (index >= 0) entries.splice(index, 1)
        }
      },
    },
    inject(deps, callback) {
      assert.ok(!deps.includes('miorinWorkspaceArchiveFilter'), 'the badge must not consume its own service')
      if (deps.some(dep => dep === 'contextMenus' && menus === undefined)) return
      const child = { ...ctx, contextMenus: menus }
      callback(child)
    },
  }
  return { ctx, effects, namespaces, entries, services, sidebar }
}

const FLAT_STORE = JSON.stringify({ groupBy: 'flat', orderBy: 'updated', sessionOrderByAccount: {} })

/**
 * Apply one plugin instance over a seeded storage.
 * @param seed - localStorage entries visible to the plugin.
 * @param modules - browser modules the bundle may require.
 * @param options.menus - the Client context-menu service, or undefined.
 */
function mount(seed = {}, modules, { menus, hover = true, browsers } = {}) {
  globalThis.window.localStorage = fakeStorage(seed)
  // Represent a pointer device: hover reveals the collapsed ellipsis.
  globalThis.window.matchMedia = query => ({ media: query, matches: hover })
  const fake = fakeContext({ menus, browsers })
  load(modules).apply(fake.ctx)
  return fake
}

/** Dispose every registered effect, newest first, like an unload. */
function unmount(fake) {
  for (const effect of fake.effects.splice(0).reverse()) effect.dispose()
}

/**
 * A stand-in for ui-context-menu's root `useContextMenu` factory. It records
 * the target each render binds and returns the handler shape the real binding
 * produces; the official handler body stays in DSH, so the tests pin the
 * gesture target and options rather than reimplement the popup call.
 */
function fakeGesture() {
  const calls = { bound: [] }
  return {
    calls,
    useContextMenu: () => ({
      getTriggerProps(target, handlers = {}) {
        calls.bound.push({ target, handlers })
        return {
          ...handlers,
          tabIndex: handlers.tabIndex ?? 0,
          onContextMenu: () => {},
          onKeyDown: () => {},
        }
      },
    }),
  }
}

/**
 * Render the registered entry the way the renderer would: Session id from the
 * inject factory, hooks bound to the current values.
 * @param fake - the mounted context.
 * @param options - mode, Workspaces snapshot, Session, menu state, and gesture.
 */
function renderTree(fake, {
  mode, workspaces = [], sessionId = 'session-1', t, active = null, useContextMenu,
} = {}) {
  const { descriptor, Component } = fake.entries[0]
  const injected = descriptor.inject(sessionId)
  return Component({
    ...injected,
    useWorkspaces: selector => selector({ items: workspaces }),
    useFlatSidebar: selector => selector(mode ?? injected.hooks.flatSidebar.getSnapshot()),
    useMenuReady: selector => selector(injected.hooks.menuReady.getSnapshot()),
    useMenuActive: selector => selector(injected.hooks.menuActive.getSnapshot() ?? active),
    t: t ?? ((key, params) => {
      if (key === 'workspace.defaultName') return '默认工作区'
      return `${key}:${params?.workspace}`
    }),
    ...(useContextMenu === undefined ? {} : { useContextMenu }),
  })
}

function render(fake, options) {
  const tree = renderTree(fake, options)
  if (tree === null) return null
  return tree.type === React.Fragment
    ? tree.children.find(child => child.props?.['data-session-workspace-label'] !== undefined)
    : tree
}

const styleText = tree => tree?.children?.find(child => child.type === 'style')?.children?.[0]

/** The text span, whichever optional icons surround it. */
const labelText = node => node.children.find(child => child.props?.key === 'text').children[0]
/** The hint tooltip belongs to the name, not to the whole cluster. */
const labelTitle = node => node.children.find(child => child.props?.key === 'text').props.title
/** Depth-first search through the fake React tree. */
const findNode = (children, predicate) => {
  for (const child of children ?? []) {
    if (child === null || typeof child !== 'object') continue
    if (predicate(child)) return child
    const found = findNode(child.children, predicate)
    if (found !== undefined) return found
  }
  return undefined
}
/** The collapsible slot that holds the ellipsis button. */
const menuSlot = node => node.children.find(child => child.props?.key === 'menuSlot')
/** The optional ellipsis button, nested in its reveal slot. */
const menuButton = node => findNode(node.children, child => child.props?.['data-session-workspace-menu'] !== undefined)

const WORKSPACE = {
  workspaceId: 'w-1',
  path: '/Users/example/projects/default-workspace',
  title: 'default-workspace',
  sessionIds: ['session-1'],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

test('registers its locale labels and one header entry', () => {
  const fake = mount()
  assert.ok(fake.namespaces.has('dsh-workspace-title-badge'))
  assert.equal(Object.keys(fake.namespaces.get('dsh-workspace-title-badge')).length, 8)
  assert.equal(fake.entries.length, 1)
  assert.equal(fake.entries[0].descriptor.name, 'conversation.session.header.actions')
  assert.equal(fake.entries[0].descriptor.id, 'workspace-label')
  // The actions list renders after the title in ascending order; the label
  // must lead it to stay immediately beside the title, ahead of the preset
  // label (-10).
  assert.equal(fake.entries[0].descriptor.order, -20)
  assert.equal(typeof fake.entries[0].Component, 'function')
  unmount(fake)
})

test('hides the label while the sidebar groups by workspace', () => {
  const fake = mount({ 'dsh.workspace.view.v5': JSON.stringify({ groupBy: 'workspace' }) })
  assert.equal(render(fake, { workspaces: [WORKSPACE] }), null)
  unmount(fake)
})

test('hides the label when the browser never changed the grouping mode', () => {
  const fake = mount()
  assert.equal(render(fake, { workspaces: [WORKSPACE] }), null)
  unmount(fake)
})

test('shows the sidebar’s display name and folder glyph beside a flat-list Session', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  const tree = renderTree(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  const node = tree.children.find(child => child.props?.['data-session-workspace-label'] !== undefined)
  const css = styleText(tree)
  assert.equal(node.type, 'span')
  assert.equal(node.props['data-header-badge'], '')
  assert.equal(node.children.length, 2)
  const [folder, text] = node.children
  assert.equal(folder.type, 'span')
  assert.equal(folder.props['aria-hidden'], 'true')
  assert.equal(folder.children[0].type, FOLDER_ICON)
  assert.equal(folder.children[0].props.size, 14)
  assert.deepEqual(text.children, ['默认工作区'])
  assert.equal(text.props.style.maxWidth, 'var(--dsh-header-badge-max-width, 12em)')
  assert.equal(labelText(node), '默认工作区')
  assert.equal(labelTitle(node), 'hint:默认工作区')
  // Pull-back belongs in CSS so an earlier visible header action cancels it
  // instead of losing its cluster gap.
  assert.equal(node.props.style.marginInlineStart, undefined)
  assert.match(css, /nav:has\(\+ div > \[data-slot="conversation\.session\.header\.actions"\] \[data-header-badge\]\)/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
  assert.match(css, /\[data-session-workspace-label\] \{\s*margin-inline-start: -8px;/)
  assert.match(css, /\[data-slot-item\]:has\(> :not\(style, \[hidden\]\)\) ~ \[data-slot-item\] > \[data-session-workspace-label\] \{\s*margin-inline-start: 0;/)
  assert.match(css, /@container \(max-width: 540px\)[\s\S]*--dsh-header-badge-max-width:\s*8em/)
  assert.match(css, /@container \(max-width: 420px\)[\s\S]*--dsh-header-badge-max-width:\s*6em/)
  // No menu service: the label stays a plain display label.
  assert.equal(menuButton(node), undefined)
  unmount(fake)
})

test('keeps a user-chosen Workspace title verbatim', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  const node = render(fake, { mode: 'flat', workspaces: [{ ...WORKSPACE, title: 'My Project' }] })
  assert.equal(labelText(node), 'My Project')
  assert.equal(labelTitle(node), 'hint:My Project')
  unmount(fake)
})

test('falls back to the stored title when the shared default name is absent', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  const node = render(fake, {
    mode: 'flat',
    workspaces: [WORKSPACE],
    t: (key, params) => (key === 'workspace.defaultName' ? key : `hint:${params?.workspace}`),
  })
  assert.equal(labelText(node), 'default-workspace')
  unmount(fake)
})

test('keeps the text label when the shared icon module is missing', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, { primitives: null })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  assert.equal(node.children.length, 1)
  assert.equal(labelText(node), '默认工作区')
  unmount(fake)
})

test('reads the mode out of a wrapped persisted store', () => {
  const fake = mount({ 'dsh.workspace.view.v5': JSON.stringify({ version: 5, state: { groupBy: 'flat' } }) })
  assert.notEqual(render(fake, { workspaces: [WORKSPACE] }), null)
  unmount(fake)
})

test('fails open when the stored value is unreadable', () => {
  const fake = mount({ 'dsh.workspace.view.v5': 'not json' })
  assert.notEqual(render(fake, { workspaces: [WORKSPACE] }), null)
  unmount(fake)
})

test('fails open when storage is unavailable', () => {
  globalThis.window.localStorage = undefined
  const fake = fakeContext()
  load().apply(fake.ctx)
  assert.notEqual(render(fake, { workspaces: [WORKSPACE] }), null)
  unmount(fake)
})

test('shows nothing for a Session outside every Workspace', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  assert.equal(render(fake, { mode: 'flat', workspaces: [WORKSPACE], sessionId: 'session-other' }), null)
  assert.equal(render(fake, { mode: 'flat', workspaces: [] }), null)
  unmount(fake)
})

test('falls back to the directory basename when the Workspace has no title', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  const node = render(fake, { mode: 'flat', workspaces: [{ ...WORKSPACE, title: '' }] })
  assert.equal(labelText(node), 'default-workspace')
  unmount(fake)
})

test('follows a grouping-mode change through the poll', () => {
  const fake = mount()
  assert.equal(render(fake, { workspaces: [WORKSPACE] }), null)

  globalThis.window.localStorage.setItem('dsh.workspace.view.v5', FLAT_STORE)
  for (const { callback } of intervals.values()) callback()

  const entry = fake.entries[0]
  const signal = entry.descriptor.inject('session-1').hooks.flatSidebar
  assert.equal(signal.getSnapshot(), 'flat')
  unmount(fake)
})

const browserEntry = ordinaryListScope => ({ inject: () => ({ ordinaryListScope }) })
const listScope = (groupBy, archiveFilter) => ({ excludedIds: new Set(), archiveFilter, groupBy, viewingArchiveId: null })
const delays = () => [...intervals.values()].map(item => item.delay)
const storage = key => { for (const listener of windowListeners.get('storage') ?? []) listener({ key }) }

test('follows the active list without reading stale storage, including before a filter subscription', t => {
  const live = fakeSignal(listScope('flat', 'default'))
  const fake = fakeContext({ browsers: [browserEntry(live)], menus: fakeMenus() })
  window.localStorage = fakeStorage({
    'dsh.workspace.view.v5': JSON.stringify({ groupBy: 'workspace', archivedFilter: 'only' }),
  })
  const reads = t.mock.method(window.localStorage, 'getItem')
  const writes = t.mock.method(window.localStorage, 'setItem')
  load().apply(fake.ctx)
  t.after(() => unmount(fake))
  const group = fake.entries[0].descriptor.inject('session-1').hooks.flatSidebar
  const filter = fake.services.get('miorinWorkspaceArchiveFilter')
  const label = () => render(fake, { workspaces: [WORKSPACE] })
  assert.equal(group.getSnapshot(), 'flat')
  assert.ok(menuButton(label()))
  assert.equal(filter.getSnapshot(), 'default')
  const groups = []
  const filters = []
  group.subscribe(() => groups.push(group.getSnapshot()))
  const off = filter.subscribe(() => filters.push(filter.getSnapshot()))
  live.set(listScope('workspace-tree', 'default'))
  assert.equal(label(), null)
  live.set(listScope('workspace-tree', 'show'))
  live.set({ ...live.getSnapshot(), excludedIds: new Set(['session-1']) })
  live.set(listScope('flat', 'only'))
  assert.ok(menuButton(label()))
  assert.deepEqual(groups, ['workspace-tree', 'flat'])
  assert.deepEqual(filters, ['show', 'only'])
  off()
  live.set(listScope('workspace', 'show'))
  assert.equal(filter.getSnapshot(), 'show')
  assert.equal(label(), null)
  assert.equal(reads.mock.callCount(), 0)
  assert.equal(writes.mock.callCount(), 0)
  assert.deepEqual(delays(), [])
  assert.equal(windowListeners.get('storage')?.size ?? 0, 0)
  unmount(fake)
  assert.equal(live.subscriberCount, 0)
  assert.equal(fake.sidebar.subscriberCount, 0)
  assert.equal(fake.services.size, 0)
})

test('hands off the badge and filter between browsers and resumes fallback on a collapsed list', t => {
  const key = 'dsh.workspace.view.v5'
  const native = { inject: () => ({}) }
  const archive = fakeSignal(listScope('flat', 'only'))
  const fake = mount({}, undefined, { browsers: [native, browserEntry(archive)] })
  t.after(() => unmount(fake))
  const group = fake.entries[0].descriptor.inject('session-1').hooks.flatSidebar
  const filter = fake.services.get('miorinWorkspaceArchiveFilter')
  const state = () => [group.getSnapshot(), filter.getSnapshot(), delays()]
  const off = filter.subscribe(() => {})
  assert.deepEqual(state(), ['workspace', 'default', [250]])
  assert.equal(archive.subscriberCount, 0)
  const tick = [...intervals.values()][0].callback
  const onStorage = [...windowListeners.get('storage')][0]
  fake.sidebar.set([browserEntry(archive), native])
  assert.deepEqual(state(), ['flat', 'only', []])
  assert.equal(windowListeners.get('storage').size, 0)
  const reads = t.mock.method(window.localStorage, 'getItem')
  window.localStorage.setItem(key, JSON.stringify({ groupBy: 'workspace-tree', archivedFilter: 'show' }))
  tick()
  onStorage({ key })
  assert.equal(reads.mock.callCount(), 0)
  assert.deepEqual(state(), ['flat', 'only', []])

  const watched = fakeSignal(listScope('workspace', 'default'))
  fake.sidebar.set([browserEntry(watched), browserEntry(archive)])
  assert.equal(archive.subscriberCount, 0)
  archive.set(listScope('flat', 'show'))
  assert.deepEqual(state(), ['workspace', 'default', []])
  watched.set(undefined)
  assert.deepEqual(state(), ['workspace-tree', 'show', [250]])
  assert.equal(windowListeners.get('storage').size, 1)
  watched.set(listScope('flat', 'only'))
  assert.deepEqual(state(), ['flat', 'only', []])
  off()
  fake.sidebar.set([native])
  assert.equal(watched.subscriberCount, 0)
  assert.deepEqual(state(), ['workspace-tree', 'show', [1000]])
})

test('polls only for missing grouping while a legacy list supplies its own archive filter', t => {
  const key = 'dsh.workspace.view.v5'
  const legacy = fakeSignal({ excludedIds: new Set(), archiveFilter: 'only' })
  const fake = mount({ [key]: FLAT_STORE }, undefined, { browsers: [browserEntry(legacy)] })
  t.after(() => unmount(fake))
  const group = fake.entries[0].descriptor.inject('session-1').hooks.flatSidebar
  const filter = fake.services.get('miorinWorkspaceArchiveFilter')
  const state = () => [group.getSnapshot(), filter.getSnapshot(), delays()]
  assert.deepEqual(state(), ['flat', 'only', [1000]])
  const off = filter.subscribe(() => {})
  window.localStorage.setItem(key, JSON.stringify({ state: { groupBy: 'workspace-tree' }, archivedFilter: 'default' }))
  storage(key)
  assert.deepEqual(state(), ['workspace-tree', 'only', [1000]])
  legacy.set(listScope('unrecognized', 'show'))
  window.localStorage.setItem(key, JSON.stringify({ groupBy: 'unknown-mode', archivedFilter: 'only' }))
  storage(key)
  assert.deepEqual(state(), ['unknown', 'show', [1000]])
  window.localStorage.setItem(key, 'broken')
  for (const { callback } of intervals.values()) callback()
  assert.deepEqual(state(), ['unknown', 'show', [1000]])
  window.localStorage.removeItem(key)
  storage(null)
  assert.deepEqual(state(), ['workspace', 'show', [1000]])
  legacy.set(listScope('flat', 'unrecognized'))
  assert.deepEqual(state(), ['workspace', 'default', [250]])
  off()
})

test('shares the view read, changes cadence only on first/last subscription and releases it on unload', t => {
  const key = 'dsh.workspace.view.v5'
  const fake = mount()
  t.after(() => unmount(fake))
  const group = fake.entries[0].descriptor.inject('session-1').hooks.flatSidebar
  const filter = fake.services.get('miorinWorkspaceArchiveFilter')
  const tick = () => [...intervals.values()][0].callback()
  const state = () => [group.getSnapshot(), filter.getSnapshot()]
  const groups = []
  const filters = []
  group.subscribe(() => groups.push(group.getSnapshot()))
  assert.deepEqual(state(), ['workspace', 'default'])
  assert.deepEqual(delays(), [1000])
  assert.equal(filter.set, undefined)

  const reads = t.mock.method(window.localStorage, 'getItem')
  const parse = t.mock.method(JSON, 'parse')
  window.localStorage.setItem(key, JSON.stringify({ state: { groupBy: 'flat' }, archivedFilter: 'only' }))
  assert.equal(filter.getSnapshot(), 'only')
  assert.deepEqual(groups, [])
  const first = filter.subscribe(() => filters.push(filter.getSnapshot()))
  const second = filter.subscribe(() => {})
  assert.deepEqual(delays(), [250])
  assert.deepEqual(state(), ['flat', 'only'])
  assert.equal(reads.mock.callCount(), 2)
  for (let i = 0; i < 4; i++) tick()
  storage('unrelated')
  assert.equal(reads.mock.callCount(), 6)
  assert.equal(parse.mock.callCount(), 1)
  window.localStorage.setItem(key, JSON.stringify({ groupBy: 'workspace-tree', archivedFilter: 'only' }))
  storage(key)
  assert.deepEqual(state(), ['workspace-tree', 'only'])
  window.localStorage.setItem(key, JSON.stringify({ groupBy: 'workspace-tree', state: { archivedFilter: 'only' } }))
  tick()
  assert.deepEqual(state(), ['workspace-tree', 'default'])
  assert.deepEqual(groups, ['flat', 'workspace-tree'])
  assert.deepEqual(filters, ['default'])
  window.localStorage.setItem(key, 'not json')
  tick()
  tick()
  assert.equal(parse.mock.callCount(), 4)
  assert.deepEqual(state(), ['unknown', 'default'])
  window.localStorage.removeItem(key)
  storage(null)
  assert.deepEqual(state(), ['workspace', 'default'])
  reads.mock.mockImplementationOnce(() => { throw new Error('denied') })
  tick()
  assert.deepEqual(state(), ['unknown', 'default'])
  tick()
  assert.deepEqual(state(), ['workspace', 'default'])

  first()
  first()
  assert.deepEqual(delays(), [250])
  second()
  assert.deepEqual(delays(), [1000])
  const late = filter.subscribe(() => {})
  const staleTick = [...intervals.values()][0].callback
  const before = reads.mock.callCount()
  unmount(fake)
  late()
  staleTick()
  filter.subscribe(() => {})()
  assert.equal(reads.mock.callCount(), before)
  assert.equal(fake.services.size, 0)
  assert.deepEqual(delays(), [])
})

test('removes the poll, the listener and the entry on unload', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  assert.equal(intervals.size, 1)
  assert.equal(windowListeners.get('storage')?.size, 1)

  unmount(fake)

  assert.equal(intervals.size, 0)
  assert.equal(windowListeners.get('storage')?.size, 0)
  assert.equal(fake.entries.length, 0)
  assert.equal(fake.namespaces.has('dsh-workspace-title-badge'), false)
})

// The sidebar's Workspace menu is a set of context-menu contributions. The
// plugin contributes one bridge target; these tests pin that bridge.

const RENAME_ID = 'workspace.rename/rename'
const REVEAL_ID = 'open-in-app.workspace/reveal'
const DELETE_ID = 'workspace.delete/delete'

/** The shipped-sidebar shape: rename, native reveal, then destructive delete. */
function sidebarViews({ renamed = 0, revealed = 0, deleted = 0 } = {}) {
  const runs = { renamed, revealed, deleted }
  const views = [
    {
      id: RENAME_ID, label: 'Rename', icon: { key: 'workspace.rename' },
      run: () => { runs.renamed += 1 },
    },
    {
      id: REVEAL_ID, label: 'Show in Finder', icon: { key: 'open-in-app.reveal' },
      run: () => { runs.revealed += 1 },
    },
    {
      id: DELETE_ID, label: 'Delete workspace', icon: { key: 'workspace.delete' },
      danger: true, separatorBefore: true, run: () => { runs.deleted += 1 },
    },
  ]
  return { views, runs }
}

const MENU_TARGET = 'dsh-workspace-title-badge.workspace'
const WORKSPACE_TARGET = { workspaceId: 'w-1', path: WORKSPACE.path, displayTitle: '默认工作区' }

test('registers one bridge contribution for a target family of its own', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  assert.equal(menus.calls.registered.length, 1)
  const contribution = menus.calls.registered[0]
  assert.equal(contribution.target, MENU_TARGET)
  assert.equal(typeof contribution.resolve, 'function')
  unmount(fake)
  assert.equal(menus.calls.unregistered, 1)
})

test('bridges every sidebar workspace action except delete', async () => {
  const { views } = sidebarViews()
  const menus = fakeMenus({ views })
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const contribution = menus.calls.registered[0]
  const controller = new AbortController()
  const actions = await contribution.resolve(WORKSPACE_TARGET, controller.signal)

  assert.deepEqual(menus.calls.resolved, [{ kind: 'workspace', value: WORKSPACE_TARGET }])
  assert.deepEqual(actions.map(action => action.id), [RENAME_ID, REVEAL_ID])
  assert.equal(actions[0].label, 'Rename')
  assert.equal(actions[0].icon.key, 'workspace.rename')
  assert.equal(actions[1].icon.key, 'open-in-app.reveal')
  // The destructive contribution is dropped with its separator.
  assert.equal(actions.some(action => action.id === DELETE_ID), false)
  unmount(fake)
})

test('delegates the selected action to the sidebar occurrence', async () => {
  const { views, runs } = sidebarViews()
  const menus = fakeMenus({ views })
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const contribution = menus.calls.registered[0]
  const controller = new AbortController()
  const actions = await contribution.resolve(WORKSPACE_TARGET, controller.signal)

  actions[0].run()
  assert.deepEqual(menus.calls.selected, [RENAME_ID])
  assert.equal(runs.renamed, 1)
  assert.equal(runs.deleted, 0)
  unmount(fake)
})

test('releases the sidebar occurrence when the menu is dismissed', async () => {
  const { views } = sidebarViews()
  const menus = fakeMenus({ views })
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const contribution = menus.calls.registered[0]
  const controller = new AbortController()
  await contribution.resolve(WORKSPACE_TARGET, controller.signal)
  assert.equal(menus.calls.disposed, 0)

  controller.abort()
  await Promise.resolve()

  assert.equal(menus.calls.disposed, 1)
  unmount(fake)
})

test('runs the chosen action although the shared popup releases the outer occurrence first', async () => {
  const { views, runs } = sidebarViews()
  const menus = fakeMenus({ views })
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const contribution = menus.calls.registered[0]
  const controller = new AbortController()
  const actions = await contribution.resolve(WORKSPACE_TARGET, controller.signal)

  // The shared popup disposes its occurrence, then invokes the callback. The
  // inner occurrence must still be selectable, and must not be released twice.
  controller.abort()
  actions[0].run()
  await Promise.resolve()

  assert.equal(runs.renamed, 1)
  assert.equal(menus.calls.disposed, 1)
  unmount(fake)
})

test('joins nested actions onto the same sidebar occurrence', async () => {
  const runs = { nested: 0 }
  const views = [{
    id: 'open-in-app.workspace/open', label: 'Open in', children: [
      { id: 'open-in-app.workspace/open/editor', label: 'Editor', run: () => { runs.nested += 1 } },
    ],
  }]
  const menus = fakeMenus({ views })
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const contribution = menus.calls.registered[0]
  const actions = await contribution.resolve(WORKSPACE_TARGET, new AbortController().signal)
  assert.equal(actions[0].run, undefined)
  actions[0].children[0].run()
  assert.deepEqual(menus.calls.selected, ['open-in-app.workspace/open/editor'])
  assert.equal(runs.nested, 1)
  unmount(fake)
})

test('renders the More button collapsed until the label asks for it', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  const slot = menuSlot(node)
  const button = menuButton(node)
  assert.ok(slot)
  assert.ok(button)
  // Zero-width slot, clipped button, no divider: the header keeps its space.
  assert.equal(slot.props.style.width, 0)
  // `clip` keeps focus from scrolling the collapsed 0-width wrapper.
  assert.equal(slot.props.style.overflow, 'clip')
  assert.equal(slot.props.style.marginInlineStart, '-4px')
  assert.match(slot.props.style.transition, /width 160ms/)
  assert.equal(node.children.some(child => child.props?.key === 'divider'), false)
  assert.equal(button.type, 'button')
  assert.equal(button.props['aria-haspopup'], 'menu')
  assert.equal(button.props['aria-expanded'], false)
  // The shared popup exempts explicit triggers from outside-click dismissal.
  assert.equal(button.props['data-context-menu-trigger'], '')
  assert.equal(button.props.style.width, '24px')
  assert.equal(button.props.style.height, '24px')
  assert.equal(button.props.style.color, 'var(--dsw-alias-label-tertiary)')
  assert.equal(button.props.style.opacity, 0)
  assert.equal(button.props.style.pointerEvents, 'none')
  assert.equal(button.children[0].type, ELLIPSIS_ICON)

  // Grouped mode keeps the label and its button out of the header.
  assert.equal(render(fake, { mode: 'workspace', workspaces: [WORKSPACE] }), null)
  // A Workspace without a path has no sidebar menu either, so no button.
  assert.equal(menuButton(render(fake, {
    mode: 'flat', workspaces: [{ ...WORKSPACE, path: undefined }],
  })), undefined)
  unmount(fake)
})

test('reveals the button on hover and on keyboard focus', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  assert.equal(typeof node.props.onPointerEnter, 'function')
  assert.equal(typeof node.props.onPointerLeave, 'function')
  const button = menuButton(node)

  stateCalls.length = 0
  node.props.onPointerEnter()
  assert.deepEqual(stateCalls, [true])
  stateCalls.length = 0
  node.props.onPointerLeave()
  assert.deepEqual(stateCalls, [false])
  stateCalls.length = 0
  button.props.onFocus({ currentTarget: { matches: selector => selector === ':focus-visible' } })
  assert.deepEqual(stateCalls, [true])
  stateCalls.length = 0
  button.props.onFocus({
    currentTarget: {
      matches: selector => selector === ':focus-visible',
      hasAttribute: name => name === 'data-dsh-automatic-focus',
    },
  })
  assert.deepEqual(stateCalls, [false], 'ring-suppressed automatic focus does not hold the button open')
  stateCalls.length = 0
  button.props.onBlur()
  assert.deepEqual(stateCalls, [false])
  unmount(fake)
})

test('re-hides the More button after a pointer toggle without requiring blur', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const next = renderSequence(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  const stopPropagation = () => {}
  const pointerFocus = { currentTarget: { matches: () => false } }
  const click = {
    stopPropagation,
    currentTarget: { focus() {}, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) },
  }

  next().props.onPointerEnter()
  menuButton(next()).props.onPointerDown({ stopPropagation })
  menuButton(next()).props.onFocus(pointerFocus)
  menuButton(next()).props.onClick(click)
  assert.equal(menuButton(next()).props['aria-expanded'], true)
  menuButton(next()).props.onPointerDown({ stopPropagation })
  menuButton(next()).props.onFocus(pointerFocus)
  menuButton(next()).props.onClick(click)
  assert.equal(menuButton(next()).props['aria-expanded'], false)
  assert.equal(menuSlot(next()).props.style.width, '24px')
  next().props.onPointerLeave()
  assert.equal(menuSlot(next()).props.style.width, 0)

  // Switching to the keyboard can reveal it even without a fresh focus event.
  menuButton(next()).props.onKeyDown({ key: 'Enter', currentTarget: { matches: selector => selector === ':focus-visible' } })
  assert.equal(menuSlot(next()).props.style.width, '24px')
  // A pointer press can take over the still-focused button without a new focus event.
  next().props.onPointerEnter()
  menuButton(next()).props.onPointerDown({ stopPropagation })
  next().props.onPointerLeave()
  assert.equal(menuSlot(next()).props.style.width, 0)
  unmount(fake)
})

test('keeps the button revealed while its menu is open', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const open = { kind: MENU_TARGET, value: { workspaceId: 'w-1' } }
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE], active: open })
  const slot = menuSlot(node)
  const button = menuButton(node)
  assert.equal(slot.props.style.width, '24px')
  assert.equal(slot.props.style.marginInlineStart, 0)
  assert.equal(button.props.style.opacity, 1)
  assert.equal(button.props.style.transform, 'none')
  assert.equal(button.props.style.pointerEvents, 'auto')
  assert.equal(button.props['aria-expanded'], true)
  unmount(fake)
})

test('keeps the button visible where the pointer cannot hover', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus, hover: false })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  assert.equal(menuSlot(node).props.style.width, '24px')
  assert.equal(menuButton(node).props.style.opacity, 1)
  assert.equal(menuButton(node).props['aria-expanded'], false)
  unmount(fake)
})

test('opens the bridged target at the button’s bottom-left', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  const button = menuButton(node)
  const event = {
    stopped: 0,
    stopPropagation() { this.stopped += 1 },
    currentTarget: {
      focused: 0,
      focus() { this.focused += 1 },
      getBoundingClientRect: () => ({ left: 120, bottom: 48 }),
    },
  }
  button.props.onClick(event)
  assert.equal(event.stopped, 1)
  assert.equal(event.currentTarget.focused, 1)
  assert.deepEqual(menus.calls.opened, [{
    target: {
      kind: 'dsh-workspace-title-badge.workspace',
      value: { workspaceId: 'w-1', path: WORKSPACE.path, displayTitle: '默认工作区' },
    },
    point: { x: 120, y: 48 },
  }])
  unmount(fake)
})

test('binds the official right-click gesture to the same target as the button', () => {
  const menus = fakeMenus()
  const gesture = fakeGesture()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const node = render(fake, {
    mode: 'flat', workspaces: [WORKSPACE], useContextMenu: gesture.useContextMenu,
  })
  menuButton(node).props.onClick({
    stopPropagation() {},
    currentTarget: {
      focus() {},
      getBoundingClientRect: () => ({ left: 120, bottom: 48 }),
    },
  })

  assert.equal(gesture.calls.bound.length, 1)
  assert.deepEqual(gesture.calls.bound[0].target, menus.calls.opened[0].target)
  assert.equal(gesture.calls.bound[0].target.kind, MENU_TARGET)
  // Right-click joins the pointer gesture without adding a second keyboard
  // stop; the ellipsis button owns that role.
  assert.equal(gesture.calls.bound[0].handlers.tabIndex, -1)
  assert.equal(node.props.tabIndex, -1)
  assert.equal(typeof node.props.onContextMenu, 'function')
  unmount(fake)
})

test('leaves right-click native without the gesture factory or a menu service', () => {
  const withMenus = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus: fakeMenus() })
  const unbound = render(withMenus, { mode: 'flat', workspaces: [WORKSPACE] })
  assert.equal(unbound.props.onContextMenu, undefined)
  assert.equal(unbound.props.tabIndex, undefined)
  // The button still opens the bridged menu; only the extra gesture is gone.
  assert.ok(menuButton(unbound))
  unmount(withMenus)

  const gesture = fakeGesture()
  const withoutMenus = mount({ 'dsh.workspace.view.v5': FLAT_STORE })
  const noService = render(withoutMenus, {
    mode: 'flat', workspaces: [WORKSPACE], useContextMenu: gesture.useContextMenu,
  })
  assert.equal(noService.props.onContextMenu, undefined)
  assert.equal(gesture.calls.bound.length, 0)
  unmount(withoutMenus)
})

test('binds right-click only where the sidebar row has a path', () => {
  const gesture = fakeGesture()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus: fakeMenus() })
  const node = render(fake, {
    mode: 'flat',
    workspaces: [{ ...WORKSPACE, path: undefined }],
    useContextMenu: gesture.useContextMenu,
  })
  assert.equal(menuButton(node), undefined)
  assert.equal(node.props.onContextMenu, undefined)
  assert.equal(gesture.calls.bound.length, 0)
  unmount(fake)
})

test('survives a gesture factory that returns no bindings', () => {
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus: fakeMenus() })
  const node = render(fake, {
    mode: 'flat', workspaces: [WORKSPACE], useContextMenu: () => ({}),
  })
  assert.equal(node.props.onContextMenu, undefined)
  assert.ok(menuButton(node))
  unmount(fake)
})

test('closes its own menu on a second press', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const open = { kind: MENU_TARGET, value: { workspaceId: 'w-1' } }
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE], active: open })
  const button = menuButton(node)
  let focused = 0
  button.props.onClick({
    stopPropagation() {},
    currentTarget: { focus() { focused += 1 }, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) },
  })
  assert.equal(focused, 1)
  assert.equal(menus.calls.closed, 1)
  assert.equal(menus.calls.opened.length, 0)
  unmount(fake)
})

test('marks the button expanded while its own target is open', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, undefined, { menus })
  const open = { kind: MENU_TARGET, value: { workspaceId: 'w-1' } }
  assert.equal(menuButton(render(fake, { mode: 'flat', workspaces: [WORKSPACE], active: open })).props['aria-expanded'], true)
  const other = { kind: MENU_TARGET, value: { workspaceId: 'w-2' } }
  assert.equal(menuButton(render(fake, { mode: 'flat', workspaces: [WORKSPACE], active: other })).props['aria-expanded'], false)
  unmount(fake)
})

test('falls back to a local ellipsis glyph without the shared icon module', () => {
  const menus = fakeMenus()
  const fake = mount({ 'dsh.workspace.view.v5': FLAT_STORE }, { primitives: null }, { menus })
  const node = render(fake, { mode: 'flat', workspaces: [WORKSPACE] })
  // Text plus the reveal slot; the button itself sits inside the slot.
  assert.equal(node.children.length, 2)
  const button = menuButton(node)
  assert.equal(button.children[0].type, 'svg')
  assert.equal(button.children[0].props.width, 16)
  assert.equal(button.children[0].children.length, 3)
  unmount(fake)
})
