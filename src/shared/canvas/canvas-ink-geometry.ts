import type { CanvasInkPoint } from './canvas-model'

const round = (value: number): number => Number(value.toFixed(2))

export function normalizeInkGeometry(draft: {
  x?: number
  y?: number
  points: readonly CanvasInkPoint[]
}): { x: number; y: number; w: number; h: number; points: CanvasInkPoint[] } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of draft.points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {
    x: round((draft.x ?? 0) + minX),
    y: round((draft.y ?? 0) + minY),
    w: Math.max(1, round(maxX - minX)),
    h: Math.max(1, round(maxY - minY)),
    points: draft.points.map(([x, y, pressure]): CanvasInkPoint =>
      pressure === undefined
        ? [round(x - minX), round(y - minY)]
        : [round(x - minX), round(y - minY), round(pressure)]
    )
  }
}
