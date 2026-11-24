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

type FrameItem = Extract<CanvasItem, { kind: 'frame' }>

export function makeFrame(id: string, overrides: Partial<FrameItem> = {}): FrameItem {
  return {
    id,
    kind: 'frame',
    x: 0,
    y: 0,
    w: 640,
    h: 400,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 1,
    title: id,
    ...overrides
  }
}
