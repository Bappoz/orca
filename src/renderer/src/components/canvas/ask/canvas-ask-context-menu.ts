import type React from 'react'
import type { Node, ReactFlowInstance } from '@xyflow/react'
import { askSelectionOf, useCanvasAskStore } from './canvas-ask-store'

/** Nodes whose own right click means something else: terminals, text fields, node controls. */
const OWN_MENU =
  'input, textarea, [contenteditable="true"], .xterm, [data-terminal-pane], [data-canvas-node-controls]'

/** The `ReactFlow` props that open Ask bot from a node's or a selection's context menu. */
export function canvasAskContextMenu(
  boardId: string,
  flow: Pick<ReactFlowInstance, 'getInternalNode' | 'getNodes'>
): {
  onNodeContextMenu: (event: React.MouseEvent, node: Node) => void
  onSelectionContextMenu: (event: React.MouseEvent, nodes: Node[]) => void
} {
  const open = (event: React.MouseEvent, nodes: Node[]): void => {
    if (
      (event.target instanceof Element && event.target.closest(OWN_MENU)) ||
      !askSelectionOf(boardId, nodes, flow)
    ) {
      return
    }
    event.preventDefault()
    useCanvasAskStore.setState({
      menu: { boardId, at: { x: event.clientX, y: event.clientY }, nodes }
    })
  }
  return {
    onNodeContextMenu: (event, node) => {
      const selected = flow.getNodes().filter((entry) => entry.selected)
      open(event, selected.some((entry) => entry.id === node.id) ? selected : [node])
    },
    onSelectionContextMenu: open
  }
}
