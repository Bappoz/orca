import type { z } from 'zod'
import {
  CanvasItemSchema,
  type CanvasAnchor,
  type CanvasItem
} from '../../../shared/canvas/canvas-model'
import { CanvasError } from './canvas-error'

/** A frame or arrow end the write names must exist when written; later deletes may leave it dangling. */
export function checkReferences(
  fields: { frameId?: string | null; from?: CanvasAnchor; to?: CanvasAnchor },
  items: ReadonlyMap<string, CanvasItem>,
  selfId: string
): void {
  const { frameId } = fields
  if (frameId && (frameId === selfId || items.get(frameId)?.kind !== 'frame')) {
    throw new CanvasError('invalid_argument', `Frame ${frameId} is not on this board.`, { frameId })
  }
  for (const anchor of [fields.from, fields.to]) {
    if (
      anchor &&
      'itemId' in anchor &&
      (anchor.itemId === selfId ||
        !items.has(anchor.itemId) ||
        items.get(anchor.itemId)?.kind === 'arrow')
    ) {
      throw new CanvasError(
        'invalid_argument',
        `Item ${anchor.itemId} is not a valid arrow endpoint on this board.`,
        {
          itemId: anchor.itemId
        }
      )
    }
  }
}

export function validItem(candidate: unknown, what: string): CanvasItem {
  const parsed = CanvasItemSchema.safeParse(candidate)
  if (!parsed.success) {
    throw new CanvasError('invalid_argument', `Cannot ${what}: ${describeIssue(parsed.error)}`)
  }
  return parsed.data
}

export function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0]
  return issue ? `${issue.path.join('.') || 'value'}: ${issue.message}` : 'invalid value'
}

export function definedFields(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined))
}
