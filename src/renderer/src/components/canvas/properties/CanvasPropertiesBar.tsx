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
import { Separator } from '@/components/ui/separator'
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
import { availableBarHeight, availableBarWidth, placeBar } from './clamp-to-bounds'
import { usePropertiesBarFocus } from './use-properties-bar-focus'
import { useRovingToolbarFocus } from '../toolbar/use-roving-toolbar-focus'
import {
  applyPropertyOps,
  colorOps,
  fontSizeStepOps,
  lockOps,
  orderOps,
  hasColor,
  hasStroke,
  isWhiteboardItem,
  type ZOrderAction
} from './properties-bar-actions'

import { BrowserNodeActions } from '../browser/BrowserNodeActions'
import { PropertyButton } from './PropertyButton'
import { StrokeControls } from './StrokeControls'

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
  const [toolbar, setToolbar] = React.useState<HTMLDivElement | null>(null)
  const roving = useRovingToolbarFocus(toolbar)
  const returnFocus = usePropertiesBarFocus(root, toolbar)
  const [shift, setShift] = React.useState({ x: 0, y: 0 })
  const [limit, setLimit] = React.useState<{ width: number; height: number }>()
  const viewport = useViewport()
  const minimapOpen = useCanvasStore((state) => state.minimapOpen)
  const flow = useReactFlow()
  // Re-measured on every pan, zoom or selection change, so the bar never leaves the canvas.
  React.useLayoutEffect(() => {
    const bounds = root.current?.getBoundingClientRect()
    if (!element || !bounds) {
      return
    }
    const width = availableBarWidth(bounds, EDGE_MARGIN)
    const height = availableBarHeight(bounds, EDGE_MARGIN)
    // An unlaid-out canvas has no size to fit into.
    if (bounds.width > 0 && (width !== limit?.width || height !== limit.height)) {
      // The next pass measures the wrapped bar.
      setLimit({ width, height })
      return
    }
    const rect = element.getBoundingClientRect()
    const panels = root.current?.querySelectorAll(
      '.react-flow__panel[role="toolbar"], [data-canvas-zoom-controls], .react-flow__minimap'
    )
    const nodeIds = new Set(items.map((item) => item.id))
    const nodes = flow.getNodes().filter((node) => nodeIds.has(node.id))
    const box = flow.getNodesBounds(nodes)
    const topLeft = flow.flowToScreenPosition({ x: box.x, y: box.y })
    const bottomRight = flow.flowToScreenPosition({ x: box.x + box.width, y: box.y + box.height })
    const next = placeBar({
      bounds,
      avoid: Array.from(panels ?? [], (panel) => panel.getBoundingClientRect()),
      selection: { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y },
      size: { width: rect.width, height: rect.height },
      margin: EDGE_MARGIN,
      gap: BAR_GAP
    })
    if (next.x !== shift.x || next.y !== shift.y) {
      setShift(next)
    }
  }, [element, flow, items, limit, minimapOpen, root, shift.x, shift.y, viewport])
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
  const fillShown = items.some(hasColor)
  const strokeShown = items.some(hasStroke)
  const hasText = items.some((item) => item.kind === 'text')
  const fontDisabled = fontSizeStepOps(items, 0).length === 0
  const orderDisabled = items.every((item) => item.locked === true)
  const allLocked = items.every((item) => item.locked === true)
  const fill = sharedValue(items.filter(hasColor), fillOf)
  return (
    <div ref={setElement} className="w-max">
      <div
        ref={setToolbar}
        role="toolbar"
        aria-label={t('canvas.properties.label', 'Item properties')}
        className="scrollbar-sleek flex w-max flex-wrap items-center gap-0.5 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-sm"
        style={{
          maxWidth: limit?.width,
          maxHeight: limit?.height,
          transform: `translate(${shift.x}px, ${shift.y}px)`
        }}
        data-canvas-properties-bar=""
        onFocus={(event) => {
          roving.onFocus(event)
          returnFocus.onFocus(event)
        }}
        onKeyDown={(event) => {
          roving.onKeyDown(event)
          returnFocus.onKeyDown(event)
        }}
      >
        {items.length === 1 && items[0].kind === 'browser' ? (
          <BrowserNodeActions boardId={boardId} item={items[0]} />
        ) : null}
        {!allLocked ? (
          <>
            {fillShown
              ? CANVAS_COLORS.map((color) => (
                  <PropertyButton
                    key={color}
                    label={t('canvas.properties.fill', '{{color}} fill', {
                      color: colorLabels[color]
                    })}
                    pressed={fill === color}
                    disabled={fillDisabled}
                    onClick={() => run(colorOps(items, color))}
                  >
                    <span
                      className={`size-4 rounded-full border border-border ${FILL_SWATCH[color]}`}
                    />
                  </PropertyButton>
                ))
              : null}
            <StrokeControls
              items={items}
              colorLabels={colorLabels}
              leadingSeparator={fillShown}
              run={run}
            />
            {hasText ? (
              <>
                {fillShown || strokeShown ? (
                  <Separator orientation="vertical" className="mx-0.5 h-5" />
                ) : null}
                <PropertyButton
                  icon={Minus}
                  label={t('canvas.properties.smaller', 'Smaller text')}
                  disabled={fontDisabled}
                  onClick={() => run(fontSizeStepOps(items, -FONT_STEP))}
                />
                <PropertyButton
                  icon={Plus}
                  label={t('canvas.properties.larger', 'Larger text')}
                  disabled={fontDisabled}
                  onClick={() => run(fontSizeStepOps(items, FONT_STEP))}
                />
              </>
            ) : null}
            {fillShown || strokeShown || hasText ? (
              <Separator orientation="vertical" className="mx-0.5 h-5" />
            ) : null}
            {orderButtons.map(({ action, icon, label }) => (
              <PropertyButton
                key={action}
                icon={icon}
                label={label}
                disabled={orderDisabled}
                onClick={() => run(orderOps(items, board, action))}
              />
            ))}
            <Separator orientation="vertical" className="mx-0.5 h-5" />
          </>
        ) : null}
        <PropertyButton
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
        ? board.items.filter((item) => selected.has(item.id) && isWhiteboardItem(item))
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
