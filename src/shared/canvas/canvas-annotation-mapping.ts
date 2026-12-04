import { browserPageAnnotationSchema } from '../browser/annotations/browser-page-annotation-schema'
import type { BrowserPageAnnotation } from '../browser/element-grab/browser-grab-types'
import type {
  CanvasBrowserItem,
  CanvasBrowserSnapshot,
  CanvasCommentItem,
  CanvasPageRef
} from './canvas-model'

type PageRect = CanvasPageRef['rectPage']
type SnapshotGrid = Pick<CanvasBrowserSnapshot, 'width' | 'height' | 'scrollX' | 'scrollY' | 'dpr'>

export function canvasPageRectToSnapshot(
  rectPage: PageRect,
  snapshot: SnapshotGrid
): CanvasPageRef['rect'] {
  return {
    x: (rectPage.x - snapshot.scrollX) * snapshot.dpr,
    y: (rectPage.y - snapshot.scrollY) * snapshot.dpr,
    w: Math.max(0, rectPage.width * snapshot.dpr),
    h: Math.max(0, rectPage.height * snapshot.dpr)
  }
}

export function canvasPinIntersectsSnapshot(
  rect: CanvasPageRef['rect'],
  snapshot: Pick<SnapshotGrid, 'width' | 'height'>
): boolean {
  return (
    rect.w > 0 &&
    rect.h > 0 &&
    rect.x < snapshot.width &&
    rect.y < snapshot.height &&
    rect.x + rect.w > 0 &&
    rect.y + rect.h > 0
  )
}

export function annotationToCanvasPageRef(
  note: BrowserPageAnnotation,
  itemId: string,
  snapshot: SnapshotGrid
): CanvasPageRef {
  const { rectPage, selector, sourceFile } = note.payload.target
  const rect = canvasPageRectToSnapshot(rectPage, snapshot)
  return {
    itemId,
    rect,
    rectPage,
    selector,
    sourceFile: sourceFile ?? null,
    intent: note.intent,
    priority: note.priority,
    originId: note.id,
    ...(canvasPinIntersectsSnapshot(rect, snapshot) ? {} : { orphaned: true })
  }
}

export function reanchorCanvasPageRef(
  ref: CanvasPageRef,
  snapshot: SnapshotGrid,
  match: PageRect | null
): CanvasPageRef {
  if (!ref.selector || !match) {
    return { ...ref, orphaned: true }
  }
  const { orphaned: _orphaned, ...rest } = ref
  const rect = canvasPageRectToSnapshot(match, snapshot)
  return {
    ...rest,
    rectPage: match,
    rect,
    ...(canvasPinIntersectsSnapshot(rect, snapshot) ? {} : { orphaned: true })
  }
}

export function canvasPinToAnnotation(
  browser: Pick<CanvasBrowserItem, 'id' | 'page' | 'snapshot' | 'url' | 'title'> | undefined,
  pin: Pick<CanvasCommentItem, 'id' | 'createdAt' | 'pageRef' | 'thread'>
): BrowserPageAnnotation | null {
  const ref = pin.pageRef
  if (!ref || (browser && ref.itemId !== browser.id) || !pin.thread[0]) {
    return null
  }
  const snapshot = browser?.snapshot
  const scrollX = snapshot?.scrollX ?? 0
  const scrollY = snapshot?.scrollY ?? 0
  const dpr = snapshot?.dpr ?? 1
  const timestamp = (value: number): string => new Date(Math.min(value, 8.64e15)).toISOString()
  const parsed = browserPageAnnotationSchema.safeParse({
    id: pin.id,
    browserPageId: browser?.page.browserTabId ?? '',
    comment: pin.thread[0].body,
    intent: ref.intent,
    priority: ref.priority,
    createdAt: timestamp(pin.createdAt),
    payload: {
      page: {
        sanitizedUrl: browser?.url ?? '',
        title: browser?.title ?? '',
        viewportWidth: (snapshot?.width ?? 0) / dpr,
        viewportHeight: (snapshot?.height ?? 0) / dpr,
        scrollX,
        scrollY,
        devicePixelRatio: dpr,
        capturedAt: timestamp(snapshot?.capturedAt ?? pin.createdAt)
      },
      target: {
        tagName: '',
        selector: ref.selector,
        sourceFile: ref.sourceFile,
        textSnippet: '',
        htmlSnippet: '',
        attributes: {},
        accessibility: { role: null, accessibleName: null, ariaLabel: null, ariaLabelledBy: null },
        rectPage: ref.rectPage,
        rectViewport: {
          ...ref.rectPage,
          x: ref.rectPage.x - scrollX,
          y: ref.rectPage.y - scrollY
        },
        computedStyles: {
          display: '',
          position: '',
          width: '',
          height: '',
          margin: '',
          padding: '',
          color: '',
          backgroundColor: '',
          border: '',
          borderRadius: '',
          fontFamily: '',
          fontSize: '',
          fontWeight: '',
          lineHeight: '',
          textAlign: '',
          zIndex: ''
        }
      },
      nearbyText: [],
      ancestorPath: [],
      screenshot: null
    }
  })
  return parsed.success ? parsed.data : null
}

export function canvasAnnotationsMissingFromPins(
  annotations: readonly BrowserPageAnnotation[],
  pins: readonly Pick<CanvasCommentItem, 'pageRef'>[]
): BrowserPageAnnotation[] {
  const origins = new Set(pins.map((pin) => pin.pageRef?.originId))
  return annotations.filter((annotation) => !origins.has(annotation.id))
}
