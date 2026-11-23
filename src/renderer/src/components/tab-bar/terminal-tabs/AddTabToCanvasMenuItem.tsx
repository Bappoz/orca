import React from 'react'
import { LayoutDashboard } from 'lucide-react'
import { toast } from 'sonner'
import {
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@/components/ui/context-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { useAppStore } from '../../../store/index'
import { listBoards } from '../../canvas/state/canvas-board-client'
import type { CanvasBoardSummary } from '../../../../../shared/canvas/canvas-ops'
import { placeCanvasPane } from '../../canvas/create/place-canvas-pane'
import { reportCanvasFailure, useCanvasStore } from '../../canvas/state/canvas-store'
import {
  isTerminalLeafId,
  makePaneKey
} from '../../../../../shared/workspace-layout/stable-pane-id'

/** Flow-space centre of the board's remembered view; the board's origin before it was ever shown. */
function boardDropPoint(boardId: string): { x: number; y: number } {
  const viewport = useCanvasStore.getState().viewportByBoardId[boardId]
  if (!viewport) {
    return { x: 0, y: 0 }
  }
  return {
    x: (window.innerWidth / 2 - viewport.x) / viewport.zoom,
    y: (window.innerHeight / 2 - viewport.y) / viewport.zoom
  }
}

async function addToBoard(boardId: string, tabId: string, worktreeId: string, paneKey: string) {
  try {
    const placed = await placeCanvasPane({
      boardId,
      ref: { target: { kind: 'local' }, worktreeId, tabId, paneKey },
      point: boardDropPoint(boardId)
    })
    if (placed === 'skipped') {
      toast.message(
        translate('canvas.addTab.alreadyThere', 'This terminal is already on the board.')
      )
    }
  } catch (error) {
    reportCanvasFailure(
      error,
      translate('canvas.addTab.failed', 'Could not add the terminal to the board.')
    )
  }
}

type BoardList =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; boards: CanvasBoardSummary[] }

/** Reads the host's boards each time the menu opens, so the list is neither empty after a restart nor stale. */
function useHostBoards(): BoardList {
  const [list, setList] = React.useState<BoardList>({ status: 'loading' })
  React.useEffect(() => {
    let cancelled = false
    listBoards().then(
      (boards) => !cancelled && setList({ status: 'ready', boards }),
      () => !cancelled && setList({ status: 'error' })
    )
    return () => {
      cancelled = true
    }
  }, [])
  return list
}

export function AddTabToCanvasMenuItem({
  tabId,
  worktreeId
}: {
  tabId: string
  worktreeId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const list = useHostBoards()
  const leafId = useAppStore((state) => state.terminalLayoutsByTabId[tabId]?.activeLeafId)
  const isRemote = useAppStore(
    (state) => runtimeEnvironmentIdOrLocalUnlessTwin(state, worktreeId) !== null
  )
  if (isRemote || list.status === 'error' || !leafId || !isTerminalLeafId(leafId)) {
    return null
  }
  const label = t('canvas.addTab.menu', 'Add to Canvas')
  if (list.status === 'loading') {
    return (
      <ContextMenuItem disabled>
        <LayoutDashboard className="size-3.5 shrink-0" />
        {label}
      </ContextMenuItem>
    )
  }
  const { boards } = list
  if (boards.length === 0) {
    return null
  }
  const paneKey = makePaneKey(tabId, leafId)
  if (boards.length === 1) {
    return (
      <ContextMenuItem onSelect={() => void addToBoard(boards[0].id, tabId, worktreeId, paneKey)}>
        <LayoutDashboard className="size-3.5 shrink-0" />
        {label}
      </ContextMenuItem>
    )
  }
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <LayoutDashboard className="size-3.5 shrink-0" />
        {label}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent>
        {boards.map((board) => (
          <ContextMenuItem
            key={board.id}
            onSelect={() => void addToBoard(board.id, tabId, worktreeId, paneKey)}
          >
            {board.name}
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
