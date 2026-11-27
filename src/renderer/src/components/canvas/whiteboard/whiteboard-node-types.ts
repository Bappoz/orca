import type { Node, NodeTypes } from '@xyflow/react'
import type { CANVAS_SHAPES, CanvasColor } from '../../../../../shared/canvas/canvas-model'
import { FrameNode as FrameNodeView } from './FrameNode'
import { NoteNode as NoteNodeView } from './NoteNode'
import { ShapeNode as ShapeNodeView } from './ShapeNode'
import { TextNode as TextNodeView } from './TextNode'

type ItemRef = { itemId: string; rev: number; locked: boolean }

/** Node data holds the item's id, rev and fields only, all flat, so memoised nodes stay stable. */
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
export type WhiteboardNodeData = NoteNodeData | TextNodeData | ShapeNodeData | FrameNodeData

export type NoteNode = Node<NoteNodeData, 'canvasNote'>
export type TextNode = Node<TextNodeData, 'canvasText'>
export type ShapeNode = Node<ShapeNodeData, 'canvasShape'>
export type FrameNode = Node<FrameNodeData, 'canvasFrame'>
export type WhiteboardNode = NoteNode | TextNode | ShapeNode | FrameNode

// Module constant: React Flow re-creates every node when this object changes identity.
export const WHITEBOARD_NODE_TYPES = {
  canvasNote: NoteNodeView,
  canvasText: TextNodeView,
  canvasShape: ShapeNodeView,
  canvasFrame: FrameNodeView
} satisfies NodeTypes
