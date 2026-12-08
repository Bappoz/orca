// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { useCanvasStore } from '../state/canvas-store'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { useCommentViewStore } from './comment-view-store'
import { CommentThreadPopover } from './CommentThreadPopover'

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  )
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCommentViewStore.setState(useCommentViewStore.getInitialState(), true)
  useNoteDraftStore.setState({ draftsByBoardId: {} })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CommentThreadPopover', () => {
  it('returns focus to the delete button inside the open popover when delete confirmation is canceled', () => {
    const board = makeBoard({
      items: [{ ...makeNote('c1'), kind: 'comment', resolved: false, thread: [] }]
    })
    useCanvasStore.setState({ activeBoardId: 'b1', boardsById: { b1: board } })
    useCommentViewStore.getState().openThread('b1', 'c1')

    render(
      <CommentThreadPopover boardId="b1" itemId="c1">
        <button type="button">Open comment thread</button>
      </CommentThreadPopover>
    )

    const trigger = screen.getByRole('button', { name: 'Open comment thread' })
    const popover = document.querySelector('[data-slot="popover-content"]')
    expect(popover).not.toBeNull()
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Delete thread' }))

    fireEvent.click(screen.getByRole('button', { name: 'Delete thread' }))
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    fireEvent.click(cancel)

    const deleteButton = screen.getByRole('button', { name: 'Delete thread' })
    expect(useCommentViewStore.getState().openByBoardId.b1).toBe('c1')
    expect(popover?.contains(deleteButton)).toBe(true)
    expect(document.activeElement).not.toBe(trigger)
    expect(document.activeElement).toBe(deleteButton)
  })
})
