export type CanvasErrorCode =
  | 'board_not_found'
  | 'item_not_found'
  | 'stale_rev'
  | 'not_permitted'
  | 'invalid_argument'
  | 'limit_exceeded'

/** A refused canvas write or read; the RPC layer answers with `code` and `data` unchanged. */
export class CanvasError extends Error {
  readonly code: CanvasErrorCode
  readonly data?: Record<string, unknown>

  constructor(code: CanvasErrorCode, message: string, data?: Record<string, unknown>) {
    super(message)
    this.name = 'CanvasError'
    this.code = code
    this.data = data
  }
}
