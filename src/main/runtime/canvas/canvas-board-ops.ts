import type { z } from 'zod'
import {
  CANVAS_MAX_ITEMS_PER_BOARD,
  CANVAS_MAX_OPS_PER_APPLY,
  CANVAS_MAX_BOARD_INK_POINTS,
  type CanvasBoard,
  type CanvasItem,
  type CanvasItemKind
} from '../../../shared/canvas/canvas-model'
import {
  CanvasOpSchema,
  type CanvasActor,
  type CanvasApplyResult,
  type CanvasOp
} from '../../../shared/canvas/canvas-ops'
import { CanvasError } from './canvas-error'
import {
  canMutateBoard,
  canMutateItem,
  isSameAgent,
  requireCanvasBrowserActor
} from './canvas-permission'
import { checkReferences, definedFields, describeIssue, validItem } from './canvas-item-checks'
import { createItem } from './canvas-item-create'
import {
  CanvasBrowserWrites,
  checkBrowserCreation,
  checkPinCreation,
  redactCanvasPageRef
} from './canvas-browser-item-checks'
import {
  redactCanvasBrowserText,
  redactCanvasBrowserUrl
} from '../../../shared/canvas/canvas-browser-url-redaction'

type ParsedOp = z.output<typeof CanvasOpSchema>
type Deps = { now: number; newItemId: () => string }

const GEOMETRY_FIELDS = ['x', 'y', 'w', 'h', 'z', 'frameId', 'locked']
const PATCHABLE_FIELDS: Record<CanvasItemKind, ReadonlySet<string>> = {
  ink: new Set(['x', 'y', 'z', 'frameId', 'locked', 'stroke', 'strokeWidth']),
  note: new Set([...GEOMETRY_FIELDS, 'markdown', 'color']),
  text: new Set([...GEOMETRY_FIELDS, 'text', 'fontSize', 'color']),
  shape: new Set([...GEOMETRY_FIELDS, 'shape', 'label', 'color', 'stroke']),
  frame: new Set([...GEOMETRY_FIELDS, 'title', 'color', 'stroke']),
  arrow: new Set([
    ...GEOMETRY_FIELDS,
    'from',
    'to',
    'label',
    'stroke',
    'strokeWidth',
    'startHead',
    'endHead'
  ]),
  comment: new Set([...GEOMETRY_FIELDS, 'attachedTo', 'pageRef']),
  pane: new Set([...GEOMETRY_FIELDS, 'pane', 'endedAt']),
  // Which bot and how it displays are chosen at creation.
  bot: new Set(GEOMETRY_FIELDS),
  file: new Set(GEOMETRY_FIELDS),
  browser: new Set([...GEOMETRY_FIELDS, 'page', 'url', 'title', 'snapshot'])
}

/**
 * Applies a batch of ops to a board, all or nothing: any refused op throws a CanvasError and the
 * board passed in is left untouched. Updates and deletes must name the item's current `rev`, so a
 * writer working from an old read never overwrites someone else's change.
 */
function refuseLockedComment(item: CanvasItem, actor: CanvasActor): void {
  if (item.locked && actor.kind !== 'user') {
    throw new CanvasError(
      'not_permitted',
      `Comment ${item.id} is locked; only the user can change it.`,
      {
        id: item.id
      }
    )
  }
}

