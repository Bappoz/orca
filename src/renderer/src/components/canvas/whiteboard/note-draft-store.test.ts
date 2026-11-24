import { describe, expect, it } from 'vitest'
import { useCanvasStore } from '../state/canvas-store'
import { makeBoard } from '../state/canvas-board.test-fixture'
import { useNoteDraftStore } from './note-draft-store'

const draft = {
  field: 'markdown',
  text: 'Typed',
  baseRev: 1,
  baseText: '',
  conflict: false,
  reviewed: null,
  saving: false
} as const

describe('note draft store', () => {
  it('drops a board’s drafts when the canvas store forgets the board', () => {
    useCanvasStore.setState({ boardsById: { b1: makeBoard({ id: 'b1' }) } })
    useNoteDraftStore.getState().open('b1', 'n1', draft)
    expect(useNoteDraftStore.getState().draftsByBoardId.b1?.n1?.text).toBe('Typed')
    useCanvasStore.setState({ boardsById: {} })
    expect(useNoteDraftStore.getState().draftsByBoardId.b1).toBeUndefined()
  })
})
