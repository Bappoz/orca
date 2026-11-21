import React from 'react'
import { LayoutDashboard, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasPageStatus } from './state/canvas-store'

export function CanvasEmptyState({
  status,
  latestBoard = null,
  onCreate,
  onRetry,
  onOpen
}: {
  status: CanvasPageStatus
  /** Set when boards exist but no tab is open; offered instead of "No boards yet". */
  latestBoard?: { id: string; name: string } | null
  onCreate: () => void
  onRetry: () => void
  onOpen?: (boardId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const message =
    status === 'loading'
      ? t('canvas.page.loading', 'Loading boards…')
      : status === 'unsupported'
        ? t('canvas.page.unsupported', 'Canvas is not available on this host.')
        : status === 'error'
          ? t('canvas.page.error', 'Could not load boards.')
          : latestBoard
            ? t('canvas.page.noneOpen', 'No board open.')
            : t('canvas.page.empty', 'No boards yet.')
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      <LayoutDashboard className="size-6 text-muted-foreground/60" strokeWidth={1.5} />
      <p>{message}</p>
      {status === 'ready' && latestBoard && onOpen ? (
        <Button size="sm" variant="outline" onClick={() => onOpen(latestBoard.id)}>
          {t('canvas.page.openBoard', 'Open {{name}}', { name: latestBoard.name })}
        </Button>
      ) : null}
      {status === 'ready' ? (
        <Button size="sm" onClick={onCreate}>
          <Plus />
          {t('canvas.board.new', 'New board')}
        </Button>
      ) : null}
      {status === 'error' ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('canvas.page.retry', 'Retry')}
        </Button>
      ) : null}
    </div>
  )
}
