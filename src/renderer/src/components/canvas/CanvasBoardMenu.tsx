import React from 'react'
import { Copy, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from './state/canvas-store'

/** Rename starts inline in the tab; this menu only asks the tab to enter rename mode. */
export function CanvasBoardMenu({
  boardId,
  boardName,
  onRename
}: {
  boardId: string
  boardName: string
  onRename: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const duplicateBoard = useCanvasStore((s) => s.duplicateBoard)
  const deleteBoard = useCanvasStore((s) => s.deleteBoard)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t('canvas.board.menu', 'Board options')}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onRename}>
            <Pencil />
            {t('canvas.board.rename', 'Rename')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void duplicateBoard(boardId)}>
            <Copy />
            {t('canvas.board.duplicate', 'Duplicate')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmOpen(true)}>
            <Trash2 />
            {t('canvas.board.delete', 'Delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('canvas.board.deleteTitle', 'Delete “{{name}}”?', { name: boardName })}
            </DialogTitle>
            <DialogDescription>
              {t(
                'canvas.board.deleteDescription',
                'Notes, shapes and comments on this board are removed. Agents and terminals keep running.'
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              {t('canvas.common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmOpen(false)
                void deleteBoard(boardId)
              }}
            >
              {t('canvas.board.delete', 'Delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
