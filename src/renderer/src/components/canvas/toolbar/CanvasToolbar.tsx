import React from 'react'
import { BrowserCreatePopover } from '../browser/BrowserCreatePopover'
import {
  ArrowUpRight,
  Bot,
  BotMessageSquare,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  MessageSquare,
  MousePointer2,
  Pencil,
  Paperclip,
  Shapes,
  Square,
  SquareTerminal,
  StickyNote,
  Type,
  WandSparkles,
  X,
  type LucideIcon
} from 'lucide-react'
import { Panel, useReactFlow } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import type { KeybindingActionId } from '../../../../../shared/keybindings/types'
import { CANVAS_SHAPES } from '../../../../../shared/canvas/canvas-model'
import { useCanvasStore } from '../state/canvas-store'
import { useRovingToolbarFocus } from './use-roving-toolbar-focus'
import type { CanvasTool } from '../state/canvas-tools'
import type { CanvasShapeVariant } from '../whiteboard/place-whiteboard-item'
import { canvasCenterPoint } from './use-canvas-shortcuts'
import { openCanvasPrompt } from '../ask/canvas-ask-store'
import { CanvasViewOptionsMenu } from './CanvasViewOptionsMenu'
import { useCommentViewStore } from '../comments/comment-view-store'

type ToolbarItem =
  | { kind: 'tool'; tool: CanvasTool; icon: LucideIcon; actionId: KeybindingActionId }
  | {
      kind: 'create'
      id: 'agent' | 'terminal' | 'bot'
      icon: LucideIcon
      actionId: KeybindingActionId
    }
  | { kind: 'shape' }
  | { kind: 'ask'; id: string; icon: LucideIcon; actionId: KeybindingActionId }
  | { kind: 'separator'; id: string }

const ITEMS: readonly ToolbarItem[] = [
  { kind: 'tool', tool: 'select', icon: MousePointer2, actionId: 'canvas.tool.select' },
  { kind: 'tool', tool: 'hand', icon: Hand, actionId: 'canvas.tool.hand' },
  { kind: 'separator', id: 's1' },
  { kind: 'create', id: 'agent', icon: Bot, actionId: 'canvas.newAgent' },
  { kind: 'create', id: 'terminal', icon: SquareTerminal, actionId: 'canvas.newTerminal' },
  { kind: 'create', id: 'bot', icon: BotMessageSquare, actionId: 'canvas.newBot' },
  { kind: 'separator', id: 's2' },
  { kind: 'tool', tool: 'note', icon: StickyNote, actionId: 'canvas.tool.note' },
  { kind: 'tool', tool: 'text', icon: Type, actionId: 'canvas.tool.text' },
  { kind: 'shape' },
  { kind: 'tool', tool: 'pen', icon: Pencil, actionId: 'canvas.tool.pen' },
  { kind: 'tool', tool: 'eraser', icon: Eraser, actionId: 'canvas.tool.eraser' },
  { kind: 'tool', tool: 'arrow', icon: ArrowUpRight, actionId: 'canvas.tool.arrow' },
  { kind: 'tool', tool: 'frame', icon: Frame, actionId: 'canvas.tool.frame' },
  { kind: 'separator', id: 's3' },
  { kind: 'tool', tool: 'comment', icon: MessageSquare, actionId: 'canvas.tool.comment' },
  { kind: 'separator', id: 's4' },
  { kind: 'ask', id: 'askAi', icon: WandSparkles, actionId: 'canvas.askAi' }
]

function useItemLabel(id: string): string {
  const t = useTranslate()
  const labels: Record<string, string> = {
    select: t('canvas.tool.select', 'Select'),
    hand: t('canvas.tool.hand', 'Hand'),
    agent: t('canvas.tool.agent', 'New agent'),
    terminal: t('canvas.tool.terminal', 'Terminal'),
    bot: t('canvas.tool.bot', 'Add bot'),
    note: t('canvas.tool.note', 'Note'),
    text: t('canvas.tool.text', 'Text'),
    files: t('canvas.file.choose', 'Add files'),
    cancelFiles: t('canvas.file.cancelUpload', 'Cancel file upload'),
    shape: t('canvas.tool.shape', 'Shape'),
    pen: t('canvas.tool.pen', 'Pen'),
    eraser: t('canvas.tool.eraser', 'Eraser'),
    arrow: t('canvas.tool.arrow', 'Arrow'),
    frame: t('canvas.tool.frame', 'Frame'),
    comment: t('canvas.tool.comment', 'Comment'),
    askAi: t('canvas.tool.askAi', 'Ask AI')
  }
  return labels[id] ?? id
}

function ToolbarButton({
  id,
  icon: Icon,
  actionId,
  active,
  onClick,
  menu
}: {
  id: string
  icon: LucideIcon
  actionId?: KeybindingActionId
  active?: boolean
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  menu?: React.ReactNode
}): React.JSX.Element {
  const label = useItemLabel(id)
  const shortcut = useShortcutKeyDetails(actionId ?? 'canvas.tool.select')
  const button = (
    <Button
      size="icon-sm"
      variant={active ? 'secondary' : 'ghost'}
      aria-label={label}
      aria-pressed={menu ? undefined : active}
      onClick={onClick}
    >
      <Icon className="size-4" />
    </Button>
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          {menu ? <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger> : button}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span className="flex items-center gap-2">
          <span>{label}</span>
          {actionId && shortcut.keys.length > 0 ? (
            <ShortcutKeyCombo keys={shortcut.keys} size="compact" />
          ) : null}
        </span>
      </TooltipContent>
      {menu}
    </Tooltip>
  )
}

