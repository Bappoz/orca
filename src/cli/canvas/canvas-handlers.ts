import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  CANVAS_COLORS,
  CANVAS_SHAPES,
  type CanvasBoard,
  type CanvasItem
} from '../../shared/canvas/canvas-model'
import type { CanvasBoardSummary, CanvasItemPatch, CanvasOp } from '../../shared/canvas/canvas-ops'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { parseCanvasAnchor, resolveCanvasBoardId } from './canvas-board-resolution'
import {
  formatCanvasBoard,
  formatCanvasBoards,
  formatCanvasFocus,
  formatCanvasWrite
} from './canvas-format'

type WriteResult = { rev: number; upserted: CanvasItem[]; removed: string[] }

function stringFlag(ctx: HandlerContext, name: string): string | undefined {
  const value = ctx.flags.get(name)
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function requireStringFlag(ctx: HandlerContext, name: string): string {
  const value = stringFlag(ctx, name)
  if (!value) {
    throw new RuntimeClientError('invalid_argument', `Missing required --${name}.`)
  }
  return value
}

/** Text keeps its own spacing; only an absent or empty flag counts as missing. */
function requireTextFlag(ctx: HandlerContext, name: string): string {
  const value = ctx.flags.get(name)
  if (typeof value !== 'string' || value.length === 0) {
    throw new RuntimeClientError('invalid_argument', `Missing required --${name}.`)
  }
  return value
}

function textFlag(ctx: HandlerContext, name: string): string | undefined {
  const value = ctx.flags.get(name)
  return typeof value === 'string' ? value : undefined
}

function numberFlag(ctx: HandlerContext, name: string): number | undefined {
  const value = stringFlag(ctx, name)
  if (value === undefined) {
    return undefined
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    throw new RuntimeClientError('invalid_argument', `--${name} must be a number, not "${value}".`)
  }
  return parsed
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

function choiceFlag<const T extends string>(
  ctx: HandlerContext,
  name: string,
  choices: readonly T[]
): T | undefined {
  const value = stringFlag(ctx, name)
  if (value === undefined) {
    return undefined
  }
  const choice = choices.find((entry) => entry === value)
  if (!choice) {
    throw new RuntimeClientError('invalid_argument', `--${name} is one of ${choices.join(', ')}.`)
  }
  return choice
}

/** The caller's terminal, which the host trusts only with its terminal proof; a session caller
 *  is already known to the host from its session id. */
function writerTerminal(): string | undefined {
  return readInjectedAgentSessionId()
    ? undefined
    : process.env.ORCA_TERMINAL_HANDLE?.trim() || undefined
}

function localBoard(ctx: HandlerContext): string {
  // A board lives on the runtime serving the window that made it (D1).
  rejectRemoteSelectionFlags(ctx.flags, 'canvas commands; boards live on this runtime.')
  return resolveCanvasBoardId(ctx.flags, process.env)
}

async function apply(ctx: HandlerContext, ops: CanvasOp[]): Promise<void> {
  const boardId = localBoard(ctx)
  const response = await ctx.client.call<WriteResult>('canvas.apply', {
    boardId,
    ops,
    from: writerTerminal()
  })
  printResult(response, ctx.json, formatCanvasWrite)
}

// Unset flags stay undefined, which the request drops; the host places and sizes the item then.
function placement(ctx: HandlerContext) {
  return { x: numberFlag(ctx, 'x'), y: numberFlag(ctx, 'y') }
}

function size(ctx: HandlerContext) {
  return { w: numberFlag(ctx, 'w'), h: numberFlag(ctx, 'h') }
}

/** Which field `--text` edits on each kind; a comment's thread changes only by reply. */
function textPatch(item: CanvasItem, text: string): CanvasItemPatch {
  switch (item.kind) {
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
    printResult(response, ctx.json, formatCanvasBoard)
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
  'canvas arrow add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'arrow',
          from: parseCanvasAnchor(requireStringFlag(ctx, 'from')),
          to: parseCanvasAnchor(requireStringFlag(ctx, 'to')),
          label: textFlag(ctx, 'label')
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
  'canvas comment add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: { kind: 'comment', body: requireTextFlag(ctx, 'text'), ...placement(ctx) }
      }
    ]),
  'canvas comment reply': (ctx) =>
    apply(ctx, [
      { op: 'comment-reply', id: requireStringFlag(ctx, 'id'), body: requireTextFlag(ctx, 'text') }
    ]),
  'canvas comment resolve': (ctx) =>
    apply(ctx, [
      {
        op: 'comment-resolve',
        id: requireStringFlag(ctx, 'id'),
        resolved: ctx.flags.get('reopen') !== true
      }
    ]),
  'canvas item update': async (ctx) => {
    const id = requireStringFlag(ctx, 'id')
    const expectedRev = revFlag(ctx)
    const text = textFlag(ctx, 'text')
    const patch: CanvasItemPatch = {
      label: textFlag(ctx, 'label'),
      title: textFlag(ctx, 'title'),
      color: choiceFlag(ctx, 'color', CANVAS_COLORS),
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
        'Nothing to update. Pass --text, --label, --title, --color, --x, --y, --w or --h.'
      )
    }
    await apply(ctx, [{ op: 'update', id, expectedRev, patch }])
  },
  'canvas item delete': (ctx) =>
    apply(ctx, [{ op: 'delete', id: requireStringFlag(ctx, 'id'), expectedRev: revFlag(ctx) }])
}
