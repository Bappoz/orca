import type { CanvasAnchor } from '../../../../../shared/canvas/canvas-model'

export type ArrowPoint = { x: number; y: number }
export type ArrowBox = ArrowPoint & { w: number; h: number; shape?: string }
export type ResolvedArrow = { from: ArrowPoint; to: ArrowPoint; dangling: boolean }

function centre(box: ArrowBox): ArrowPoint {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
}

export function outlineExit(box: ArrowBox, toward: ArrowPoint, fallback = 1): ArrowPoint {
  const c = centre(box)
  const dx = toward.x - c.x || (toward.y === c.y ? fallback : 0)
  const dy = toward.y - c.y
  const rx = Math.max(box.w / 2, 0.5)
  const ry = Math.max(box.h / 2, 0.5)
  const divisor =
    box.shape === 'ellipse'
      ? Math.hypot(dx / rx, dy / ry)
      : box.shape === 'diamond'
        ? Math.abs(dx) / rx + Math.abs(dy) / ry
        : Math.max(Math.abs(dx) / rx, Math.abs(dy) / ry)
  const scale = 1 / divisor + 4 / Math.hypot(dx, dy)
  return { x: c.x + dx * scale, y: c.y + dy * scale }
}

export function resolveArrow(
  from: CanvasAnchor,
  to: CanvasAnchor,
  boxes: ReadonlyMap<string, ArrowBox>
): ResolvedArrow | null {
  const a = 'itemId' in from ? boxes.get(from.itemId) : undefined
  const b = 'itemId' in to ? boxes.get(to.itemId) : undefined
  const start = 'itemId' in from ? (a ? centre(a) : null) : from
  const end = 'itemId' in to ? (b ? centre(b) : null) : to
  if (!start && !end) {
    return null
  }
  if (!start || !end) {
    const known = start ?? end!
    const box = a ?? b
    const point = box ? outlineExit(box, { x: known.x + 1, y: known.y }) : known
    const stub = { x: point.x + 32, y: point.y }
    return { from: start ? point : stub, to: start ? stub : point, dangling: true }
  }
  return {
    from: a ? outlineExit(a, end, 1) : start,
    to: b ? outlineExit(b, start, -1) : end,
    dangling: false
  }
}
