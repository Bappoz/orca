// Edges from a bot node to its workers' terminal nodes. Nodes publish only the linked node ids.
import { useMemo } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { LiveEdge } from './live-node-types'

const NONE = ''

// Kept while a node is culled, so panning away does not drop its edges.
const useBotLinks = create<{ byBot: Readonly<Record<string, string>> }>(() => ({ byBot: {} }))

export function publishBotLinks(
  boardId: string,
  botNodeId: string,
  nodeIds: readonly string[]
): void {
  const key = `${boardId}\n${botNodeId}`
  const value = [...new Set(nodeIds)].sort().join('\n')
  if ((useBotLinks.getState().byBot[key] ?? NONE) !== value) {
    useBotLinks.setState((state) => ({ byBot: { ...state.byBot, [key]: value } }))
  }
}

export function useBotNodeEdges(
  boardId: string,
  botNodeIds: readonly string[],
  workerNodeIds: ReadonlySet<string>
): LiveEdge[] {
  const linked = useBotLinks(
    useShallow((state) => botNodeIds.map((id) => state.byBot[`${boardId}\n${id}`] ?? NONE))
  )
  return useMemo(
    () =>
      botNodeIds.flatMap((source, index) =>
        linked[index]
          .split('\n')
          .filter((target) => workerNodeIds.has(target))
          .map((target): LiveEdge => ({
            id: `bot:${source}:${target}`,
            type: 'canvasDispatch',
            source,
            target,
            data: { pulse: null },
            selectable: false,
            focusable: false
          }))
      ),
    [botNodeIds, linked, workerNodeIds]
  )
}
