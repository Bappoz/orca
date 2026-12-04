import type {
  CanvasBrowserItem,
  CanvasBrowserSnapshot,
  CanvasCommentItem,
  CanvasItem,
  CanvasPageRef
} from '../../../shared/canvas/canvas-model'
import {
  canvasPageRectToSnapshot,
  canvasPinIntersectsSnapshot
} from '../../../shared/canvas/canvas-annotation-mapping'
import { redactCanvasBrowserText } from '../../../shared/canvas/canvas-browser-url-redaction'
import {
  canvasBrowserPins,
  sameCanvasBrowserPage,
  sameCanvasBrowserSource
} from '../../../shared/canvas/canvas-browser-source'
import { CanvasError } from './canvas-error'

export function redactCanvasPageRef(pageRef: CanvasPageRef | undefined): CanvasPageRef | undefined {
  if (!pageRef) {
    return undefined
  }
  return {
    ...pageRef,
    selector: redactCanvasBrowserText(pageRef.selector),
    sourceFile: pageRef.sourceFile === null ? null : redactCanvasBrowserText(pageRef.sourceFile)
  }
}

export function checkPinCreation(
  item: CanvasItem,
  items: ReadonlyMap<string, CanvasItem>,
  expectedSnapshot: string | null | undefined
): void {
  if (item.kind !== 'comment' || !item.pageRef) {
    return
  }
  const target = checkPinReference(item, items)
  if (expectedSnapshot === undefined) {
    throw new CanvasError('invalid_argument', 'Creating a browser pin requires expectedSnapshot.')
  }
  const originId = item.pageRef.originId
  if (
    target &&
    originId &&
    canvasBrowserPins(items.values(), target.id).some((pin) => pin.pageRef.originId === originId)
  ) {
    throw new CanvasError('stale_rev', 'This annotation is already pinned on the browser item.')
  }
  if ((target?.snapshot?.assetId ?? null) !== expectedSnapshot) {
    throw new CanvasError('stale_rev', 'The browser snapshot changed. Reread it and retry.')
  }
  requireCurrentPinGrid(item.pageRef, target?.snapshot)
}

function requireCurrentPinGrid(
  ref: CanvasPageRef,
  snapshot: CanvasBrowserSnapshot | null | undefined
): void {
  if (!snapshot || ref.orphaned) {
    return
  }
  const { x, y, w, h } = canvasPageRectToSnapshot(ref.rectPage, snapshot)
  const differences = [x - ref.rect.x, y - ref.rect.y, w - ref.rect.w, h - ref.rect.h]
  if (differences.some((delta) => !Number.isFinite(delta) || Math.abs(delta) > 0.01)) {
    throw new CanvasError(
      'stale_rev',
      'The browser snapshot coordinates changed. Reread it and retry.'
    )
  }
  if (!canvasPinIntersectsSnapshot(ref.rect, snapshot)) {
    throw new CanvasError(
      'invalid_argument',
      'A pin outside its browser snapshot must be orphaned.'
    )
  }
}

export function checkBrowserCreation(
  item: CanvasItem,
  items: ReadonlyMap<string, CanvasItem>,
  expectedAbsentPage: true | undefined
): void {
  if (
    expectedAbsentPage &&
    item.kind === 'browser' &&
    [...items.values()].some(
      (candidate) =>
        candidate.kind === 'browser' && sameCanvasBrowserPage(candidate.page, item.page)
    )
  ) {
    throw new CanvasError('stale_rev', 'This browser page is already on the board.')
  }
}

function checkPinReference(
  item: CanvasCommentItem,
  items: ReadonlyMap<string, CanvasItem>
): CanvasBrowserItem | null {
  const ref = item.pageRef
  if (!ref || (item.attachedTo === null && ref.orphaned === true)) {
    return null
  }
  const target = items.get(ref.itemId)
  if (item.attachedTo !== ref.itemId || target?.kind !== 'browser') {
    throw new CanvasError(
      'invalid_argument',
      'A browser pin must reference its attached browser item.'
    )
  }
  if (!target.snapshot && !ref.orphaned) {
    throw new CanvasError('invalid_argument', 'A pin without a browser snapshot must be orphaned.')
  }
  return target
}

export class CanvasBrowserWrites {
  private readonly snapshots = new Map<string, Set<string>>()
  private readonly reanchoredPins = new Set<string>()
  private readonly writtenRefs = new Set<string>()

  constructor(private readonly items: ReadonlyMap<string, CanvasItem>) {}

  update(
    before: CanvasItem,
    after: CanvasItem,
    expectedPins: string[] | undefined,
    writesSnapshot: boolean,
    writesPageRef: boolean
  ): void {
    if (before.kind === 'browser' && after.kind === 'browser') {
      if (!sameCanvasBrowserSource(before.page, after.page)) {
        throw new CanvasError(
          'invalid_argument',
          'Relinking a browser must use the same workspace and host.'
        )
      }
      if (writesSnapshot) {
        const required = canvasBrowserPins(this.items.values(), before.id).map((pin) => pin.id)
        if (!expectedPins) {
          throw new CanvasError(
            'invalid_argument',
            'Changing a browser snapshot requires expectedPins.'
          )
        }
        const expected = new Set(expectedPins)
        if (
          expected.size !== expectedPins.length ||
          expected.size !== required.length ||
          required.some((id) => !expected.has(id))
        ) {
          throw new CanvasError('stale_rev', 'The browser pin set changed. Reread it and retry.')
        }
        this.snapshots.set(before.id, expected)
      }
    }
    if (after.kind === 'comment' && writesPageRef && after.pageRef) {
      if (
        before.kind !== 'comment' ||
        !before.pageRef ||
        before.pageRef.itemId !== after.pageRef.itemId
      ) {
        throw new CanvasError(
          'invalid_argument',
          'Create a new pin to reference another browser item.'
        )
      }
      if (before.pageRef.originId !== after.pageRef.originId) {
        throw new CanvasError('invalid_argument', 'A browser pin keeps its annotation identity.')
      }
      this.writtenRefs.add(after.id)
      if (this.snapshots.get(after.pageRef.itemId)?.delete(after.id)) {
        this.reanchoredPins.add(after.id)
      }
    }
  }

  checkFinalState(touched: ReadonlySet<string>, removed: ReadonlySet<string>): void {
    if ([...removed].some((id) => this.reanchoredPins.has(id))) {
      throw new CanvasError('invalid_argument', 'A snapshot write preserves its reanchored pins.')
    }
    for (const [id, remaining] of this.snapshots) {
      if (remaining.size) {
        throw new CanvasError(
          'invalid_argument',
          `Snapshot ${id} requires reanchoring its pins in the same batch.`
        )
      }
    }
    for (const item of this.items.values()) {
      if (item.kind !== 'comment' || !item.pageRef) {
        continue
      }
      if (
        touched.has(item.id) ||
        removed.has(item.pageRef.itemId) ||
        this.snapshots.has(item.pageRef.itemId)
      ) {
        const page = checkPinReference(item, this.items)
        if (this.writtenRefs.has(item.id)) {
          requireCurrentPinGrid(item.pageRef, page?.snapshot)
        }
      }
    }
  }
}
