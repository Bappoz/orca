import { fileNode } from '../items/FileNodes'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { WhiteboardNode } from './whiteboard-node-types'
import type { Node } from '@xyflow/react'
import type { BotCanvasPane } from '../../../../../shared/bots/bot-canvas-activity'
import { buildArrowNodes } from '../arrows/arrow-nodes'

const BOT_TILE_SIZE = 32

type Frame = Extract<CanvasItem, { kind: 'frame' }>

/** The frame an item renders inside, with its nesting depth, or null when the reference is
 *  dangling, not a frame, or part of a loop (all of which draw free at absolute coordinates). */
function parentOf(
  item: CanvasItem,
  frames: ReadonlyMap<string, Frame>
): { frame: Frame; depth: number } | null {
  const first = item.frameId === null ? undefined : frames.get(item.frameId)
  if (!first) {
    return null
  }
  const seen = new Set([item.id])
  let depth = 1
  for (let cursor: Frame | undefined = first; cursor;) {
    if (seen.has(cursor.id)) {
      return null
    }
    seen.add(cursor.id)
    cursor = cursor.frameId === null ? undefined : frames.get(cursor.frameId)
    depth += cursor ? 1 : 0
  }
  return { frame: first, depth }
}

function toNode(
  item: CanvasItem,
  parent: Frame | null,
  panes: readonly BotCanvasPane[],
  compactBots: boolean
): WhiteboardNode | null {
  const common = {
    id: item.id,
    position: parent ? { x: item.x - parent.x, y: item.y - parent.y } : { x: item.x, y: item.y },
    width: item.w,
    height: item.h,
    zIndex: item.z,
    ...(parent ? { parentId: parent.id } : {}),
    ...(item.locked === true ? { draggable: false } : {})
  }
  const data = { itemId: item.id, rev: item.rev, locked: item.locked === true }
  switch (item.kind) {
    case 'note':
      return {
        ...common,
        type: 'canvasNote',
        data: { kind: 'note', ...data, markdown: item.markdown, color: item.color }
      }
    case 'text':
      return {
        ...common,
        type: 'canvasText',
        data: {
          kind: 'text',
          ...data,
          text: item.text,
          fontSize: item.fontSize,
          color: item.color
        }
      }
    case 'shape':
      return {
        ...common,
        type: 'canvasShape',
        data: {
          kind: 'shape',
          ...data,
          shape: item.shape,
          label: item.label,
          color: item.color,
          stroke: item.stroke
        }
      }
    case 'frame':
      return {
        ...common,
        type: 'canvasFrame',
        data: {
          kind: 'frame',
          ...data,
          title: item.title,
          color: item.color,
          stroke: item.stroke
        }
      }
    case 'ink':
      return {
        ...common,
        type: 'canvasInk',
        // Overrides React Flow's inline `all`: a stroke's empty box must not block what is under it.
        style: { pointerEvents: 'none' },
        data: {
          kind: 'ink',
          ...data,
          points: item.points,
          stroke: item.stroke,
          strokeWidth: item.strokeWidth
        }
      }
    case 'bot':
      return {
        ...common,
        type: 'canvasBot',
        data: {
          kind: 'bot',
          ...data,
          target: item.bot.target,
          botId: item.bot.botId,
          display: item.display,
          compact: compactBots,
          panes
        }
      }
    case 'file':
      return fileNode(item, common)
    case 'browser':
      return { ...common, type: 'canvasBrowser', data: { kind: 'browser', ...data } }
    case 'arrow':
    case 'comment':
    case 'pane':
      return null
  }
}

/** Board items of the whiteboard kinds as React Flow nodes. Items keep board-absolute x/y; a
 *  member of a valid frame is made frame-relative here, and parents precede children as React
 *  Flow requires. Other kinds (panes, arrows, comments) are drawn by other layers. */
export function buildWhiteboardNodes(
  items: readonly CanvasItem[],
  live: readonly Node[] = [],
  panes: readonly BotCanvasPane[] = [],
  compactBots = false
): WhiteboardNode[] {
  const frames = new Map<string, Frame>()
  for (const item of items) {
    if (item.kind === 'frame') {
      frames.set(item.id, item)
    }
  }
  const ranked = items
    .map((item, index) => ({ item, index, parent: parentOf(item, frames) }))
    .sort((a, b) => {
      const frameFirst = Number(b.item.kind === 'frame') - Number(a.item.kind === 'frame')
      if (frameFirst !== 0) {
        return frameFirst
      }
      const depth = (a.parent?.depth ?? 0) - (b.parent?.depth ?? 0)
      const byDepth = a.item.kind === 'frame' ? depth : 0
      return byDepth || a.item.z - b.item.z || a.index - b.index
    })
  const nodes: WhiteboardNode[] = []
  for (const { item, parent } of ranked) {
    const viewItem =
      compactBots && item.kind === 'bot' && item.display === 'card'
        ? { ...item, w: BOT_TILE_SIZE, h: BOT_TILE_SIZE }
        : item
    const node = toNode(viewItem, parent?.frame ?? null, panes, compactBots)
    if (node) {
      nodes.push(node)
    }
  }
  return [...nodes, ...buildArrowNodes(items, [...live, ...nodes])]
}
