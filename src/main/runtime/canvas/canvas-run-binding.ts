import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import { isEquivalentPaneKey } from '../orchestration/db/pane-key-match'

/**
 * The boards a new local Run binds to (D3): every board holding its coordinator's pane that has no
 * entry for the Run yet. A detached entry counts, so a Run the user detached never comes back.
 * Returns only the boards it changed.
 */
export function bindRunToBoards(
  boards: readonly CanvasBoard[],
  run: { id: string; coordinatorPaneKey: string | null }
): CanvasBoard[] {
  const coordinator = run.coordinatorPaneKey
  if (!coordinator) {
    return []
  }
  return boards.flatMap((board) => {
    const holdsCoordinator = board.items.some(
      (item) =>
        item.kind === 'pane' &&
        item.pane.target.kind === 'local' &&
        isEquivalentPaneKey(item.pane.paneKey, coordinator)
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
