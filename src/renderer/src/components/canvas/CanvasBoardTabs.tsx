import React from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from './state/canvas-store'
import { CanvasBoardMenu } from './CanvasBoardMenu'
import { useInlineRename } from './use-inline-rename'

const WHEEL_LINE_PX = 16

function isNewTabClick(event: React.MouseEvent): boolean {
  return event.metaKey || event.ctrlKey
}

function BoardSwitcher({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const t = useTranslate()
  const boards = useCanvasStore((s) => s.boards)
  const openBoard = useCanvasStore((s) => s.openBoard)
  const refreshBoards = useCanvasStore((s) => s.refreshBoards)
  return (
    // Boards an agent created through the CLI show up when the switcher opens.
    <DropdownMenu onOpenChange={(open) => open && void refreshBoards()}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost">
          {t('canvas.board.switcher', 'Boards')}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {boards.map((board) => (
          <DropdownMenuItem
            key={board.id}
            // Cmd/Ctrl-click keeps the current tab and opens the board beside it.
            onClick={(event) => openBoard(board.id, { newTab: isNewTabClick(event) })}
          >
            <span className="truncate">{board.name}</span>
          </DropdownMenuItem>
        ))}
        {boards.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onSelect={onCreate}>
          <Plus />
          {t('canvas.board.new', 'New board')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BoardTab({ boardId }: { boardId: string }): React.JSX.Element {
  const t = useTranslate()
  const name = useCanvasStore(
    (s) => s.boardsById[boardId]?.name ?? s.boards.find((board) => board.id === boardId)?.name ?? ''
  )
  const active = useCanvasStore((s) => s.activeBoardId === boardId)
  const openBoard = useCanvasStore((s) => s.openBoard)
  const closeBoard = useCanvasStore((s) => s.closeBoard)
  const renameBoard = useCanvasStore((s) => s.renameBoard)
  const rename = useInlineRename(name, (next) => void renameBoard(boardId, next))
  const { editing, draft } = rename
  const tab = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    if (active) {
      tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [active, name])

  return (
    <div
      ref={tab}
      role="tab"
      aria-selected={active}
      className={cn(
        'group flex h-7 max-w-56 shrink-0 items-center gap-1 rounded-md pl-2.5 pr-1 text-xs transition-colors',
        active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/50'
      )}
    >
      {editing ? (
        <input
          autoFocus
          value={draft}
          aria-label={t('canvas.board.nameLabel', 'Board name')}
          onChange={(event) => rename.setDraft(event.target.value)}
          onBlur={rename.onBlur}
          onKeyDown={(event) => {
            if (!isImeOwnedKeyboardEvent(event)) {
              rename.onKey(event.key)
            }
          }}
          className="h-5 min-w-0 flex-1 rounded-sm bg-background px-1 text-xs outline-none ring-1 ring-ring"
        />
      ) : (
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left"
          onClick={() => openBoard(boardId)}
          onDoubleClick={rename.start}
        >
          {name}
        </button>
      )}
      {active && !editing ? (
        <CanvasBoardMenu boardId={boardId} boardName={name} onRename={rename.start} />
      ) : null}
      <span
        className={cn(
          'inline-flex',
          !active && 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
        )}
      >
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('canvas.board.closeTab', 'Close board tab')}
          onClick={() => closeBoard(boardId)}
        >
          <X />
        </Button>
      </span>
    </div>
  )
}

export function CanvasBoardTabs({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const t = useTranslate()
  const openBoardIds = useCanvasStore((s) => s.openBoardIds)
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
      <BoardSwitcher onCreate={onCreate} />
      <div
        role="tablist"
        // A visible scrollbar would grow the row; the wheel and keyboard focus still scroll it.
        className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto"
        onWheel={(event) => {
          if (event.deltaX === 0) {
            const strip = event.currentTarget
            // Some wheels report lines or pages instead of pixels.
            const unit =
              event.deltaMode === WheelEvent.DOM_DELTA_LINE
                ? WHEEL_LINE_PX
                : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                  ? strip.clientWidth
                  : 1
            strip.scrollLeft += event.deltaY * unit
          }
        }}
      >
        {openBoardIds.map((boardId) => (
          <BoardTab key={boardId} boardId={boardId} />
        ))}
      </div>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('canvas.board.new', 'New board')}
        onClick={onCreate}
      >
        <Plus />
      </Button>
    </div>
  )
}
