import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CommentPin } from './comment-nodes'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { AskedBotPinFace } from './AskedBotPinFace'
import { CommentThreadPopover } from './CommentThreadPopover'
import { useCommentViewStore } from './comment-view-store'

const PIN_EVENTS = ['dblclick']

export const CommentPinNode = React.memo(function CommentPinNode({ data }: NodeProps<CommentPin>) {
  const t = useTranslate()
  const boardId = useCanvasBoardId()
  const [root, setRoot] = React.useState<HTMLButtonElement | null>(null)
  useKeepEventsFromFlow(root, undefined, PIN_EVENTS)
  const pin = (
    <button
      ref={setRoot}
      data-canvas-node-controls
      type="button"
      onClick={(event) => {
        event.preventDefault()
        if (boardId) {
          useCommentViewStore.getState().openThread(boardId, data.itemId)
        }
      }}
      className="flex size-8 items-center justify-center rounded-full border border-border bg-popover text-popover-foreground shadow-xs focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
      aria-label={t(
        'canvas.comment.openDetails',
        'Open comment thread. Replies: {{count}}. {{state}}.',
        {
          count: data.replies,
          state: data.resolved
            ? t('canvas.comment.resolvedState', 'Resolved')
            : t('canvas.comment.openState', 'Open')
        }
      )}
    >
      <AskedBotPinFace asked={data.askedBot} />
      {data.replies > 0 ? <span className="text-2xs">{data.replies}</span> : null}
    </button>
  )
  return boardId ? (
    <CommentThreadPopover boardId={boardId} itemId={data.itemId}>
      {pin}
    </CommentThreadPopover>
  ) : (
    pin
  )
})
