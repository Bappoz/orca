import React from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandItem, CommandList } from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { attachRun, listLocalRuns, type CanvasRunSummary } from './state/canvas-board-client'
import { reportCanvasFailure } from './state/canvas-store'

type RunsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; runs: CanvasRunSummary[] }

function shortId(id: string): string {
  return id.slice(0, 8)
}

const UPDATED_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

function updatedLabel(updatedAt: string): string {
  const time = Date.parse(updatedAt)
  return Number.isNaN(time) ? '' : uiDateTimeFormat(UPDATED_FORMAT).format(time)
}

export function CanvasAttachRunDialog({
  boardId,
  attachedRunIds,
  open,
  onOpenChange
}: {
  boardId: string
  attachedRunIds: ReadonlySet<string>
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = React.useState<RunsState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    if (!open) {
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    listLocalRuns().then(
      (runs) => !cancelled && setState({ status: 'ready', runs }),
      () => !cancelled && setState({ status: 'error' })
    )
    return () => {
      cancelled = true
    }
  }, [open, attempt])

  const choose = (runId: string): void => {
    onOpenChange(false)
    attachRun(boardId, runId).catch((error) =>
      reportCanvasFailure(error, t('canvas.toast.attachFailed', 'Could not attach the Run.'))
    )
  }

  const runs =
    state.status === 'ready' ? state.runs.filter((run) => !attachedRunIds.has(run.id)) : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('canvas.board.attachTitle', 'Attach Run')}</DialogTitle>
          <DialogDescription>
            {t('canvas.board.attachDescription', 'Show a Run’s agents on this board.')}
          </DialogDescription>
        </DialogHeader>
        {state.status === 'loading' ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t('canvas.board.attachLoading', 'Loading Runs…')}
          </p>
        ) : state.status === 'error' ? (
          <div className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
            {t('canvas.board.attachError', 'Could not load Runs.')}
            <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              {t('canvas.board.attachRetry', 'Retry')}
            </Button>
          </div>
        ) : (
          <Command>
            <CommandList>
              {runs.length === 0 ? (
                <CommandEmpty>{t('canvas.board.attachEmpty', 'No Runs to attach')}</CommandEmpty>
              ) : null}
              {runs.map((run) => (
                <CommandItem key={run.id} value={run.id} onSelect={() => choose(run.id)}>
                  <div className="flex min-w-0 flex-col items-start gap-0.5">
                    <span className="w-full truncate">{run.objective || shortId(run.id)}</span>
                    <span className="text-xs text-muted-foreground">
                      {shortId(run.id)} · {updatedLabel(run.updated_at)}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        )}
      </DialogContent>
    </Dialog>
  )
}
