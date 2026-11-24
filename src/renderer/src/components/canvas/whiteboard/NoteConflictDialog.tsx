import React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { useNoteDraft } from './use-note-draft'

/** A stale save needs a decision with room to read both versions at any item size or zoom.
 *  Escape closes it and keeps the draft; the node keeps a marker to reopen it. */
export function NoteConflictDialog({
  open,
  onOpenChange,
  editor,
  savedText,
  trigger,
  restoreFocus
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editor: Pick<
    ReturnType<typeof useNoteDraft>,
    'draft' | 'review' | 'saving' | 'overwrite' | 'discard' | 'acknowledge'
  >
  savedText: string
  /** The node's conflict marker; closing returns focus to it. */
  trigger: React.ReactNode
  /** Moves focus to a fallback when the marker is gone by the time the dialog closes; true if it did. */
  restoreFocus: () => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const draftHeading = React.useId()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        scrollable
        className="flex max-h-[calc(100vh-3rem)] flex-col overflow-hidden sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          if (restoreFocus()) {
            event.preventDefault()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('canvas.whiteboard.conflictTitle', 'Changed elsewhere')}</DialogTitle>
          <DialogDescription>
            {t(
              'canvas.whiteboard.conflictDescription',
              'The saved version changed while you were editing. Your edit is kept until you choose.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div
          className="grid min-h-0 flex-1 gap-3 scrollbar-sleek overflow-y-auto sm:grid-cols-2"
          data-pane-scroll
        >
          <section className="min-w-0">
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">
              {t('canvas.whiteboard.conflictSavedVersion', 'Saved version')}
            </h3>
            <pre className="scrollbar-sleek overflow-auto rounded-md border border-border bg-muted/40 p-2 text-xs whitespace-pre-wrap">
              {savedText}
            </pre>
          </section>
          <section className="min-w-0">
            <h3 id={draftHeading} className="mb-1 text-xs font-medium text-muted-foreground">
              {t('canvas.whiteboard.conflictMine', 'Your edit')}
            </h3>
            <textarea
              readOnly
              aria-labelledby={draftHeading}
              className="h-32 w-full resize-none rounded-md border border-border bg-transparent p-2 text-xs"
              value={editor.draft}
            />
          </section>
        </div>
        {editor.review === 'changed' ? (
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t('canvas.whiteboard.conflictChanged', 'Saved version changed again')}</span>
            <Button
              size="xs"
              variant="outline"
              data-action="acknowledge"
              disabled={editor.saving}
              onClick={editor.acknowledge}
            >
              {t('canvas.whiteboard.conflictReviewed', 'I reviewed it')}
            </Button>
          </div>
        ) : null}
        {editor.review === 'waiting' ? (
          <p className="text-xs text-muted-foreground">
            {t('canvas.whiteboard.conflictWaiting', 'Waiting for the saved version…')}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            data-action="discard"
            disabled={editor.saving}
            onClick={editor.discard}
          >
            {t('canvas.whiteboard.discardEdit', 'Discard my edit')}
          </Button>
          <Button
            size="sm"
            data-action="overwrite"
            disabled={editor.review !== 'reviewed' || editor.saving}
            onClick={() => void editor.overwrite()}
          >
            {t('canvas.whiteboard.overwrite', 'Overwrite')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
