import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { isEquivalentPaneKey } from '../orchestration/db/pane-key-match'

export type CanvasBindableRun = {
  id: string
  coordinatorPaneKey: string | null
  coordinatorBotId?: string | null
}

/** Each coordinator identity is considered once per Run, even if another identity arrives later. */
export class CanvasRunCoordinators {
  private readonly considered = new Set<string>()

  /** The Run with only the identities not considered before; null when it has none. */
  unseen(runId: string, run: CanvasBindableRun): CanvasBindableRun | null {
    const pane = run.coordinatorPaneKey
    const bot = run.coordinatorBotId
    const leaf = pane && parsePaneKey(pane)?.leafId
    const paneKey = pane ? JSON.stringify([runId, leaf ? 'leaf' : 'pane', leaf ?? pane]) : null
    const botKey = bot ? JSON.stringify([runId, 'bot', bot]) : null
    const newPane = paneKey !== null && !this.considered.has(paneKey)
    const newBot = botKey !== null && !this.considered.has(botKey)
    if (!newPane && !newBot) {
      return null
    }
    if (newPane) {
      this.considered.add(paneKey)
    }
    if (newBot) {
      this.considered.add(botKey)
    }
    return {
      id: runId,
      coordinatorPaneKey: newPane ? pane : null,
      coordinatorBotId: newBot ? bot : null
    }
  }
}

/**
 * The boards a new local Run binds to (D3): every board holding its coordinator's pane or bot that has no
 * entry for the Run yet. A detached entry counts, so a Run the user detached never comes back.
 * Returns only the boards it changed.
 */
export function bindRunToBoards(
  boards: readonly CanvasBoard[],
  run: CanvasBindableRun
): CanvasBoard[] {
  const { coordinatorPaneKey: pane, coordinatorBotId: botId } = run
  if (!pane && !botId) {
    return []
  }
  return boards.flatMap((board) => {
    const holdsCoordinator = board.items.some(
      (item) =>
        (item.kind === 'pane' &&
          !!pane &&
          item.pane.target.kind === 'local' &&
          isEquivalentPaneKey(item.pane.paneKey, pane)) ||
        (item.kind === 'bot' && item.bot.target.kind === 'local' && item.bot.botId === botId)
    )
    const known = board.runs.some(
      (binding) => binding.target.kind === 'local' && binding.runId === run.id
    )
    if (!holdsCoordinator || known) {
      return []
    }
    return [
      {
        ...board,
        rev: board.rev + 1,
        runs: [
          ...board.runs,
          { target: { kind: 'local' }, runId: run.id, state: 'bound', source: 'auto' }
        ]
      }
    ]
  })
}
