/**
 * Browser half of `dsh-workspace-title-badge`, built from this source by
 * `node scripts/build.mjs` into `client.js`.
 *
 * The sidebar's "in one list" grouping mixes sessions from every Workspace and
 * draws no Workspace header; the grouped modes name each Workspace instead.
 * This module puts the open Session's Workspace name immediately after the
 * Session title in the conversation header, and only while the sidebar lists
 * sessions flat. An ellipsis button beside that name opens the sidebar
 * Workspace's own "More" menu without its delete action; right-clicking the
 * name opens the very same menu.
 *
 * Seam: the conversation header declares the public
 * `conversation.session.header.actions` list. An entry there receives the
 * Session scope id as the first argument of its `inject` factory, and the
 * renderer binds the standard `useWorkspaces` selector hook at the render
 * position (ui-workspace provides it), so the workspace lookup and the rename
 * follow-up need no private access. The renderer also binds the standard
 * `useContextMenu` gesture factory (ui-context-menu provides it): its
 * `getTriggerProps` returns the same pointer and keyboard binding the sidebar
 * workspace row spreads, so right-clicking the name reuses the official
 * trigger instead of a local `onContextMenu`. The list renders ascending by
 * `order`, right after the title, so the entry holds a leading negative order:
 * it must precede the preset label (-10), which otherwise takes the spot
 * beside the title.
 *
 * The label reuses the sidebar's presentation: the first-use Workspace's
 * stored title (`default-workspace`) becomes the shared localized default name
 * from the common locale dictionary (`workspace.defaultName`), every other
 * title stays verbatim, and the shared icon set supplies the closed folder
 * glyph. Both are optional and degrade to the plain title. The ellipsis button
 * stays collapsed until the label is hovered, the button has keyboard focus, or
 * its menu is open; devices without hover keep it visible, so the only pointer
 * entry does not disappear there.
 *
 * The menu is not a component of the sidebar: ui-workspace declares it as
 * structured contributions to the shared context-menu target family
 * `workspace`, so the entries, their order, icons, separators, permission
 * checks, dialogs and failure toasts all belong to the contributing plugins.
 * Copying that list here would rot. Instead this plugin declares its own target
 * family and contributes one bridge entry: opening from the header (button or
 * right-click) resolves the sidebar's `workspace` target through
 * `ctx.contextMenus.resolve()`, forwards every action except the
 * `workspace.delete` contribution, and delegates selection back to that
 * occurrence. The shared popup then draws the rows itself, so the menu stays
 * official and dynamically gains contributions from any other plugin. The
 * bridge is read-only: it never registers, mutates or dismisses the sidebar's
 * own entries.
 *
 * The active shared sidebar publishes grouping and archive filtering through
 * `ordinaryListScope`. The native sidebar and older lists may omit some or all
 * of this state. Only then do we watch `dsh.workspace.view.v5` for missing
 * fields, polling for local changes and listening for `storage` across windows.
 * We provide `miorinWorkspaceArchiveFilter` directly from those two sources.
 *
 * Fail-safety, in this order:
 * - A missing key is the shipped default (`workspace`, grouped): the label
 *   stays hidden on a fresh browser that never changed the mode.
 * - An unreadable value (storage denied, a renamed store, unexpected JSON)
 *   is `unknown` and fails open: the label shows rather than silently
 *   disappearing, so the context survives a DSH upgrade.
 * - No standard hook, no matching Workspace, no title, or an empty path
 *   renders nothing at all and leaves the header exactly as DSH draws it.
 * - No context-menu service leaves the label a plain display label: the button
 *   is omitted rather than opening a broken popup. An empty resolved menu still
 *   opens the shared popup empty, matching how the sidebar treats a provider
 *   that offers no action.
 * - A shell that binds no `useContextMenu` factory keeps the button working
 *   but leaves right-click to the browser; the gesture is additive, not a
 *   second menu implementation.
 *
 * Every listener and the poll are registered inside `ctx.effect` and removed
 * on unload with the slot entry.
 */

