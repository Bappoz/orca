import type { CanvasBoard, CanvasItem, CanvasTarget } from '../../../shared/canvas/canvas-model'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { partialRuntimeStore } from '../construction/test-context/runtime-store-partial-fixture'

export function boardWith(
  items: CanvasItem[],
  id = `cb_${items.length}_${Math.random()}`
): CanvasBoard {
  return {
    schemaVersion: 1,
    id,
    name: 'B',
    createdAt: 1,
    updatedAt: 1,
    rev: 1,
    defaultWorkspace: null,
    agentsMayEditUserItems: false,
    runs: [],
    pins: {},
    items
  }
}

export function paneItem(paneKey: string, target: CanvasTarget = { kind: 'local' }): CanvasItem {
  return {
    id: `ci_${paneKey}`,
    kind: 'pane',
    pane: { target, worktreeId: 'wt_1', tabId: 'tab_1', paneKey },
    endedAt: null,
    x: 0,
    y: 0,
    w: 480,
    h: 320,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 1
  }
}

export function botItem(botId: string, target: CanvasTarget = { kind: 'local' }): CanvasItem {
  return {
    id: `ci_${botId}`,
    kind: 'bot',
    bot: { target, botId },
    display: 'card',
    x: 0,
    y: 0,
    w: 240,
    h: 96,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 1
  }
}

/** A store holding only boards, in memory, as the profile domain does. */
export function memoryCanvasStore(): { store: RuntimeStore; boards: () => CanvasBoard[] } {
  let boards: CanvasBoard[] = []
  const store = partialRuntimeStore({
    getCanvasBoards: () => boards,
    saveCanvasBoard: (board) => {
      boards = boards.some((b) => b.id === board.id)
        ? boards.map((b) => (b.id === board.id ? board : b))
        : [...boards, board]
    },
    removeCanvasBoard: ({ id }) => {
      const before = boards.length
      boards = boards.filter((b) => b.id !== id)
      return boards.length < before
    }
  })
  return { store, boards: () => boards }
}
