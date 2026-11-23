import React from 'react'
import { ArrowUpRight, Archive, MessageSquare, Square, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import {
  canStopOrchestrationWorker,
  stopOrchestrationWorker
} from '@/lib/stop-orchestration-worker'
import { releaseOrchestrationWorker } from '@/lib/release-orchestration-worker'
import { revealTerminalPane } from '@/lib/workspace/activation/reveal-terminal-pane'
import { selectVisibleAgentOrchestration } from '@/runtime/agent-orchestration/visible-agent-orchestration'
import { collectLeafIds } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { parsePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import type { AgentCardData } from '../live-node-types'
import { livePaneLocation, paneTabLocation } from '../pane-pty'
import { agentCardActions } from '../session/agent-card-actions'
import { useLiveRunsStore } from '../live-runs-store'
import { useKeepEventsFromFlow } from './keep-events-from-flow'
import { FooterButton } from './AgentCardFooterButton'
import { AgentCardKeepOpenButton } from './AgentCardKeepOpenButton'
import { tabTitleOf } from './use-agent-card-identity'
import { rememberWorkerDispatch } from './EndedAgentCard'
import { AgentCardGate } from './AgentCardGate'
import { AgentCardSendRow } from './AgentCardSendRow'

const FOOTER_EXTRA_EVENTS = ['touchstart', 'touchmove'] as const

/** Session controls under a local card's mirror; the send input row joins this row next. */
export function AgentCardFooter({
  data,
  name,
  nodeId,
  asking,
  question
}: {
  data: AgentCardData
  name: string
  nodeId?: string
  asking: boolean
  question?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const [confirmClose, setConfirmClose] = React.useState(false)
  const [composing, setComposing] = React.useState(false)
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null)
  // Clicks and typing in the footer must not drag, select or zoom the board.
  useKeepEventsFromFlow(root, FOOTER_EXTRA_EVENTS)
  // Scalars, so an unrelated store update does not re-render the card.
  const paneKey = useAppStateValue((s) => paneTabLocation(data.paneKey, s)?.paneKey ?? null)
  const worktreeId = useAppStateValue((s) => paneTabLocation(data.paneKey, s)?.worktreeId ?? null)
  const hasPty = useAppStateValue((s) => livePaneLocation(data.paneKey, s) !== null)
  const dispatchId = useAppStateValue((s) =>
    paneKey ? (selectVisibleAgentOrchestration(s)[paneKey]?.dispatchId ?? null) : null
  )
  React.useEffect(() => {
    if (data.target.kind === 'local' && paneKey && worktreeId) {
      rememberWorkerDispatch(data.paneKey, dispatchId)
    }
  }, [data.paneKey, data.target.kind, dispatchId, paneKey, worktreeId])
  const graphRunId = useLiveRunsStore((s) =>
    data.runKey ? (s.runs[data.runKey]?.graph?.run.id ?? null) : null
  )
  const graphTaskId = useLiveRunsStore((s) =>
    data.runKey && dispatchId
      ? (s.runs[data.runKey]?.graph?.dispatches.find((dispatch) => dispatch.id === dispatchId)
          ?.taskId ?? null)
      : null
  )
  const contextTaskId = useAppStateValue((s) =>
    paneKey ? (selectVisibleAgentOrchestration(s)[paneKey]?.taskId ?? null) : null
  )
  const contextRunId = useAppStateValue((s) =>
    paneKey ? (selectVisibleAgentOrchestration(s)[paneKey]?.orchestrationRunId ?? null) : null
  )
  const taskId = graphTaskId ?? contextTaskId
  const runId = graphRunId ?? contextRunId
  const tabHasSeveralPanes = useAppStateValue((s) => {
    const tabId = paneKey ? parsePaneKey(paneKey)?.tabId : null
    const root = tabId ? s.terminalLayoutsByTabId?.[tabId]?.root : null
    return root ? collectLeafIds(root).length > 1 : false
  })
  const tabTitle = useAppStateValue((s) => (paneKey ? tabTitleOf(s.tabsByWorktree, paneKey) : null))
  const parsed = paneKey ? parsePaneKey(paneKey) : null
  const actions = agentCardActions({
    local: data.target.kind === 'local',
    hasTab: parsed !== null,
    hasPty,
    worker: dispatchId ? { dispatchId } : null,
    keepOpenSupported: true,
    interactivePrompt: asking
  })
  if (!parsed || !paneKey || !worktreeId) {
    return null
  }
  const { tabId, leafId } = parsed
  const openLabel = t('canvas.live.openAsTab', 'Open as tab')
  const closeLabel = t('canvas.live.close', 'Close')
  return (
    <div
      ref={setRoot}
      data-canvas-node-controls=""
      className="mt-auto flex shrink-0 flex-col gap-1"
    >
      {data.target.kind === 'local' && dispatchId && runId && taskId ? (
        <AgentCardGate runId={runId} taskId={taskId} />
      ) : null}
      {actions.send && (composing || asking) ? (
        <AgentCardSendRow
          worktreeId={worktreeId}
          tabId={tabId}
          leafId={leafId}
          nodeId={nodeId}
          asking={asking}
          question={question}
          onClose={() => setComposing(false)}
        />
      ) : null}
      <div className="flex items-center gap-0.5">
        {actions.send ? (
          <FooterButton
            label={t('canvas.live.sendMessage', 'Send a message')}
            pressed={composing || asking}
            onClick={() => setComposing((open) => !open)}
          >
            <MessageSquare className="size-4" />
          </FooterButton>
        ) : null}
        {actions.openTab ? (
          <FooterButton
            label={openLabel}
            onClick={() => {
              revealTerminalPane({ worktreeId, tabId, leafId, executionHostId: null })
            }}
          >
            <ArrowUpRight className="size-4" />
          </FooterButton>
        ) : null}
        {actions.stop && dispatchId && canStopOrchestrationWorker(data.target) ? (
          <FooterButton
            label={t('canvas.live.stopWorker', 'Stop worker')}
            onClick={() => void stopOrchestrationWorker(dispatchId)}
          >
            <Square className="size-4" />
          </FooterButton>
        ) : null}
        {actions.keepOpen ? <AgentCardKeepOpenButton paneKey={paneKey} /> : null}
        {actions.release && dispatchId ? (
          <FooterButton
            label={t('canvas.live.releaseWorker', 'Release worker')}
            onClick={() => void releaseOrchestrationWorker(dispatchId)}
          >
            <Archive className="size-4" />
          </FooterButton>
        ) : null}
        <span className="flex-1" />
        {actions.close ? (
          <FooterButton label={closeLabel} onClick={() => setConfirmClose(true)}>
            <X className="size-4" />
          </FooterButton>
        ) : null}
      </div>
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('canvas.live.closeTitle', 'Close “{{name}}”?', { name })}</DialogTitle>
            <DialogDescription>
              {tabHasSeveralPanes
                ? t(
                    'canvas.live.closeSeveralPanes',
                    'This tab has more than one pane. The whole tab closes, including the other panes.'
                  )
                : t('canvas.live.closeDescription', 'The terminal tab closes.')}
              {tabTitle && tabTitle !== name ? (
                <span className="mt-1 block">
                  {t('canvas.live.closeTabName', 'Tab: {{title}}', { title: tabTitle })}
                </span>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmClose(false)}>
              {t('canvas.common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmClose(false)
                closeTerminalTab(tabId, { reason: 'user' })
              }}
            >
              {t('canvas.live.closeTab', 'Close tab')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
