import React from 'react'
import { Panel } from '@xyflow/react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { CommentTextArea } from '@/components/canvas/comments/CommentTextArea'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { resolveDefaultAgentForWorktreeNewTab } from '@/lib/agent-session/launch/shortcuts/agent-tab-shortcuts'
import { useAppStore } from '@/store'
import { BOT_CANVAS_ASK_OBJECTIVE_MAX } from '../../../../../shared/bots/bot-canvas-ask'
import { WorkspaceRow } from '../create/CanvasCreatePopover'
import {
  createCanvasPane,
  resolveCanvasWorkspaceId,
  useCanvasWorkspaces
} from '../create/use-canvas-create'
import { useCanvasStore } from '../state/canvas-store'
import { AskBotForm, AskChips } from './AskBotPopover'
import { canvasAgentPrompt } from './canvas-agent-prompt'
import { closeCanvasPrompt, useCanvasAskStore } from './canvas-ask-store'

type Destination = 'agent' | 'bot'
type Prompt = NonNullable<ReturnType<typeof useCanvasAskStore.getState>['prompt']>

function AgentAskForm({
  prompt,
  onDone
}: {
  prompt: Prompt
  onDone: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { boardId, selection, point } = prompt
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const { workspaces, activeId } = useCanvasWorkspaces(true)
  const [picked, setPicked] = React.useState<string | null>(null)
  const [objective, setObjective] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const sending = React.useRef(false)
  const worktreeId = resolveCanvasWorkspaceId({
    workspaces,
    activeId,
    boardDefaultId: board?.defaultWorkspace?.worktreeId,
    picked
  })
  const ready = Boolean(board && worktreeId) && objective.trim() !== '' && !busy

  const send = async (): Promise<void> => {
    if (!board || !worktreeId || !ready || sending.current) {
      return
    }
    sending.current = true
    setBusy(true)
    try {
      const agent = await resolveDefaultAgentForWorktreeNewTab(useAppStore.getState, worktreeId)
      if (!agent) {
        toast.error(translate('canvas.ask.noAgent', 'No agent is available in this workspace.'))
        return
      }
      const done = await createCanvasPane({
        boardId,
        worktreeId,
        point,
        what: {
          kind: 'default-agent',
          agent,
          prompt: canvasAgentPrompt({ agent, board, selection, objective: objective.trim() })
        }
      })
      if (done) {
        onDone()
      }
    } finally {
      sending.current = false
      setBusy(false)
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
        onChange={setObjective}
        onSubmit={() => void send()}
        disabled={busy}
        maxLength={BOT_CANVAS_ASK_OBJECTIVE_MAX}
      />
      <Button size="sm" disabled={!ready} onClick={() => void send()}>
        {busy ? t('canvas.ask.starting', 'Starting…') : t('canvas.ask.agentSend', 'Ask agent')}
      </Button>
    </div>
  )
}

/** Ask AI (`/`): the default agent, started on the board, or a bot. */
export function CanvasPromptBar({ boardId }: { boardId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const prompt = useCanvasAskStore((s) => s.prompt)
  const botsEnabled = useBotsEnabled()
  const promptKey = prompt?.key
  const [destination, setDestination] = React.useState<Destination>('agent')
  // A prompt left by another board, or by a board that closed, is not this surface's.
  React.useEffect(() => () => closeCanvasPrompt(), [boardId])
  React.useEffect(() => setDestination('agent'), [promptKey])
  if (prompt?.boardId !== boardId) {
    return null
  }
  const close = (): void => closeCanvasPrompt(prompt.key)
  const botSelection = botsEnabled ? prompt.selection : null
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
          value={destination}
          onValueChange={(value) => {
            if (value === 'agent' || (value === 'bot' && botSelection)) {
              setDestination(value)
            }
          }}
          aria-label={t('canvas.ask.destination', 'Ask')}
          className="flex-1"
        >
          <ToggleGroupItem value="agent">{t('canvas.ask.agent', 'Default agent')}</ToggleGroupItem>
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
      {destination === 'bot' && botSelection ? (
        <AskBotForm boardId={boardId} selection={botSelection} onDone={close} />
      ) : (
        <AgentAskForm key={prompt.key} prompt={prompt} onDone={close} />
      )}
    </Panel>
  )
}
