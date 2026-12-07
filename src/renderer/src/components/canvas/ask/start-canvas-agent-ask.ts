import { resolveDefaultAgentForWorktreeNewTab } from '@/lib/agent-session/launch/shortcuts/agent-tab-shortcuts'
import { useAppStore } from '@/store'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import { createCanvasPane } from '../create/use-canvas-create'
import { canvasAgentPrompt } from './canvas-agent-prompt'
import type { CanvasAskSelection } from './canvas-ask-selection'

export type AgentAskStart =
  | { kind: 'no-agent' }
  /** The launch or the board refused and already told why; nothing is running to wait for. */
  | { kind: 'not-started' }
  | { kind: 'started'; prompt: string; delivered: Promise<boolean> }

/** Starts the workspace's default agent on the board; `delivered` settles apart from placing its pane. */
export async function startCanvasAgentAsk(input: {
  board: CanvasBoard
  worktreeId: string
  point: { x: number; y: number }
  selection: CanvasAskSelection | null
  objective: string
}): Promise<AgentAskStart> {
  const { board, worktreeId, point, selection, objective } = input
  const agent = await resolveDefaultAgentForWorktreeNewTab(useAppStore.getState, worktreeId)
  if (!agent) {
    return { kind: 'no-agent' }
  }
  const prompt = canvasAgentPrompt({ agent, board, selection, objective })
  const handoff: { delivered?: Promise<boolean> } = {}
  const placed = await createCanvasPane({
    boardId: board.id,
    worktreeId,
    point,
    what: {
      kind: 'default-agent',
      agent,
      prompt,
      onDelivery: (delivered) => {
        handoff.delivered = delivered
      }
    }
  })
  return placed && handoff.delivered
    ? { kind: 'started', prompt, delivered: handoff.delivered }
    : { kind: 'not-started' }
}
