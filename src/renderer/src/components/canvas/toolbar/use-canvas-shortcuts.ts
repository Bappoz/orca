import { useEffect, useRef, type RefObject } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { keybindingMatchesAction } from '../../../../../shared/keybindings/matching'
import type {
  KeybindingActionId,
  KeybindingOverrides
} from '../../../../../shared/keybindings/types'
import { useCanvasStore } from '../state/canvas-store'
import type { CanvasTool } from '../state/canvas-tools'
import { canvasShortcutAllowed } from './canvas-shortcut-policy'
import { openNodeDraft } from '../whiteboard/note-draft-store'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'
import { redoBoard, undoBoard } from '../undo/canvas-undo-actions'
import { useCanvasLivePane } from '../focus/canvas-live-pane'
import { canvasLiveKeyAction } from '../focus/canvas-live-keys'
import { useCanvasLiveFocus } from '../focus/use-canvas-live-focus'
import type { CanvasBrowserFocus } from '../focus/use-canvas-browser-focus'
import { openCanvasAsk, openCanvasPrompt } from '../ask/canvas-ask-store'
import { useCommentViewStore } from '../comments/comment-view-store'

const TOOL_ACTIONS: readonly (readonly [KeybindingActionId, CanvasTool])[] = [
  ['canvas.tool.select', 'select'],
  ['canvas.tool.hand', 'hand'],
  ['canvas.tool.note', 'note'],
  ['canvas.tool.text', 'text'],
  ['canvas.tool.shape', 'shape'],
  ['canvas.tool.pen', 'pen'],
  ['canvas.tool.eraser', 'eraser'],
  ['canvas.tool.arrow', 'arrow'],
  ['canvas.tool.frame', 'frame'],
  ['canvas.tool.comment', 'comment']
]

const COMMANDS = [
  'canvas.zoomIn',
  'canvas.zoomOut',
  'canvas.zoomReset',
  'canvas.zoomToFit',
  'canvas.toggleMinimap',
  'canvas.newAgent',
  'canvas.newTerminal',
  'canvas.newBot',
  'canvas.askAi',
  'canvas.askBot',
  'canvas.board.new',
  'canvas.board.next',
  'canvas.board.previous',
  'canvas.undo',
  'canvas.redo',
  'canvas.delete'
] as const satisfies readonly KeybindingActionId[]
type CanvasCommand = (typeof COMMANDS)[number]
type CanvasKeyAction =
  | { kind: 'tool'; tool: CanvasTool }
  | { kind: 'command'; command: CanvasCommand }
  | { kind: 'focusProperties' }

const REPEATABLE = new Set<CanvasCommand>(['canvas.zoomIn', 'canvas.zoomOut'])

function matchCanvasKey(
  event: KeyboardEvent,
  platform: NodeJS.Platform,
  keybindings: KeybindingOverrides
): CanvasKeyAction | null {
  const matches = (id: KeybindingActionId): boolean =>
    keybindingMatchesAction(id, event, platform, keybindings)
  const tool = TOOL_ACTIONS.find(([id]) => matches(id))?.[1]
  if (tool) {
    return { kind: 'tool', tool }
  }
  const command = COMMANDS.find(matches)
  if (command) {
    return { kind: 'command', command }
  }
  return matches('canvas.focusProperties') ? { kind: 'focusProperties' } : null
}

/** False when no bar is showing that can take focus. */
function focusPropertiesBar(root: HTMLElement): boolean {
  const stop = root.querySelector<HTMLElement>('[data-canvas-properties-bar] button[tabindex="0"]')
  stop?.focus()
  return stop !== null && document.activeElement === stop
}

/** Flow-space centre of the canvas element; where a create opens when no pointer was seen. */
export function canvasCenterPoint(
  element: Element,
  flow: Pick<ReturnType<typeof useReactFlow>, 'screenToFlowPosition'>
): { x: number; y: number } {
  const rect = element.getBoundingClientRect()
  return flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
}

function stepBoard(direction: 1 | -1): void {
  const { openBoardIds, activeBoardId, openBoard } = useCanvasStore.getState()
  const index = activeBoardId ? openBoardIds.indexOf(activeBoardId) : -1
  const next = openBoardIds.at((index + direction) % openBoardIds.length)
  if (next && next !== activeBoardId) {
    openBoard(next)
  }
}

