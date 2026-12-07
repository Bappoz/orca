import React from 'react'
import { Panel } from '@xyflow/react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { CommentTextArea } from '@/components/canvas/comments/CommentTextArea'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { BOT_CANVAS_ASK_OBJECTIVE_MAX } from '../../../../../shared/bots/bot-canvas-ask'
import { WorkspaceRow } from '../create/CanvasCreatePopover'
import { resolveCanvasWorkspaceId, useCanvasWorkspaces } from '../create/use-canvas-create'
import { useCanvasBoardHost } from '../state/canvas-board-host'
import { useCanvasStore } from '../state/canvas-store'
import { AskBotForm, AskChips } from './AskBotPopover'
import { canAskAgentOnBoard } from './canvas-ask-agent-availability'
import { destinationSwitchBlocked, mayCloseFrom, type AskDestination } from './canvas-ask-pending'
import { closeCanvasPrompt, useCanvasAskStore } from './canvas-ask-store'
import { startCanvasAgentAsk, type AgentAskStart } from './start-canvas-agent-ask'

type Destination = AskDestination
type Prompt = NonNullable<ReturnType<typeof useCanvasAskStore.getState>['prompt']>

type AgentPhase =
  | { kind: 'editing' }
  | { kind: 'busy' }
  /** The agent is open; the objective stays until its prompt is confirmed. */
  | { kind: 'sending' }
  | { kind: 'unsent'; prompt: string; copied: boolean }

function AgentAskForm({
  prompt,
  objective,
  onObjectiveChange,
  onDone,
  onPendingChange
}: {
  prompt: Prompt
  objective: string
  onObjectiveChange: (objective: string) => void
  onDone: () => void
  onPendingChange: (pending: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { boardId, selection, point } = prompt
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const { workspaces, activeId } = useCanvasWorkspaces(true)
  const [picked, setPicked] = React.useState<string | null>(null)
  const [phase, setPhase] = React.useState<AgentPhase>({ kind: 'editing' })
  const sending = React.useRef(false)
  const worktreeId = resolveCanvasWorkspaceId({
    workspaces,
    activeId,
    boardDefaultId: board?.defaultWorkspace?.worktreeId,
    picked
  })
  const locked = phase.kind !== 'editing'
  const pending = phase.kind === 'busy' || phase.kind === 'sending'
  React.useEffect(() => onPendingChange(pending), [pending, onPendingChange])
  const ready = Boolean(board && worktreeId) && objective.trim() !== '' && !locked

  const send = async (): Promise<void> => {
    if (!board || !worktreeId || !ready || sending.current) {
      return
    }
    sending.current = true
    setPhase({ kind: 'busy' })
    const started = await startCanvasAgentAsk({
      board,
      worktreeId,
      point,
      selection,
      objective: objective.trim()
    }).catch((): AgentAskStart => ({ kind: 'not-started' }))
    sending.current = false
    if (started.kind === 'no-agent') {
      toast.error(t('canvas.ask.noAgent', 'No agent is available in this workspace.'))
    }
    if (started.kind !== 'started') {
      setPhase({ kind: 'editing' })
      return
    }
    setPhase({ kind: 'sending' })
    const delivered = await started.delivered.catch(() => false)
    if (delivered) {
      onDone()
    } else {
      setPhase({ kind: 'unsent', prompt: started.prompt, copied: false })
    }
  }

  if (workspaces.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('canvas.create.noWorkspace', 'No local workspace to open it in.')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {selection ? (
        <AskChips boardId={boardId} selection={selection} />
      ) : (
        <Badge variant="outline" className="w-fit">
          {t('canvas.ask.wholeBoard', 'Whole board')}
        </Badge>
      )}
      <div className="-mx-1.5 rounded-md border border-border">
        <WorkspaceRow boardId={boardId} worktreeId={worktreeId} onPick={setPicked} />
      </div>
      <CommentTextArea
        label={t('canvas.ask.agentObjective', 'What should the agent do?')}
        placeholder={t('canvas.ask.agentObjective', 'What should the agent do?')}
        text={objective}
        onChange={onObjectiveChange}
        onSubmit={() => void send()}
        disabled={locked}
        maxLength={BOT_CANVAS_ASK_OBJECTIVE_MAX}
      />
      {phase.kind === 'unsent' ? (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-xs text-destructive">
            {t(
              'canvas.ask.agentUnsent',
              'The agent opened, but the prompt may not have reached it. Copy it to paste yourself.'
            )}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void window.api.ui.writeClipboardText(phase.prompt)
              setPhase({ ...phase, copied: true })
            }}
          >
            {phase.copied
              ? t('canvas.ask.agentCopied', 'Copied')
              : t('canvas.ask.agentCopy', 'Copy prompt')}
          </Button>
        </div>
      ) : (
        <Button size="sm" disabled={!ready} onClick={() => void send()}>
          {phase.kind === 'busy'
            ? t('canvas.ask.starting', 'Starting…')
            : phase.kind === 'sending'
              ? t('canvas.ask.agentSending', 'Sending to the agent…')
              : t('canvas.ask.agentSend', 'Ask agent')}
        </Button>
      )}
    </div>
  )
}

