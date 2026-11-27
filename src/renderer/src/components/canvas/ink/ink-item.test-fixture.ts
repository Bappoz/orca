import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'

type InkItem = Extract<CanvasItem, { kind: 'ink' }>

export function makeInk(id: string, overrides: Partial<InkItem> = {}): InkItem {
  return {
    id,
    kind: 'ink',
    x: 0,
    y: 0,
    w: 100,
    h: 1,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 1,
    points: [
      [0, 0],
      [100, 0]
    ],
    ...overrides
  }
}