import * as React from 'react'
import { HEADER_BADGE_CSS, isHoverCapable, renderHeaderBadge, useHeaderBadgeReveal } from '@miorin/dsh-header-badge'
import {
  ARCHIVE_FILTER_SERVICE, WORKSPACE_VIEW_KEY, asArchiveFilter, createOrdinaryListSource, isGroupBy,
  type ArchiveFilter, type GroupBy as SidebarGroupBy,
} from '@miorin/dsh-session-list/scope'
import type { Context } from '@deepseek-ai/cordis'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { BuiltInLocaleId, LocaleId } from '@deepseek-ai/dsh-client-locale/client'
import type {
  ContextMenus,
  ContextMenuTarget,
  ContextMenuTargetMap,
  ContextMenuTriggerProps,
  MenuAction,
  MenuActionView,
  MenuPoint,
  MenuResolution,
} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { ConversationHeaderActionOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { IconProps } from '@deepseek-ai/dsh-client-ui-primitives'
// Side-effect type imports: they load the declaration merges behind the
// renderer's `ctx.slots` service, ui-sidebar's `sidebar.workspaces` slot, and
// ui-workspace's `workspace` menu target.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { ComposedProps, LocaleDictOf, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** The locale namespace this entry owns. Declared here so its dictionary keys are typed. */
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'dsh-workspace-title-badge': 'hint' | 'menu'
  }
}

/**
 * This plugin's private context-menu target family: the shared popup captures
 * it, then re-resolves the sidebar's `workspace` family from it.
 */
declare module '@deepseek-ai/dsh-client-ui-context-menu/client' {
  interface ContextMenuTargetMap {
    'dsh-workspace-title-badge.workspace': {
      readonly workspaceId: WorkspaceId
      readonly path: string
      readonly displayTitle: string
    }
  }
}

const NS = 'dsh-workspace-title-badge' as const
const SLOT = 'conversation.session.header.actions' as const
const ENTRY_ID = 'workspace-label'
/** The store's shipped default; a missing key means the mode was never changed. */
const DEFAULT_GROUP_BY = 'workspace' as const
/**
 * The directory name the first-use Workspace keeps on disk and in its
 * stored title; the sidebar labels that title as the default Workspace.
 */
const DEFAULT_WORKSPACE_TITLE = 'default-workspace'
/** Common locale key behind the sidebar's localized default name. */
const DEFAULT_WORKSPACE_NAME_KEY = 'workspace.defaultName' as const
/** Grouping modes ui-workspace persists, plus the fail-open `unknown` read. */
type GroupBy = SidebarGroupBy | 'unknown'
const LABEL_POLL_MS = 1000
const FILTER_POLL_MS = 250
const STABLE_EMPTY_ITEMS: readonly WorkspaceView[] = []
/**
 * The actions list sorts ascending and renders right after the title. The
 * preset label holds -10 as the first static context, so a lower order is
 * what keeps the workspace name literally next to the title.
 */
const LEADING_ORDER = -20
/** The context-menu target family the sidebar's Workspace entries use. */
const WORKSPACE_TARGET = 'workspace' as const
/** Our own family: every activation bridges the Workspace family through it. */
const MENU_TARGET = 'dsh-workspace-title-badge.workspace' as const
/**
 * Contribution prefix of the sidebar's destructive entry. Action view ids
 * are `workspace.delete/<action id>`; the contribution stays the stable
 * unit, so a rename of its single action does not leak it through.
 */
const DELETE_CONTRIBUTION = 'workspace.delete/'
/**
 * The shared popup waits for every contribution before opening; the menu
 * budget is 1000ms. Return what has resolved shortly before that deadline
 * so a slow provider cannot turn our bridge into a timeout notice.
 */
const MENU_READY_BUDGET_MS = 900

const LABELS: Record<BuiltInLocaleId, LocaleDictOf<typeof NS>> & Record<LocaleId, LocaleDictOf<typeof NS>> = {
  en: { hint: 'Workspace: {workspace}', menu: 'Workspace actions for {workspace}' },
  zh: { hint: '工作区：{workspace}', menu: '工作区操作：{workspace}' },
  ja: { hint: 'ワークスペース：{workspace}', menu: 'ワークスペースの操作：{workspace}' },
  de: { hint: 'Arbeitsbereich: {workspace}', menu: 'Aktionen für {workspace}' },
  es: { hint: 'Espacio de trabajo: {workspace}', menu: 'Acciones de {workspace}' },
  fr: { hint: 'Espace de travail : {workspace}', menu: 'Actions de {workspace}' },
  pt: { hint: 'Espaço de trabalho: {workspace}', menu: 'Ações de {workspace}' },
  ru: { hint: 'Рабочая область: {workspace}', menu: 'Действия с {workspace}' },
}

