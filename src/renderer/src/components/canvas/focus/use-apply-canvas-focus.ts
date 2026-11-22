import { useEffect } from 'react'
import { useReactFlow } from '@xyflow/react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { usePendingCanvasFocus } from './canvas-focus-request'

export const FOCUS_NODE_WAIT_MS = 5_000
export const FOCUS_DURATION_MS = 300

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

/** Applies a pending `orca canvas focus` for this board once: fit the node when it is on the board,
 *  or the whole board when none is named; a node that never appears gets a toast. `nodeIdFor` maps
 *  every node id to itself and each pane item's id (`ci_…`) to its node. */
export function useApplyCanvasFocus(boardId: string, nodeIdFor: ReadonlyMap<string, string>): void {
  const flow = useReactFlow()
  const request = usePendingCanvasFocus((s) => (s.request?.boardId === boardId ? s.request : null))
  const target = request?.nodeId ? (nodeIdFor.get(request.nodeId) ?? null) : null

  useEffect(() => {
    if (!request) {
      return
    }
    const duration = prefersReducedMotion() ? 0 : FOCUS_DURATION_MS
    if (request.nodeId === null || target) {
      if (usePendingCanvasFocus.getState().take(request.seq)) {
        void flow.fitView(
          target === null ? { duration } : { nodes: [{ id: target }], maxZoom: 1, duration }
        )
      }
      return
    }
    const timer = setTimeout(() => {
      if (usePendingCanvasFocus.getState().take(request.seq)) {
        toast.error(translate('canvas.focus.notFound', 'That item is not on this board.'))
      }
    }, FOCUS_NODE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [flow, request, target])
}
