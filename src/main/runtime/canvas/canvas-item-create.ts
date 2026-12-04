import type { z } from 'zod'
import { CANVAS_INITIAL_ITEM_REV, type CanvasItem } from '../../../shared/canvas/canvas-model'
import type { CanvasActor, CanvasOpSchema } from '../../../shared/canvas/canvas-ops'
import { canvasCreateGeometry } from '../../../shared/canvas/canvas-create-geometry'
import { checkReferences, definedFields, validItem } from './canvas-item-checks'

import {
  redactCanvasBrowserText,
  redactCanvasBrowserUrl
} from '../../../shared/canvas/canvas-browser-url-redaction'
import { redactCanvasPageRef } from './canvas-browser-item-checks'

type CreateDraft = Extract<z.output<typeof CanvasOpSchema>, { op: 'create' }>['item']
type Deps = { now: number; newItemId: () => string }

export function createItem(
  draft: CreateDraft,
  items: ReadonlyMap<string, CanvasItem>,
  actor: CanvasActor,
  deps: Deps
): CanvasItem {
  const id = deps.newItemId()
  checkReferences(draft, items, id)
  return validItem(
    {
      id,
      ...canvasCreateGeometry(draft, items),
      z: topZ(items),
      author: actor,
      createdAt: deps.now,
      updatedAt: deps.now,
      rev: CANVAS_INITIAL_ITEM_REV,
      ...definedFields({ locked: draft.locked }),
      ...ownFields(draft, actor, deps)
    },
    `create ${draft.kind}`
  )
}

/** The kind and the fields only that kind has; a comment opens its thread with the writer's body. */
function ownFields(draft: CreateDraft, actor: CanvasActor, deps: Deps): Record<string, unknown> {
  switch (draft.kind) {
    case 'browser':
      return {
        kind: draft.kind,
        page: draft.page,
        snapshot: draft.snapshot,
        url: redactCanvasBrowserUrl(draft.url),
        title: redactCanvasBrowserText(draft.title)
      }
    case 'bot':
      return { kind: draft.kind, bot: draft.bot, display: draft.display }
    case 'ink':
      return {
        kind: draft.kind,
        ...definedFields({ stroke: draft.stroke, strokeWidth: draft.strokeWidth })
      }
    case 'note':
      return { kind: draft.kind, markdown: draft.markdown, color: draft.color }
    case 'text':
      return {
        kind: draft.kind,
        text: draft.text,
        fontSize: draft.fontSize,
        ...definedFields({ color: draft.color })
      }
    case 'shape':
      return {
        kind: draft.kind,
        shape: draft.shape,
        label: draft.label,
        color: draft.color,
        ...definedFields({ stroke: draft.stroke })
      }
    case 'frame':
      return {
        kind: draft.kind,
        title: draft.title,
        ...definedFields({ color: draft.color, stroke: draft.stroke })
      }
    case 'arrow':
      return {
        kind: draft.kind,
        from: draft.from,
        to: draft.to,
        label: draft.label,
        ...definedFields({
          stroke: draft.stroke,
          strokeWidth: draft.strokeWidth,
          startHead: draft.startHead,
          endHead: draft.endHead
        })
      }
    case 'comment':
      return {
        kind: draft.kind,
        ...definedFields({
          attachedTo: draft.attachedTo,
          pageRef: redactCanvasPageRef(draft.pageRef)
        }),
        resolved: false,
        thread: [
          {
            id: deps.newItemId(),
            author: actor,
            body: draft.pageRef ? redactCanvasBrowserText(draft.body) : draft.body,
            createdAt: deps.now
          }
        ]
      }
    case 'file':
      return { kind: draft.kind, source: draft.source }
    case 'pane':
      return { kind: draft.kind, pane: draft.pane, endedAt: draft.endedAt }
  }
}

function topZ(items: ReadonlyMap<string, CanvasItem>): number {
  let top = -1
  for (const item of items.values()) {
    top = Math.max(top, item.z)
  }
  return top + 1
}
