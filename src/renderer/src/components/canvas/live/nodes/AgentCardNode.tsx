import React from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Handle, Position, useViewportStore, type NodeProps } from '@xyflow/react'
import { AgentStateDot, agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { interactivePromptLabel } from '../../../../../../shared/native-chat/input/native-chat-interactive-prompt'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { formatAgentToolPreviewLine } from '../../../../../../shared/agent-status/presentation/agent-tool-preview'
import type { AgentCardData, AgentCardNode as AgentCardNodeType } from '../live-node-types'
import { isCompactZoom } from '../semantic-zoom'
import { livePaneLocation } from '../pane-pty'
import { useCanvasLivePane } from '../../focus/canvas-live-pane'
import { useCanvasBoardId } from '../../focus/canvas-board-id'
import { AgentCardLive } from './AgentCardLive'
import { AgentCardFooter } from './AgentCardFooter'
import { AgentCardMirror } from './AgentCardMirror'
import { useAgentCardIdentity } from './use-agent-card-identity'
import { EndedAgentCard } from './EndedAgentCard'

const MAX_SUBAGENT_CHIPS = 3

/** What a live agent shows; only fields its status entry carries, never inferred reasoning. */
export function AgentCardBody({
  data,
  compact,
  nodeId
}: {
  data: AgentCardData
  compact: boolean
  nodeId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const { local, entry, name } = useAgentCardIdentity(data)
  const ptyId = useAppStateValue((s) =>
    local
      ? (livePaneLocation(data.paneKey, {
          tabsByWorktree: s.tabsByWorktree,
          terminalLayoutsByTabId: s.terminalLayoutsByTabId
        })?.ptyId ?? null)
      : null
  )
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
          {/* A local card asks in its footer's reply row instead. */}
          {entry.interactivePrompt && !local ? (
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
      {compact ? null : ptyId ? (
        <AgentCardMirror ptyId={ptyId} />
      ) : local ? null : (
        <p className="text-2xs text-muted-foreground">
          {t(
            'canvas.live.remoteTerminal',
            'Terminal preview is only available for terminals on this computer.'
          )}
        </p>
      )}
      {compact || !local ? null : (
        <AgentCardFooter
          data={data}
          name={name}
          nodeId={nodeId}
          asking={Boolean(entry?.interactivePrompt)}
          question={interactivePromptLabel(
            entry?.interactivePrompt,
            entry?.toolName,
            entry?.agentType
          )}
        />
      )}
    </div>
  )
}

export const AgentCardNode = React.memo(function AgentCardNode({
  id,
  data
}: NodeProps<AgentCardNodeType>): React.JSX.Element {
  // Only crossing the threshold re-renders the card; panning and zooming inside a band do not.
  const compact = useViewportStore((s) => isCompactZoom(s.transform[2]))
  const boardId = useCanvasBoardId()
  const live = useCanvasLivePane((s) => s.live?.nodeId === id && s.live.boardId === boardId)
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
      {data.ended ? (
        <EndedAgentCard data={data} />
      ) : live ? (
        <AgentCardLive nodeId={id} data={data} />
      ) : (
        <AgentCardBody data={data} compact={compact} nodeId={id} />
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
    </>
  )
})
