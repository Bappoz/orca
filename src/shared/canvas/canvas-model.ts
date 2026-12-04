import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** Boards and their items, persisted in the profile as `canvasBoards` and served by `canvas.*`.
 *  Objects are not strict: a field a newer build adds is dropped on read instead of losing the item. */

export const CANVAS_SCHEMA_VERSION = 2
export const CANVAS_MAX_INK_POINTS = 2000
export const CANVAS_MAX_BOARD_INK_POINTS = 100_000
export const CANVAS_MAX_ITEMS_PER_BOARD = 2000
export const CANVAS_INITIAL_ITEM_REV = 1
export const CANVAS_MAX_TEXT_CHARS = 20_000
export const CANVAS_MAX_OPS_PER_APPLY = 200
const CANVAS_MAX_NAME_CHARS = 200

const coordinate = lazyZodSchema(() => z.number().finite())
export const CanvasInkPointSchema = lazyZodSchema(() =>
  z.union([
    z.tuple([coordinate, coordinate]),
    z.tuple([coordinate, coordinate, z.number().finite().min(0).max(1)])
  ])
)
export type CanvasInkPoint = z.infer<typeof CanvasInkPointSchema>
const size = lazyZodSchema(() => z.number().finite().nonnegative())
const positiveSize = lazyZodSchema(() => z.number().finite().positive())
const timestamp = lazyZodSchema(() => z.number().finite().nonnegative())
const revision = lazyZodSchema(() => z.number().int().positive())
const text = lazyZodSchema(() => z.string().max(CANVAS_MAX_TEXT_CHARS))

export const CanvasTargetSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('local') }),
    z.object({ kind: z.literal('environment'), environmentId: z.string().min(1) })
  ])
)
export type CanvasTarget = z.infer<typeof CanvasTargetSchema>

export const CanvasAuthorSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('user') }),
    z.object({
      kind: z.literal('agent'),
      id: z.string().min(1),
      label: z.string().nullable(),
      botId: z.string().min(1).optional()
    }),
    z.object({ kind: z.literal('cli') })
  ])
)
export type CanvasAuthor = z.infer<typeof CanvasAuthorSchema>

export const CANVAS_COLORS = [
  'default',
  'yellow',
  'green',
  'blue',
  'purple',
  'red',
  'gray'
] as const
export const CanvasColorSchema = lazyZodSchema(() => z.enum(CANVAS_COLORS))
export type CanvasColor = z.infer<typeof CanvasColorSchema>

export const CANVAS_SHAPES = ['rectangle', 'ellipse', 'diamond'] as const

export const CanvasAnchorSchema = lazyZodSchema(() =>
  z.union([z.object({ itemId: z.string().min(1) }), z.object({ x: coordinate, y: coordinate })])
)
export type CanvasAnchor = z.infer<typeof CanvasAnchorSchema>

export const CanvasPaneRefSchema = lazyZodSchema(() =>
  z.object({
    target: CanvasTargetSchema,
    worktreeId: z.string().min(1),
    tabId: z.string().min(1),
    paneKey: z.string().min(1)
  })
)
export type CanvasPaneRef = z.infer<typeof CanvasPaneRefSchema>

const canvasBotRef = () => ({ target: CanvasTargetSchema, botId: z.string().min(1) })
export const CanvasAssetIdSchema = lazyZodSchema(() => z.string().regex(/^[0-9a-f]{64}$/))
const canvasFileSource = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('worktree'),
      target: CanvasTargetSchema,
      worktreeId: z.string().min(1),
      path: z.string().min(1)
    }),
    z.object({
      kind: z.literal('asset'),
      assetId: CanvasAssetIdSchema,
      name: z.string(),
      mime: z.string(),
      bytes: z.int().nonnegative()
    })
  ])
)
const canvasBrowserSnapshot = lazyZodSchema(() =>
  z
    .object({
      assetId: CanvasAssetIdSchema,
      width: positiveSize,
      height: positiveSize,
      scrollX: coordinate,
      scrollY: coordinate,
      dpr: positiveSize,
      capturedAt: timestamp
    })
    .nullable()
)
const canvasCommentPageRef = lazyZodSchema(() =>
  z
    .object({
      itemId: z.string().min(1),
      rect: z.object({ x: coordinate, y: coordinate, w: size, h: size }),
      selector: z.string(),
      rectPage: z.object({ x: coordinate, y: coordinate, width: coordinate, height: coordinate }),
      sourceFile: z.string().nullable(),
      intent: z.enum(['fix', 'change', 'question', 'approve']),
      priority: z.enum(['blocking', 'important', 'suggestion']),
      orphaned: z.literal(true).optional(),
      originId: z.string().min(1).optional()
    })
    .optional()
)

