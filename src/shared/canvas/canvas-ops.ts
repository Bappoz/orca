import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  CANVAS_ITEM_KIND_FIELDS,
  CANVAS_MAX_TEXT_CHARS,
  CANVAS_MAX_OPS_PER_APPLY,
  CanvasAssetIdSchema,
  CanvasAuthorSchema,
  type CanvasAuthor,
  type CanvasBoard,
  type CanvasItem
} from './canvas-model'

/** Whoever writes becomes the author of what they create. */
export type CanvasActor = CanvasAuthor
export const CanvasActorSchema = CanvasAuthorSchema

const coordinate = lazyZodSchema(() => z.number().finite())
const size = lazyZodSchema(() => z.number().finite().nonnegative())
const frameId = lazyZodSchema(() => z.string().min(1).nullable())
const placement = () => ({
  x: coordinate.optional(),
  y: coordinate.optional(),
  w: size.optional(),
  h: size.optional(),
  frameId: frameId.optional(),
  locked: z.boolean().optional()
})
const commentBody = lazyZodSchema(() => z.string().min(1).max(CANVAS_MAX_TEXT_CHARS))

/** What a writer sends to create an item; the main process stamps id, author, times, rev and z.
 *  A comment starts from its first message, which becomes the thread's opening entry. */
export const CanvasItemDraftSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('browser'), ...placement(), ...CANVAS_ITEM_KIND_FIELDS.browser }),
    z.object({ kind: z.literal('file'), ...placement(), ...CANVAS_ITEM_KIND_FIELDS.file }),
    z.object({ kind: z.literal('ink'), ...placement(), ...CANVAS_ITEM_KIND_FIELDS.ink }),
    z.object({
      kind: z.literal('note'),
      ...placement(),
      markdown: CANVAS_ITEM_KIND_FIELDS.note.markdown,
      color: CANVAS_ITEM_KIND_FIELDS.note.color.default('default')
    }),
    z.object({
      kind: z.literal('text'),
      ...placement(),
      text: CANVAS_ITEM_KIND_FIELDS.text.text,
      fontSize: CANVAS_ITEM_KIND_FIELDS.text.fontSize.default(16),
      color: CANVAS_ITEM_KIND_FIELDS.text.color
    }),
    z.object({
      kind: z.literal('shape'),
      ...placement(),
      shape: CANVAS_ITEM_KIND_FIELDS.shape.shape,
      label: CANVAS_ITEM_KIND_FIELDS.shape.label.default(''),
      color: CANVAS_ITEM_KIND_FIELDS.shape.color.default('default'),
      stroke: CANVAS_ITEM_KIND_FIELDS.shape.stroke
    }),
    z.object({ kind: z.literal('frame'), ...placement(), ...CANVAS_ITEM_KIND_FIELDS.frame }),
    z.object({
      kind: z.literal('arrow'),
      frameId: frameId.optional(),
      from: CANVAS_ITEM_KIND_FIELDS.arrow.from,
      to: CANVAS_ITEM_KIND_FIELDS.arrow.to,
      label: CANVAS_ITEM_KIND_FIELDS.arrow.label.default(''),
      stroke: CANVAS_ITEM_KIND_FIELDS.arrow.stroke,
      strokeWidth: CANVAS_ITEM_KIND_FIELDS.arrow.strokeWidth,
      startHead: CANVAS_ITEM_KIND_FIELDS.arrow.startHead,
      endHead: CANVAS_ITEM_KIND_FIELDS.arrow.endHead,
      locked: z.boolean().optional()
    }),
    z.object({
      kind: z.literal('comment'),
      ...placement(),
      body: commentBody,
      attachedTo: CANVAS_ITEM_KIND_FIELDS.comment.attachedTo,
      pageRef: CANVAS_ITEM_KIND_FIELDS.comment.pageRef
    }),
    z.object({
      kind: z.literal('pane'),
      ...placement(),
      pane: CANVAS_ITEM_KIND_FIELDS.pane.pane,
      endedAt: CANVAS_ITEM_KIND_FIELDS.pane.endedAt.default(null)
    }),
    z.object({
      kind: z.literal('bot'),
      ...placement(),
      bot: CANVAS_ITEM_KIND_FIELDS.bot.bot,
      display: CANVAS_ITEM_KIND_FIELDS.bot.display.default('card')
    })
  ])
)
export type CanvasItemDraft = z.input<typeof CanvasItemDraftSchema>

/** Fields an update may change; which of them apply depends on the item's kind. A comment's
 *  thread and resolved state change only through comment-reply and comment-resolve. */