/** Canvas keys from the app keyboard router; `root` bounds where they count. */
export function useCanvasShortcuts(
  root: RefObject<HTMLElement | null>,
  boardId: string,
  browserFocus: CanvasBrowserFocus
): void {
  const flow = useReactFlow()
  const openLive = useCanvasLiveFocus(boardId)
  const t = useTranslate()
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const run = useLatestHandler((action: Exclude<CanvasKeyAction, { kind: 'focusProperties' }>) => {
    const store = useCanvasStore.getState()
    if (action.kind === 'tool') {
      store.setActiveTool(action.tool)
      return
    }
    const requestCreateAtPointer = (kind: 'agent' | 'terminal' | 'bot'): void => {
      const seen = pointer.current
      const node = root.current
      const point = seen
        ? flow.screenToFlowPosition(seen)
        : node
          ? canvasCenterPoint(node, flow)
          : { x: 0, y: 0 }
      store.requestCreate(kind, point)
    }
    const commands: Record<CanvasCommand, () => void> = {
      'canvas.zoomIn': () => void flow.zoomIn(),
      'canvas.zoomOut': () => void flow.zoomOut(),
      'canvas.zoomReset': () => void flow.zoomTo(1),
      'canvas.zoomToFit': () => void flow.fitView(),
      'canvas.toggleMinimap': store.toggleMinimap,
      'canvas.newAgent': () => requestCreateAtPointer('agent'),
      'canvas.newTerminal': () => requestCreateAtPointer('terminal'),
      'canvas.newBot': () => requestCreateAtPointer('bot'),
      'canvas.askAi': () => {
        const node = root.current
        openCanvasPrompt(
          boardId,
          flow.getNodes().filter((n) => n.selected),
          flow,
          node ? canvasCenterPoint(node, flow) : { x: 0, y: 0 }
        )
      },
      'canvas.askBot': () =>
        openCanvasAsk(
          boardId,
          flow.getNodes().filter((node) => node.selected),
          flow
        ),
      'canvas.board.new': () =>
        void store.createBoard(t('canvas.board.untitled', 'Untitled board')),
      'canvas.board.next': () => stepBoard(1),
      'canvas.board.previous': () => stepBoard(-1),
      'canvas.undo': () => void undoBoard(boardId, flow.getNodes()),
      'canvas.redo': () => void redoBoard(boardId, flow.getNodes()),
      'canvas.delete': () => {
        // The deleted node held focus; keep the surface focused so Mod+Z needs no click.
        root.current?.focus()
        void deleteWhiteboardSelection(
          boardId,
          flow
            .getNodes()
            .filter((node) => node.selected)
            .map((node) => node.id),
          flow.getNodes()
        )
      }
    }
    commands[action.command]()
  })

  useEffect(() => {
    const node = root.current
    const onPointerMove = (event: PointerEvent): void => {
      pointer.current = { x: event.clientX, y: event.clientY }
    }
    node?.addEventListener('pointermove', onPointerMove)
    return () => node?.removeEventListener('pointermove', onPointerMove)
  }, [root])

  useEffect(() => {
    const platform = getShortcutPlatform()
    const onKeyDown = (event: KeyboardEvent): void => {
      const node = root.current
      if (!node || !canvasShortcutAllowed(event, node)) {
        return
      }
      // Escape in the properties bar only returns focus; capture would otherwise act on it first.
      if (
        event.key === 'Escape' &&
        event.target instanceof Element &&
        event.target.closest('[data-canvas-properties-bar]')
      ) {
        return
      }
      if (
        event.key === 'Escape' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        browserFocus.cancel()
      ) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (
        event.key === 'Escape' &&
        !event.repeat &&
        useCanvasStore.getState().activeTool === 'comment'
      ) {
        event.preventDefault()
        useCommentViewStore.getState().setComposer(boardId, null)
        useCanvasStore.getState().setActiveTool('select')
        return
      }
      const selected = flow.getNodes().filter((entry) => entry.selected)
      const control =
        event.target instanceof Element && event.target.closest('button, a, [role="button"]')
      if (
        event.key === 'Enter' &&
        !control &&
        !event.repeat &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        selected.length === 1 &&
        selected[0].data?.kind === 'comment'
      ) {
        event.preventDefault()
        useCommentViewStore.getState().openThread(boardId, selected[0].id)
        return
      }
      // Enter and Esc are fixed Focus keys, not catalog actions: the canvas scope has no
      // Enter/Esc entries, and rebinding Esc would collide with the terminal's interrupt.
      const live = canvasLiveKeyAction(
        event,
        flow.getNodes().filter((node) => node.selected),
        useCanvasLivePane.getState().live
      )
      if (live) {
        event.preventDefault()
        event.stopPropagation()
        if (live.kind === 'close') {
          useCanvasLivePane.getState().close()
        } else if (!event.repeat && live.kind === 'edit') {
          const target = flow.getNodes().find((candidate) => candidate.id === live.nodeId)
          if (target) {
            openNodeDraft(boardId, target)
          }
        } else if (!event.repeat && live.kind === 'browser') {
          browserFocus.open(live.nodeId)
        } else if (!event.repeat) {
          browserFocus.cancel()
          openLive(live.nodeId)
        }
        return
      }
      const action = matchCanvasKey(event, platform, useAppStore.getState().keybindings)
      if (!action) {
        return
      }
      if (action.kind === 'focusProperties') {
        // An open live card keeps this key even on its own buttons.
        const liveNodeId = useCanvasLivePane.getState().live?.nodeId
        const inLiveCard =
          liveNodeId !== undefined &&
          event.target instanceof Element &&
          event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id === liveNodeId
        // Without a bar to focus, the key stays with whatever has it.
        if (!inLiveCard && focusPropertiesBar(node)) {
          event.preventDefault()
          event.stopPropagation()
        }
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat || (action.kind === 'command' && REPEATABLE.has(action.command))) {
        run(action)
      }
    }
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [boardId, browserFocus, flow, openLive, root, run])
}
