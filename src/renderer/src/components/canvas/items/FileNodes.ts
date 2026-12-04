import type { Node } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'

type FileItem = Extract<CanvasItem, { kind: 'file' }>
export type CanvasFileSource = FileItem['source']

export type CanvasFileNode = Node<
  { kind: 'file'; itemId: string; rev: number; locked: boolean; source: CanvasFileSource },
  'canvasFile'
>

export function fileNode(
  item: FileItem,
  geometry: Omit<CanvasFileNode, 'type' | 'data'>
): CanvasFileNode {
  return {
    ...geometry,
    type: 'canvasFile',
    data: {
      kind: 'file',
      itemId: item.id,
      rev: item.rev,
      locked: item.locked === true,
      source: item.source
    }
  }
}
