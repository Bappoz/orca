import {
  CANVAS_COLORS,
  CANVAS_ITEM_KIND_FIELDS,
  type CanvasInkPoint
} from '../../shared/canvas/canvas-model'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { parseCanvasAnchor } from './canvas-board-resolution'

export function stringFlag(ctx: HandlerContext, name: string): string | undefined {
  const value = ctx.flags.get(name)
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function numberFlag(ctx: HandlerContext, name: string): number | undefined {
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

export function choiceFlag<const T extends string>(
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

const POINT_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

export function parseCanvasInkPoints(value: string): CanvasInkPoint[] {
  const tuples = value
    .trim()
    .split(/\s+/)
    .map((sample) => sample.split(','))
  if (tuples.some((tuple) => tuple.some((part) => !POINT_NUMBER.test(part)))) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--points takes space-separated x,y[,pressure] tuples.'
    )
  }
  const parsed = CANVAS_ITEM_KIND_FIELDS.ink.points.safeParse(
    tuples.map((tuple) => tuple.map(Number))
  )
  if (!parsed.success) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Invalid --points: ${parsed.error.issues[0]?.message}`
    )
  }
  return parsed.data
}

export function strokeFlags(ctx: HandlerContext) {
  if (ctx.flags.has('stroke') && !stringFlag(ctx, 'stroke')) {
    throw new RuntimeClientError('invalid_argument', '--stroke requires a color.')
  }
  const strokeWidth = numberFlag(ctx, 'stroke-width')
  if (
    ctx.flags.has('stroke-width') &&
    (strokeWidth === undefined ||
      !CANVAS_ITEM_KIND_FIELDS.ink.strokeWidth.safeParse(strokeWidth).success)
  ) {
    throw new RuntimeClientError('invalid_argument', '--stroke-width must be between 1 and 64.')
  }
  return { stroke: choiceFlag(ctx, 'stroke', CANVAS_COLORS), strokeWidth }
}

function headFlag(ctx: HandlerContext, name: 'start-head' | 'end-head') {
  if (ctx.flags.has(name) && !stringFlag(ctx, name)) {
    throw new RuntimeClientError('invalid_argument', `--${name} requires none or arrow.`)
  }
  return choiceFlag(ctx, name, ['none', 'arrow'])
}

export function arrowHeadFlags(ctx: HandlerContext) {
  return { startHead: headFlag(ctx, 'start-head'), endHead: headFlag(ctx, 'end-head') }
}

export function arrowPatchFlags(ctx: HandlerContext) {
  const anchor = (name: 'from' | 'to') => {
    if (!ctx.flags.has(name)) {
      return undefined
    }
    const value = stringFlag(ctx, name)
    if (!value) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--${name} requires an item id or x,y point.`
      )
    }
    return parseCanvasAnchor(value)
  }
  return { from: anchor('from'), to: anchor('to'), ...arrowHeadFlags(ctx) }
}
