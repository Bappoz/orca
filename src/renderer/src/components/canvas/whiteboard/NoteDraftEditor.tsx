import React from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useTranslate } from '@/i18n/use-translate'
import { CANVAS_MAX_TEXT_CHARS } from '../../../../../shared/canvas/canvas-model'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { NoteConflictDialog } from './NoteConflictDialog'
import type { useNoteDraft } from './use-note-draft'

/** The textarea of an open edit. While an IME composes, Escape and blur wait for it, and after a
 *  stale revision the saved text and an explicit Overwrite / Discard replace silent retries. */
export function NoteDraftEditor({
  editor,
  savedText,
  label,
  className
}: {
  editor: ReturnType<typeof useNoteDraft>
  savedText: string
  label: string
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const composing = React.useRef(false)
  const blurredWhileComposing = React.useRef(false)
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(root)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  // The decision opens as soon as a conflict starts; Escape closes it and the marker reopens it.
  React.useEffect(() => {
    setDialogOpen(editor.conflict)
  }, [editor.conflict])
  const field = (
    <textarea
      autoFocus
      className={`size-full min-h-0 resize-none bg-transparent outline-none ${className ?? ''}`}
      aria-label={label}
      maxLength={CANVAS_MAX_TEXT_CHARS}
      value={editor.draft}
      onChange={(event) => editor.setDraft(event.target.value)}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={() => {
        composing.current = false
        if (blurredWhileComposing.current) {
          blurredWhileComposing.current = false
          void editor.onBlur()
        }
      }}
      onBlur={() => {
        if (composing.current) {
          blurredWhileComposing.current = true
          return
        }
        void editor.onBlur()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isImeOwnedKeyboardEvent(event)) {
          event.stopPropagation()
          void editor.onKey(event.key)
        }
      }}
    />
  )
  return (
    <div ref={setRoot} className="relative size-full">
      {field}
      {editor.conflict ? (
        <NoteConflictDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          editor={editor}
          savedText={savedText}
          restoreFocus={() => {
            if (root?.querySelector('[data-conflict-marker]')) {
              return false
            }
            const field = root?.querySelector('textarea')
            const canvas = root?.closest<HTMLElement>('.react-flow')
            ;(field ?? canvas)?.focus()
            return true
          }}
          trigger={
            <Button
              size="icon-xs"
              variant="ghost-destructive"
              className="absolute top-0 right-0"
              data-conflict-marker
              aria-label={t('canvas.whiteboard.resolveConflict', 'Resolve conflict')}
            >
              <TriangleAlert />
            </Button>
          }
        />
      ) : null}
    </div>
  )
}
