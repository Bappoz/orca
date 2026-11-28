// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { makeNote } from '../state/canvas-board.test-fixture'

const client = vi.hoisted(() => ({ applyOps: vi.fn() }))
const store = vi.hoisted(() => ({
  reportCanvasFailure: vi.fn(),
  useCanvasStore: { subscribe: vi.fn(() => () => {}) }
}))
vi.mock('../undo/apply-user-ops', () => ({ applyUserOps: client.applyOps }))
vi.mock('../state/canvas-store', () => store)

import { useNoteDraft } from './use-note-draft'
import { openNodeDraft, useNoteDraftStore } from './note-draft-store'

type Props = { rev: number; value: string; locked?: boolean }

function saved(rev: number): CanvasApplyReceipt {
  return { rev, upserted: [makeNote('n1', rev)], removed: [] }
}

function staleError(): Error {
  return Object.assign(new Error('stale'), { code: 'stale_rev' })
}

function setup(props: Props = { rev: 3, value: 'Old' }, boardId = 'b1') {
  const hook = renderHook(
    (p: Props) => useNoteDraft({ boardId, itemId: 'n1', field: 'markdown', ...p }),
    { initialProps: props }
  )
  act(() => hook.result.current.begin())
  return hook
}

beforeEach(() => {
  client.applyOps.mockReset()
  client.applyOps.mockImplementation(async () => saved(4))
  store.reportCanvasFailure.mockReset()
  useNoteDraftStore.getState().dropBoard('b1')
})

