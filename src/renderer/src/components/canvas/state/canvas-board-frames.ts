import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasBoardFrame } from '../../../../../shared/canvas/canvas-ops'

/** Folds one `canvas.subscribe` frame into the board the view holds; null means none to show. */
export function applyCanvasBoardFrame(
  board: CanvasBoard | null,
  frame: CanvasBoardFrame
): CanvasBoard | null {
  switch (frame.type) {
    case 'snapshot':
      return frame.board
    case 'deleted':
      return null
    case 'changes': {
      // A diff needs its base: a replay must not move the board backwards, and a skipped rev is a gap
      // the caller resolves with a snapshot (isCanvasFrameGap).
      if (!board || frame.rev !== board.rev + 1) {
        return board
      }
      const removed = new Set([...frame.removed, ...frame.upserted.map((item) => item.id)])
      const items = [...board.items.filter((item) => !removed.has(item.id)), ...frame.upserted]
      return { ...board, ...frame.meta, rev: frame.rev, items }
    }
    case 'end':
      return board
  }
  // A frame type from a newer runtime leaves the board as it is.
  return board
}

/** Every host rev bump emits exactly one frame, so a delta that skips a rev lost a message. */
export function isCanvasFrameGap(board: CanvasBoard | null, frame: CanvasBoardFrame): boolean {
  return frame.type === 'changes' && board !== null && frame.rev > board.rev + 1
}

type FrameState = {
  boardsById: Record<string, CanvasBoard>
  /** Boards that skipped a rev, with the rev a snapshot must reach to end the gap. */
  staleBoardIds: Record<string, number>
}

/** The store change one frame makes. A gap raises the board's required rev; a snapshot replaces the
 *  board unless the stored one is already at or past it, and ends the gap only if it reaches the
 *  required rev; a delta applies when it is exactly the next rev, and ends the gap the same way. Null when nothing changes. */
export function foldCanvasBoardFrame(
  state: FrameState,
  boardId: string,
  frame: CanvasBoardFrame
): FrameState | null {
  const current = state.boardsById[boardId] ?? null
  if (isCanvasFrameGap(current, frame) && frame.type === 'changes') {
    const required = Math.max(state.staleBoardIds[boardId] ?? 0, frame.rev)
    return { ...state, staleBoardIds: { ...state.staleBoardIds, [boardId]: required } }
  }
  if (frame.type === 'snapshot') {
    if (current && current.rev >= frame.board.rev) {
      return null
    }
    const { [boardId]: required, ...rest } = state.staleBoardIds
    const covered = required === undefined || frame.board.rev >= required
    return {
      boardsById: { ...state.boardsById, [boardId]: frame.board },
      staleBoardIds: covered ? rest : state.staleBoardIds
    }
  }
  const next = applyCanvasBoardFrame(current, frame)
  if (!next || next === current) {
    return null
  }
  const { [boardId]: required, ...rest } = state.staleBoardIds
  // Late frames can fill a gap too, which makes the pending snapshot read unnecessary.
  const filled = required !== undefined && next.rev >= required
  return {
    boardsById: { ...state.boardsById, [boardId]: next },
    staleBoardIds: filled ? rest : state.staleBoardIds
  }
}