const WORKSPACE_BADGE_STYLE: React.CSSProperties = {
  color: 'var(--dsw-alias-label-secondary)',
}

/**
 * Shared title-first / reduced-motion badge CSS plus workspace-badge spacing:
 * - Pulls back by 8px to cancel the breadcrumb title's trailing padding only
 *   when this badge is the first rendered item in `header.actions`, so an
 *   earlier action keeps the full cluster gap.
 * - Tightens the workspace name cap on narrow rows via `@container` so the
 *   slide-out ellipsis button stays reachable beside the title.
 */
const STYLES = `${HEADER_BADGE_CSS}
[data-session-workspace-label] {
  margin-inline-start: -8px;
}
[data-slot="conversation.session.header.actions"] > [data-slot-item]:has(> :not(style, [hidden])) ~ [data-slot-item] > [data-session-workspace-label] {
  margin-inline-start: 0;
}
@container (max-width: 540px) {
  [data-session-workspace-label] { --dsh-header-badge-max-width: 8em; }
}
@container (max-width: 420px) {
  [data-session-workspace-label] { --dsh-header-badge-max-width: 6em; }
}
`

/** The shared icon component shape used by the label and its button. */
type IconComponent = React.FunctionComponent<IconProps>

/**
 * The module-table icon set, as this module reads it. The package is optional
 * in the shell, so every lookup degrades to text or to the inline glyph.
 * Internal shape, verified against 0.2.2-rc.5.
 */
interface SharedIconSet {
  readonly IconFolderCloseRegular?: unknown
  readonly IconEllipsisOutlineRegular?: unknown
}

/** The menu target this plugin contributes: the sidebar Workspace identity. */
type MenuTarget = Extract<ContextMenuTarget, { kind: typeof MENU_TARGET }>

/** The injected share of one header entry, before the renderer binds its hooks. */
interface LabelInjected {
  readonly sessionId: string
  readonly requestMenu: (target: MenuTarget, point: MenuPoint) => void
  readonly closeMenu: () => void
  readonly menuAlwaysVisible: boolean
  readonly hooks: {
    readonly flatSidebar: Signal<GroupBy>
    readonly menuReady: Signal<boolean>
    readonly menuActive: Signal<ContextMenuTarget | null>
  }
}

/** Complete props of the header entry: framework shares, this entry's inject, and locale. */
type LabelProps = ComposedProps<
  typeof SLOT,
  string,
  never,
  undefined,
  LabelInjected,
  never,
  typeof NS
> & ConversationHeaderActionOwnerProps

/** A minimal observable: the renderer binds it into a selector hook. */
interface Signal<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  set(next: T): void
}

/** Selection bookkeeping shared by one bridged menu occurrence. */
interface BridgeState {
  readonly inner: MenuResolution
  selected: boolean
}

const browserWindow = (): Window | undefined => (typeof window === 'undefined' ? undefined : window)

/** Last path segment, for a Workspace whose title is empty. */
const basename = (path: unknown): string => {
  if (typeof path !== 'string') return ''
  const parts = path.split(/[\\/]/).filter((part) => part !== '')
  return parts.length === 0 ? '' : parts[parts.length - 1]
}

/** Is this value a shared icon component? */
const isIconComponent = (value: unknown): value is IconComponent => typeof value === 'function'

/** Find the grouping mode in the persisted store, whatever wrapper it uses. */
const findGroupBy = (root: unknown): GroupBy | undefined => {
  const queue: { readonly value: unknown; readonly depth: number }[] = [{ value: root, depth: 0 }]
  while (queue.length > 0) {
    const head = queue.shift()
    if (head === undefined) break
    const { value, depth } = head
    if (value === null || typeof value !== 'object' || depth > 4) continue
    if ('groupBy' in value && isGroupBy(value.groupBy)) return value.groupBy
    // Any stored wrapper (a zustand persist envelope, a versioned state) is
    // walked until the mode shows up; only a recognized mode is ever read.
    for (const child of Object.values(value as Readonly<Record<string, unknown>>)) {
      queue.push({ value: child, depth: depth + 1 })
    }
  }
  return undefined
}