describe('useNoteDraft', () => {
  it('keeps an arrow label draft when its save revision is stale', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result } = renderHook(() =>
      useNoteDraft({ boardId: 'b1', itemId: 'a', field: 'label', rev: 3, value: 'Old' })
    )
    act(() => openNodeDraft('b1', { id: 'a', data: { kind: 'arrow', rev: 3, label: 'Old' } }))
    act(() => result.current.setDraft('New label'))
    await act(async () => {
      await result.current.onBlur()
    })
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'a', expectedRev: 3, patch: { label: 'New label' } }
    ])
    expect(result.current.editing).toBe(true)
    expect(result.current.draft).toBe('New label')
    expect(result.current.conflict).toBe(true)
  })
  it('does not auto-open a locked empty item', () => {
    const { result } = renderHook(() =>
      useNoteDraft({
        boardId: 'b1',
        itemId: 'n1',
        field: 'markdown',
        rev: 1,
        value: '',
        locked: true
      })
    )
    expect(result.current.editing).toBe(false)
    expect(useNoteDraftStore.getState().draftsByBoardId['b1']).toBeUndefined()
  })

  it('closes the editor when the item gets locked, keeps the draft and writes nothing', async () => {
    const { result, rerender } = setup()
    act(() => result.current.setDraft('Typed'))
    rerender({ rev: 4, value: 'Old', locked: true })
    expect(result.current.editing).toBe(false)
    await act(async () => {
      await result.current.onBlur()
      await result.current.onKey('Escape')
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(useNoteDraftStore.getState().draftsByBoardId['b1']?.['n1']?.text).toBe('Typed')
  })

  it('commits once when Escape is followed by the closing blur', async () => {
    const { result } = setup()
    act(() => result.current.setDraft('New'))
    await act(async () => {
      await result.current.onKey('Escape')
      await result.current.onBlur()
    })
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'n1', expectedRev: 3, patch: { markdown: 'New' } }
    ])
    expect(result.current.editing).toBe(false)
  })

  it('sends no op when the text is unchanged', async () => {
    const { result } = setup({ rev: 5, value: 'Same' })
    await act(async () => {
      await result.current.onBlur()
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(result.current.editing).toBe(false)
  })

  it('keeps the typed draft when entering edit again', () => {
    const { result } = setup({ rev: 6, value: 'Old' })
    act(() => result.current.setDraft('Typed'))
    act(() => result.current.begin())
    expect(result.current.draft).toBe('Typed')
  })

  it('keeps text typed after the submitted snapshot and saves it next', async () => {
    let finish: (value: unknown) => void = () => {}
    client.applyOps.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    const { result, rerender } = setup({ rev: 7, value: 'Old' })
    act(() => result.current.setDraft('A'))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.onBlur()
    })
    act(() => result.current.setDraft('AB'))
    await act(async () => {
      finish(saved(8))
      await pending
    })
    expect(result.current.editing).toBe(true)
    expect(result.current.draft).toBe('AB')
    rerender({ rev: 8, value: 'A' })
    await act(async () => {
      await result.current.onBlur()
    })
    expect(client.applyOps).toHaveBeenLastCalledWith('b1', [
      { op: 'update', id: 'n1', expectedRev: 8, patch: { markdown: 'AB' } }
    ])
    expect(result.current.editing).toBe(false)
  })

  it('restores an unresolved draft after the node unmounts and remounts', async () => {
    client.applyOps.mockRejectedValueOnce(new Error('offline'))
    const first = setup({ rev: 9, value: 'Old' })
    act(() => first.result.current.setDraft('Lost?'))
    await act(async () => {
      await first.result.current.onBlur()
    })
    first.unmount()
    const second = renderHook(() =>
      useNoteDraft({ boardId: 'b1', itemId: 'n1', field: 'markdown', rev: 9, value: 'Old' })
    )
    expect(second.result.current.editing).toBe(true)
    expect(second.result.current.draft).toBe('Lost?')
    expect(store.reportCanvasFailure).toHaveBeenCalledTimes(1)
  })

  it('opens a conflict on a stale rev and keeps the draft through blur and Escape', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result } = setup({ rev: 10, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    expect(result.current.conflict).toBe(true)
    client.applyOps.mockClear()
    await act(async () => {
      await result.current.onBlur()
      await result.current.onKey('Escape')
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(result.current.editing).toBe(true)
    expect(result.current.draft).toBe('Mine')
  })

  it('keeps Overwrite waiting until the conflicting version has arrived', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result, rerender } = setup({ rev: 11, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    expect(result.current.review).toBe('waiting')
    client.applyOps.mockClear()
    await act(async () => {
      await result.current.overwrite()
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    rerender({ rev: 12, value: 'Agent text' })
    expect(result.current.review).toBe('reviewed')
    await act(async () => {
      await result.current.overwrite()
    })
    expect(client.applyOps).toHaveBeenLastCalledWith('b1', [
      { op: 'update', id: 'n1', expectedRev: 12, patch: { markdown: 'Mine' } }
    ])
    expect(result.current.editing).toBe(false)
  })

  it('needs a fresh acknowledgement when the saved version changes again', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result, rerender } = setup({ rev: 14, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    rerender({ rev: 15, value: 'Agent text' })
    rerender({ rev: 16, value: 'Agent text 2' })
    expect(result.current.review).toBe('changed')
    client.applyOps.mockClear()
    await act(async () => {
      await result.current.overwrite()
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    act(() => result.current.acknowledge())
    expect(result.current.review).toBe('reviewed')
    await act(async () => {
      await result.current.overwrite()
    })
    expect(client.applyOps).toHaveBeenLastCalledWith('b1', [
      { op: 'update', id: 'n1', expectedRev: 16, patch: { markdown: 'Mine' } }
    ])
  })

  it('keeps the conflict active while Overwrite is saving and after a transport error', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result, rerender } = setup({ rev: 17, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    rerender({ rev: 18, value: 'Agent text' })
    let finish: (error: Error) => void = () => {}
    client.applyOps.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (finish = reject))
    )
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.overwrite()
    })
    expect(result.current.conflict).toBe(true)
    expect(result.current.saving).toBe(true)
    await act(async () => {
      finish(new Error('offline'))
      await pending
    })
    expect(store.reportCanvasFailure).toHaveBeenCalledTimes(1)
    expect(result.current.conflict).toBe(true)
    expect(result.current.saving).toBe(false)
    expect(result.current.review).toBe('reviewed')
    client.applyOps.mockClear()
    await act(async () => {
      await result.current.onBlur()
    })
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(result.current.draft).toBe('Mine')
  })

  it('saves text typed during a successful Overwrite with a normal blur afterwards', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result, rerender } = setup({ rev: 20, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    rerender({ rev: 21, value: 'Agent text' })
    let finish: (value: unknown) => void = () => {}
    client.applyOps.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.overwrite()
    })
    await act(async () => {
      await result.current.onKey('Escape')
    })
    act(() => result.current.setDraft('Mine plus more'))
    await act(async () => {
      finish(saved(22))
      await pending
    })
    expect(result.current.conflict).toBe(false)
    expect(result.current.editing).toBe(true)
    rerender({ rev: 22, value: 'Mine' })
    client.applyOps.mockClear()
    await act(async () => {
      await result.current.onBlur()
    })
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'n1', expectedRev: 22, patch: { markdown: 'Mine plus more' } }
    ])
  })

  it('discards the draft from a conflict without sending', async () => {
    client.applyOps.mockRejectedValueOnce(staleError())
    const { result } = setup({ rev: 13, value: 'Old' })
    act(() => result.current.setDraft('Mine'))
    await act(async () => {
      await result.current.onBlur()
    })
    client.applyOps.mockClear()
    act(() => result.current.discard())
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(result.current.editing).toBe(false)
  })
})
