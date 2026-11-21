import React from 'react'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { useShallow } from 'zustand/react/shallow'
import { applyOps } from '../state/canvas-board-client'
import { paneIdentity, runKey } from './live-ids'
import { retryDelayMs } from '../state/stream-backoff'
import { useLiveRunsStore } from './live-runs-store'
import { openPanesOf, paneLiveness, type PaneLivenessState } from './pane-liveness'

type PaneItem = Extract<CanvasItem, { kind: 'pane' }>
const LOCAL = { kind: 'local' } as const

/** One pending retry at a time; the hook clears it on unmount. */
function scheduleRetry(
  timer: React.MutableRefObject<ReturnType<typeof setTimeout> | null>,
  delayMs: number,
  run: () => void
): void {
  timer.current ??= setTimeout(() => {
    timer.current = null
    run()
  }, delayMs)
}

/** paneIdentity of every pane whose card shows as ended (D6). A pane item is ended by a stored `endedAt` or a gone
 *  local terminal; the first gone sighting stamps `endedAt` (so the time survives a restart), and a
 *  pane found live again clears it, so a wrong stamp never sticks. `runPaneKeys` are the local Runs'
 *  agents without an item: they end for display only, nothing is written. */
export function useEndedPanes(
  board: CanvasBoard,
  runPaneKeys: readonly string[]
): ReadonlySet<string> {
  const workspaceSessionReady = useAppStateValue((s) => s.workspaceSessionReady)
  const hydrationSucceeded = useAppStateValue((s) => s.hydrationSucceeded)
  const tabsByWorktree = useAppStateValue((s) => s.tabsByWorktree)
  const terminalLayoutsByTabId = useAppStateValue((s) => s.terminalLayoutsByTabId)
  const written = React.useRef(new Set<string>())
  const failures = React.useRef(0)
  const retryTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const [retryTick, setRetryTick] = React.useState(0)
  React.useEffect(
    () => () => {
      if (retryTimer.current) {
        clearTimeout(retryTimer.current)
      }
    },
    []
  )

  const { endedKey, writes } = React.useMemo(() => {
    const state: PaneLivenessState = {
      workspaceSessionReady,
      hydrationSucceeded,
      tabsByWorktree,
      terminalLayoutsByTabId
    }
    const open = openPanesOf(state)
    const ended = new Set<string>()
    const pending: { item: PaneItem; ended: boolean }[] = []
    for (const item of board.items) {
      if (item.kind !== 'pane') {
        continue
      }
      const liveness = paneLiveness(item.pane, state, open)
      if (liveness === 'live' && item.endedAt !== null) {
        pending.push({ item, ended: false })
      } else if (liveness === 'gone' && item.endedAt === null) {
        pending.push({ item, ended: true })
      }
      if (liveness === 'gone' || (liveness === 'unknown' && item.endedAt !== null)) {
        ended.add(paneIdentity(item.pane.target, item.pane.paneKey))
      }
    }
    for (const paneKey of runPaneKeys) {
      if (paneLiveness({ target: LOCAL, paneKey }, state, open) === 'gone') {
        ended.add(paneIdentity(LOCAL, paneKey))
      }
    }
    return { endedKey: [...ended].sort().join('\n'), writes: pending }
  }, [
    board.items,
    runPaneKeys,
    workspaceSessionReady,
    hydrationSucceeded,
    tabsByWorktree,
    terminalLayoutsByTabId
  ])

  React.useEffect(() => {
    for (const { item, ended } of writes) {
      const key = `${item.id}:${item.rev}`
      if (written.current.has(key)) {
        continue
      }
      written.current.add(key)
      applyOps(board.id, [
        {
          op: 'update',
          id: item.id,
          expectedRev: item.rev,
          patch: { endedAt: ended ? Date.now() : null }
        }
      ]).then(
        () => {
          failures.current = 0
        },
        (error: unknown) => {
          // stale_rev: another writer moved the item and its next frame re-runs this check. Any
          // other failure (host unreachable) leaves the write owed and tries again with backoff.
          const code =
            typeof error === 'object' && error !== null && 'code' in error ? error.code : null
          if (code !== 'stale_rev') {
            written.current.delete(key)
            // Read, then bump in its own statement: React Compiler compiles a postfix update used
            // as a value as a prefix update, which skipped the first backoff step.
            const delay = retryDelayMs(failures.current)
            failures.current += 1
            scheduleRetry(retryTimer, delay, () => setRetryTick((tick) => tick + 1))
          }
        }
      )
    }
  }, [board.id, writes, retryTick])

  // Same members, same Set: the live layer's memo keys on its identity.
  return React.useMemo(() => new Set(endedKey ? endedKey.split('\n') : []), [endedKey])
}

/** Agents of the board's local Runs (coordinator and assignees), for display-only ended cards.
 *  Remote Runs are left out: this window does not own their tabs. */
export function useLocalRunPaneKeys(bindings: CanvasBoard['runs']): readonly string[] {
  return useLiveRunsStore(
    useShallow((s) => {
      const panes = new Set<string>()
      for (const binding of bindings) {
        const graph =
          binding.target.kind === 'local'
            ? s.runs[runKey(binding.target, binding.runId)]?.graph
            : null
        if (graph?.run.coordinatorPaneKey) {
          panes.add(graph.run.coordinatorPaneKey)
        }
        for (const d of graph?.dispatches ?? []) {
          if (d.assigneePaneKey) {
            panes.add(d.assigneePaneKey)
          }
        }
      }
      return [...panes].sort()
    })
  )
}