/** A minimal observable: the renderer binds it into a selector hook. */
const createSignal = <T>(initial: T): Signal<T> => {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (next) => {
      if (next === value) return
      value = next
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          console.error(`${NS}: a label subscriber failed`, error)
        }
      }
    },
  }
}

/** Follow the winning list, sharing one read per tick only while storage is needed. */
function watchWorkspaceView(ctx: Context, flatSidebar: Signal<GroupBy>) {
  const page = browserWindow()
  const list = createOrdinaryListSource(ctx.slots)
  const archive = createSignal<ArchiveFilter>('default')
  let disposed = false
  let subscribers = 0
  let previous: string | null | undefined
  let cached: { groupBy: GroupBy; filter: ArchiveFilter } = { groupBy: 'unknown', filter: 'default' }
  const readStoredView = () => {
    let raw: string | null | undefined
    try {
      raw = page?.localStorage?.getItem(WORKSPACE_VIEW_KEY)
    } catch {
      // Denied storage is unknown. Only a missing key selects the shipped grouping.
    }
    if (raw === previous) return cached
    previous = raw
    let view: unknown
    if (typeof raw === 'string') {
      try { view = JSON.parse(raw) } catch { /* Keep malformed text cached until it changes. */ }
    }
    const filter = typeof view === 'object' && view !== null && 'archivedFilter' in view ? view.archivedFilter : undefined
    cached = {
      groupBy: raw === null ? DEFAULT_GROUP_BY : findGroupBy(view) ?? 'unknown',
      filter: asArchiveFilter(filter),
    }
    return cached
  }

  let timer: number | undefined
  let pollMs: number | undefined
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WORKSPACE_VIEW_KEY) sync()
  }
  function poll(delay: number | undefined) {
    if (!page || delay === pollMs) return
    if (timer !== undefined) page.clearInterval(timer)
    if (delay === undefined) page.removeEventListener('storage', onStorage)
    else if (pollMs === undefined) page.addEventListener('storage', onStorage)
    timer = delay === undefined ? undefined : page.setInterval(sync, delay)
    pollMs = delay
  }

  function sync() {
    if (disposed) return
    // A queued storage event or timer may outlive the browser that needed it.
    const scope = list.getSnapshot()
    if (scope?.groupBy !== undefined) {
      poll(undefined)
      flatSidebar.set(scope.groupBy)
      archive.set(scope.archiveFilter)
      return
    }
    poll(!scope && subscribers > 0 ? FILTER_POLL_MS : LABEL_POLL_MS)
    const stored = readStoredView()
    flatSidebar.set(stored.groupBy)
    archive.set(scope?.archiveFilter ?? stored.filter)
  }

  const unprovide = ctx.provide(ARCHIVE_FILTER_SERVICE, {
    // React reads before subscribing. Refresh a slow poll's stale snapshot
    // without publishing a header update during the list's render.
    getSnapshot() {
      if (disposed || subscribers > 0) return archive.getSnapshot()
      return list.getSnapshot()?.archiveFilter ?? readStoredView().filter
    },
    subscribe(listener: () => void) {
      if (disposed) return () => {}
      if (++subscribers === 1) sync()
      let off: (() => void) | undefined = archive.subscribe(listener)
      return () => {
        if (!off) return
        off()
        off = undefined
        if (--subscribers === 0 && !disposed && pollMs === FILTER_POLL_MS) poll(LABEL_POLL_MS)
      }
    },
  })
  const stopList = list.subscribe(sync)
  sync()
  return () => {
    disposed = true
    stopList()
    poll(undefined)
    unprovide()
  }
}

/** The Workspace accounting for one Session, if any. */
const findWorkspace = (
  items: readonly WorkspaceView[] | undefined,
  sessionId: SessionId | string,
): WorkspaceView | undefined => {
  if (!Array.isArray(items)) return undefined
  return items.find((item) => {
    if (item === null || typeof item !== 'object') return false
    const sessionIds: readonly SessionId[] = Array.isArray(item.sessionIds) ? item.sessionIds : []
    return sessionIds.some((id) => id === sessionId)
  })
}

