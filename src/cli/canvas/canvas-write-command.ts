import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { CanvasItem } from '../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../shared/canvas/canvas-ops'
import type { HandlerContext } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { resolveCanvasBoardId } from './canvas-board-resolution'
import { numberFlag, stringFlag } from './canvas-drawing-flags'
import { formatCanvasWrite } from './canvas-format'

type WriteResult = { rev: number; upserted: CanvasItem[]; removed: string[] }

export function requireStringFlag(ctx: HandlerContext, name: string): string {
  const value = stringFlag(ctx, name)
  if (!value) {
    throw new RuntimeClientError('invalid_argument', `Missing required --${name}.`)
  }
  return value
}

/** Text keeps its own spacing; only an absent or empty flag counts as missing. */
export function requireTextFlag(ctx: HandlerContext, name: string): string {
  const value = ctx.flags.get(name)
  if (typeof value !== 'string' || value.length === 0) {
    throw new RuntimeClientError('invalid_argument', `Missing required --${name}.`)
  }
  return value
}

/** The caller's terminal, which the host trusts only with its terminal proof; a session caller
 *  is already known to the host from its session id. */
function writerTerminal(): string | undefined {
  return readInjectedAgentSessionId()
    ? undefined
    : process.env.ORCA_TERMINAL_HANDLE?.trim() || undefined
}

export function localBoard(ctx: HandlerContext): string {
  // A board lives on the runtime serving the window that made it (D1).
  rejectRemoteSelectionFlags(ctx.flags, 'canvas commands; boards live on this runtime.')
  return resolveCanvasBoardId(ctx.flags, process.env)
}

export async function apply(ctx: HandlerContext, ops: CanvasOp[]): Promise<void> {
  const boardId = localBoard(ctx)
  const response = await ctx.client.call<WriteResult>('canvas.apply', {
    boardId,
    ops,
    from: writerTerminal()
  })
  printResult(response, ctx.json, formatCanvasWrite)
}

// Unset flags stay undefined, which the request drops; the host places and sizes the item then.
export function placement(ctx: HandlerContext) {
  return { x: numberFlag(ctx, 'x'), y: numberFlag(ctx, 'y') }
}
