import { CANVAS_COMMENT_HANDLERS } from './canvas-comment-handlers'
import {
  apply,
  localBoard,
  placement,
  requireStringFlag,
  requireTextFlag
} from './canvas-write-command'
import {
  CANVAS_COLORS,
  CANVAS_SHAPES,
  type CanvasBoard,
  type CanvasItem
} from '../../shared/canvas/canvas-model'
import type { CanvasBoardSummary, CanvasItemPatch } from '../../shared/canvas/canvas-ops'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { parseCanvasAnchor } from './canvas-board-resolution'
import {
  arrowHeadFlags,
  arrowPatchFlags,
  choiceFlag,
  numberFlag,
  parseCanvasInkPoints,
  stringFlag,
  strokeFlags
} from './canvas-drawing-flags'
import {
  summarizeCanvasBoard,
  formatCanvasBoard,
  formatCanvasBoards,
  formatCanvasFocus
} from './canvas-format'

function textFlag(ctx: HandlerContext, name: string): string | undefined {
  const value = ctx.flags.get(name)
  return typeof value === 'string' ? value : undefined
}

function requiredShape(ctx: HandlerContext): (typeof CANVAS_SHAPES)[number] {
  const shape = choiceFlag(ctx, 'shape', CANVAS_SHAPES)
  if (!shape) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Missing required --shape (${CANVAS_SHAPES.join(', ')}).`
    )
  }
  return shape
}

function revFlag(ctx: HandlerContext): number {
  const rev = numberFlag(ctx, 'rev')
  if (rev === undefined || !Number.isInteger(rev) || rev < 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Missing --rev <n>: the item revision you last read (orca canvas show).'
    )
  }
  return rev
}

function size(ctx: HandlerContext) {
  return { w: numberFlag(ctx, 'w'), h: numberFlag(ctx, 'h') }
}

/** Which field `--text` edits on each kind; a comment's thread changes only by reply. */
function textPatch(item: CanvasItem, text: string): CanvasItemPatch {
  switch (item.kind) {
    case 'ink':
      throw new RuntimeClientError('invalid_argument', 'Ink has no text to edit.')
    case 'note':
      return { markdown: text }
    case 'text':
      return { text }
    case 'shape':
    case 'arrow':
      return { label: text }
    case 'frame':
      return { title: text }
    case 'comment':
    case 'pane':
      throw new RuntimeClientError(
        'invalid_argument',
        item.kind === 'comment'
          ? 'A comment changes by reply: orca canvas comment reply --id <id> --text <text>.'
          : 'A terminal on the board has no text to edit.'
      )
    case 'bot':
    case 'file':
    case 'browser':
      throw new RuntimeClientError('invalid_argument', 'This item has no text to edit.')
  }
}

export const CANVAS_HANDLERS: Record<string, CommandHandler> = {
  'canvas boards': async (ctx) => {
    rejectRemoteSelectionFlags(ctx.flags, 'canvas commands; boards live on this runtime.')
    const response = await ctx.client.call<{ boards: CanvasBoardSummary[] }>('canvas.boardList', {})
    printResult(response, ctx.json, formatCanvasBoards)
  },
  'canvas show': async (ctx) => {
    const boardId = localBoard(ctx)
    const response = await ctx.client.call<{ board: CanvasBoard }>('canvas.boardGet', { boardId })
    const result =
      ctx.json && ctx.flags.get('points') !== true
        ? summarizeCanvasBoard(response.result)
        : response.result
    printResult({ ...response, result }, ctx.json, () => formatCanvasBoard(response.result))
  },
  'canvas focus': async (ctx) => {
    const boardId = localBoard(ctx)
    const nodeId = stringFlag(ctx, 'node') ?? null
    const response = await ctx.client.call<{ delivered: number }>('canvas.focus', {
      boardId,
      ...(nodeId ? { nodeId } : {})
    })
    printResult(response, ctx.json, formatCanvasFocus(nodeId))
  },
  'canvas note add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'note',
          markdown: requireTextFlag(ctx, 'text'),
          color: choiceFlag(ctx, 'color', CANVAS_COLORS),
          ...placement(ctx)
        }
      }
    ]),
  'canvas text add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'text',
          text: requireTextFlag(ctx, 'text'),
          fontSize: numberFlag(ctx, 'font-size'),
          ...placement(ctx)
        }
      }
    ]),
  'canvas shape add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'shape',
          shape: requiredShape(ctx),
          label: textFlag(ctx, 'label'),
          color: choiceFlag(ctx, 'color', CANVAS_COLORS),
          ...placement(ctx),
          ...size(ctx)
        }
      }
    ]),
  'canvas ink add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'ink',
          points: parseCanvasInkPoints(requireStringFlag(ctx, 'points')),
          ...strokeFlags(ctx),
          ...placement(ctx)
        }
      }
    ]),
  'canvas arrow add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'arrow',
          from: parseCanvasAnchor(requireStringFlag(ctx, 'from')),
          to: parseCanvasAnchor(requireStringFlag(ctx, 'to')),
          label: textFlag(ctx, 'label'),
          ...strokeFlags(ctx),
          ...arrowHeadFlags(ctx)
        }
      }
    ]),
  'canvas frame add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'frame',
          title: requireTextFlag(ctx, 'title'),
          ...placement(ctx),
          ...size(ctx)
        }
      }
    ]),
  ...CANVAS_COMMENT_HANDLERS,
  'canvas item update': async (ctx) => {
    const id = requireStringFlag(ctx, 'id')
    const expectedRev = revFlag(ctx)
    const text = textFlag(ctx, 'text')
    const patch: CanvasItemPatch = {
      label: textFlag(ctx, 'label'),
      title: textFlag(ctx, 'title'),
      color: choiceFlag(ctx, 'color', CANVAS_COLORS),
      ...strokeFlags(ctx),
      ...arrowPatchFlags(ctx),
      ...placement(ctx),
      ...size(ctx)
    }
    if (text !== undefined) {
      // --text means the item's main text, whose field depends on its kind.
      const { board } = (
        await ctx.client.call<{ board: CanvasBoard }>('canvas.boardGet', {
          boardId: localBoard(ctx)
        })
      ).result
      const item = board.items.find((entry) => entry.id === id)
      if (!item) {
        throw new RuntimeClientError('invalid_argument', `Item ${id} is not on board ${board.id}.`)
      }
      Object.assign(patch, textPatch(item, text))
    }
    if (Object.values(patch).every((value) => value === undefined)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Nothing to update. Pass --text, --label, --title, --color, --stroke, --stroke-width, --from, --to, --start-head, --end-head, --x, --y, --w or --h.'
      )
    }
    await apply(ctx, [{ op: 'update', id, expectedRev, patch }])
  },
  'canvas item delete': (ctx) =>
    apply(ctx, [{ op: 'delete', id: requireStringFlag(ctx, 'id'), expectedRev: revFlag(ctx) }])
}