/** Ask AI (`/`): the default agent, started on the board, or a bot. */
export function CanvasPromptBar({ boardId }: { boardId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const prompt = useCanvasAskStore((s) => s.prompt)
  const botsEnabled = useBotsEnabled()
  const promptKey = prompt?.key
  const boardHost = useCanvasBoardHost()
  const [destination, setDestination] = React.useState<Destination>('agent')
  const [agentObjective, setAgentObjective] = React.useState('')
  const [botObjective, setBotObjective] = React.useState('')
  const [pending, setPending] = React.useState({ agent: false, bot: false })
  const setAgentPending = React.useCallback(
    (agent: boolean) => setPending((p) => (p.agent === agent ? p : { ...p, agent })),
    []
  )
  const setBotPending = React.useCallback(
    (bot: boolean) => setPending((p) => (p.bot === bot ? p : { ...p, bot })),
    []
  )
  // A prompt left by another board, or by a board that closed, is not this surface's.
  React.useEffect(() => () => closeCanvasPrompt(), [boardId])
  React.useEffect(() => {
    setDestination('agent')
    setAgentObjective('')
    setBotObjective('')
    setPending({ agent: false, bot: false })
  }, [promptKey])
  if (prompt?.boardId !== boardId) {
    return null
  }
  const close = (): void => closeCanvasPrompt(prompt.key)
  const botSelection = botsEnabled ? prompt.selection : null
  const agentAvailable = canAskAgentOnBoard(boardHost)
  const shown: Destination = agentAvailable ? destination : 'bot'
  const switchBlocked = destinationSwitchBlocked(pending)
  const closeFrom = (finished: Destination): void => {
    if (mayCloseFrom({ shown, finished })) {
      close()
    }
  }
  return (
    <Panel
      position="bottom-center"
      data-canvas-node-controls
      className="w-80 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-sm"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          close()
        }
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <ToggleGroup
          type="single"
          variant="segmented-card"
          value={shown}
          disabled={switchBlocked}
          onValueChange={(value) => {
            if (switchBlocked) {
              return
            }
            if ((value === 'agent' && agentAvailable) || (value === 'bot' && botSelection)) {
              setDestination(value)
            }
          }}
          aria-label={t('canvas.ask.destination', 'Ask')}
          className="flex-1"
        >
          <ToggleGroupItem value="agent" disabled={!agentAvailable}>
            {t('canvas.ask.agent', 'Default agent')}
          </ToggleGroupItem>
          <ToggleGroupItem value="bot" disabled={!botSelection}>
            {t('canvas.ask.bot', 'Bot')}
          </ToggleGroupItem>
        </ToggleGroup>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('canvas.ask.close', 'Close')}
          onClick={close}
        >
          <X className="size-4" />
        </Button>
      </div>
      {agentAvailable ? null : (
        <p className="mb-2 text-xs text-muted-foreground">
          {t('canvas.ask.agentPaired', 'Agents cannot start from a board on a paired server yet.')}
        </p>
      )}
      {/* Hidden, not unmounted: a send in progress and the picked workspace survive a switch. */}
      {agentAvailable ? (
        <div hidden={shown !== 'agent'}>
          <AgentAskForm
            key={prompt.key}
            prompt={prompt}
            objective={agentObjective}
            onObjectiveChange={setAgentObjective}
            onDone={() => closeFrom('agent')}
            onPendingChange={setAgentPending}
          />
        </div>
      ) : null}
      {shown === 'bot' && botSelection ? (
        <AskBotForm
          boardId={boardId}
          selection={botSelection}
          onDone={() => closeFrom('bot')}
          onPendingChange={setBotPending}
          draft={{ text: botObjective, onChange: setBotObjective }}
        />
      ) : null}
    </Panel>
  )
}
