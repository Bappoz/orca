import { useCallback } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useAppStore } from '@/store'
import type { AgentCardData } from '../live/live-node-types'
import { openLivePane } from './open-live-pane'
import { FOCUS_DURATION_MS, prefersReducedMotion } from './use-apply-canvas-focus'

function isAgentCardData(data: unknown): data is AgentCardData {
  return typeof data === 'object' && data !== null && 'kind' in data && data.kind === 'agent'
}

/** Focus for one board: puts an agent card live and zooms to it. Other node kinds are ignored. */
export function useCanvasLiveFocus(boardId: string): (nodeId: string) => void {
  const flow = useReactFlow()
  return useCallback(
    (nodeId) => {
      const data = flow.getNode(nodeId)?.data
      if (!isAgentCardData(data) || !openLivePane(boardId, nodeId, data, useAppStore.getState())) {
        return
      }
      void flow.fitView({
        nodes: [{ id: nodeId }],
        maxZoom: 1,
        duration: prefersReducedMotion() ? 0 : FOCUS_DURATION_MS
      })
    },
    [boardId, flow]
  )
}
