import React from 'react'
import { Copy, Link, MoreHorizontal, Pencil, Trash2, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
import type { CanvasRunBinding } from '../../../../shared/canvas/canvas-model'
import { useTranslate } from '@/i18n/use-translate'
import { CanvasAttachRunDialog } from './CanvasAttachRunDialog'
import { detachRun, listLocalRuns } from './state/canvas-board-client'
import { reportCanvasFailure, useCanvasStore } from './state/canvas-store'

const NO_RUNS: CanvasRunBinding[] = []

/** Objectives label the Detach entries; a failed lookup falls back to the id. */
function useRunObjectives(active: boolean): Record<string, string> {
  const [objectives, setObjectives] = React.useState<Record<string, string>>({})
  React.useEffect(() => {
    if (!active) {
      return
    }
    void listLocalRuns().then(
      (runs) => setObjectives(Object.fromEntries(runs.map((run) => [run.id, run.objective]))),
      () => {}
    )
  }, [active])
  return objectives
}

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
  const runs = useCanvasStore((s) => s.boardsById[boardId]?.runs ?? NO_RUNS)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [attachOpen, setAttachOpen] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const objectives = useRunObjectives(menuOpen)
  // runDetach and the Attach list address the local host only; a remote binding of the same Run is not ours to touch.
  const boundRuns = React.useMemo(
    () => runs.filter((run) => run.state === 'bound' && run.target.kind === 'local'),
    [runs]
  )
  const boundIds = React.useMemo(() => new Set(boundRuns.map((run) => run.runId)), [boundRuns])
  return (
    <>
      <DropdownMenu onOpenChange={setMenuOpen}>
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
          <DropdownMenuItem onSelect={() => setAttachOpen(true)}>
            <Link />
            {t('canvas.board.attachRun', 'Attach Run…')}
          </DropdownMenuItem>
          {boundRuns.length > 0 ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Unlink />
                {t('canvas.board.detach', 'Detach')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-72">
                {boundRuns.map((run) => (
                  <DropdownMenuItem
                    key={run.runId}
                    onSelect={() =>
                      detachRun(boardId, run.runId).catch((error) =>
                        reportCanvasFailure(
                          error,
                          t('canvas.toast.detachFailed', 'Could not detach the Run.')
                        )
                      )
                    }
                  >
                    <span className="truncate">{objectives[run.runId] || run.runId}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmOpen(true)}>
            <Trash2 />
            {t('canvas.board.delete', 'Delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CanvasAttachRunDialog
        boardId={boardId}
        attachedRunIds={boundIds}
        open={attachOpen}
        onOpenChange={setAttachOpen}
      />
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
