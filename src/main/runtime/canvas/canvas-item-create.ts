import type { z } from 'zod'
import type { CanvasItem, CanvasItemKind } from '../../../shared/canvas/canvas-model'
import type { CanvasActor, CanvasOpSchema } from '../../../shared/canvas/canvas-ops'
import { normalizeInkGeometry } from '../../../shared/canvas/canvas-ink-geometry'
import { checkReferences, definedFields, validItem } from './canvas-item-checks'

type CreateDraft = Extract<z.output<typeof CanvasOpSchema>, { op: 'create' }>['item']
type Deps = { now: number; newItemId: () => string }

const PLACEMENT_GAP = 40

const DEFAULT_SIZE: Record<CanvasItemKind, { w: number; h: number }> = {
  ink: { w: 1, h: 1 },
  note: { w: 240, h: 160 },
  text: { w: 200, h: 40 },
  shape: { w: 160, h: 100 },
  frame: { w: 640, h: 400 },
  arrow: { w: 0, h: 0 },
  comment: { w: 32, h: 32 },
  pane: { w: 480, h: 320 }
}

export function createItem(
  draft: CreateDraft,
  items: ReadonlyMap<string, CanvasItem>,
  actor: CanvasActor,
  deps: Deps
): CanvasItem {
  const id = deps.newItemId()
  const placement = draft.kind === 'arrow' ? null : draft
  checkReferences(draft, items, id)
  const target = draft.kind === 'comment' && draft.attachedTo ? items.get(draft.attachedTo) : null
  return validItem(
    {
      id,
      ...DEFAULT_SIZE[draft.kind],
      ...(draft.kind === 'ink'
        ? normalizeInkGeometry(draft)
        : {
            ...definedFields({ w: placement?.w, h: placement?.h }),
            ...(target && placement
              ? { x: placement.x ?? target.x + target.w, y: placement.y ?? target.y }
              : placement
                ? nextPosition(items, placement.x, placement.y)
                : { x: 0, y: 0 })
          }),
      z: topZ(items),
      frameId: target ? null : (draft.frameId ?? null),
      author: actor,
      createdAt: deps.now,
      updatedAt: deps.now,
      rev: 1,
      ...definedFields({ locked: draft.locked }),
      ...ownFields(draft, actor, deps)
    },
    `create ${draft.kind}`
  )
}

/** The kind and the fields only that kind has; a comment opens its thread with the writer's body. */
function ownFields(draft: CreateDraft, actor: CanvasActor, deps: Deps): Record<string, unknown> {
  switch (draft.kind) {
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
        ...definedFields({ attachedTo: draft.attachedTo }),
        resolved: false,
        thread: [{ id: deps.newItemId(), author: actor, body: draft.body, createdAt: deps.now }]
      }
    case 'pane':
      return { kind: draft.kind, pane: draft.pane, endedAt: draft.endedAt }
  }
}

/** Right of everything already on the board, top-aligned with it; the origin on an empty board. */
function nextPosition(
  items: ReadonlyMap<string, CanvasItem>,
  x: number | undefined,
  y: number | undefined
): { x: number; y: number } {
  if (x !== undefined && y !== undefined) {
    return { x, y }
  }
  let right = -Infinity
  let top = Infinity
  for (const item of items.values()) {
    if (item.kind !== 'arrow') {
      right = Math.max(right, item.x + item.w)
      top = Math.min(top, item.y)
    }
  }
  const empty = right === -Infinity
  return {
    x: x ?? (empty ? 0 : right + PLACEMENT_GAP),
    y: y ?? (empty ? 0 : top)
  }
}

function topZ(items: ReadonlyMap<string, CanvasItem>): number {
  let top = -1
  for (const item of items.values()) {
    top = Math.max(top, item.z)
  }
  return top + 1
}
