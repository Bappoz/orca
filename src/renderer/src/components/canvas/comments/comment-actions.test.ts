import { beforeEach, expect, it, vi } from 'vitest'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'

const apply = vi.hoisted(() => vi.fn())
vi.mock('../undo/apply-user-ops', () => ({ applyUserOps: apply }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
import { useCanvasStore } from '../state/canvas-store'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { useCommentViewStore } from './comment-view-store'
import { beginComment, submitComment, replyToComment, changeComment } from './comment-actions'

beforeEach(() => {
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCanvasStore.setState({ activeBoardId: 'b1', activeTool: 'comment' })
  useCommentViewStore.setState(useCommentViewStore.getInitialState(), true)
  useNoteDraftStore.setState({ draftsByBoardId: {} })
  useCanvasStore
    .getState()
    .applyFrame('b1', { type: 'snapshot', board: makeBoard({ items: [makeNote('n')] }) })
  apply.mockReset()
})

it('preserves a composer when its target vanishes and posts the text as a free pin', async () => {
  beginComment('b1', { x: 11, y: 22 }, 'n')
  useCommentViewStore.getState().patchComposer('b1', { text: 'Keep this' })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board: makeBoard({ rev: 6 }) })
  apply.mockResolvedValue({ rev: 7, upserted: [], removed: [] })
  await submitComment('b1')
  expect(apply).toHaveBeenCalledWith('b1', [
    { op: 'create', item: { kind: 'comment', body: 'Keep this', x: 200, y: 0 } }
  ])
})

it('does not reopen a previously open thread when a streamed resolution is shown again', () => {
  useCanvasStore.getState().applyFrame('b1', {
    type: 'snapshot',
    board: makeBoard({
      rev: 6,
      items: [{ ...makeNote('c'), kind: 'comment', resolved: false, thread: [] }]
    })
  })
  useCommentViewStore.getState().openThread('b1', 'c')
  useCanvasStore.getState().applyFrame('b1', {
    type: 'snapshot',
    board: makeBoard({
      rev: 7,
      items: [{ ...makeNote('c'), kind: 'comment', resolved: true, thread: [] }]
    })
  })
  useCommentViewStore.getState().toggleResolved()
  expect(useCommentViewStore.getState().openByBoardId.b1).toBeNull()
})

it('uses the reply receipt revision for an immediate thread delete before its subscription frame', async () => {
  const pin = { ...makeNote('c'), kind: 'comment', resolved: false, thread: [] }
  useCanvasStore.getState().applyFrame('b1', {
    type: 'snapshot',
    board: makeBoard({
      rev: 6,
      items: [{ ...makeNote('c'), kind: 'comment', resolved: false, thread: [] }]
    })
  })
  useNoteDraftStore.getState().open('b1', 'c', {
    field: 'reply',
    text: 'Reply',
    baseRev: 1,
    baseText: '',
    conflict: false,
    reviewed: null,
    saving: false
  })
  apply.mockResolvedValueOnce({ rev: 7, upserted: [{ ...pin, rev: 2 }], removed: [] })
  await replyToComment('b1', 'c')
  apply.mockResolvedValueOnce({ rev: 8, upserted: [], removed: ['c'] })
  await changeComment('b1', 'c', 'delete')
  expect(apply).toHaveBeenLastCalledWith('b1', [{ op: 'delete', id: 'c', expectedRev: 2 }])
})

it('does not write a blank composer and attaches a submitted comment at the card corner', async () => {
  beginComment('b1', { x: 11, y: 22 }, 'n')
  await submitComment('b1')
  expect(apply).not.toHaveBeenCalled()
  useCommentViewStore.getState().patchComposer('b1', { text: 'Hello' })
  apply.mockResolvedValue({
    rev: 6,
    upserted: [{ ...makeNote('c'), kind: 'comment', thread: [], resolved: false, attachedTo: 'n' }],
    removed: []
  })
  await submitComment('b1')
  expect(apply).toHaveBeenCalledWith('b1', [
    { op: 'create', item: { kind: 'comment', body: 'Hello', attachedTo: 'n', x: 200, y: 0 } }
  ])
  expect(useCommentViewStore.getState().openByBoardId.b1).toBe('c')
  expect(useCanvasStore.getState().activeTool).toBe('select')
  expect(useCanvasStore.getState().pendingSelectId).toBe('c')
})

it('creates a free pin from the pane without an attach field', async () => {
  beginComment('b1', { x: 11, y: 22 })
  useCommentViewStore.getState().patchComposer('b1', { text: 'Free' })
  apply.mockResolvedValue({ rev: 6, upserted: [], removed: [] })
  await submitComment('b1')
  expect(apply).toHaveBeenCalledWith('b1', [
    { op: 'create', item: { kind: 'comment', body: 'Free', x: 11, y: 22 } }
  ])
})

it('keeps failed reply drafts and clears only the submitted version on success', async () => {
  const drafts = useNoteDraftStore.getState()
  drafts.open('b1', 'c', {
    field: 'reply',
    text: 'First',
    baseRev: 1,
    baseText: '',
    conflict: false,
    reviewed: null,
    saving: false
  })
  apply.mockRejectedValueOnce(new Error('offline'))
  await replyToComment('b1', 'c')
  expect(useNoteDraftStore.getState().draftsByBoardId.b1.c).toMatchObject({
    text: 'First',
    saving: false
  })
  let finish: (receipt: unknown) => void = () => {}
  apply.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const pending = replyToComment('b1', 'c')
  drafts.patch('b1', 'c', { text: 'Second' })
  finish({ rev: 6, upserted: [], removed: [] })
  await pending
  expect(useNoteDraftStore.getState().draftsByBoardId.b1.c.text).toBe('Second')
  apply.mockResolvedValue({ rev: 7, upserted: [], removed: [] })
  await replyToComment('b1', 'c')
  expect(useNoteDraftStore.getState().draftsByBoardId.b1.c.text).toBe('')
})
