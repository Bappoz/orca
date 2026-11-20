import type { CanvasAnchor } from '../../shared/canvas/canvas-model'
import { RuntimeClientError } from '../runtime/connection/types'

/** Set on terminals opened from a board (PR 4c); the CLI's default board there. */
export const CANVAS_BOARD_ENV = 'ORCA_CANVAS_BOARD_ID'

export function resolveCanvasBoardId(
  flags: ReadonlyMap<string, string | boolean>,
  env: Readonly<Record<string, string | undefined>>
): string {
  const flag = flags.get('board')
  const board = (typeof flag === 'string' ? flag.trim() : '') || env[CANVAS_BOARD_ENV]?.trim()
  if (!board) {
    throw new RuntimeClientError(
      'invalid_argument',
      `No board. Pass --board <id> or run from a terminal opened on a board (${CANVAS_BOARD_ENV}). List boards: orca canvas boards`
    )
  }
  return board
}

const POINT = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/

/** An arrow end: an item id (`ci_…`) or a point (`x,y`). */
export function parseCanvasAnchor(value: string): CanvasAnchor {
  const trimmed = value.trim()
  if (/^ci_\S+$/.test(trimmed)) {
    return { itemId: trimmed }
  }
  const point = POINT.exec(trimmed)
  if (point) {
    return { x: Number(point[1]), y: Number(point[2]) }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `"${value}" is neither an item id (ci_…) nor a point (x,y).`
  )
}