export const CanvasItemPatchSchema = lazyZodSchema(() =>
  z.object({
    attachedTo: CANVAS_ITEM_KIND_FIELDS.comment.attachedTo,
    pageRef: CANVAS_ITEM_KIND_FIELDS.comment.pageRef,
    page: CANVAS_ITEM_KIND_FIELDS.browser.page.optional(),
    url: CANVAS_ITEM_KIND_FIELDS.browser.url.optional(),
    snapshot: CANVAS_ITEM_KIND_FIELDS.browser.snapshot.optional(),
    points: CANVAS_ITEM_KIND_FIELDS.ink.points.optional(),
    strokeWidth: CANVAS_ITEM_KIND_FIELDS.ink.strokeWidth,
    x: coordinate.optional(),
    y: coordinate.optional(),
    w: size.optional(),
    h: size.optional(),
    z: coordinate.optional(),
    frameId: frameId.optional(),
    locked: z.boolean().optional(),
    markdown: CANVAS_ITEM_KIND_FIELDS.note.markdown.optional(),
    color: CANVAS_ITEM_KIND_FIELDS.note.color.optional(),
    text: CANVAS_ITEM_KIND_FIELDS.text.text.optional(),
    fontSize: CANVAS_ITEM_KIND_FIELDS.text.fontSize.optional(),
    shape: CANVAS_ITEM_KIND_FIELDS.shape.shape.optional(),
    label: CANVAS_ITEM_KIND_FIELDS.shape.label.optional(),
    stroke: CANVAS_ITEM_KIND_FIELDS.shape.stroke.optional(),
    title: CANVAS_ITEM_KIND_FIELDS.frame.title.optional(),
    from: CANVAS_ITEM_KIND_FIELDS.arrow.from.optional(),
    to: CANVAS_ITEM_KIND_FIELDS.arrow.to.optional(),
    startHead: CANVAS_ITEM_KIND_FIELDS.arrow.startHead,
    endHead: CANVAS_ITEM_KIND_FIELDS.arrow.endHead,
    pane: CANVAS_ITEM_KIND_FIELDS.pane.pane.optional(),
    endedAt: CANVAS_ITEM_KIND_FIELDS.pane.endedAt.optional()
  })
)
export type CanvasItemPatch = z.infer<typeof CanvasItemPatchSchema>

const revision = lazyZodSchema(() => z.number().int().positive())
const itemId = lazyZodSchema(() => z.string().min(1))

export const CanvasOpSchema = lazyZodSchema(() =>
  z.discriminatedUnion('op', [
    z.object({
      op: z.literal('create'),
      item: CanvasItemDraftSchema,
      expectedSnapshot: CanvasAssetIdSchema.nullable().optional(),
      expectedAbsentPage: z.literal(true).optional()
    }),
    z.object({
      op: z.literal('update'),
      id: itemId,
      expectedRev: revision,
      expectedPins: z
        .array(itemId)
        .max(CANVAS_MAX_OPS_PER_APPLY - 1)
        .optional(),
      patch: CanvasItemPatchSchema
    }),
    z.object({ op: z.literal('delete'), id: itemId, expectedRev: revision }),
    z.object({ op: z.literal('comment-reply'), id: itemId, body: commentBody }),
    z.object({ op: z.literal('comment-resolve'), id: itemId, resolved: z.boolean() }),
    z.object({
      op: z.literal('pin'),
      nodeId: z.string().min(1),
      position: z.object({ x: coordinate, y: coordinate }).nullable()
    })
  ])
)
export type CanvasOp = z.input<typeof CanvasOpSchema>

/** Methods whose writer the host stamps as author; a calling agent session is verified for them. */
export const CANVAS_WRITE_METHOD_NAMES = [
  'canvas.boardCreate',
  'canvas.boardRename',
  'canvas.boardDuplicate',
  'canvas.boardDelete',
  'canvas.boardSettings',
  'canvas.apply',
  'canvas.runAttach',
  'canvas.runDetach'
] as const

/** A request to show a board, or one node on it, in every window running Canvas (`orca canvas focus`). */
export type CanvasFocusRequest = { boardId: string; nodeId: string | null; seq: number }
export type CanvasFocusFrame = { type: 'focus'; request: CanvasFocusRequest } | { type: 'end' }

/** One row of `canvas.boardList`. */
export type CanvasBoardSummary = {
  id: string
  name: string
  updatedAt: number
  itemCount: number
  runCount: number
}

export type CanvasApplyResult = { board: CanvasBoard; upserted: CanvasItem[]; removed: string[] }
export type CanvasApplyReceipt = { rev: number; upserted: CanvasItem[]; removed: string[] }

/** Frames of `canvas.subscribe`: the whole board first, then item diffs (with the board's own
 *  fields when they changed), `deleted` once the board is gone, `end` when the stream closes. */
export type CanvasBoardFrame =
  | { type: 'snapshot'; board: CanvasBoard }
  | {
      type: 'changes'
      rev: number
      upserted: CanvasItem[]
      removed: string[]
      meta?: Omit<CanvasBoard, 'items'>
    }
  | { type: 'deleted' }
  | { type: 'end' }
