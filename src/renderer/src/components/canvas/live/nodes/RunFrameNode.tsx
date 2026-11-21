import React from 'react'
import { ChevronDown, ChevronRight, LayoutGrid } from 'lucide-react'
import { useReactFlow, type NodeProps } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { formatMinutesDuration } from '@/i18n/ui-intl-formatters'
import { applyOps } from '../../state/canvas-board-client'
import { reportCanvasFailure, useCanvasStore } from '../../state/canvas-store'
import { relayoutRunOps } from '../live-drag-ops'
import { useLiveRunsStore } from '../live-runs-store'
import type { RunFrameData, RunFrameNode as RunFrameNodeType } from '../live-node-types'

function FrameButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}

          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

function useStatusLine(data: RunFrameData): string | null {
  const t = useTranslate()
  switch (data.status) {
    case 'loading':
      return t('canvas.live.loading', 'Loading Run…')
    case 'reconnecting':
      return t('canvas.live.reconnecting', 'Reconnecting…')
    case 'unsupported':
      return t('canvas.live.unsupported', 'Run graph is not available on this host.')
    case 'missing':
      return t('canvas.live.missing', 'This Run no longer exists on this host.')
    case 'live':
      return null
  }
}

export const RunFrameNode = React.memo(function RunFrameNode({
  id,
  data
}: NodeProps<RunFrameNodeType>): React.JSX.Element {
  const t = useTranslate()
  const flow = useReactFlow()
  const toggleCollapsed = useLiveRunsStore((s) => s.toggleCollapsed)
  const statusLine = useStatusLine(data)
  const summary = data.summary

  const relayout = React.useCallback(() => {
    const { activeBoardId, boardsById } = useCanvasStore.getState()
    const board = activeBoardId ? boardsById[activeBoardId] : undefined
    if (!board) {
      return
    }
    const ids = [
      id,
      ...flow
        .getNodes()
        .filter((n) => n.parentId === id)
        .map((n) => n.id)
    ]
    const ops = relayoutRunOps(board, ids)
    if (ops.length > 0) {
      applyOps(board.id, ops).catch((error: unknown) =>
        reportCanvasFailure(error, t('canvas.live.relayoutFailed', 'Could not re-layout the Run.'))
      )
    }
  }, [flow, id, t])

  return (
    <div className="h-full rounded-xl border border-border bg-muted/30">
      <div className="flex h-11 min-w-0 items-center gap-2 px-3 text-xs">
        <FrameButton
          label={
            data.collapsed
              ? t('canvas.live.expand', 'Expand Run')
              : t('canvas.live.collapse', 'Collapse Run')
          }
          onClick={() => toggleCollapsed(data.runKey)}
        >
          {data.collapsed ? <ChevronRight /> : <ChevronDown />}
        </FrameButton>
        <span className="min-w-0 flex-1 truncate font-medium">{data.objective ?? data.runId}</span>
        {summary ? (
          <span className="shrink-0 tabular-nums text-2xs text-muted-foreground">
            {t(
              'canvas.live.counts',
              '{{working}} working · {{waiting}} waiting · {{done}} done · {{failed}} failed',
              {
                working: summary.working,
                waiting: summary.waiting,
                done: summary.done,
                failed: summary.failed
              }
            )}
            {summary.elapsedMs >= 60_000
              ? ` · ${formatMinutesDuration(Math.floor(summary.elapsedMs / 60_000))}`
              : null}
          </span>
        ) : null}
        <FrameButton label={t('canvas.live.relayout', 'Re-layout Run')} onClick={relayout}>
          <LayoutGrid />
        </FrameButton>
      </div>
      {statusLine ? <p className="px-3 text-xs text-muted-foreground">{statusLine}</p> : null}
    </div>
  )
})