export const CanvasCommentEntrySchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    author: CanvasAuthorSchema,
    body: text.min(1),
    createdAt: timestamp
  })
)
export type CanvasCommentEntry = z.infer<typeof CanvasCommentEntrySchema>

const itemBase = () => ({
  id: z.string().min(1),
  x: coordinate,
  y: coordinate,
  w: size,
  h: size,
  z: coordinate,
  frameId: z.string().min(1).nullable(),
  locked: z.boolean().optional(),
  author: CanvasAuthorSchema,
  createdAt: timestamp,
  updatedAt: timestamp,
  rev: revision
})

/** The fields each kind adds to the base; the ops layer reuses them to check drafts and patches. */
export const CANVAS_ITEM_KIND_FIELDS = {
  ink: {
    points: lazyZodSchema(() => z.array(CanvasInkPointSchema).min(1).max(CANVAS_MAX_INK_POINTS)),
    stroke: lazyZodSchema(() => CanvasColorSchema.optional()),
    strokeWidth: lazyZodSchema(() => z.number().finite().min(1).max(64).optional())
  },
  note: { markdown: text, color: CanvasColorSchema },
  text: {
    text,
    fontSize: positiveSize,
    color: lazyZodSchema(() => CanvasColorSchema.optional())
  },
  shape: {
    shape: lazyZodSchema(() => z.enum(CANVAS_SHAPES)),
    label: text,
    color: CanvasColorSchema,
    stroke: lazyZodSchema(() => CanvasColorSchema.optional())
  },
  frame: {
    title: text,
    color: lazyZodSchema(() => CanvasColorSchema.optional()),
    stroke: lazyZodSchema(() => CanvasColorSchema.optional())
  },
  arrow: {
    from: CanvasAnchorSchema,
    to: CanvasAnchorSchema,
    label: text,
    stroke: lazyZodSchema(() => CanvasColorSchema.optional()),
    strokeWidth: lazyZodSchema(() => z.number().finite().min(1).max(64).optional()),
    startHead: lazyZodSchema(() => z.enum(['none', 'arrow']).optional()),
    endHead: lazyZodSchema(() => z.enum(['none', 'arrow']).optional())
  },
  comment: {
    attachedTo: lazyZodSchema(() => z.string().min(1).nullable().optional()),
    resolved: lazyZodSchema(() => z.boolean()),
    thread: lazyZodSchema(() => z.array(CanvasCommentEntrySchema)),
    askedBot: lazyZodSchema(() =>
      z.object({ ...canvasBotRef(), sessionId: z.string().min(1) }).optional()
    ),
    pageRef: canvasCommentPageRef
  },
  pane: { pane: CanvasPaneRefSchema, endedAt: lazyZodSchema(() => timestamp.nullable()) },
  bot: {
    bot: lazyZodSchema(() => z.object(canvasBotRef())),
    display: lazyZodSchema(() => z.enum(['avatar', 'card']))
  },
  file: { source: canvasFileSource },
  browser: {
    page: lazyZodSchema(() =>
      z.object({
        target: CanvasTargetSchema,
        worktreeId: z.string().min(1),
        browserTabId: z.string().min(1)
      })
    ),
    url: lazyZodSchema(() => z.string()),
    title: lazyZodSchema(() => z.string()),
    snapshot: canvasBrowserSnapshot
  }
} as const

