import { forgetBoardWrites } from './board-write-queue'
import { createCanvasUndoStore } from './canvas-undo-store'
import type { CanvasAliases, CanvasUndoStep } from './invert-canvas-ops'

export const canvasUndoHistory = createCanvasUndoStore()
const aliasesByBoard = new Map<string, Map<string, { id: string; rev: number }>>()

export function pushCanvasStep(
  boardId: string,
  direction: 'undo' | 'redo',
  step: CanvasUndoStep
): void {
  const push = direction === 'undo' ? canvasUndoHistory.pushUndo : canvasUndoHistory.pushRedo
  push(boardId, step)
}

export function boardAliases(boardId: string): CanvasAliases {
  return aliasesByBoard.get(boardId) ?? new Map()
}

export function mergeBoardAliases(
  boardId: string,
  aliases: ReadonlyMap<string, { id: string; rev: number }>
): void {
  aliasesByBoard.set(boardId, new Map([...boardAliases(boardId), ...aliases]))
}

export function forgetCanvasHistory(boardId: string): void {
  canvasUndoHistory.forgetBoard(boardId)
  aliasesByBoard.delete(boardId)
  forgetBoardWrites(boardId)
}
