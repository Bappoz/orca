import type { Node, ReactFlowInstance } from '@xyflow/react'
import { create } from 'zustand'
import { selectBotsEnabled } from '@/lib/bots-enabled'
import { useAppStore } from '@/store'
import { useCanvasStore } from '../state/canvas-store'
import { canvasAskSelection, type CanvasAskSelection } from './canvas-ask-selection'

type Point = { x: number; y: number }

type CanvasAskState = {
  request: { boardId: string; selection: CanvasAskSelection; key: number } | null
  /** The context menu, at window coordinates, over the nodes it would ask about. */
  menu: { boardId: string; at: Point; nodes: Node[] } | null
  /** The Ask AI prompt bar; no selection means the whole board. */
  prompt: {
    boardId: string
    selection: CanvasAskSelection | null
    point: Point
    key: number
  } | null
}

export const useCanvasAskStore = create<CanvasAskState>(() => ({
  request: null,
  menu: null,
  prompt: null
}))

let opened = 0

function boardSelectionOf(
  boardId: string,
  nodes: readonly Node[],
  flow: Pick<ReactFlowInstance, 'getInternalNode'>
): CanvasAskSelection | null {
  const board = useCanvasStore.getState().boardsById[boardId]
  return board
    ? canvasAskSelection(
        nodes,
        board,
        (node) => flow.getInternalNode(node.id)?.internals.positionAbsolute ?? node.position
      )
    : null
}

export function askSelectionOf(
  boardId: string,
  nodes: readonly Node[],
  flow: Pick<ReactFlowInstance, 'getInternalNode'>
): CanvasAskSelection | null {
  return selectBotsEnabled(useAppStore.getState()) ? boardSelectionOf(boardId, nodes, flow) : null
}

/** Ask AI works without bots: an agent can take any selection, or the whole board. */
export function openCanvasPrompt(
  boardId: string,
  nodes: readonly Node[],
  flow: Pick<ReactFlowInstance, 'getInternalNode'>,
  fallbackPoint: Point
): void {
  const selection = boardSelectionOf(boardId, nodes, flow)
  opened += 1
  useCanvasAskStore.setState({
    prompt: { boardId, selection, point: selection?.at ?? fallbackPoint, key: opened },
    request: null,
    menu: null
  })
}

export function closeCanvasPrompt(key?: number): void {
  if (key !== undefined && useCanvasAskStore.getState().prompt?.key !== key) {
    return
  }
  useCanvasAskStore.setState({ prompt: null })
}

/** Every trigger (button, shortcut, menu) opens the same popover; false when nothing can be asked. */
export function openCanvasAsk(
  boardId: string,
  nodes: readonly Node[],
  flow: Pick<ReactFlowInstance, 'getInternalNode'>
): boolean {
  const selection = askSelectionOf(boardId, nodes, flow)
  if (!selection) {
    return false
  }
  showCanvasAsk(boardId, selection)
  return true
}

/** Browser pins have their own markers outside React Flow's selection. */
export function openCanvasAskForItems(boardId: string, itemIds: string[], at: Point): void {
  if (itemIds.length && selectBotsEnabled(useAppStore.getState())) {
    showCanvasAsk(boardId, { itemIds, runs: [], at })
  }
}

function showCanvasAsk(boardId: string, selection: CanvasAskSelection): void {
  opened += 1
  useCanvasAskStore.setState({ request: { boardId, selection, key: opened }, menu: null })
}

/** With a key, only that request's own form may close it. */
export function closeCanvasAsk(key?: number): void {
  if (key !== undefined && useCanvasAskStore.getState().request?.key !== key) {
    return
  }
  useCanvasAskStore.setState({ request: null, menu: null })
}
