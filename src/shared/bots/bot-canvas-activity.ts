// A bot's running workers as a board sees them: which terminal node each one is, if any.
import type { AgentDotState } from '../agent-dot-state'
import type { CanvasTarget } from '../canvas/canvas-model'
import { paneIdentity } from '../canvas/canvas-pane-identity'
import { parseExecutionHostId } from '../execution-host/execution-host'
import type { BotActivity, BotWorkerRow } from './bot-activity-model'

export type BotCanvasPane = { nodeId: string; target: CanvasTarget; paneKey: string }

export type BotCanvasWorker = {
  key: string
  title: string
  dot: AgentDotState
  /** The board's node for the worker's terminal; null keeps it a chip. */
  nodeId: string | null
}

function workerTarget(botTarget: CanvasTarget, row: BotWorkerRow): CanvasTarget | null {
  if (!row.hostId) {
    return botTarget
  }
  // A worker's host id names a pairing of the bot's host; only this computer's pairings are the board's.
  const host = parseExecutionHostId(row.hostId)
  return botTarget.kind === 'local' && host?.kind === 'runtime'
    ? { kind: 'environment', environmentId: host.environmentId }
    : null
}

export function botCanvasWorkers(
  botTarget: CanvasTarget,
  activity: Pick<BotActivity, 'workers' | 'inProgress'>,
  panes: readonly BotCanvasPane[]
): BotCanvasWorker[] {
  const nodeByPane = new Map(
    panes.map((pane) => [paneIdentity(pane.target, pane.paneKey), pane.nodeId])
  )
  const workers = new Map<string, BotCanvasWorker>()
  for (const row of [...activity.workers, ...activity.inProgress]) {
    if (row.kind !== 'worker') {
      continue
    }
    // A handed agent has no Dispatch id, so its row key stands for it.
    const key = row.dispatchId ? `worker:${row.dispatchId}` : row.key
    if (workers.has(key)) {
      continue
    }
    const target = workerTarget(botTarget, row)
    workers.set(key, {
      key,
      title: row.title,
      dot: row.dot,
      nodeId:
        target && row.paneKey ? (nodeByPane.get(paneIdentity(target, row.paneKey)) ?? null) : null
    })
  }
  return [...workers.values()]
}
