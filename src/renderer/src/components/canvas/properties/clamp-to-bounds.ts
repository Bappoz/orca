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

/** The tallest the bar may render inside `bounds`; past it the bar scrolls. */
export function availableBarHeight(bounds: Edges, margin: number): number {
  return Math.max(0, bounds.bottom - bounds.top - 2 * margin)
}

/** Where the properties bar goes, as a translation from its natural spot centred above the
 *  selection. It stays inside `bounds` and out of `avoid` (the floating panels): above the
 *  selection, else below it, else resting against the edges of the panels and the canvas. */
export function placeBar(input: {
  bounds: Edges
  avoid: readonly Edges[]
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
  const keepOuts = avoid.map((panel) => ({
    left: panel.left - margin,
    top: panel.top - margin,
    right: panel.right + margin,
    bottom: panel.bottom + margin
  }))
  const isClear = (spot: { left: number; top: number }): boolean => {
    const area = { ...spot, right: spot.left + width, bottom: spot.top + height }
    return keepOuts.every((keepOut) => !overlaps(area, keepOut))
  }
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
  if (isClear(below)) {
    return move(below)
  }
  const nextToOnePanel = keepOuts.flatMap((keepOut) => [
    { left: x, top: keepOut.bottom },
    { left: keepOut.left - width, top: below.top },
    { left: keepOut.right, top: below.top },
    { left: x, top: keepOut.top - height }
  ])
  // Any free spot can slide until each axis rests on an edge, so pairing all edges finds one.
  const lefts = [
    x,
    bounds.left + margin,
    bounds.right - margin - width,
    ...keepOuts.flatMap((keepOut) => [keepOut.left - width, keepOut.right])
  ]
  const tops = [
    below.top,
    above.top,
    bounds.top + margin,
    bounds.bottom - margin - height,
    ...keepOuts.flatMap((keepOut) => [keepOut.top - height, keepOut.bottom])
  ]
  const cornered = tops.flatMap((top) => lefts.map((spotLeft) => ({ left: spotLeft, top })))
  const free = [...nextToOnePanel, ...cornered].find((spot) => fits(spot) && isClear(spot))
  // No free spot means the canvas is too small for all of them; staying inside it wins.
  return move(free ?? below)
}
