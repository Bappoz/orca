import React from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Handle, Position, useViewportStore, type NodeProps } from '@xyflow/react'
import { AgentStateDot, agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { useAgentStatus } from '@/runtime/agent-status/use-agent-status'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { formatAgentToolPreviewLine } from '../../../../../../shared/agent-status/presentation/agent-tool-preview'
import type { AgentCardData, AgentCardNode as AgentCardNodeType } from '../live-node-types'
import { isCompactZoom } from '../semantic-zoom'
import { currentPaneKey } from '../pane-liveness'
import { EndedAgentCard, rememberLastSeenStatus } from './EndedAgentCard'

const MAX_SUBAGENT_CHIPS = 3

type TabTitles = Record<
  string,
  readonly { id: string; title?: string; customTitle?: string | null }[]
>

/** The terminal tab's own title, for a pane whose status names nothing (a plain shell, or before
 *  its agent reports). Pane keys are `${tabId}:${leafId}`. */
function tabTitleOf(tabsByWorktree: TabTitles | undefined, paneKey: string): string | null {
  const tabId = paneKey.slice(0, paneKey.indexOf(':'))
  for (const tabs of Object.values(tabsByWorktree ?? {})) {
    const tab = tabs.find((candidate) => candidate.id === tabId)
    if (tab) {
      return tab.customTitle || tab.title || null
    }
  }
  return null
}

/** What a live agent shows; only fields its status entry carries, never inferred reasoning. */
export function AgentCardBody({
  data,
  compact
}: {
  data: AgentCardData
  compact: boolean
}): React.JSX.Element {
  const t = useTranslate()
  // Status rows and tabs of this window are its own panes: a remote pane with the same key is
  // another terminal, so a remote card reads none of them.
  const local = data.target.kind === 'local'
  // A pane moved to another tab keeps its board key; its status and title live under the new one.
  const statusKey = useAppStateValue((s) =>
    local
      ? currentPaneKey(data.paneKey, {
          tabsByWorktree: s.tabsByWorktree,
          terminalLayoutsByTabId: s.terminalLayoutsByTabId
        })
      : null
  )
  const entry = useAgentStatus(statusKey)
  const tabTitle = useAppStateValue((s) =>
    statusKey ? tabTitleOf(s.tabsByWorktree, statusKey) : null
  )
  React.useEffect(() => {
    if (entry && local) {
      rememberLastSeenStatus(data.paneKey, entry)
    }
  }, [data.paneKey, entry, local])
  const name =
    entry?.orchestration?.displayName ??
    entry?.orchestration?.taskTitle ??
    entry?.terminalTitle ??
    (data.fallbackTitle !== data.paneKey ? data.fallbackTitle : (tabTitle ?? data.paneKey))
  const dot = entry ? agentRowDisplayDotState({ state: entry.state, entry }) : 'idle'
  const toolLine = entry ? formatAgentToolPreviewLine(entry, false) : ''
  const subagents = entry?.subagents ?? []
  return (
    <div className="flex h-full flex-col gap-1.5 overflow-hidden rounded-lg border border-border bg-card p-3 text-xs text-card-foreground shadow-xs">
      <div className="flex min-w-0 items-center gap-2">
        <AgentStateDot state={dot} />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {compact ? null : (
          <span className="shrink-0 truncate text-2xs text-muted-foreground">
            {[entry?.agentType, entry?.model].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
      {!entry ? (
        <p className="text-muted-foreground">{t('canvas.live.noStatus', 'No status yet')}</p>
      ) : compact ? (
        <p className="text-muted-foreground">{agentStateLabel(dot)}</p>
      ) : (
        <>
          {toolLine ? (
            <p className="truncate font-mono text-2xs text-muted-foreground">{toolLine}</p>
          ) : null}
          {entry.lastAssistantMessage ? (
            <p className="line-clamp-3 text-muted-foreground">{entry.lastAssistantMessage}</p>
          ) : null}
          {entry.interactivePrompt ? (
            <p className="flex items-center gap-1 text-agent-question-text">
              <MessageCircleQuestion className="size-3.5" />
              {t('canvas.live.question', 'Waiting for an answer')}
            </p>
          ) : null}
          {subagents.length > 0 ? (
            <div className="mt-auto flex min-w-0 flex-wrap gap-1">
              {subagents.slice(0, MAX_SUBAGENT_CHIPS).map((sub) => (
                <span
                  key={sub.id}
                  className="max-w-24 truncate rounded-sm border border-border px-1 text-2xs"
                >
                  {sub.description ?? sub.agentType ?? sub.id}
                </span>
              ))}
              {subagents.length > MAX_SUBAGENT_CHIPS ? (
                <span className="text-2xs text-muted-foreground">
                  +{subagents.length - MAX_SUBAGENT_CHIPS}
                </span>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

export const AgentCardNode = React.memo(function AgentCardNode({
  data
}: NodeProps<AgentCardNodeType>): React.JSX.Element {
  // Only crossing the threshold re-renders the card; panning and zooming inside a band do not.
  const compact = useViewportStore((s) => isCompactZoom(s.transform[2]))
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
      {data.ended ? (
        <EndedAgentCard data={data} />
      ) : (
        <AgentCardBody data={data} compact={compact} />
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
    </>
  )
})
