import React from 'react'
import { useReactFlow, useViewport } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { useCanvasStore } from '../state/canvas-store'
import { useCommentViewStore } from './comment-view-store'
import { submitComment } from './comment-actions'
import { CommentTextArea } from './CommentTextArea'

export function CommentComposer({ boardId }: { boardId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const titleId = React.useId()
  const draft = useCommentViewStore((s) => s.composers[boardId])
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const flow = useReactFlow()
  useViewport()
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(root)
  const cancel = (): void => {
    if (!draft?.saving) {
      useCommentViewStore.getState().setComposer(boardId, null)
      useCanvasStore.getState().setActiveTool('select')
    }
  }
  if (!draft) {
    return null
  }
  const screen = flow.flowToScreenPosition(draft.point)
  const missingTarget =
    draft.attachedTo && !board?.items.some((item) => item.id === draft.attachedTo)
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) {
          cancel()
        }
      }}
    >
      <PopoverAnchor asChild>
        <span aria-hidden className="fixed size-0" style={{ left: screen.x, top: screen.y }} />
      </PopoverAnchor>
      <PopoverContent
        ref={setRoot}
        data-canvas-node-controls
        aria-labelledby={titleId}
        align="start"
        onInteractOutside={(event) => event.preventDefault()}
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        <div className="flex flex-col gap-3 p-3">
          <p id={titleId} className="text-sm font-medium">
            {t('canvas.comment.new', 'New comment')}
          </p>
          {missingTarget ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'canvas.comment.targetMissing',
                'The item was deleted. You can post this as a free pin.'
              )}
            </p>
          ) : null}
          <CommentTextArea
            label={t('canvas.comment.body', 'Comment')}
            text={draft.text}
            disabled={draft.saving}
            onChange={(text) => useCommentViewStore.getState().patchComposer(boardId, { text })}
            onSubmit={() => void submitComment(boardId)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={draft.saving} onClick={cancel}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={draft.saving || !draft.text.trim()}
              onClick={() => void submitComment(boardId)}
            >
              {missingTarget
                ? t('canvas.comment.postFree', 'Post as free pin')
                : t('canvas.comment.post', 'Post comment')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
