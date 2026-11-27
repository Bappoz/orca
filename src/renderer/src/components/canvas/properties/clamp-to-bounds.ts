export type Edges = { left: number; top: number; right: number; bottom: number }

function overlaps(a: Edges, b: Edges): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function clampAxis(low: number, high: number, min: number, max: number, margin: number): number {
  if (high - low > max - min - 2 * margin || low < min + margin) {
    return min + margin - low
  }
  return high > max - margin ? max - margin - high : 0
}

/** The widest the bar may render, so that translating it can keep all of it inside `bounds`. */
export function availableBarWidth(bounds: Edges, margin: number): number {
  return Math.max(0, bounds.right - bounds.left - 2 * margin)
}

/** Where the properties bar goes, as a translation from its natural spot centred above the
 *  selection. It stays inside `bounds` and out of `avoid` (the floating tool palette): above the
 *  selection, else below it, else under or beside the palette. */
export function placeBar(input: {
  bounds: Edges
  avoid: Edges | null
  selection: Edges
  size: { width: number; height: number }
  margin: number
  gap: number
}): { x: number; y: number } {
  const { bounds, avoid, selection, size, margin, gap } = input
  const { width, height } = size
  const left = (selection.left + selection.right) / 2 - width / 2
  const x = left + clampAxis(left, left + width, bounds.left, bounds.right, margin)
  const aboveTop = selection.top - gap - height
  const clampTop = (top: number): number =>
    top + clampAxis(top, top + height, bounds.top, bounds.bottom, margin)
  const keepOut = avoid && {
    left: avoid.left - margin,
    top: avoid.top - margin,
    right: avoid.right + margin,
    bottom: avoid.bottom + margin
  }
  const isClear = (spot: { left: number; top: number }): boolean =>
    !keepOut || !overlaps({ ...spot, right: spot.left + width, bottom: spot.top + height }, keepOut)
  const fits = (spot: { left: number; top: number }): boolean =>
    spot.left >= bounds.left + margin &&
    spot.left + width <= bounds.right - margin &&
    spot.top >= bounds.top + margin &&
    spot.top + height <= bounds.bottom - margin
  const move = (spot: { left: number; top: number }): { x: number; y: number } => ({
    x: spot.left - left,
    y: spot.top - aboveTop
  })

  // Above only counts when it needs no downward push, which would cover the selection.
  const above = { left: x, top: clampTop(aboveTop) }
  if (aboveTop >= bounds.top + margin && isClear(above)) {
    return move(above)
  }
  const below = { left: x, top: clampTop(selection.bottom + gap) }
  if (isClear(below) || !keepOut) {
    return move(below)
  }
  const free = [
    { left: x, top: keepOut.bottom },
    { left: keepOut.left - width, top: below.top },
    { left: keepOut.right, top: below.top }
  ].find((spot) => fits(spot) && isClear(spot))
  // No free spot means the canvas is too small for both; staying inside it wins.
  return move(free ?? below)
}