export function applyCanvasOps(
  board: CanvasBoard,
  ops: readonly CanvasOp[],
  actor: CanvasActor,
  deps: Deps
): CanvasApplyResult {
  if (ops.length > CANVAS_MAX_OPS_PER_APPLY) {
    throw new CanvasError(
      'limit_exceeded',
      `At most ${CANVAS_MAX_OPS_PER_APPLY} ops per apply; got ${ops.length}.`
    )
  }
  const items = new Map(board.items.map((item) => [item.id, item]))
  const browserWrites = new CanvasBrowserWrites(items)
  const touched = new Set<string>()
  const removed = new Set<string>()
  let pins = board.pins
  let pinsChanged = false
  let schemaVersion = board.schemaVersion
  let inkPoints = board.items.reduce(
    (count, item) => count + (item.kind === 'ink' ? item.points.length : 0),
    0
  )

  const put = (item: CanvasItem): void => {
    items.set(item.id, item)
    touched.add(item.id)
  }

  for (const raw of ops) {
    const op = parseOp(raw)
    switch (op.op) {
      case 'create': {
        requireCanvasBrowserActor(op.item, actor)
        if (op.item.kind === 'ink') {
          inkPoints += op.item.points.length
          if (inkPoints > CANVAS_MAX_BOARD_INK_POINTS) {
            throw new CanvasError('limit_exceeded', 'A board holds at most 100000 ink points.')
          }
          schemaVersion = 2
        }
        if (items.size >= CANVAS_MAX_ITEMS_PER_BOARD) {
          throw new CanvasError(
            'limit_exceeded',
            `A board holds at most ${CANVAS_MAX_ITEMS_PER_BOARD} items.`
          )
        }
        const created = createItem(op.item, items, actor, deps)
        checkPinCreation(created, items, op.expectedSnapshot)
        checkBrowserCreation(created, items, op.expectedAbsentPage)
        put(created)
        break
      }
      case 'update': {
        const item = writableItem(items, op.id, op.expectedRev, actor, board)
        const patch = definedFields(op.patch)
        const refused = Object.keys(patch).filter((key) => !PATCHABLE_FIELDS[item.kind].has(key))
        if (refused.length > 0) {
          throw new CanvasError(
            'invalid_argument',
            `Cannot update ${refused.join(', ')} on ${item.kind} items.`,
            { id: item.id, fields: refused }
          )
        }
        checkReferences(op.patch, items, item.id)
        const updated = validItem(
          { ...item, ...patch, updatedAt: deps.now, rev: item.rev + 1 },
          `update ${item.id}`
        )
        requireCanvasBrowserActor(updated, actor)
        if (updated.kind === 'browser') {
          updated.url = redactCanvasBrowserUrl(updated.url)
          updated.title = redactCanvasBrowserText(updated.title)
        }
        if (updated.kind === 'comment' && op.patch.pageRef) {
          updated.pageRef = redactCanvasPageRef(updated.pageRef)
        }
        browserWrites.update(
          item,
          updated,
          op.expectedPins,
          op.patch.snapshot !== undefined,
          !!op.patch.pageRef
        )
        if (updated.kind === 'comment' && updated.attachedTo) {
          updated.frameId = null
        }
        put(updated)
        break
      }
      case 'delete': {
        const item = writableItem(items, op.id, op.expectedRev, actor, board)
        inkPoints -= item.kind === 'ink' ? item.points.length : 0
        items.delete(item.id)
        touched.delete(item.id)
        removed.add(item.id)
        break
      }
      case 'comment-reply': {
        const item = commentItem(items, op.id)
        refuseLockedComment(item, actor)
        if (item.thread.length >= 200) {
          throw new CanvasError('limit_exceeded', 'A comment thread holds at most 200 entries.')
        }
        const entry = { id: deps.newItemId(), author: actor, body: op.body, createdAt: deps.now }
        put({ ...item, thread: [...item.thread, entry], updatedAt: deps.now, rev: item.rev + 1 })
        break
      }
      case 'comment-resolve': {
        const item = commentItem(items, op.id)
        refuseLockedComment(item, actor)
        if (!opensThread(item, actor)) {
          throw new CanvasError(
            'not_permitted',
            `Only the user or whoever opened comment ${item.id} can resolve it.`,
            { id: item.id }
          )
        }
        if (item.resolved !== op.resolved) {
          put({ ...item, resolved: op.resolved, updatedAt: deps.now, rev: item.rev + 1 })
        }
        break
      }
      case 'pin': {
        if (!canMutateBoard(actor)) {
          throw new CanvasError('not_permitted', 'Only the user moves pinned nodes.')
        }
        const { [op.nodeId]: _previous, ...rest } = pins
        pins = op.position ? { ...rest, [op.nodeId]: op.position } : rest
        pinsChanged = true
        break
      }
    }
  }

  browserWrites.checkFinalState(touched, removed)
  if (touched.size === 0 && removed.size === 0 && !pinsChanged) {
    return { board, upserted: [], removed: [] }
  }
  const next: CanvasBoard = {
    ...board,
    schemaVersion,
    rev: board.rev + 1,
    updatedAt: deps.now,
    pins,
    items: [...items.values()]
  }
  const upserted = [...touched].flatMap((id) => items.get(id) ?? [])
  return { board: next, upserted, removed: [...removed] }
}

function parseOp(raw: CanvasOp): ParsedOp {
  const parsed = CanvasOpSchema.safeParse(raw)
  if (!parsed.success) {
    throw new CanvasError('invalid_argument', describeIssue(parsed.error))
  }
  return parsed.data
}

function writableItem(
  items: ReadonlyMap<string, CanvasItem>,
  id: string,
  expectedRev: number,
  actor: CanvasActor,
  board: CanvasBoard
): CanvasItem {
  const item = existingItem(items, id)
  requireCanvasBrowserActor(item, actor)
  if (!canMutateItem(item, actor, board)) {
    throw new CanvasError('not_permitted', refusalMessage(item, actor), { id })
  }
  if (item.rev !== expectedRev) {
    throw new CanvasError(
      'stale_rev',
      `Item ${id} changed since it was read (rev ${item.rev}, not ${expectedRev}); reread it and retry with the current rev.`,
      { id, rev: item.rev }
    )
  }
  return item
}

function refusalMessage(item: CanvasItem, actor: CanvasActor): string {
  if (actor.kind === 'cli') {
    return `Item ${item.id} can only be changed from a verified Orca terminal or by the user.`
  }
  if (item.locked) {
    return `Item ${item.id} is locked; only the user can change or unlock it.`
  }
  return `Item ${item.id} is not yours; agents change only their own items unless the board allows editing the user's.`
}

function existingItem(items: ReadonlyMap<string, CanvasItem>, id: string): CanvasItem {
  const item = items.get(id)
  if (!item) {
    throw new CanvasError('item_not_found', `Item ${id} is not on this board.`, { id })
  }
  return item
}

function commentItem(
  items: ReadonlyMap<string, CanvasItem>,
  id: string
): Extract<CanvasItem, { kind: 'comment' }> {
  const item = existingItem(items, id)
  if (item.kind !== 'comment') {
    throw new CanvasError('invalid_argument', `Item ${id} is a ${item.kind}, not a comment.`, {
      id
    })
  }
  return item
}

function opensThread(item: Extract<CanvasItem, { kind: 'comment' }>, actor: CanvasActor): boolean {
  if (actor.kind === 'user') {
    return true
  }
  const opener = item.thread[0]?.author
  return actor.kind === 'agent' && opener?.kind === 'agent' && isSameAgent(opener.id, actor.id)
}