/**
 * The name the sidebar shows for a Workspace: the localized default name
 * for the first-use Workspace, its own title otherwise, and the directory
 * basename when the title is empty. A missing dictionary entry leaves the
 * stored title in place rather than showing a raw locale key.
 */
const workspaceLabel = (workspace: WorkspaceView | undefined, defaultName: string): string => {
  if (workspace === undefined) return ''
  if (typeof workspace.title === 'string' && workspace.title.trim() !== '') {
    const title = workspace.title.trim()
    return title === DEFAULT_WORKSPACE_TITLE && defaultName !== ''
      ? defaultName
      : title
  }
  return basename(workspace.path)
}

/** Resolve the shared default name; the key itself means it was not registered. */
const resolveDefaultName = (t: TranslateNS<typeof NS>): string => {
  const translated = t(DEFAULT_WORKSPACE_NAME_KEY)
  return typeof translated === 'string' && translated !== DEFAULT_WORKSPACE_NAME_KEY
    ? translated
    : ''
}

/** Is this resolved view the sidebar's destructive Workspace entry? */
const isDeleteView = (view: MenuActionView): boolean => typeof view?.id === 'string'
  && view.id.startsWith(DELETE_CONTRIBUTION)

/**
 * Project one resolved sidebar view onto the action the shared popup
 * accepts. Every presentation field is forwarded unchanged — the popup's
 * `contextMenu.icon` slot, shortcut catalog, danger and submenu styling
 * then do exactly what they do for the sidebar. Leaf actions delegate
 * selection back to the sidebar occurrence instead of reimplementing it.
 * @param view - one immutable presentation from `resolve()`.
 * @param state - the sidebar occurrence and whether a leaf was chosen.
 */
const bridgeAction = (view: MenuActionView, state: BridgeState): MenuAction => {
  const icon = view.icon !== undefined ? { icon: { ...view.icon } } : {}
  const children = view.children
  const run = Array.isArray(children)
    ? { children: children.map((child) => bridgeAction(child, state)) }
    : {
        run: () => {
          state.selected = true
          state.inner.select(view.id)
        },
      }
  return {
    id: view.id,
    label: view.label,
    ...(view.commandId !== undefined ? { commandId: view.commandId } : {}),
    ...(view.disabled !== undefined ? { disabled: view.disabled } : {}),
    ...icon,
    ...(view.danger !== undefined ? { danger: view.danger } : {}),
    ...(view.separatorBefore !== undefined ? { separatorBefore: view.separatorBefore } : {}),
    ...(view.afterContent !== undefined ? { afterContent: view.afterContent } : {}),
    ...run,
  }
}

/**
 * Resolve the sidebar's Workspace menu for one activation of our target.
 *
 * The shared popup disposes the outer occurrence before it runs the chosen
 * callback, so the inner occurrence is released from a microtask: by then a
 * leaf's `run` has marked the occurrence selected and `select()` has
 * released it itself. Dismissal or unload releases it without running.
 * @param menus - the client context-menu service.
 * @param target - our target value; passed through as the Workspace value.
 * @param signal - aborted on dismissal, unload, or a newer preparation.
 * @returns the bridged actions, or none when the sidebar offers no menu.
 */
const resolveWorkspaceMenu = async (
  menus: ContextMenus,
  target: ContextMenuTargetMap[typeof WORKSPACE_TARGET],
  signal: AbortSignal,
): Promise<readonly MenuAction[]> => {
  let inner: MenuResolution
  try {
    inner = menus.resolve({ kind: WORKSPACE_TARGET, value: target })
  } catch {
    return []
  }
  const state: BridgeState = { inner, selected: false }
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    try {
      inner.dispose()
    } catch {
      /* an already released occurrence is fine */
    }
  }
  signal.addEventListener('abort', () => {
    queueMicrotask(() => {
      if (!state.selected) release()
    })
  }, { once: true })
  const aborted = new Promise<void>((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', () => resolve(), { once: true })
  })
  let budget: ReturnType<typeof setTimeout> | undefined
  const settled = new Promise<void>((resolve) => {
    budget = setTimeout(resolve, MENU_READY_BUDGET_MS)
  })
  try {
    try {
      await Promise.race([inner.ready.catch(() => {}), settled, aborted])
    } finally {
      clearTimeout(budget)
    }
    if (signal.aborted) {
      release()
      return []
    }
    return inner.source.getSnapshot().filter((view) => !isDeleteView(view)).map((view) => bridgeAction(view, state))
  } catch {
    release()
    return []
  }
}

