import { formatBrowserAnnotationsAsMarkdown } from '../browser/annotations/browser-annotation-output'
import { canvasPinToAnnotation } from './canvas-annotation-mapping'
import { escapeCanvasText } from './canvas-board-summary-text'
import { redactCanvasBrowserText, redactCanvasBrowserUrl } from './canvas-browser-url-redaction'
import type { CanvasItem } from './canvas-model'

export function formatCanvasAskBrowserPins(
  items: readonly CanvasItem[],
  selected: ReadonlySet<string>,
  maxChars: number
): string {
  const byId = new Map(items.map((item) => [item.id, item]))
  const sections: string[] = []
  let length = 0
  for (const pin of items) {
    if (pin.kind !== 'comment' || !pin.pageRef || !selected.has(pin.id)) {
      continue
    }
    const candidate = byId.get(pin.pageRef.itemId)
    const browser = candidate?.kind === 'browser' ? candidate : undefined
    const annotation = canvasPinToAnnotation(browser, pin)
    if (!annotation) {
      continue
    }
    annotation.payload.page.sanitizedUrl = redactCanvasBrowserUrl(
      annotation.payload.page.sanitizedUrl
    ).slice(0, maxChars)
    const { target } = annotation.payload
    target.selector = redactCanvasBrowserText(target.selector).slice(0, maxChars)
    target.sourceFile = target.sourceFile
      ? redactCanvasBrowserText(target.sourceFile).slice(0, maxChars)
      : null
    const title = browser ? redactCanvasBrowserText(browser.title).slice(0, maxChars) : ''
    const context = browser
      ? `Browser: ${title || annotation.payload.page.sanitizedUrl}`
      : 'Browser source unavailable'
    const markdown = formatBrowserAnnotationsAsMarkdown([annotation])
    const section = [context, ...markdown.split('\n')].map(escapeCanvasText).join('\n')
    sections.push(section)
    length += section.length + 2
    if (length > maxChars) {
      break
    }
  }
  return sections.join('\n\n')
}
