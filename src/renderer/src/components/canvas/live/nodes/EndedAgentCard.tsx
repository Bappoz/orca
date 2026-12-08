import React from 'react'
import { useReactFlow } from '@xyflow/react'
import { FileText, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { openWorkerTranscript } from '@/lib/open-orchestration-worker'
import { useTranslate } from '@/i18n/use-translate'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { formatAgentToolPreviewLine } from '../../../../../../shared/agent-status/presentation/agent-tool-preview'
import { useCanvasBoardId } from '../../focus/canvas-board-id'
import { deleteCanvasItemSelection } from '../../whiteboard/delete-whiteboard-selection'
import type { AgentCardData } from '../live-node-types'
import { useMinuteClock } from '../use-minute-clock'

type LastSeen = Pick<
  AgentStatusEntry,
  'agentType' | 'terminalTitle' | 'toolName' | 'toolInput' | 'lastAssistantMessage'
>

// Session memory only: a pane's status row disappears with its terminal, and the board does not
// persist status. After a restart an ended card shows its title and time alone.
const lastSeenStatus = new Map<string, Partial<LastSeen>>()
const lastSeenDispatch = new Map<string, string>()

export function rememberWorkerDispatch(paneKey: string, dispatchId: string | null): void {
  if (dispatchId) {
    lastSeenDispatch.set(paneKey, dispatchId)
  } else {
    lastSeenDispatch.delete(paneKey)
  }
}

export function rememberLastSeenStatus(paneKey: string, entry: Partial<LastSeen>): void {
  const { agentType, terminalTitle, toolName, toolInput, lastAssistantMessage } = entry
  lastSeenStatus.set(paneKey, {
    agentType,
    terminalTitle,
    toolName,
    toolInput,
    lastAssistantMessage
  })
}

export function EndedAgentCard({ data }: { data: AgentCardData }): React.JSX.Element {
  const t = useTranslate()
  const boardId = useCanvasBoardId()
  const flow = useReactFlow()
  // Remembered from local status rows only: a remote card with the same pane key has none.
  const seen = data.target.kind === 'local' ? lastSeenStatus.get(data.paneKey) : undefined
  const dispatchId = data.target.kind === 'local' ? lastSeenDispatch.get(data.paneKey) : undefined
  const now = useMinuteClock()
  const statusLine = seen ? formatAgentToolPreviewLine(seen, false) : ''
  const remove = (event: React.MouseEvent<HTMLButtonElement>): void => {
    if (!boardId || !data.itemId || !data.itemRev) {
      return
    }
    event.currentTarget
      .closest<HTMLElement>('.react-flow')
      ?.parentElement?.focus({ preventScroll: true })
    void deleteCanvasItemSelection(boardId, [data.itemId], flow.getNodes())
  }
  return (
    <div className="flex h-full flex-col gap-1.5 overflow-hidden rounded-lg border border-dashed border-border bg-card/60 p-3 text-xs text-muted-foreground">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-card-foreground">
          {seen?.terminalTitle ?? data.fallbackTitle}
        </span>
        {seen?.agentType ? <span className="shrink-0 text-2xs">{seen.agentType}</span> : null}
      </div>
      {statusLine ? <p className="truncate font-mono text-2xs">{statusLine}</p> : null}
      {seen?.lastAssistantMessage ? (
        <p className="line-clamp-2">{seen.lastAssistantMessage}</p>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-2">
        <span className="text-2xs">
          {data.endedAt === null
            ? t('canvas.live.endedNow', 'Ended')
            : t('canvas.live.ended', 'Ended {{time}}', {
                time: formatUiRelativeTime(data.endedAt - now)
              })}
        </span>
        <div className="flex items-center gap-1">
          {dispatchId ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void openWorkerTranscript(dispatchId, data.target)}
            >
              <FileText />
              {t('canvas.live.openTranscript', 'Open transcript')}
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={remove}>
            <Trash2 />
            {t('canvas.live.remove', 'Remove')}
          </Button>
        </div>
      </div>
    </div>
  )
}
