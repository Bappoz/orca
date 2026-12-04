// Composes the board's bot nodes with the derived live layer.
import { useMemo } from 'react'
import type { BotCanvasPane } from '../../../../../shared/bots/bot-canvas-activity'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { useBotNodeEdges } from './BotNodeEdges'
import type { LiveEdge, LiveNode } from './live-node-types'

/** The live terminal nodes a bot's workers can link to. */
export function useBotCanvasPanes(live: readonly LiveNode[]): readonly BotCanvasPane[] {
  // Keyed by content: the layer is rebuilt every minute and bot nodes must not re-render for it.
  const signature = JSON.stringify(
    live.flatMap((node): BotCanvasPane[] =>
      node.data.kind === 'agent'
        ? [{ nodeId: node.id, target: node.data.target, paneKey: node.data.paneKey }]
        : []
    )
  )
  return useMemo(() => JSON.parse(signature) as BotCanvasPane[], [signature])
}

export function useBotWorkerEdges(
  boardId: string,
  items: readonly CanvasItem[],
  panes: readonly BotCanvasPane[]
): LiveEdge[] {
  const botNodeIds = useMemo(
    () => items.flatMap((item) => (item.kind === 'bot' ? [item.id] : [])),
    [items]
  )
  const workerNodeIds = useMemo(() => new Set(panes.map((pane) => pane.nodeId)), [panes])
  return useBotNodeEdges(boardId, botNodeIds, workerNodeIds)
}
