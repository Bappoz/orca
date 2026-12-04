import React from 'react'
import { NodeToolbar, Position, useOnSelectionChange, useReactFlow, type Node } from '@xyflow/react'
import { MessageCircleQuestion } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { AskBotPopover } from './AskBotPopover'
import { askSelectionOf, openCanvasAsk, useCanvasAskStore } from './canvas-ask-store'

function AskMenu(): React.JSX.Element | null {
  const t = useTranslate()
  const flow = useReactFlow()
  const menu = useCanvasAskStore((s) => s.menu)
  if (!menu) {
    return null
  }
  return (
    <DropdownMenu
      open
      onOpenChange={(open) => (open ? undefined : useCanvasAskStore.setState({ menu: null }))}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none fixed size-px opacity-0"
          style={{ left: menu.at.x, top: menu.at.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" data-canvas-node-controls>
        <DropdownMenuItem onSelect={() => openCanvasAsk(menu.boardId, menu.nodes, flow)}>
          <MessageCircleQuestion />
          {t('canvas.ask.action', 'Ask bot')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