/**
 * The label itself. The selector hooks and the gesture factory are bound by
 * the renderer at the slot position; the component never subscribes on its
 * own and never implements the menu popup.
 * @param props - Session scope id, the standard hooks and gesture factory,
 *   the bridge open/close helpers, and the bound locale.
 */
function WorkspaceLabel({
  sessionId,
  useWorkspaces,
  useFlatSidebar,
  useMenuReady,
  useMenuActive,
  useContextMenu,
  requestMenu,
  closeMenu,
  menuAlwaysVisible,
  t,
}: LabelProps): React.ReactNode {
  const items = useWorkspaces((snapshot) => snapshot?.items ?? STABLE_EMPTY_ITEMS)
  const visible = useFlatSidebar((groupBy) => groupBy === 'flat' || groupBy === 'unknown')
  // An older renderer may not bind the menu hooks; keep the label intact.
  const readMenuReady = typeof useMenuReady === 'function' ? useMenuReady : (() => false)
  const readMenuActive = typeof useMenuActive === 'function' ? useMenuActive : (() => null)
  const menuReady = readMenuReady((value) => value === true)
  const activeTarget = readMenuActive((value) => value)
  // ui-context-menu binds this factory into every Slot scope. Its bindings
  // own the official right-click and keyboard gesture; the plugin only
  // supplies the target, so the two activation paths cannot drift.
  const contextMenu = typeof useContextMenu === 'function' ? useContextMenu() : undefined
  const workspace = visible === true ? findWorkspace(items, sessionId) : undefined
  const label = workspace === undefined ? '' : workspaceLabel(workspace, resolveDefaultName(t))
  // The sidebar draws a Workspace menu only when the row has a path; the
  // native reveal entry needs it, so both header gestures follow that rule.
  const menuPath = workspace !== undefined && typeof workspace.path === 'string' && workspace.path !== ''
    ? workspace.path
    : undefined
  const menuTarget: MenuTarget | undefined = label !== ''
    && workspace !== undefined
    && menuReady
    && typeof requestMenu === 'function'
    && menuPath !== undefined
    ? {
        kind: MENU_TARGET,
        value: { workspaceId: workspace.workspaceId, path: menuPath, displayTitle: label },
      }
    : undefined
  const expanded = menuTarget !== undefined && activeTarget?.kind === MENU_TARGET
    && activeTarget.value?.workspaceId === workspace?.workspaceId
  const reveal = useHeaderBadgeReveal({
    enabled: menuTarget !== undefined,
    alwaysVisible: menuAlwaysVisible === true,
    expanded,
  })
  if (visible !== true || workspace === undefined || label === '') return null
  // Off by default in the tab order: this is a decoration beside the
  // button, which remains the keyboard entry for the same menu.
  const gestureProps: ContextMenuTriggerProps | undefined = menuTarget !== undefined
    && typeof contextMenu?.getTriggerProps === 'function'
    ? contextMenu.getTriggerProps(menuTarget, { tabIndex: -1 })
    : undefined

  const badge = renderHeaderBadge(reveal, {
    icon: FolderIcon !== undefined ? h(FolderIcon, { size: 14 }) : undefined,
    iconKey: 'folder',
    label,
    labelTitle: t('hint', { workspace: label }),
    style: WORKSPACE_BADGE_STYLE,
    rootProps: {
      'data-session-workspace-label': '',
      ...(gestureProps ?? {}),
    },
    action: menuTarget !== undefined
      ? {
          icon: EllipsisIcon !== undefined ? h(EllipsisIcon, { size: 16 }) : inlineEllipsis(),
          label: t('menu', { workspace: label }),
          expanded,
          alwaysVisible: menuAlwaysVisible === true,
          buttonProps: {
            'data-session-workspace-menu': '',
            // The shared popup exempts explicit triggers from its outside-click
            // dismissal; without this, a second click on the button would close
            // the menu during pointerdown and immediately reopen it on click.
            'data-context-menu-trigger': '',
          },
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation()
            event.currentTarget.focus({ preventScroll: true })
            // The shared popup toggles by its own button identity; this button
            // owns the same behaviour through the captured-open target, so a
            // second press closes instead of reopening at a shifted anchor.
            if (expanded) {
              if (typeof closeMenu === 'function') closeMenu()
              return
            }
            const rect = event.currentTarget.getBoundingClientRect()
            requestMenu(menuTarget, { x: rect.left, y: rect.bottom })
          },
        }
      : undefined,
  })
  return h(React.Fragment, null, h('style', null, STYLES), badge)
}

