import React from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { sendMessageToAgent } from '@/lib/agent-session/messaging/agent-message-send'
import { activeAgentNotesSendFailureMessage } from '@/lib/agent-session/messaging/terminal/active-agent-note-send-result'
import { useCanvasLiveFocus } from '../../focus/use-canvas-live-focus'
import { useCanvasBoardId } from '../../focus/canvas-board-id'

/** Sends to the pane's agent; a refusal or failure is said in a toast and the text stays. */
async function deliverToPane(args: {
  worktreeId: string
  tabId: string
  leafId: string
  prompt: string
}): Promise<boolean> {
  const result = await sendMessageToAgent({
    worktreeId: args.worktreeId,
    target: { kind: 'terminal', tabId: args.tabId, leafId: args.leafId },
    prompt: args.prompt
  }).catch(() => ({ status: 'status-unavailable' as const, code: 'runtime-unverifiable' as const }))
  if (result.status === 'sent') {
    return true
  }
  toast.error(
    activeAgentNotesSendFailureMessage(result.status, { explicitTarget: true, code: result.code })
  )
  return false
}

function FocusToAnswer({
  boardId,
  nodeId
}: {
  boardId: string
  nodeId: string
}): React.JSX.Element {
  const t = useTranslate()
  const focus = useCanvasLiveFocus(boardId)
  return (
    <Button size="xs" variant="ghost" onClick={() => focus(nodeId)}>
      {t('canvas.live.focusToAnswer', 'Focus to answer')}
    </Button>
  )
}

/** One line to message the agent in the card's pane; a pending question shows above it. */
export function AgentCardSendRow({
  worktreeId,
  tabId,
  leafId,
  nodeId,
  asking,
  question,
  onClose
}: {
  worktreeId: string
  tabId: string
  leafId: string
  nodeId: string | undefined
  asking: boolean
  question: string | undefined
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [text, setText] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const boardId = useCanvasBoardId()
  const input = React.useRef<HTMLInputElement>(null)

  const send = (): void => {
    const prompt = text.trim()
    if (!prompt || sending) {
      return
    }
    setSending(true)
    void deliverToPane({ worktreeId, tabId, leafId, prompt }).then((sent) => {
      setSending(false)
      if (sent) {
        setText('')
      }
    })
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {asking ? (
        <div className="flex min-w-0 items-center gap-1">
          <p className="min-w-0 flex-1 truncate text-agent-question-text">
            {question ?? t('canvas.live.question', 'Waiting for an answer')}
          </p>
          {nodeId && boardId ? <FocusToAnswer boardId={boardId} nodeId={nodeId} /> : null}
        </div>
      ) : null}
      <Input
        ref={input}
        autoFocus={!asking}
        value={text}
        disabled={sending}
        placeholder={
          asking
            ? t('canvas.live.reply', 'Reply…')
            : t('canvas.live.sendPlaceholder', 'Send a message…')
        }
        aria-label={
          asking ? t('canvas.live.reply', 'Reply…') : t('canvas.live.sendMessage', 'Send a message')
        }
        className="h-7"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            setText('')
            input.current?.blur()
            onClose()
          } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            send()
          }
        }}
      />
    </div>
  )
}