export type CanvasItemKind = keyof typeof CANVAS_ITEM_KIND_FIELDS

export const CanvasItemSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ ...itemBase(), kind: z.literal('ink'), ...CANVAS_ITEM_KIND_FIELDS.ink }),
    z.object({ ...itemBase(), kind: z.literal('note'), ...CANVAS_ITEM_KIND_FIELDS.note }),
    z.object({ ...itemBase(), kind: z.literal('text'), ...CANVAS_ITEM_KIND_FIELDS.text }),
    z.object({ ...itemBase(), kind: z.literal('shape'), ...CANVAS_ITEM_KIND_FIELDS.shape }),
    z.object({ ...itemBase(), kind: z.literal('frame'), ...CANVAS_ITEM_KIND_FIELDS.frame }),
    z.object({ ...itemBase(), kind: z.literal('arrow'), ...CANVAS_ITEM_KIND_FIELDS.arrow }),
    z.object({ ...itemBase(), kind: z.literal('comment'), ...CANVAS_ITEM_KIND_FIELDS.comment }),
    z.object({ ...itemBase(), kind: z.literal('pane'), ...CANVAS_ITEM_KIND_FIELDS.pane }),
    z.object({ ...itemBase(), kind: z.literal('bot'), ...CANVAS_ITEM_KIND_FIELDS.bot }),
    z.object({ ...itemBase(), kind: z.literal('file'), ...CANVAS_ITEM_KIND_FIELDS.file }),
    z.object({ ...itemBase(), kind: z.literal('browser'), ...CANVAS_ITEM_KIND_FIELDS.browser })
  ])
)
export type CanvasItem = z.infer<typeof CanvasItemSchema>
export type CanvasBrowserItem = Extract<CanvasItem, { kind: 'browser' }>
export type CanvasCommentItem = Extract<CanvasItem, { kind: 'comment' }>
export type CanvasPageRef = NonNullable<CanvasCommentItem['pageRef']>
export type CanvasBrowserSnapshot = NonNullable<CanvasBrowserItem['snapshot']>

export const CanvasRunBindingSchema = lazyZodSchema(() =>
  z.object({
    target: CanvasTargetSchema,
    runId: z.string().min(1),
    state: z.enum(['bound', 'detached']),
    source: z.enum(['auto', 'manual'])
  })
)
export type CanvasRunBinding = z.infer<typeof CanvasRunBindingSchema>

export const CanvasDefaultWorkspaceSchema = lazyZodSchema(() =>
  z.object({ target: CanvasTargetSchema, worktreeId: z.string().min(1) }).nullable()
)

export const CanvasBoardNameSchema = lazyZodSchema(() =>
  z.string().trim().min(1).max(CANVAS_MAX_NAME_CHARS)
)

const boardShellFields = () => ({
  schemaVersion: z.union([z.literal(1), z.literal(CANVAS_SCHEMA_VERSION)]),
  id: z.string().min(1),
  name: CanvasBoardNameSchema,
  createdAt: timestamp,
  updatedAt: timestamp,
  rev: revision,
  defaultWorkspace: CanvasDefaultWorkspaceSchema,
  agentsMayEditUserItems: z.boolean(),
  pins: z.record(z.string(), z.object({ x: coordinate, y: coordinate }))
})

/** A board without `runs` and `items`, which the loader checks one entry at a time. */
export const CanvasBoardShellSchema = lazyZodSchema(() => z.object(boardShellFields()))

export const CanvasBoardSchema = lazyZodSchema(() =>
  z.object({
    ...boardShellFields(),
    runs: z.array(CanvasRunBindingSchema),
    items: z.array(CanvasItemSchema).max(CANVAS_MAX_ITEMS_PER_BOARD)
  })
)
export type CanvasBoard = z.infer<typeof CanvasBoardSchema>
