import React from 'react'
import { LayoutDashboard, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasPageStatus } from './state/canvas-store'

export function CanvasEmptyState({
  status,
  onCreate,
  onRetry
}: {
  status: CanvasPageStatus
  onCreate: () => void
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const message =
    status === 'loading'
      ? t('canvas.page.loading', 'Loading boards…')
      : status === 'unsupported'
        ? t('canvas.page.unsupported', 'Canvas is not available on this host.')
        : status === 'error'
          ? t('canvas.page.error', 'Could not load boards.')
          : t('canvas.page.empty', 'No boards yet.')
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      <LayoutDashboard className="size-6 text-muted-foreground/60" strokeWidth={1.5} />
      <p>{message}</p>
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
