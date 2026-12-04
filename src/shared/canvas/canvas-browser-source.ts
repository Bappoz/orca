import type {
  CanvasBrowserItem,
  CanvasCommentItem,
  CanvasItem,
  CanvasPageRef
} from './canvas-model'

type BrowserPage = CanvasBrowserItem['page']
type BrowserPin = CanvasCommentItem & { pageRef: CanvasPageRef }

export function sameCanvasBrowserSource(a: BrowserPage, b: BrowserPage): boolean {
  return (
    a.worktreeId === b.worktreeId &&
    a.target.kind === b.target.kind &&
    (a.target.kind === 'local' ||
      (b.target.kind === 'environment' && a.target.environmentId === b.target.environmentId))
  )
}

export function sameCanvasBrowserPage(a: BrowserPage, b: BrowserPage): boolean {
  return a.browserTabId === b.browserTabId && sameCanvasBrowserSource(a, b)
}

export function canvasBrowserPins(items: Iterable<CanvasItem>, browserId: string): BrowserPin[] {
  const pins: BrowserPin[] = []
  for (const item of items) {
    if (
      item.kind === 'comment' &&
      item.attachedTo === browserId &&
      item.pageRef?.itemId === browserId
    ) {
      pins.push({ ...item, pageRef: item.pageRef })
    }
  }
  return pins
}

export function isBrowserPinDetach(patch: {
  attachedTo?: string | null
  pageRef?: CanvasPageRef
}): boolean {
  return patch.attachedTo === null && patch.pageRef?.orphaned === true
}
