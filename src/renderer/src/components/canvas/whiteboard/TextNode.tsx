import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { NodeResizeHandles } from './NodeResizeHandles'
import { NoteDraftEditor } from './NoteDraftEditor'
import { useFocusAfterEdit } from './use-focus-after-edit'
import { useNoteDraft } from './use-note-draft'
import type { TextNode as TextNodeType } from './whiteboard-node-types'

export const TextNode = React.memo(function TextNode({
  id,
  data,
  selected
}: NodeProps<TextNodeType>): React.JSX.Element {
  const t = useTranslate()
  const editor = useNoteDraft({
    boardId: useCanvasBoardId(),
    itemId: id,
    rev: data.rev,
    field: 'text',
    value: data.text
  })
  const root = React.useRef<HTMLDivElement>(null)
  useFocusAfterEdit(root, editor.editing)
  return (
    <div
      ref={root}
      className="relative h-full w-full text-foreground"
      style={{ fontSize: data.fontSize }}
      onDoubleClick={editor.begin}
    >
      <div className="size-full overflow-hidden whitespace-pre-wrap">
        {editor.editing ? (
          <NoteDraftEditor
            editor={editor}
            savedText={data.text}
            label={t('canvas.whiteboard.textEditor', 'Edit text')}
          />
        ) : (
          data.text
        )}
      </div>
      <NodeResizeHandles nodeId={id} rev={data.rev} selected={selected} />
    </div>
  )
})
