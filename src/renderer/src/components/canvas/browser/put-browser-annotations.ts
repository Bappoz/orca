import { isNoteInFlight } from '@/components/notes/delivery/notes-send-in-flight'
import type { BrowserPageAnnotation } from '../../../../../shared/browser/element-grab/browser-grab-types'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBrowserItem,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import {
  annotationToCanvasPageRef,
  canvasAnnotationsMissingFromPins
} from '../../../../../shared/canvas/canvas-annotation-mapping'
import {
  canvasBrowserPins,
  sameCanvasBrowserPage
} from '../../../../../shared/canvas/canvas-browser-source'
import { redactCanvasBrowserUrl } from '../../../../../shared/canvas/canvas-browser-url-redaction'
import { captureCanvasSnapshot } from './canvas-snapshot-capture'
import {
  isBrowserConflict,
  readBrowserBoard,
  refreshCanvasSnapshot,
  uploadBrowserSnapshot,
  writeBrowserOps
} from './canvas-browser-writes'

type PutResult = { placed: number; missing: number; skipped: number }

export async function putBrowserAnnotationsOnCanvas(
  boardId: string,
  link: CanvasBrowserItem['page'],
  annotations: readonly BrowserPageAnnotation[],
  signal: AbortSignal
): Promise<PutResult> {
  const available = annotations.filter((note) => !isNoteInFlight(note))
  let captured = false
  for (let attempt = 0; attempt < 2; attempt++) {
    const isLinkedBrowser = (item: CanvasItem): item is CanvasBrowserItem =>
      item.kind === 'browser' && sameCanvasBrowserPage(item.page, link)
    let { board, runtimeId } = await readBrowserBoard(boardId, signal)
    let browser = board.items.find(isLinkedBrowser)
    let remaining = canvasAnnotationsMissingFromPins(
      available,
      browser ? canvasBrowserPins(board.items, browser.id) : []
    )
    if (!remaining.length) {
      return { placed: 0, missing: 0, skipped: available.length }
    }
    try {
      if (!browser) {
        const capture = await captureCanvasSnapshot(link, [], signal)
        const snapshot = await uploadBrowserSnapshot(boardId, runtimeId, capture, signal)
        const receipt = await writeBrowserOps(
          boardId,
          runtimeId,
          [
            {
              op: 'create',
              expectedAbsentPage: true,
              item: {
                kind: 'browser',
                page: link,
                url: capture.url,
                title: capture.title,
                snapshot,
                ...(board.items.length ? {} : { x: 72, y: 100 })
              }
            }
          ],
          signal
        )
        browser = receipt.upserted.find((item) => item.kind === 'browser')
        captured = true
      } else if (!captured) {
        await refreshCanvasSnapshot(boardId, browser, signal)
        const fresh = await readBrowserBoard(boardId, signal)
        board = fresh.board
        runtimeId = fresh.runtimeId
        browser = board.items.find(isLinkedBrowser)
        remaining = canvasAnnotationsMissingFromPins(
          available,
          browser ? canvasBrowserPins(board.items, browser.id) : []
        )
        captured = true
        if (!remaining.length) {
          return { placed: 0, missing: 0, skipped: available.length }
        }
      }
      if (!browser?.snapshot) {
        return {
          placed: 0,
          missing: remaining.length,
          skipped: available.length - remaining.length
        }
      }
      const { snapshot, id, url } = browser
      const ops = remaining.slice(0, CANVAS_MAX_OPS_PER_APPLY).map((annotation): CanvasOp => {
        const pageRef = annotationToCanvasPageRef(annotation, id, snapshot)
        if (redactCanvasBrowserUrl(annotation.payload.page.sanitizedUrl) !== url) {
          pageRef.orphaned = true
        }
        return {
          op: 'create',
          expectedSnapshot: snapshot.assetId,
          item: { kind: 'comment', pageRef, attachedTo: id, body: annotation.comment }
        }
      })
      const result = await writeBrowserOps(boardId, runtimeId, ops, signal)
      const placed = result.upserted.filter((item) => item.kind === 'comment').length
      return {
        placed,
        missing: remaining.length - placed,
        skipped: available.length - remaining.length
      }
    } catch (error) {
      if (!attempt && isBrowserConflict(error)) {
        continue
      }
      if (!captured || signal.aborted) {
        throw error
      }
      return { placed: 0, missing: remaining.length, skipped: available.length - remaining.length }
    }
  }
  return { placed: 0, missing: available.length, skipped: 0 }
}
