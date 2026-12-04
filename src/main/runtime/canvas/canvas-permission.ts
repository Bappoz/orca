import { CanvasError } from './canvas-error'
import type {
  CanvasBoard,
  CanvasItem,
  CanvasItemKind,
  CanvasPageRef
} from '../../../shared/canvas/canvas-model'
import type { CanvasActor } from '../../../shared/canvas/canvas-ops'
import { isEquivalentPaneKey } from '../orchestration/db/pane-key-match'

/** A safety rail against agent mistakes, not a boundary against a hostile local process: the user
 *  edits anything, an agent its own items (and the user's when the board allows it), an unverified
 *  CLI nothing it did not just create; a locked item is the user's alone. */
export function canMutateItem(item: CanvasItem, actor: CanvasActor, board: CanvasBoard): boolean {
  if (actor.kind === 'user') {
    return true
  }
  if (actor.kind === 'cli' || item.locked) {
    return false
  }
  if (item.author.kind === 'agent') {
    return isSameAgent(item.author.id, actor.id)
  }
  return item.author.kind === 'user' && board.agentsMayEditUserItems
}

/** Board-level changes (rename, delete, settings, pins, Run attach/detach) are the user's alone. */
export function canMutateBoard(actor: CanvasActor): boolean {
  return actor.kind === 'user'
}

/** An agent is its pane; a pane moved to another tab keeps its leaf, and so its authorship. */
export function isSameAgent(a: string, b: string): boolean {
  return isEquivalentPaneKey(a, b)
}

export function requireBoardActor(actor: CanvasActor): void {
  if (!canMutateBoard(actor)) {
    throw new CanvasError(
      'not_permitted',
      'Only the user changes boards; agents add items and edit their own.'
    )
  }
}

export function requireCanvasBrowserActor(
  item: { kind: CanvasItemKind; pageRef?: CanvasPageRef },
  actor: CanvasActor
): void {
  if (
    actor.kind !== 'user' &&
    (item.kind === 'browser' || (item.kind === 'comment' && item.pageRef))
  ) {
    throw new CanvasError('not_permitted', 'Only the user can change browser items and pins.')
  }
}
