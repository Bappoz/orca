// Composes the board's bot nodes with the derived live layer.
import { useMemo, useState } from 'react'
import type { BotCanvasPane } from '../../../../../shared/bots/bot-canvas-activity'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { reuseEqualJson } from '../../../../../shared/reuse-equal-json'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { useBotNodeEdges, type createBotNodeLinks } from './BotNodeEdges'
import type { LiveEdge, LiveNode } from './live-node-types'

/** The live terminal nodes a bot's workers can link to. */
export function useBotCanvasPanes(live: readonly LiveNode[]): readonly BotCanvasPane[] {
  const [previous, setPrevious] = useState<{
    live: readonly LiveNode[] | null
    panes: readonly BotCanvasPane[]
  }>({ live: null, panes: [] })
  if (previous.live === live) {
    return previous.panes
  }
  const panes = reuseEqualJson(
    previous.panes,
    live.flatMap((node): BotCanvasPane[] =>
      node.data.kind === 'agent'
        ? [{ nodeId: node.id, target: node.data.target, paneKey: node.data.paneKey }]
        : []
    )
  )
  setPrevious({ live, panes })
  return panes
}

export function useBotWorkerEdges(
  store: ReturnType<typeof createBotNodeLinks>,
  items: readonly CanvasItem[],
  panes: readonly BotCanvasPane[]
): LiveEdge[] {
  const botNodeIds = useMemo(
    () => new Set(items.flatMap((item) => (item.kind === 'bot' ? [item.id] : []))),
    [items]
  )
  const workerNodeIds = useMemo(() => new Set(panes.map((pane) => pane.nodeId)), [panes])
  return useBotNodeEdges(store, botNodeIds, workerNodeIds, useBotsEnabled())
}
