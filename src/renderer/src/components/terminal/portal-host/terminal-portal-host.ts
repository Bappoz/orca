import { useCallback, useSyncExternalStore } from 'react'
import type { TopLevelView } from '../../../../../shared/ui-chrome/ui-chrome-types'

export type TerminalPortalHost = 'activity' | 'canvas'

export function terminalPortalHostForView(view: TopLevelView): TerminalPortalHost | null {
  return view === 'activity' || view === 'canvas' ? view : null
}

export type TerminalPortalTarget = {
  slotId: string
  requestToken: string
  target: HTMLElement
  worktreeId: string
  tabId: string
  // Carry the durable leaf paneKey; TerminalPane resolves its current numeric handle immediately before isolation.
  paneKey: string
  forceUnavailable?: boolean
  active: boolean
}

const currentTargetsByHost: Record<TerminalPortalHost, TerminalPortalTarget[]> = {
  activity: [],
  canvas: []
}
const emptyTargets: TerminalPortalTarget[] = []
const subscribersByHost: Record<TerminalPortalHost, Set<() => void>> = {
  activity: new Set(),
  canvas: new Set()
}

type TerminalPortalFieldEquals = (
  left: TerminalPortalTarget,
  right: TerminalPortalTarget
) => boolean

// Require every descriptor field in this keyed record; omitted equality checks would suppress publication and strand Terminal on stale routing.
const TERMINAL_PORTAL_FIELD_EQUALS: readonly TerminalPortalFieldEquals[] = Object.values({
  slotId: (left, right) => left.slotId === right.slotId,
  requestToken: (left, right) => left.requestToken === right.requestToken,
  target: (left, right) => left.target === right.target,
  worktreeId: (left, right) => left.worktreeId === right.worktreeId,
  tabId: (left, right) => left.tabId === right.tabId,
  paneKey: (left, right) => left.paneKey === right.paneKey,
  forceUnavailable: (left, right) => left.forceUnavailable === right.forceUnavailable,
  active: (left, right) => left.active === right.active
} satisfies Record<keyof TerminalPortalTarget, TerminalPortalFieldEquals>)

function haveSameTerminalPortals(
  left: readonly TerminalPortalTarget[],
  right: readonly TerminalPortalTarget[]
): boolean {
  return (
    left.length === right.length &&
    left.every((target, index) => {
      const candidate = right[index]
      return (
        candidate !== undefined &&
        TERMINAL_PORTAL_FIELD_EQUALS.every((isEqual) => isEqual(target, candidate))
      )
    })
  )
}

// Publish worktree/tab routing with the target; deriving it from global active state briefly portaled the wrong terminal when activation writes arrived separately.
export function setTerminalPortals(
  host: TerminalPortalHost,
  targets: TerminalPortalTarget[]
): void {
  const current = currentTargetsByHost[host]
  // Why: semantic no-ops must not synchronously bounce through Terminal and back into the host surface.
  if (current === targets || haveSameTerminalPortals(current, targets)) {
    return
  }
  currentTargetsByHost[host] = targets
  for (const subscriber of subscribersByHost[host]) {
    subscriber()
  }
}

export function useTerminalPortals(host: TerminalPortalHost | null): TerminalPortalTarget[] {
  // Subscribe directly to module state so Terminal can consume targets without app-store routing.
  const subscribe = useCallback(
    (onStoreChange: () => void): (() => void) => {
      if (host === null) {
        return () => {}
      }
      const subscribers = subscribersByHost[host]
      subscribers.add(onStoreChange)
      return () => {
        subscribers.delete(onStoreChange)
      }
    },
    [host]
  )

  const getSnapshot = useCallback(
    () => (host === null ? emptyTargets : currentTargetsByHost[host]),
    [host]
  )

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function findTerminalPortal(
  targets: TerminalPortalTarget[],
  query: {
    worktreeId: string
    tabId: string
    slotId?: string
    paneKey?: string
    requestToken?: string
  }
): TerminalPortalTarget | null {
  const matchingTab = targets.filter(
    (target) => target.worktreeId === query.worktreeId && target.tabId === query.tabId
  )
  if (
    query.slotId !== undefined ||
    query.paneKey !== undefined ||
    query.requestToken !== undefined
  ) {
    const exact = matchingTab.find(
      (target) =>
        (query.slotId === undefined || target.slotId === query.slotId) &&
        (query.paneKey === undefined || target.paneKey === query.paneKey) &&
        (query.requestToken === undefined || target.requestToken === query.requestToken)
    )
    if (exact) {
      return exact
    }
  }
  return (
    matchingTab.find((target) => target.active) ??
    (matchingTab.length === 1 ? matchingTab[0] : null) ??
    null
  )
}
