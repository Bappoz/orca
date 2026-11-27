import React from 'react'
import {
  BringToFront,
  ChevronDown,
  ChevronUp,
  Lock,
  LockOpen,
  Minus,
  Plus,
  SendToBack,
  type LucideIcon
} from 'lucide-react'
import {
  NodeToolbar,
  Position,
  useOnSelectionChange,
  useReactFlow,
  useViewport,
  type OnSelectionChangeParams
} from '@xyflow/react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  CANVAS_COLORS,
  type CanvasColor,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { useCanvasStore } from '../state/canvas-store'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { availableBarWidth, placeBar } from './clamp-to-bounds'
import {
  applyPropertyOps,
  colorOps,
  fontSizeStepOps,
  lockOps,
  orderOps,
  strokeOps,
  type ZOrderAction
} from './properties-bar-actions'

const FONT_STEP = 2
const EDGE_MARGIN = 8
const BAR_GAP = 12

const FILL_SWATCH: Record<CanvasColor, string> = {
  default: 'bg-[var(--canvas-note-default)]',
  yellow: 'bg-[var(--canvas-note-yellow)]',
  green: 'bg-[var(--canvas-note-green)]',
  blue: 'bg-[var(--canvas-note-blue)]',
  purple: 'bg-[var(--canvas-note-purple)]',
  red: 'bg-[var(--canvas-note-red)]',
  gray: 'bg-[var(--canvas-note-gray)]'
}

const STROKE_SWATCH: Record<CanvasColor, string> = {
  default: 'border-[var(--canvas-shape-stroke)]',
  yellow: 'border-[var(--canvas-note-yellow)]',
  green: 'border-[var(--canvas-note-green)]',
  blue: 'border-[var(--canvas-note-blue)]',
  purple: 'border-[var(--canvas-note-purple)]',
  red: 'border-[var(--canvas-note-red)]',
  gray: 'border-[var(--canvas-note-gray)]'
}

const NO_ITEMS: readonly CanvasItem[] = []

function sharedValue(
  items: readonly CanvasItem[],
  pick: (item: CanvasItem) => CanvasColor | undefined
): CanvasColor | null {
  const first = items[0]
  const value = first ? pick(first) : undefined
  return value !== undefined && items.every((item) => pick(item) === value) ? value : null
}

function fillOf(item: CanvasItem): CanvasColor | undefined {
  return item.kind === 'note' ||
    item.kind === 'shape' ||
    item.kind === 'text' ||
    item.kind === 'frame'
    ? (item.color ?? 'default')
    : undefined
}

function strokeOf(item: CanvasItem): CanvasColor | undefined {
  return item.kind === 'shape' || item.kind === 'frame' ? (item.stroke ?? 'default') : undefined
}

