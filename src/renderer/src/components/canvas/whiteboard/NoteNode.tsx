import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { CommentMarkdownAsync } from '@/components/comment-markdown/comment-markdown-lazy'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { NodeResizeHandles } from './NodeResizeHandles'
import { NoteDraftEditor } from './NoteDraftEditor'
import { useFocusAfterEdit } from './use-focus-after-edit'
import { useNoteDraft } from './use-note-draft'
import type { NoteNode as NoteNodeType } from './whiteboard-node-types'

export const NoteNode = React.memo(function NoteNode({
  id,
  data,
  selected
}: NodeProps<NoteNodeType>): React.JSX.Element {
  const t = useTranslate()
  const editor = useNoteDraft({
    boardId: useCanvasBoardId(),
    itemId: id,
    rev: data.rev,
    locked: data.locked,
    field: 'markdown',
    value: data.markdown
  })
  const root = React.useRef<HTMLDivElement>(null)
  useFocusAfterEdit(root, editor.editing)
  return (
    <div
      ref={root}
      className={`canvas-item-${data.color} relative h-full w-full`}
      onDoubleClick={data.locked ? undefined : editor.begin}
    >
      <div className="size-full overflow-hidden rounded-lg border border-[var(--canvas-item-stroke)] bg-[var(--canvas-item-fill)] p-3 text-sm text-[var(--canvas-item-ink)] shadow-xs">
        {editor.editing ? (
          <NoteDraftEditor
            editor={editor}
            savedText={data.markdown}
            label={t('canvas.whiteboard.noteEditor', 'Edit note')}
          />
        ) : (
          <CommentMarkdownAsync
            content={data.markdown}
            variant="compact"
            math={false}
            renderMermaid={false}
          />
        )}
      </div>
      <NodeResizeHandles nodeId={id} rev={data.rev} selected={selected && !data.locked} />
    </div>
  )
})
