import type { CommandHandler } from '../dispatch/dispatch'
import { apply, placement, requireStringFlag, requireTextFlag } from './canvas-write-command'

export const CANVAS_COMMENT_HANDLERS: Record<string, CommandHandler> = {
  'canvas comment add': (ctx) =>
    apply(ctx, [
      {
        op: 'create',
        item: {
          kind: 'comment',
          body: requireTextFlag(ctx, 'text'),
          attachedTo: ctx.flags.has('on') ? requireStringFlag(ctx, 'on') : undefined,
          ...placement(ctx)
        }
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
    ])
}