function BarButton({
  icon: Icon,
  label,
  pressed,
  disabled,
  onClick,
  children
}: {
  icon?: LucideIcon
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A disabled button gets no pointer events, so the tooltip hangs on a wrapper. */}
        <span className="inline-flex">
          <Button
            size="icon-sm"
            variant={pressed ? 'secondary' : 'ghost'}
            aria-label={label}
            aria-pressed={pressed}
            disabled={disabled}
            onClick={onClick}
          >
            {Icon ? <Icon className="size-4" /> : children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

function PropertiesBarContent({
  boardId,
  items,
  board,
  root
}: {
  boardId: string
  items: readonly CanvasItem[]
  board: readonly CanvasItem[]
  root: React.RefObject<HTMLElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(element)
  const [shift, setShift] = React.useState({ x: 0, y: 0 })
  const [maxWidth, setMaxWidth] = React.useState<number>()
  const viewport = useViewport()
  const flow = useReactFlow()
  // Re-measured on every pan, zoom or selection change, so the bar never leaves the canvas.
  React.useLayoutEffect(() => {
    const bounds = root.current?.getBoundingClientRect()
    if (!element || !bounds) {
      return
    }
    const widthLimit = availableBarWidth(bounds, EDGE_MARGIN)
    // An unlaid-out canvas has no width to fit into.
    if (bounds.width > 0 && widthLimit !== maxWidth) {
      // The next pass measures the wrapped bar.
      setMaxWidth(widthLimit)
      return
    }
    const rect = element.getBoundingClientRect()
    const palette = root.current?.querySelector('.react-flow__panel[role="toolbar"]')
    const nodeIds = new Set(items.map((item) => item.id))
    const nodes = flow.getNodes().filter((node) => nodeIds.has(node.id))
    const box = flow.getNodesBounds(nodes)
    const topLeft = flow.flowToScreenPosition({ x: box.x, y: box.y })
    const bottomRight = flow.flowToScreenPosition({ x: box.x + box.width, y: box.y + box.height })
    const next = placeBar({
      bounds,
      avoid: palette ? palette.getBoundingClientRect() : null,
      selection: { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y },
      size: { width: rect.width, height: rect.height },
      margin: EDGE_MARGIN,
      gap: BAR_GAP
    })
    if (next.x !== shift.x || next.y !== shift.y) {
      setShift(next)
    }
  }, [element, flow, items, maxWidth, root, shift.x, shift.y, viewport])
  const run = (ops: CanvasOp[]): void => {
    void applyPropertyOps(boardId, ops).then(() => {
      // A node re-render can drop focus to the body; hand it back to the canvas.
      if (document.activeElement === document.body) {
        root.current?.focus()
      }
    })
  }
  const colorLabels: Record<CanvasColor, string> = {
    default: t('canvas.properties.colors.default', 'Default'),
    yellow: t('canvas.properties.colors.yellow', 'Yellow'),
    green: t('canvas.properties.colors.green', 'Green'),
    blue: t('canvas.properties.colors.blue', 'Blue'),
    purple: t('canvas.properties.colors.purple', 'Purple'),
    red: t('canvas.properties.colors.red', 'Red'),
    gray: t('canvas.properties.colors.gray', 'Gray')
  }
  const orderButtons: { action: ZOrderAction; icon: LucideIcon; label: string }[] = [
    { action: 'front', icon: BringToFront, label: t('canvas.properties.front', 'Bring to front') },
    { action: 'forward', icon: ChevronUp, label: t('canvas.properties.forward', 'Bring forward') },
    {
      action: 'backward',
      icon: ChevronDown,
      label: t('canvas.properties.backward', 'Send backward')
    },
    { action: 'back', icon: SendToBack, label: t('canvas.properties.back', 'Send to back') }
  ]
  const fillDisabled = colorOps(items, 'default').length === 0
  const strokeShown = items.some((item) => item.kind === 'shape' || item.kind === 'frame')
  const strokeDisabled = strokeOps(items, 'default').length === 0
  const hasText = items.some((item) => item.kind === 'text')
  const fontDisabled = fontSizeStepOps(items, 0).length === 0
  const orderDisabled = items.every((item) => item.locked === true)
  const allLocked = items.every((item) => item.locked === true)
  const fill = sharedValue(items, fillOf)
  const stroke = sharedValue(items, strokeOf)
  return (
    <div ref={setElement} className="w-max">
      <div
        role="toolbar"
        aria-label={t('canvas.properties.label', 'Item properties')}
        className="flex w-max flex-wrap items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-sm"
        style={{ maxWidth, transform: `translate(${shift.x}px, ${shift.y}px)` }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            root.current?.focus()
          }
        }}
      >
        {CANVAS_COLORS.map((color) => (
          <BarButton
            key={color}
            label={t('canvas.properties.fill', '{{color}} fill', { color: colorLabels[color] })}
            pressed={fill === color}
            disabled={fillDisabled}
            onClick={() => run(colorOps(items, color))}
          >
            <span className={`size-4 rounded-full border border-border ${FILL_SWATCH[color]}`} />
          </BarButton>
        ))}
        {strokeShown ? (
          <>
            <Separator orientation="vertical" className="mx-0.5 h-5" />
            {CANVAS_COLORS.map((color) => (
              <BarButton
                key={color}
                label={t('canvas.properties.stroke', '{{color}} stroke', {
                  color: colorLabels[color]
                })}
                pressed={stroke === color}
                disabled={strokeDisabled}
                onClick={() => run(strokeOps(items, color))}
              >
                <span className={`size-4 rounded-full border-2 ${STROKE_SWATCH[color]}`} />
              </BarButton>
            ))}
          </>
        ) : null}
        {hasText ? (
          <>
            <Separator orientation="vertical" className="mx-0.5 h-5" />
            <BarButton
              icon={Minus}
              label={t('canvas.properties.smaller', 'Smaller text')}
              disabled={fontDisabled}
              onClick={() => run(fontSizeStepOps(items, -FONT_STEP))}
            />
            <BarButton
              icon={Plus}
              label={t('canvas.properties.larger', 'Larger text')}
              disabled={fontDisabled}
              onClick={() => run(fontSizeStepOps(items, FONT_STEP))}
            />
          </>
        ) : null}
        <Separator orientation="vertical" className="mx-0.5 h-5" />
        {orderButtons.map(({ action, icon, label }) => (
          <BarButton
            key={action}
            icon={icon}
            label={label}
            disabled={orderDisabled}
            onClick={() => run(orderOps(items, board, action))}
          />
        ))}
        <Separator orientation="vertical" className="mx-0.5 h-5" />
        <BarButton
          icon={allLocked ? Lock : LockOpen}
          label={
            allLocked
              ? t('canvas.properties.unlock', 'Unlock')
              : t('canvas.properties.lock', 'Lock')
          }
          pressed={allLocked}
          onClick={() => run(lockOps(items))}
        />
      </div>
    </div>
  )
}

/** Contextual controls above the selected whiteboard items. Hidden while one is being edited. */
export function CanvasPropertiesBar({
  boardId,
  root
}: {
  boardId: string
  root: React.RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const [selectedKey, setSelectedKey] = React.useState('')
  const onSelectionChange = React.useCallback(({ nodes }: OnSelectionChangeParams) => {
    setSelectedKey(nodes.map((node) => node.id).join('\n'))
  }, [])
  useOnSelectionChange({ onChange: onSelectionChange })
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const drafts = useNoteDraftStore((s) => s.draftsByBoardId[boardId])
  const selected = React.useMemo(() => new Set(selectedKey.split('\n')), [selectedKey])
  const items = React.useMemo(
    () =>
      board
        ? board.items.filter(
            (item) =>
              selected.has(item.id) &&
              (item.kind === 'note' ||
                item.kind === 'text' ||
                item.kind === 'shape' ||
                item.kind === 'frame')
          )
        : NO_ITEMS,
    [board, selected]
  )
  const ids = React.useMemo(() => items.map((item) => item.id), [items])
  // A locked item's retained draft is not an open editor: the bar stays so it can be unlocked.
  const editing = items.some((item) => drafts !== undefined && item.id in drafts && !item.locked)
  if (!board || editing || items.length === 0) {
    return null
  }
  return (
    <NodeToolbar nodeId={ids} isVisible position={Position.Top} offset={BAR_GAP}>
      <PropertiesBarContent boardId={boardId} items={items} board={board.items} root={root} />
    </NodeToolbar>
  )
}
