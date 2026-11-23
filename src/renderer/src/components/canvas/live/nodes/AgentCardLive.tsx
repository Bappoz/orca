import React from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { setTerminalPortals } from '@/components/terminal/portal-host/terminal-portal-host'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { hasRegisteredRuntimeTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { useViewportStore } from '@xyflow/react'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { useCanvasLivePane } from '../../focus/canvas-live-pane'
import type { AgentCardData } from '../live-node-types'
import { paneTabLocation } from '../pane-pty'
import { useAgentCardIdentity } from './use-agent-card-identity'
import { useKeepEventsFromFlow } from './keep-events-from-flow'

/** Inside the viewport's `scale(zoom)`, size × zoom then `scale(1/zoom)` fills the card on screen
 *  at net scale 1, so xterm's pointer maths sees an unscaled surface. */
export function portalTargetStyle(zoom: number): React.CSSProperties {
  const size = `${zoom * 100}%`
  return zoom === 1
    ? { width: size, height: size }
    : { width: size, height: size, transform: `scale(${1 / zoom})`, transformOrigin: 'top left' }
}

/** The focused card: its real terminal is portaled into the body by the terminal workbench. */
export function AgentCardLive({
  nodeId,
  data
}: {
  nodeId: string
  data: AgentCardData
}): React.JSX.Element {
  const t = useTranslate()
  const { entry, name } = useAgentCardIdentity(data)
  const zoom = useViewportStore((s) => s.transform[2])
  const [target, setTarget] = React.useState<HTMLDivElement | null>(null)
  // Scalars, so an unrelated store update does not re-render the card.
  const worktreeId = useAppStateValue((s) => paneTabLocation(data.paneKey, s)?.worktreeId ?? null)
  const tabId = useAppStateValue((s) => paneTabLocation(data.paneKey, s)?.tabId ?? null)
  const paneKey = useAppStateValue((s) => paneTabLocation(data.paneKey, s)?.paneKey ?? null)
  const dot = entry ? agentRowDisplayDotState({ state: entry.state, entry }) : 'idle'

  // Publish before paint so the pane never flashes in the wrong place.
  React.useLayoutEffect(() => {
    if (!target || !worktreeId || !tabId || !paneKey) {
      return
    }
    if (!hasRegisteredRuntimeTerminalTab(tabId, worktreeId)) {
      requestBackgroundTerminalWorktreeMount({ worktreeId, tabIds: [tabId] })
    }
    setTerminalPortals('canvas', [
      {
        slotId: 'canvas',
        requestToken: `${nodeId}:${paneKey}`,
        target,
        worktreeId,
        tabId,
        paneKey,
        active: true
      }
    ])
  }, [nodeId, paneKey, tabId, target, worktreeId])
  React.useLayoutEffect(() => () => setTerminalPortals('canvas', []), [])
  // The terminal's clicks, drags and wheel stay off the board; xterm, a descendant, still gets them.
  useKeepEventsFromFlow(target)

  const close = t('canvas.live.returnToPreview', 'Return to preview')
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card text-xs text-card-foreground shadow-xs">
      <div className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5">
        <AgentStateDot state={dot} />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={close}
              onClick={() => useCanvasLivePane.getState().close()}
            >
              <X className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{close}</TooltipContent>
        </Tooltip>
      </div>
      <div className="relative min-h-0 flex-1">
        <p className="absolute inset-0 grid place-items-center text-muted-foreground">
          {t('canvas.live.openingTerminal', 'Opening terminal…')}
        </p>
        <div ref={setTarget} className="absolute left-0 top-0" style={portalTargetStyle(zoom)} />
      </div>
    </div>
  )
}
