import React from 'react'
import { NodeToolbar, Position, useOnSelectionChange, useReactFlow, type Node } from '@xyflow/react'
import { MessageCircleQuestion } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { AskBotPopover } from './AskBotPopover'
import { askSelectionOf, openCanvasAsk, useCanvasAskStore } from './canvas-ask-store'

function AskMenu(): React.JSX.Element | null {
  const t = useTranslate()
  const flow = useReactFlow()
  const menu = useCanvasAskStore((s) => s.menu)
  const [anchor, setAnchor] = React.useState<HTMLSpanElement | null>(null)
  // The right click landed on a React Flow node, so the trigger is handed the same point.
  React.useEffect(() => {
    if (menu) {
      anchor?.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: menu.at.x,
          clientY: menu.at.y
        })
      )
    }
  }, [anchor, menu])
  if (!menu) {
    return null
  }
  return (
    <ContextMenu
      onOpenChange={(open) => (open ? undefined : useCanvasAskStore.setState({ menu: null }))}
    >
      <ContextMenuTrigger asChild>
        <span ref={setAnchor} aria-hidden className="pointer-events-none fixed size-0" />
      </ContextMenuTrigger>
      <ContextMenuContent
        data-canvas-node-controls
        // The menu handing focus back would dismiss the popover it just opened.
        onCloseAutoFocus={(event) => {
          if (useCanvasAskStore.getState().request) {
            event.preventDefault()
          }
        }}
      >
        <ContextMenuItem onSelect={() => openCanvasAsk(menu.boardId, menu.nodes, flow)}>
          <MessageCircleQuestion />
          {t('canvas.ask.action', 'Ask bot')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Ask bot over any selection, live cards included, where the properties bar shows nothing. */
export function AskBotAction({ boardId }: { boardId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const flow = useReactFlow()
  const enabled = useBotsEnabled()
  const [selected, setSelected] = React.useState<Node[]>([])
  const onChange = React.useCallback(({ nodes }: { nodes: Node[] }) => setSelected(nodes), [])
  useOnSelectionChange({ onChange })
  if (!enabled) {
    return null
  }
  return (
    <>
      {/* Right: the properties bar owns the top and flips to the bottom. */}
      <NodeToolbar
        nodeId={selected.map((node) => node.id)}
        isVisible={askSelectionOf(boardId, selected, flow) !== null}
        position={Position.Right}
      >
        <Button size="xs" variant="outline" onClick={() => openCanvasAsk(boardId, selected, flow)}>
          <MessageCircleQuestion />
          {t('canvas.ask.action', 'Ask bot')}
        </Button>
      </NodeToolbar>
      <AskMenu />
      <AskBotPopover boardId={boardId} />
    </>
  )
}
