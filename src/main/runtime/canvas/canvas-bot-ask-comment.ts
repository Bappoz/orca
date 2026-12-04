// The comment a canvas ask leaves for the bot to answer in. Only Orca writes `askedBot`.
import type { CanvasBoard, CanvasItem } from '../../../shared/canvas/canvas-model'
import type { CanvasApplyResult } from '../../../shared/canvas/canvas-ops'
import {
  canvasAskItemIds,
  sameCanvasTarget,
  type BotCanvasAsk
} from '../../../shared/bots/bot-canvas-ask'
import { applyCanvasOps } from './canvas-board-ops'
import { CanvasError } from './canvas-error'
import { validItem } from './canvas-item-checks'

type CommentItem = Extract<CanvasItem, { kind: 'comment' }>
type AskedBot = NonNullable<CommentItem['askedBot']>
type Deps = { now: number; newItemId: () => string }

export type CanvasAskedComment = {
  commentId: string
  askedBot: AskedBot
  ask: BotCanvasAsk
}

const PLACEMENT_GAP = 40

/** Refuses a selection or Run the board no longer holds; answers what the comment attaches to. */
export function canvasAskAnchor(board: CanvasBoard, ask: BotCanvasAsk): string | null {
  const items = new Map(board.items.map((item) => [item.id, item]))
  for (const id of ask.itemIds) {
    if (!items.has(id)) {
      throw new CanvasError('item_not_found', `Item ${id} is not on this board.`, { id })
    }
  }
  for (const run of ask.runs) {
    const bound = board.runs.some(
      (entry) =>
        entry.state === 'bound' &&
        entry.runId === run.runId &&
        sameCanvasTarget(entry.target, run.target)
    )
    if (!bound) {
      throw new CanvasError('invalid_argument', `Run ${run.runId} is not on this board.`, {
        runId: run.runId
      })
    }
  }
  for (const id of ask.itemIds) {
    const item = items.get(id)
    if (item?.kind === 'comment') {
      const attached = item.attachedTo ? items.get(item.attachedTo) : undefined
      if (attached && attached.kind !== 'arrow' && attached.kind !== 'comment') {
        return attached.id
      }
    } else if (item && item.kind !== 'arrow') {
      return item.id
    }
  }
  return null
}

export function boardWithAskComment(
  board: CanvasBoard,
  { commentId, askedBot, ask }: CanvasAskedComment,
  deps: Deps
): CanvasApplyResult {
  const attachedTo = canvasAskAnchor(board, ask)
  let first = true
  const result = applyCanvasOps(
    board,
    [
      {
        op: 'create',
        item: {
          kind: 'comment',
          body: ask.objective,
          ...(attachedTo ? { attachedTo } : (ask.at ?? besideSelection(board, ask)))
        }
      }
    ],
    { kind: 'user' },
    {
      now: deps.now,
      // The first id is the comment's, already named in the bot's turn; then its thread entry's.
      newItemId: () => {
        const id = first ? commentId : deps.newItemId()
        first = false
        return id
      }
    }
  )
  const asked = validItem({ ...result.upserted[0], askedBot }, 'ask a bot')
  return {
    ...result,
    board: {
      ...result.board,
      items: result.board.items.map((item) => (item.id === commentId ? asked : item))
    },
    upserted: [asked]
  }
}

/** Null once anyone answered or changed the comment: then it stays. */
export function boardWithoutAskComment(
  board: CanvasBoard,
  comment: { id: string; rev: number },
  deps: Deps
): CanvasApplyResult | null {
  const current = board.items.find((item) => item.id === comment.id)
  if (current?.kind !== 'comment' || current.rev !== comment.rev || current.thread.length > 1) {
    return null
  }
  return applyCanvasOps(
    board,
    [{ op: 'delete', id: comment.id, expectedRev: comment.rev }],
    { kind: 'user' },
    deps
  )
}

/** Right of what was selected, else of the whole board; none on a board with nothing to be beside. */
function besideSelection(board: CanvasBoard, ask: BotCanvasAsk): { x?: number; y?: number } {
  const selected = canvasAskItemIds(board, ask.itemIds)
  const boxed = board.items.filter((item) => item.kind !== 'arrow' && selected.has(item.id))
  if (boxed.length === 0) {
    return {}
  }
  return {
    x: Math.max(...boxed.map((item) => item.x + item.w)) + PLACEMENT_GAP,
    y: Math.min(...boxed.map((item) => item.y))
  }
}
