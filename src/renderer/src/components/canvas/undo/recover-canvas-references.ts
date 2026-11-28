import type {
  CanvasAnchor,
  CanvasBoard,
  CanvasItemKind
} from '../../../../../shared/canvas/canvas-model'
import type {
  CanvasItemDraft,
  CanvasItemPatch,
  CanvasOp
} from '../../../../../shared/canvas/canvas-ops'
import { resolveArrow, type ArrowBox } from '../arrows/arrow-geometry'
import { resolve, type CanvasAliases } from './invert-canvas-ops'

export function canvasReferenceRecovery(
  board: CanvasBoard,
  restored: ReadonlyMap<string, CanvasItemDraft>,
  aliases: CanvasAliases,
  onLoss?: () => void
) {
  const targets = new Map<string, { kind: CanvasItemKind }>(
    board.items.map((item) => [item.id, item])
  )
  const draftIds = new Map([...restored].map(([id, item]) => [item, id]))
  const items = new Map(board.items.map((item) => [item.id, item]))
  const boxes = new Map<string, ArrowBox>()
  for (const [id, item] of [...board.items.map((item) => [item.id, item] as const), ...restored]) {
    targets.set(id, item)
    if (item.kind !== 'arrow' && item.kind !== 'pane') {
      boxes.set(id, {
        x: item.x ?? 0,
        y: item.y ?? 0,
        w: item.w ?? 1,
        h: item.h ?? 1,
        shape: item.kind === 'shape' ? item.shape : undefined
      })
    }
  }
  const remap = (anchor: CanvasAnchor): CanvasAnchor =>
    'itemId' in anchor && !restored.has(anchor.itemId)
      ? { itemId: resolve(anchor.itemId, null, aliases).id }
      : anchor
  const valid = (id: string, key: 'frameId' | 'from' | 'to', selfId?: string): boolean => {
    const mapped = remap({ itemId: id })
    if (!('itemId' in mapped) || mapped.itemId === selfId) {
      return false
    }
    const target = targets.get(mapped.itemId)
    return !!target && (key === 'frameId' ? target.kind === 'frame' : target.kind !== 'arrow')
  }
  const points = (from: CanvasAnchor, to: CanvasAnchor) =>
    resolveArrow(remap(from), remap(to), boxes) ?? { from: { x: 0, y: 0 }, to: { x: 32, y: 0 } }
  return {
    points,
    recover(op: CanvasOp): CanvasOp {
      if (op.op !== 'create' && op.op !== 'update') {
        return op
      }
      const item = op.op === 'create' ? op.item : items.get(op.id)
      const fields: { frameId?: string | null; from?: CanvasAnchor; to?: CanvasAnchor } =
        op.op === 'create'
          ? op.item.kind === 'arrow'
            ? op.item
            : { frameId: op.item.frameId }
          : op.patch
      const selfId = op.op === 'create' ? draftIds.get(op.item) : op.id
      const repaired: Pick<CanvasItemPatch, 'frameId' | 'from' | 'to'> = {}
      if (fields.frameId && !valid(fields.frameId, 'frameId', selfId)) {
        repaired.frameId = null
      }
      if (item?.kind === 'arrow') {
        const frozen = points(fields.from ?? item.from, fields.to ?? item.to)
        for (const key of ['from', 'to'] as const) {
          const anchor = fields[key]
          if (anchor && 'itemId' in anchor && !valid(anchor.itemId, key, selfId)) {
            repaired[key] = frozen[key]
          }
        }
      }
      if (Object.keys(repaired).length === 0) {
        return op
      }
      onLoss?.()
      return op.op === 'create'
        ? { ...op, item: { ...op.item, ...repaired } }
        : { ...op, patch: { ...op.patch, ...repaired } }
    }
  }
}