const SHAPE_ICONS: Record<CanvasShapeVariant, LucideIcon> = {
  rectangle: Square,
  ellipse: Circle,
  diamond: Diamond
}

function ShapeToolButton({ active }: { active: boolean }): React.JSX.Element {
  const t = useTranslate()
  const shapeVariant = useCanvasStore((s) => s.shapeVariant)
  const chooseShape = useCanvasStore((s) => s.chooseShape)
  const labels: Record<CanvasShapeVariant, string> = {
    rectangle: t('canvas.shape.rectangle', 'Rectangle'),
    ellipse: t('canvas.shape.ellipse', 'Ellipse'),
    diamond: t('canvas.shape.diamond', 'Diamond')
  }
  return (
    <DropdownMenu>
      <ToolbarButton
        id="shape"
        icon={Shapes}
        actionId="canvas.tool.shape"
        active={active}
        menu={
          <DropdownMenuContent side="bottom">
            <DropdownMenuRadioGroup value={shapeVariant}>
              {CANVAS_SHAPES.map((shape) => {
                const Icon = SHAPE_ICONS[shape]
                return (
                  <DropdownMenuRadioItem
                    key={shape}
                    value={shape}
                    onSelect={() => chooseShape(shape)}
                  >
                    <Icon className="size-4" />
                    {labels[shape]}
                  </DropdownMenuRadioItem>
                )
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        }
      />
    </DropdownMenu>
  )
}

export function CanvasToolbar({
  boardId,
  chooseFiles,
  cancelFiles
}: {
  boardId: string
  chooseFiles?: () => void
  cancelFiles?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const showResolved = useCommentViewStore((s) => s.showResolved)
  const activeTool = useCanvasStore((s) => s.activeTool)
  const setActiveTool = useCanvasStore((s) => s.setActiveTool)
  const requestCreate = useCanvasStore((s) => s.requestCreate)
  const flow = useReactFlow()
  const [toolbar, setToolbar] = React.useState<HTMLDivElement | null>(null)
  const roving = useRovingToolbarFocus(toolbar)
  return (
    <Panel
      ref={setToolbar}
      aria-label={t('canvas.tool.paletteLabel', 'Canvas tools')}
      {...roving}
      position="top-center"
      role="toolbar"
      // Wraps on a narrow canvas; w-max stops the centring `left: 50%` from halving the width.
      className="flex w-max max-w-[calc(100%-30px)] flex-wrap items-center justify-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-sm"
    >
      {ITEMS.map((item) =>
        item.kind === 'separator' ? (
          <Separator key={item.id} orientation="vertical" className="mx-0.5 h-5" />
        ) : item.kind === 'tool' ? (
          <ToolbarButton
            key={item.tool}
            id={item.tool}
            icon={item.icon}
            actionId={item.actionId}
            active={activeTool === item.tool}
            onClick={() => setActiveTool(item.tool)}
          />
        ) : item.kind === 'shape' ? (
          <ShapeToolButton key="shape" active={activeTool === 'shape'} />
        ) : item.kind === 'create' ? (
          <ToolbarButton
            key={item.id}
            id={item.id}
            icon={item.icon}
            actionId={item.actionId}
            onClick={(event) => {
              const canvas = event.currentTarget.closest('.react-flow')
              requestCreate(
                item.id,
                canvas ? canvasCenterPoint(canvas, flow) : flow.screenToFlowPosition({ x: 0, y: 0 })
              )
            }}
          />
        ) : (
          <ToolbarButton
            key={item.id}
            id={item.id}
            icon={item.icon}
            actionId={item.actionId}
            onClick={(event) => {
              const canvas = event.currentTarget.closest('.react-flow')
              const point = canvas
                ? canvasCenterPoint(canvas, flow)
                : flow.screenToFlowPosition({ x: 0, y: 0 })
              openCanvasPrompt(
                boardId,
                flow.getNodes().filter((n) => n.selected),
                flow,
                point
              )
            }}
          />
        )
      )}
      <BrowserCreatePopover />
      {cancelFiles ? (
        <ToolbarButton id="cancelFiles" icon={X} onClick={cancelFiles} />
      ) : chooseFiles ? (
        <ToolbarButton id="files" icon={Paperclip} onClick={chooseFiles} />
      ) : null}
      <Button
        size="sm"
        variant={showResolved ? 'secondary' : 'ghost'}
        aria-pressed={showResolved}
        onClick={() => useCommentViewStore.getState().toggleResolved()}
      >
        {t('canvas.comment.showResolved', 'Show resolved')}
      </Button>
      <CanvasViewOptionsMenu />
    </Panel>
  )
}
