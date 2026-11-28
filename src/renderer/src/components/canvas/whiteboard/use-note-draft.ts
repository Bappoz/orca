import React from 'react'
import { translate } from '@/i18n/i18n'
import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure } from '../state/canvas-store'
import { useNoteDraftStore, type NoteDraft, type NoteDraftField } from './note-draft-store'

type NoteDraftInput = {
  boardId: string | null
  itemId: string
  rev: number
  field: NoteDraftField
  value: string
  /** A locked item neither opens nor commits an edit; an open draft waits in the store. */
  locked?: boolean
  openEmpty?: boolean
}

function isStaleRev(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'stale_rev'
}

function readDraft(boardId: string | null, itemId: string): NoteDraft | undefined {
  return boardId === null
    ? undefined
    : useNoteDraftStore.getState().draftsByBoardId[boardId]?.[itemId]
}

type SaveResult = { saved: CanvasApplyReceipt } | { error: unknown }

/** In-place text editing for a board item. The edit lives in board-scoped state, so entering it
 *  twice keeps the typed text, text typed during a slow save survives it, and a stale revision
 *  opens an explicit conflict instead of overwriting. Blur and Escape commit; an unchanged
 *  draft sends nothing. */
export function useNoteDraft({
  boardId,
  itemId,
  rev,
  field,
  value,
  locked = false,
  openEmpty = true
}: NoteDraftInput): {
  editing: boolean
  draft: string
  conflict: boolean
  saving: boolean
  /** Conflict progress: the saved version is still to arrive, changed since the user reviewed it,
   *  or reviewed and safe to overwrite. */
  review: 'waiting' | 'changed' | 'reviewed' | null
  acknowledge: () => void
  setDraft: (draft: string) => void
  begin: () => void
  onKey: (key: string) => Promise<void>
  onBlur: () => Promise<void>
  overwrite: () => Promise<void>
  discard: () => void
} {
  const entry = useNoteDraftStore((s) =>
    boardId === null ? undefined : s.draftsByBoardId[boardId]?.[itemId]
  )
  const begin = React.useCallback(() => {
    if (boardId !== null && !locked) {
      useNoteDraftStore.getState().open(boardId, itemId, {
        field,
        text: value,
        baseRev: rev,
        baseText: value,
        conflict: false,
        reviewed: null,
        saving: false
      })
    }
  }, [boardId, field, itemId, locked, rev, value])

  // A new, empty item opens straight in edit.
  const startedEmpty = React.useRef(openEmpty && value === '')
  React.useEffect(() => {
    if (startedEmpty.current) {
      startedEmpty.current = false
      begin()
    }
  }, [begin])

  const setDraft = React.useCallback(
    (text: string) => {
      if (boardId !== null) {
        useNoteDraftStore.getState().patch(boardId, itemId, { text })
      }
    },
    [boardId, itemId]
  )

  const discard = React.useCallback(() => {
    if (boardId !== null) {
      useNoteDraftStore.getState().close(boardId, itemId)
    }
  }, [boardId, itemId])

  const save = React.useCallback(
    async (expectedRev: number): Promise<void> => {
      const current = readDraft(boardId, itemId)
      if (boardId === null || !current || current.saving) {
        return
      }
      const drafts = useNoteDraftStore.getState()
      const snapshot = current.text
      drafts.patch(boardId, itemId, { saving: true })
      const result: SaveResult = await applyUserOps(boardId, [
        { op: 'update', id: itemId, expectedRev, patch: { [current.field]: snapshot } }
      ]).then(
        (applied) => ({ saved: applied }),
        (error: unknown) => ({ error })
      )
      if ('error' in result) {
        if (isStaleRev(result.error)) {
          drafts.patch(boardId, itemId, {
            saving: false,
            conflict: true,
            baseRev: expectedRev,
            reviewed: current.conflict ? current.reviewed : null
          })
          return
        }
        drafts.patch(boardId, itemId, { saving: false })
        reportCanvasFailure(
          result.error,
          translate('canvas.whiteboard.saveFailed', 'Could not save the change')
        )
        return
      }
      const after = readDraft(boardId, itemId)
      if (!after || after.text === snapshot) {
        drafts.close(boardId, itemId)
        return
      }
      // Typed during the save: keep it, checked against the revision this save produced.
      const produced = result.saved.upserted.find((item) => item.id === itemId)?.rev
      drafts.patch(boardId, itemId, {
        saving: false,
        conflict: false,
        reviewed: null,
        baseText: snapshot,
        baseRev: produced ?? expectedRev
      })
    },
    [boardId, itemId]
  )

  const commit = React.useCallback(async (): Promise<void> => {
    const current = readDraft(boardId, itemId)
    if (!current || locked || current.conflict || current.saving) {
      return
    }
    if (current.text === current.baseText) {
      discard()
      return
    }
    await save(current.baseRev)
  }, [boardId, discard, itemId, locked, save])

  const onKey = React.useCallback(
    async (key: string): Promise<void> => {
      if (key === 'Escape') {
        await commit()
      }
    },
    [commit]
  )

  const reviewed = entry?.reviewed ?? null
  const review: 'waiting' | 'changed' | 'reviewed' | null = !entry?.conflict
    ? null
    : rev <= entry.baseRev || !reviewed
      ? 'waiting'
      : reviewed.rev === rev
        ? 'reviewed'
        : 'changed'

  // The first version newer than the failed save is the one the overlay shows: that is the review.
  const conflicted = entry?.conflict === true
  const arrived = entry !== undefined && rev > entry.baseRev
  const unreviewed = reviewed === null
  React.useEffect(() => {
    if (boardId !== null && conflicted && arrived && unreviewed) {
      useNoteDraftStore.getState().patch(boardId, itemId, { reviewed: { text: value, rev } })
    }
  }, [arrived, boardId, conflicted, itemId, rev, unreviewed, value])

  const acknowledge = React.useCallback(() => {
    if (boardId !== null) {
      useNoteDraftStore.getState().patch(boardId, itemId, { reviewed: { text: value, rev } })
    }
  }, [boardId, itemId, rev, value])

  // Exactly the revision the user reviewed is overwritten; a newer one needs acknowledging first.
  const overwrite = React.useCallback(async (): Promise<void> => {
    if (!locked && review === 'reviewed' && reviewed) {
      await save(reviewed.rev)
    }
  }, [locked, review, reviewed, save])

  return {
    editing: entry !== undefined && !locked,
    draft: entry?.text ?? value,
    conflict: entry?.conflict ?? false,
    saving: entry?.saving ?? false,
    review,
    acknowledge,
    setDraft,
    begin,
    onKey,
    onBlur: commit,
    overwrite,
    discard
  }
}
