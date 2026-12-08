import React from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CommentMarkdownAsync } from '@/components/comment-markdown/comment-markdown-lazy'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from '../state/canvas-store'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { useCommentViewStore } from './comment-view-store'
import { changeComment, replyToComment } from './comment-actions'
import { AskedBotOpenChat } from './AskedBotOpenChat'
import { CommentTextArea } from './CommentTextArea'

export function CommentThreadPopover({
  boardId,
  itemId,
  children
}: {
  boardId: string
  itemId: string
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const titleId = React.useId()
  const [trigger, setTrigger] = React.useState<HTMLButtonElement | null>(null)
  const item = useCanvasStore((s) =>
    s.boardsById[boardId]?.items.find((entry) => entry.id === itemId)
  )
  const open = useCommentViewStore((s) => s.openByBoardId[boardId] === itemId)
  const pending = useCommentViewStore((s) => s.pending[JSON.stringify([boardId, itemId])] === true)
  const draft = useNoteDraftStore((s) => s.draftsByBoardId[boardId]?.[itemId])
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const deleteButton = React.useRef<HTMLButtonElement>(null)
  const restoreDeleteFocus = React.useRef(false)
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(root)
  const runAction = async (action: 'resolve' | 'reopen' | 'delete'): Promise<void> => {
    const surface = trigger?.closest<HTMLElement>('.react-flow')?.parentElement
    await changeComment(boardId, itemId, action)
    const current = useCanvasStore
      .getState()
      .boardsById[boardId]?.items.find((entry) => entry.id === itemId)
    if (
      !current ||
      (current.kind === 'comment' &&
        current.resolved &&
        !useCommentViewStore.getState().showResolved)
    ) {
      surface?.focus({ preventScroll: true })
    }
  }
  React.useEffect(() => {
    if (open && item?.kind === 'comment' && !item.locked) {
      useNoteDraftStore.getState().open(boardId, itemId, {
        field: 'reply',
        text: '',
        baseRev: item.rev,
        baseText: '',
        conflict: false,
        reviewed: null,
        saving: false
      })
    }
  }, [open, boardId, itemId, item])
  React.useLayoutEffect(() => {
    if (!confirmDelete && restoreDeleteFocus.current) {
      restoreDeleteFocus.current = false
      if (open) {
        ;(deleteButton.current ?? root)?.focus()
      }
    }
  }, [confirmDelete, open, root])
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        useCommentViewStore.getState().openThread(boardId, next ? itemId : null)
        restoreDeleteFocus.current = false
        setConfirmDelete(false)
      }}
    >
      <PopoverTrigger ref={setTrigger} asChild>
        {children}
      </PopoverTrigger>
      <PopoverContent
        ref={setRoot}
        data-canvas-node-controls
        aria-labelledby={titleId}
        align="start"
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        <div className="flex flex-col gap-3 p-3">
          <p id={titleId} className="text-sm font-medium">
            {t('canvas.comment.thread', 'Comment thread')}
          </p>
          {item?.kind === 'comment' ? (
            <>
              <div className="scrollbar-sleek max-h-64 overflow-auto">
                <ScrollArea>
                  <div className="flex flex-col gap-3">
                    {item.thread.map((entry) => (
                      <article key={entry.id} className="text-sm">
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>
                            {entry.author.kind === 'agent'
                              ? (entry.author.label ?? entry.author.id)
                              : entry.author.kind === 'user'
                                ? t('canvas.comment.user', 'User')
                                : t('canvas.comment.cli', 'CLI')}
                          </span>
                          <time dateTime={new Date(entry.createdAt).toISOString()}>
                            {new Date(entry.createdAt).toLocaleString(intlLocale)}
                          </time>
                        </div>
                        <CommentMarkdownAsync
                          content={entry.body}
                          variant="compact"
                          math={false}
                          renderMermaid={false}
                        />
                      </article>
                    ))}
                  </div>
                </ScrollArea>
              </div>
              <AskedBotOpenChat asked={item.askedBot} />
              {item.locked ? (
                <p className="text-xs text-muted-foreground">
                  {t('canvas.comment.locked', 'This thread is locked.')}
                </p>
              ) : (
                <>
                  <CommentTextArea
                    label={t('canvas.comment.reply', 'Reply')}
                    text={draft?.text ?? ''}
                    onChange={(text) =>
                      useNoteDraftStore.getState().patch(boardId, itemId, { text })
                    }
                    onSubmit={() => void replyToComment(boardId, itemId)}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void runAction(item.resolved ? 'reopen' : 'resolve')}
                    >
                      {item.resolved
                        ? t('canvas.comment.reopen', 'Reopen')
                        : t('canvas.comment.resolve', 'Resolve')}
                    </Button>
                    <Button
                      size="sm"
                      disabled={pending || !draft?.text.trim()}
                      onClick={() => void replyToComment(boardId, itemId)}
                    >
                      {t('canvas.comment.sendReply', 'Send reply')}
                    </Button>
                  </div>
                  {confirmDelete ? (
                    <div className="flex flex-col gap-2 border-t border-border pt-2">
                      <p className="text-xs text-muted-foreground">
                        {t(
                          'canvas.comment.deleteConfirm',
                          'Delete this thread? This cannot be undone.'
                        )}
                      </p>
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          autoFocus
                          disabled={pending}
                          onClick={() => {
                            restoreDeleteFocus.current = true
                            setConfirmDelete(false)
                          }}
                        >
                          {t('common.cancel', 'Cancel')}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={pending}
                          onClick={() => void runAction('delete')}
                        >
                          {t('canvas.comment.delete', 'Delete thread')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      ref={deleteButton}
                      size="sm"
                      variant="ghost-destructive"
                      disabled={pending}
                      onClick={() => setConfirmDelete(true)}
                    >
                      {t('canvas.comment.delete', 'Delete thread')}
                    </Button>
                  )}
                </>
              )}
            </>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
