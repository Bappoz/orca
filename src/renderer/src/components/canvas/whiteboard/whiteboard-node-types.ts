import type { Node, NodeTypes } from '@xyflow/react'
import { BrowserNode, type CanvasBrowserNode } from '../browser/BrowserNode'
import type { CanvasFileNode } from '../items/FileNodes'
import type { BotNodeData, BotNodeType } from '../live/BotNode'
import type {
  CANVAS_SHAPES,
  CanvasColor,
  CanvasInkPoint
} from '../../../../../shared/canvas/canvas-model'
import { CommentPinNode } from '../comments/CommentPinNode'
import { InkNode as InkNodeView } from '../ink/InkNode'
import { ArrowNode as ArrowNodeView } from '../arrows/ArrowNode'
import { FrameNode as FrameNodeView } from './FrameNode'
import { NoteNode as NoteNodeView } from './NoteNode'
import { ShapeNode as ShapeNodeView } from './ShapeNode'
import { TextNode as TextNodeView } from './TextNode'

type ItemRef = { itemId: string; rev: number; locked: boolean }

/** Node data holds the item's id, rev and fields only, all flat (ink's points are the one list), so
 *  memoised nodes stay stable. */
export type NoteNodeData = ItemRef & { kind: 'note'; markdown: string; color: CanvasColor }
export type TextNodeData = ItemRef & {
  kind: 'text'
  text: string
  fontSize: number
  color: CanvasColor | undefined
}
export type ShapeNodeData = ItemRef & {
  kind: 'shape'
  shape: (typeof CANVAS_SHAPES)[number]
  label: string
  color: CanvasColor
  stroke: CanvasColor | undefined
}
export type FrameNodeData = ItemRef & {
  kind: 'frame'
  title: string
  color: CanvasColor | undefined
  stroke: CanvasColor | undefined
}
export type InkNodeData = ItemRef & {
  kind: 'ink'
  points: CanvasInkPoint[]
  stroke: CanvasColor | undefined
  strokeWidth: number | undefined
}
type ArrowEndData = {
  X: number
  Y: number
  W: number | undefined
  H: number | undefined
  Shape: string | undefined
  ItemId: string | undefined
  NodeId: string | undefined
}
export type ArrowNodeData = ItemRef & {
  kind: 'arrow'
  label: string
  stroke: CanvasColor | undefined
  strokeWidth: number | undefined
  startHead: 'none' | 'arrow' | undefined
  endHead: 'none' | 'arrow' | undefined
  originX: number
  originY: number
} & { [K in keyof ArrowEndData as `from${K}`]: ArrowEndData[K] } & {
  [K in keyof ArrowEndData as `to${K}`]: ArrowEndData[K]
}
export type WhiteboardNodeData =
  | NoteNodeData
  | TextNodeData
  | ShapeNodeData
  | FrameNodeData
  | InkNodeData
  | ArrowNodeData
  | BotNodeData

export type NoteNode = Node<NoteNodeData, 'canvasNote'>
export type TextNode = Node<TextNodeData, 'canvasText'>
export type ShapeNode = Node<ShapeNodeData, 'canvasShape'>
export type FrameNode = Node<FrameNodeData, 'canvasFrame'>
export type InkNode = Node<InkNodeData, 'canvasInk'>
export type ArrowNode = Node<ArrowNodeData, 'canvasArrow'>
export type WhiteboardNode =
  | NoteNode
  | TextNode
  | ShapeNode
  | FrameNode
  | InkNode
  | ArrowNode
  | BotNodeType
  | CanvasFileNode
  | CanvasBrowserNode

// Module constant: React Flow re-creates every node when this object changes identity.
export const WHITEBOARD_NODE_TYPES = {
  canvasBrowser: BrowserNode,
  canvasComment: CommentPinNode,
  canvasNote: NoteNodeView,
  canvasText: TextNodeView,
  canvasShape: ShapeNodeView,
  canvasFrame: FrameNodeView,
  canvasInk: InkNodeView,
  canvasArrow: ArrowNodeView
} satisfies NodeTypes
