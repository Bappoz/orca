import type { CanvasUndoStep } from './invert-canvas-ops'

type History = { undo: CanvasUndoStep[]; redo: CanvasUndoStep[] }
export function createCanvasUndoStore() {
  const boards = new Map<string, History>()
  function history(id: string): History {
    let value = boards.get(id)
    if (!value) {
      value = { undo: [], redo: [] }
      boards.set(id, value)
    }
    return value
  }
  return {
    replaceRetryId(id: string, previous: string, replacement: string, edited: boolean) {
      const value = boards.get(id)
      for (const { retry } of [...(value?.undo ?? []), ...(value?.redo ?? [])]) {
        if (retry?.knownIds.delete(previous)) {
          retry.knownIds.add(replacement)
        } else if (retry && (edited || retry.attempt.editedRestores?.has(previous))) {
          retry.attempt.editedRestores ??= new Set()
          retry.attempt.editedRestores.add(replacement)
        }
      }
    },
    hasBoard(id: string): boolean {
      return boards.has(id)
    },
    push(id: string, step: CanvasUndoStep) {
      const value = history(id)
      value.undo.push(step)
      if (value.undo.length > 100) {
        value.undo.shift()
      }
      value.redo = []
    },
    popUndo(id: string): CanvasUndoStep | undefined {
      return boards.get(id)?.undo.pop()
    },
    popRedo(id: string): CanvasUndoStep | undefined {
      return boards.get(id)?.redo.pop()
    },
    pushUndo(id: string, step: CanvasUndoStep) {
      const stack = history(id).undo
      stack.push(step)
      if (stack.length > 100) {
        stack.shift()
      }
    },
    pushRedo(id: string, step: CanvasUndoStep) {
      const stack = history(id).redo
      stack.push(step)
      if (stack.length > 100) {
        stack.shift()
      }
    },
    forgetBoard(id: string) {
      boards.delete(id)
    }
  }
}
