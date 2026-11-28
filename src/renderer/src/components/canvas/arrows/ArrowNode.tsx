import React from 'react'
import { useInternalNode, useViewportStore, type NodeProps } from '@xyflow/react'
import type { ArrowNode as ArrowNodeType } from '../whiteboard/whiteboard-node-types'
import { explicitColor } from '../whiteboard/explicit-color'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { useNoteDraft } from '../whiteboard/use-note-draft'
import { NoteDraftEditor } from '../whiteboard/NoteDraftEditor'
import { useFocusAfterEdit } from '../whiteboard/use-focus-after-edit'
import { ArrowEndHandles } from './ArrowEndHandles'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { resolveArrow, type ArrowBox } from './arrow-geometry'

const EDIT_EVENTS = ['dblclick'] as const

function ArrowHitLine({ path, width }: { path: string; width: number }) {
  const hit = useViewportStore((state) => Math.max(width, 12 / state.transform[2]))
  return <path d={path} fill="none" stroke="transparent" strokeWidth={hit} pointerEvents="stroke" />
}

export const ArrowNode = React.memo(function ArrowNode({
  id,
  data,
  selected
}: NodeProps<ArrowNodeType>): React.JSX.Element | null {
  const t = useTranslate()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const root = React.useMemo(() => ({ current: element }), [element])
  // Capture opens the editor before native isolation cuts off React's bubbling handler.
  useKeepEventsFromFlow(element, undefined, EDIT_EVENTS)
  const editor = useNoteDraft({
    boardId: useCanvasBoardId(),
    itemId: id,
    rev: data.rev,
    locked: data.locked,
    field: 'label',
    value: data.label,
    openEmpty: false
  })
  useFocusAfterEdit(root, editor.editing)
  const fromNode = useInternalNode(data.fromNodeId ?? '')
  const toNode = useInternalNode(data.toNodeId ?? '')
  const boxes = new Map<string, ArrowBox>()
  for (const [end, node] of [
    ['from', fromNode],
    ['to', toNode]
  ] as const) {
    const itemId = data[`${end}ItemId`]
    const w = node?.measured.width ?? node?.width ?? data[`${end}W`]
    const h = node?.measured.height ?? node?.height ?? data[`${end}H`]
    if (itemId && w !== undefined && h !== undefined) {
      boxes.set(itemId, {
        x: node?.internals.positionAbsolute.x ?? data[`${end}X`],
        y: node?.internals.positionAbsolute.y ?? data[`${end}Y`],
        w,
        h,
        shape: data[`${end}Shape`]
      })
    }
  }
  const resolved = resolveArrow(
    data.fromItemId ? { itemId: data.fromItemId } : { x: data.fromX, y: data.fromY },
    data.toItemId ? { itemId: data.toItemId } : { x: data.toX, y: data.toY },
    boxes
  )
  if (!resolved) {
    return null
  }
  const a = { x: resolved.from.x - data.originX, y: resolved.from.y - data.originY }
  const b = { x: resolved.to.x - data.originX, y: resolved.to.y - data.originY }
  const path = `M ${a.x} ${a.y} L ${b.x} ${b.y}`
  const width = data.strokeWidth ?? 2
  const color = explicitColor(data.stroke)
  const head = (tip: typeof a, other: typeof a): string => {
    const angle = Math.atan2(tip.y - other.y, tip.x - other.x)
    const size = Math.max(8, width * 3)
    return `M ${tip.x - size * Math.cos(angle - 0.5)} ${tip.y - size * Math.sin(angle - 0.5)} L ${tip.x} ${tip.y} L ${tip.x - size * Math.cos(angle + 0.5)} ${tip.y - size * Math.sin(angle + 0.5)}`
  }
  return (
    <div ref={setElement} className={`${color ? `canvas-stroke-${color}` : ''} relative size-full`}>
      <svg
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
        onDoubleClickCapture={data.locked ? undefined : editor.begin}
      >
        <g
          fill="none"
          stroke="var(--canvas-item-shape-stroke,var(--foreground))"
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
          pointerEvents="stroke"
        >
          <path d={path} strokeDasharray={resolved.dangling ? '6 4' : undefined} />
          {data.startHead === 'arrow' ? <path d={head(a, b)} /> : null}
          {(data.endHead ?? 'arrow') === 'arrow' ? <path d={head(b, a)} /> : null}
        </g>
        <ArrowHitLine path={path} width={width} />
      </svg>
      {data.label || editor.editing ? (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 bg-background px-1 text-sm text-foreground"
          style={{ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2, pointerEvents: 'auto' }}
          onDoubleClickCapture={data.locked ? undefined : editor.begin}
        >
          {editor.editing ? (
            <div className="h-16 w-48">
              <NoteDraftEditor
                editor={editor}
                savedText={data.label}
                label={t('canvas.arrow.labelEditor', 'Edit arrow label')}
              />
            </div>
          ) : (
            data.label
          )}
        </div>
      ) : null}
      {selected ? (
        <div className="absolute -inset-1 rounded-sm border border-[var(--ring)]" />
      ) : null}
      {selected && !data.locked && !editor.editing ? (
        <ArrowEndHandles
          itemId={id}
          from={resolved.from}
          to={resolved.to}
          origin={{ x: data.originX, y: data.originY }}
        />
      ) : null}
    </div>
  )
})