/** Local three-dot fallback for shells without the shared ellipsis glyph. */
const inlineEllipsis = (): React.ReactElement => h('svg', {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'currentColor',
  'aria-hidden': 'true',
},
h('circle', { cx: 3, cy: 8, r: 1.4 }),
h('circle', { cx: 8, cy: 8, r: 1.4 }),
h('circle', { cx: 13, cy: 8, r: 1.4 }))

const h = React.createElement

/**
 * The shared product icon set, loaded from the module table. This is the one
 * optional runtime import; the shell may not seed the package, and the module
 * loader is the only party that can resolve it.
 */
const shellRequire: (id: string) => unknown = require
let primitives: unknown
try {
  primitives = shellRequire('@deepseek-ai/dsh-client-ui-primitives')
} catch {
  primitives = undefined
}

/** One shared glyph, or undefined when the module or the glyph is absent. */
const iconFrom = (module: unknown, key: keyof SharedIconSet): IconComponent | undefined => {
  if (module === null || typeof module !== 'object') return undefined
  const value: unknown = Reflect.get(module, key)
  return isIconComponent(value) ? value : undefined
}

const FolderIcon: IconComponent | undefined = iconFrom(primitives, 'IconFolderCloseRegular')
const EllipsisIcon: IconComponent | undefined = iconFrom(primitives, 'IconEllipsisOutlineRegular')

export const inject = ['locale', 'slots']

/**
 * Show the Workspace name beside the Session title while the sidebar lists
 * sessions flat, and bridge its Workspace menu into the header. Registration
 * and cleanup stay inside `ctx.effect`.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, LABELS), `${NS}: locale`)

  // Touch shells report no hover, so the ellipsis cannot appear on it;
  // keep it visible there rather than hiding the only pointer entry.
  const hoverCapable = isHoverCapable(browserWindow())

  const flatSidebar = createSignal<GroupBy>('unknown')
  const menuReady = createSignal(false)
  const menuActive = createSignal<ContextMenuTarget | null>(null)
  let menuService: ContextMenus | undefined

  ctx.effect(() => watchWorkspaceView(ctx, flatSidebar), `${NS}: view store watcher`)

  ctx.inject(['contextMenus'], (child) => {
    child.effect(() => {
      menuService = child.contextMenus
      menuReady.set(true)
      const active = child.contextMenus.active
      const publish = (): void => {
        menuActive.set(active.getSnapshot())
      }
      const unsubscribe = active.subscribe(publish)
      publish()
      return () => {
        unsubscribe()
        menuService = undefined
        menuReady.set(false)
        menuActive.set(null)
      }
    }, `${NS}: menu service`)
    child.effect(() => child.contextMenus.register({
      id: 'workspace.menu',
      target: MENU_TARGET,
      order: 0,
      resolve: (target, signal) => resolveWorkspaceMenu(child.contextMenus, target, signal),
    }), `${NS}: workspace menu bridge`)
  })

  const requestMenu = (target: MenuTarget, point: MenuPoint): void => {
    if (menuService === undefined) return
    try {
      menuService.open(target, point)
    } catch (error) {
      console.error(`${NS}: could not open the workspace menu`, error)
    }
  }
  const closeMenu = (): void => {
    if (menuService === undefined) return
    try {
      menuService.close()
    } catch (error) {
      console.error(`${NS}: could not close the workspace menu`, error)
    }
  }

  ctx.effect(() => ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT,
    id: ENTRY_ID,
    order: LEADING_ORDER,
    locale: NS,
    inject: (sessionId: string): LabelInjected => ({
      sessionId,
      requestMenu,
      closeMenu,
      menuAlwaysVisible: !hoverCapable,
      hooks: { flatSidebar, menuReady, menuActive },
    }),
  }, WorkspaceLabel)), `${NS}: header entry`)
}
