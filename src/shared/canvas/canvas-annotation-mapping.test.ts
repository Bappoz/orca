import { expect, it } from 'vitest'
import { formatBrowserAnnotationsAsMarkdown } from '../browser/annotations/browser-annotation-output'
import {
  annotationToCanvasPageRef,
  canvasAnnotationsMissingFromPins,
  canvasPinToAnnotation,
  reanchorCanvasPageRef
} from './canvas-annotation-mapping'
import type { CanvasBrowserItem, CanvasPageRef } from './canvas-model'

const snapshot = {
  assetId: 'a'.repeat(64),
  width: 640,
  height: 400,
  scrollX: 50,
  scrollY: 100,
  dpr: 2,
  capturedAt: Date.UTC(2026, 11, 4)
}
const rectPage = { x: 70, y: 140, width: 36, height: 20 }
const ref: CanvasPageRef = {
  itemId: 'browser',
  rectPage,
  rect: { x: 20, y: 40, w: 36, h: 20 },
  selector: '#heading',
  sourceFile: 'src/Page.tsx:42',
  intent: 'fix',
  priority: 'important',
  originId: 'note-1'
}

it('moves the pin into the snapshot pixel grid and restores page coordinates in the prompt', () => {
  const browser: Pick<CanvasBrowserItem, 'id' | 'page' | 'snapshot' | 'url' | 'title'> = {
    id: 'browser',
    page: { target: { kind: 'local' }, browserTabId: 'tab', worktreeId: 'workspace' },
    url: 'https://example.test/',
    title: 'Fixture',
    snapshot
  }
  const note = canvasPinToAnnotation(browser, {
    id: 'pin',
    createdAt: snapshot.capturedAt,
    pageRef: ref,
    thread: [
      { id: 'thread', author: { kind: 'user' }, createdAt: snapshot.capturedAt, body: 'Fix this' }
    ]
  })
  expect(note?.payload.target.rectPage).toEqual(rectPage)
  expect(formatBrowserAnnotationsAsMarkdown(note ? [note] : [])).toContain(
    '**Source:** src/Page.tsx:42'
  )
  expect(formatBrowserAnnotationsAsMarkdown(note ? [note] : [])).toContain(
    '**Selector:** `#heading`'
  )
  expect(note && annotationToCanvasPageRef(note, browser.id, snapshot).rect).toEqual({
    x: 40,
    y: 80,
    w: 72,
    h: 40
  })
  expect(note && annotationToCanvasPageRef(note, browser.id, { ...snapshot, dpr: 1 }).rect).toEqual(
    { x: 20, y: 40, w: 36, h: 20 }
  )
})

it('retains the last coordinates for missing elements and clears orphaned on a valid match', () => {
  const orphan = reanchorCanvasPageRef(ref, snapshot, null)
  expect(orphan).toEqual({ ...ref, orphaned: true })
  const moved = { x: 110, y: 130, width: 47, height: 20 }
  expect(reanchorCanvasPageRef(orphan, snapshot, moved)).toEqual({
    ...ref,
    rectPage: moved,
    rect: { x: 120, y: 60, w: 94, h: 40 }
  })
  expect(reanchorCanvasPageRef(ref, snapshot, { ...moved, x: 900 }).orphaned).toBe(true)
  expect(reanchorCanvasPageRef({ ...ref, selector: '' }, snapshot, moved).rect).toEqual(ref.rect)
})

it('keeps identical feedback from different annotations and skips edits to an imported annotation', () => {
  const browser: Pick<CanvasBrowserItem, 'id' | 'page' | 'snapshot' | 'url' | 'title'> = {
    id: 'browser',
    page: { target: { kind: 'local' }, browserTabId: 'tab', worktreeId: 'workspace' },
    url: 'https://example.test/',
    title: 'Fixture',
    snapshot
  }
  const note = canvasPinToAnnotation(browser, {
    id: 'note-1',
    createdAt: 10,
    pageRef: ref,
    thread: [{ id: 'thread', author: { kind: 'user' }, createdAt: 10, body: 'Fix this' }]
  })
  if (!note) {
    throw new Error('Missing fixture annotation')
  }
  const differentAnnotation = { ...note, id: 'note-2' }
  expect(
    canvasAnnotationsMissingFromPins(
      [{ ...note, comment: 'Edited' }, differentAnnotation],
      [{ pageRef: ref }]
    )
  ).toEqual([differentAnnotation])
})

it('omits the Selector line for area pins with an empty selector while keeping non-empty selectors unchanged', () => {
  const browser: Pick<CanvasBrowserItem, 'id' | 'page' | 'snapshot' | 'url' | 'title'> = {
    id: 'browser',
    page: { target: { kind: 'local' }, browserTabId: 'tab', worktreeId: 'workspace' },
    url: 'https://example.test/',
    title: 'Fixture',
    snapshot
  }
  const areaNote = canvasPinToAnnotation(browser, {
    id: 'area-pin',
    createdAt: snapshot.capturedAt,
    pageRef: { ...ref, selector: '', sourceFile: null },
    thread: [
      {
        id: 'thread',
        author: { kind: 'user' },
        createdAt: snapshot.capturedAt,
        body: 'Check this area'
      }
    ]
  })
  const selectorNote = canvasPinToAnnotation(browser, {
    id: 'selector-pin',
    createdAt: snapshot.capturedAt,
    pageRef: { ...ref, sourceFile: null },
    thread: [
      {
        id: 'thread',
        author: { kind: 'user' },
        createdAt: snapshot.capturedAt,
        body: 'Check this heading'
      }
    ]
  })
  if (!areaNote || !selectorNote) {
    throw new Error('Missing fixture annotation')
  }

  expect(formatBrowserAnnotationsAsMarkdown([areaNote])).toBe(
    [
      '## Design Feedback: /',
      '',
      '**URL:** https://example.test/',
      '',
      '### 1. ',
      '**Intent:** fix',
      '**Feedback:** Check this area'
    ].join('\n')
  )
  expect(formatBrowserAnnotationsAsMarkdown([selectorNote])).toBe(
    [
      '## Design Feedback: /',
      '',
      '**URL:** https://example.test/',
      '',
      '### 1. ',
      '**Intent:** fix',
      '**Selector:** `#heading`',
      '**Feedback:** Check this heading'
    ].join('\n')
  )
})
