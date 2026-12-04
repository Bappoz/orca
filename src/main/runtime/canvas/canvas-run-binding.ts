import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import { isEquivalentPaneKey } from '../orchestration/db/pane-key-match'

export type CanvasBindableRun = {
  id: string
  coordinatorPaneKey: string | null
  coordinatorBotId?: string | null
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
