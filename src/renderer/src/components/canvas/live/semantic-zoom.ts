/** Below this zoom an agent card shows only its state (B4); the mirror body (PR 4b) pauses there too. */
export const CANVAS_COMPACT_ZOOM = 0.4

export function isCompactZoom(zoom: number): boolean {
  return zoom < CANVAS_COMPACT_ZOOM
}
