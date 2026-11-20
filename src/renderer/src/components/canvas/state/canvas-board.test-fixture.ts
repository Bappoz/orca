import {
  CANVAS_SCHEMA_VERSION,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'

export function makeBoard(overrides: Partial<CanvasBoard> = {}): CanvasBoard {
  return {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    id: 'b1',
    name: 'Board',
    createdAt: 1,
    updatedAt: 1,
    rev: 5,
    defaultWorkspace: null,
    agentsMayEditUserItems: false,
    pins: {},
    runs: [],
    items: [],
    ...overrides
  }
}

export function makeNote(id: string, rev = 1): CanvasItem {
  return {
    id,
    kind: 'note',
    x: 0,
    y: 0,
    w: 200,
    h: 120,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev,
    markdown: id,
    color: 'default'
  }
}
