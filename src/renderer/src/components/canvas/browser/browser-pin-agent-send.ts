import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { deriveRunningAgentSendTargets } from '@/lib/agent-session/messaging/running-agent-targets'
import { translate } from '@/i18n/i18n'
import type {
  CanvasBoard,
  CanvasBrowserItem,
  CanvasCommentItem
} from '../../../../../shared/canvas/canvas-model'
import { canvasPinToAnnotation } from '../../../../../shared/canvas/canvas-annotation-mapping'
import { formatBrowserAnnotationsAsMarkdown } from '../../../../../shared/browser/annotations/browser-annotation-output'
import { sameCanvasBrowserPage } from '../../../../../shared/canvas/canvas-browser-source'
import { useCanvasStore } from '../state/canvas-store'
import { readBrowserBoard } from './canvas-browser-writes'
import { cropBrowserPin, readBrowserThumbnail, uploadBrowserPinCrop } from './browser-pin-crop'

export function openBrowserPinAgentSend(
  boardId: string,
  browser: CanvasBrowserItem,
  pins: CanvasCommentItem[]
): void {
  const notes = pins.flatMap((pin) => canvasPinToAnnotation(browser, pin) ?? [])
  if (!notes.length) {
    return
  }
  const snapshot = browser.snapshot
  const worktreeId = browser.page.worktreeId
  const sameSelection = (board: CanvasBoard | undefined): boolean => {
    const item = board?.items.find((entry) => entry.id === browser.id)
    return (
      item?.kind === 'browser' &&
      item.snapshot?.assetId === snapshot?.assetId &&
      item.snapshot?.capturedAt === snapshot?.capturedAt &&
      sameCanvasBrowserPage(item.page, browser.page) &&
      pins.every((pin) =>
        board?.items.some((entry) => entry.id === pin.id && entry.rev === pin.rev)
      )
    )
  }
  const state = useAppStore.getState()
  if (
    !deriveRunningAgentSendTargets(state, worktreeId).some((target) => target.status === 'eligible')
  ) {
    toast.info(translate('canvas.browser.noAgentTargets', 'No running agent in this workspace'))
    return
  }
  state.setSidebarOpen(true)
  state.openAgentSendPopoverTargetMode({
    id: `canvas-annotations:${boardId}:${browser.id}`,
    source: 'canvas-annotations',
    worktreeId,
    prompt: formatBrowserAnnotationsAsMarkdown(notes),
    label: translate('canvas.browser.annotationLabel', 'Canvas pins'),
    launchSource: 'notes_send',
    canSendPrompt: () => {
      const canvas = useCanvasStore.getState()
      return canvas.activeBoardId === boardId && sameSelection(canvas.boardsById[boardId])
    },
    preparePrompt: async (destination, isCurrent) => {
      const before = await readBrowserBoard(boardId)
      if (!isCurrent() || !sameSelection(before.board)) {
        return null
      }
      const thumbnail = snapshot
        ? await readBrowserThumbnail(boardId, browser.id).catch(() => null)
        : null
      let missing = false
      const prepared: typeof notes = []
      for (const note of notes) {
        if (!isCurrent()) {
          return null
        }
        const ref = pins.find((pin) => pin.id === note.id)?.pageRef
        const crop = thumbnail && snapshot && ref ? cropBrowserPin(thumbnail, snapshot, ref) : null
        const path = crop
          ? await uploadBrowserPinCrop(worktreeId, destination, crop).catch(() => null)
          : null
        missing ||= !path
        prepared.push(path ? { ...note, imagePaths: [path] } : note)
      }
      const after = await readBrowserBoard(boardId)
      if (!isCurrent() || before.runtimeId !== after.runtimeId || !sameSelection(after.board)) {
        return null
      }
      if (missing) {
        toast.info(
          translate(
            'canvas.browser.cropUnavailable',
            'Snapshot crop unavailable for one or more pins.'
          )
        )
      }
      return formatBrowserAnnotationsAsMarkdown(prepared)
    }
  })
}
