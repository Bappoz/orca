import { memo, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { File, Image, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatBytes } from '../../../../../shared/text/format-bytes'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import type { CanvasFileNode } from './FileNodes'
import {
  canvasFileName,
  openCanvasWorkspaceFile,
  useFileNodePreview,
  type WorkspaceFileSource
} from './FileNodePreview'

async function openFileWithFeedback(
  boardId: string | null,
  source: WorkspaceFileSource,
  failedMessage: string,
  retry: () => void,
  settled: () => void
): Promise<void> {
  try {
    await openCanvasWorkspaceFile(boardId, source)
  } catch (error) {
    if (useCanvasStore.getState().activeBoardId === boardId) {
      reportCanvasFailure(error, failedMessage)
      retry()
    }
  } finally {
    settled()
  }
}

export const FileNode = memo(function FileNode({ data, selected }: NodeProps<CanvasFileNode>) {
  const t = useTranslate()
  const boardId = useCanvasBoardId()
  const [retry, setRetry] = useState(0)
  const [opening, setOpening] = useState(false)
  const [controls, setControls] = useState<HTMLDivElement | null>(null)
  const [textPreview, setTextPreview] = useState<HTMLPreElement | null>(null)
  useKeepEventsFromFlow(controls)
  useKeepEventsFromFlow(textPreview)
  const { source } = data
  const preview = useFileNodePreview(boardId, data.itemId, source, retry)
  const name = canvasFileName(source)
  const bytes = 'bytes' in preview ? preview.bytes : source.kind === 'asset' ? source.bytes : null
  const Icon = preview.kind === 'image' ? Image : File
  const unavailable = preview.kind === 'unavailable'
  const status =
    preview.kind === 'missing'
      ? t('canvas.file.missing', 'File missing')
      : unavailable
        ? t('canvas.file.unavailable', 'File unavailable')
        : preview.kind === 'preview-unavailable'
          ? t('canvas.file.previewUnavailable', 'Preview unavailable')
          : null
  const open = (): void => {
    if (source.kind !== 'worktree' || opening) {
      return
    }
    setOpening(true)
    void openFileWithFeedback(
      boardId,
      source,
      t('canvas.file.openFailed', 'Could not open the file.'),
      () => setRetry((value) => value + 1),
      () => setOpening(false)
    )
  }

  return (
    <div
      data-canvas-file={data.itemId}
      className={cn(
        'flex size-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs',
        selected && 'ring-2 ring-ring'
      )}
    >
      <div className="flex min-w-0 items-center gap-2 px-3 py-2">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={name}>
            {name}
          </div>
          {bytes === null ? null : (
            <div className="text-xs text-muted-foreground">{formatBytes(bytes)}</div>
          )}
        </div>
        <div ref={setControls} className="flex items-center" data-canvas-node-controls>
          {source.kind === 'worktree' && preview.kind !== 'missing' && !unavailable ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={opening || preview.kind === 'loading'}
              onClick={open}
            >
              {t('canvas.file.open', 'Open')}
            </Button>
          ) : null}
          {unavailable ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('canvas.file.retry', 'Retry file preview')}
              onClick={() => setRetry((value) => value + 1)}
            >
              <RefreshCw className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>
      {status ? (
        <div role="status" className="px-3 text-xs text-muted-foreground">
          {status}
        </div>
      ) : null}
      {preview.kind === 'image' ? (
        <div className="min-h-0 flex-1 bg-muted">
          <img
            src={`data:image/png;base64,${preview.contentBase64}`}
            alt={name}
            className="size-full object-contain"
            draggable={false}
          />
        </div>
      ) : null}
      {preview.kind === 'text' ? (
        <pre
          ref={setTextPreview}
          className="scrollbar-sleek min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words bg-muted px-3 py-2 font-mono text-xs"
        >
          {preview.text}
        </pre>
      ) : null}
    </div>
  )
})
