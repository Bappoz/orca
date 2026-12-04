import { z } from 'zod'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { decodeBase64Bytes } from '@/lib/base64-bytes'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type {
  BrowserEvalResult,
  BrowserScreenshotResult
} from '../../../../../shared/browser/runtime/runtime-browser-contracts'
import type {
  CanvasBrowserItem,
  CanvasBrowserSnapshot,
  CanvasPageRef
} from '../../../../../shared/canvas/canvas-model'
import { CLIPBOARD_IMAGE_MAX_PIXELS } from '../../../../../shared/clipboard/clipboard-image'
import { readPluginImageHeader } from '../../../../../shared/plugins/images/plugin-image-format'
import { canvasBrowserRpcTarget } from './canvas-browser-route'

const MAX_BYTES = 8 * 1024 * 1024
const MAX_SIDE = 8192
const pageRect = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative()
})
const viewportSample = z.object({
  timeOrigin: z.number(),
  url: z.string(),
  title: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  scrollX: z.number(),
  scrollY: z.number(),
  matches: z.array(pageRect.nullable())
})
type Sample = z.infer<typeof viewportSample>
export type CapturedSnapshot = {
  file: File
  url: string
  title: string
  image: Omit<CanvasBrowserSnapshot, 'assetId'>
  match: (selector: string) => CanvasPageRef['rectPage'] | null
}

function sampleExpression(selectors: string[]): string {
  return `JSON.stringify((() => {
    const x = window.scrollX, y = window.scrollY
    return {
      timeOrigin: performance.timeOrigin,
      url: location.href,
      title: document.title,
      width: window.innerWidth, height: window.innerHeight, scrollX: x, scrollY: y,
      matches: ${JSON.stringify(selectors)}.map(selector => {
        try {
          const rect = document.querySelector(selector)?.getBoundingClientRect()
          return rect ? { x: rect.x + x, y: rect.y + y, width: rect.width, height: rect.height } : null
        } catch { return null }
      })
    }
  })())`
}

function sameViewport(a: Sample, b: Sample): boolean {
  return (
    a.timeOrigin === b.timeOrigin &&
    a.url === b.url &&
    a.width === b.width &&
    a.height === b.height &&
    a.scrollX === b.scrollX &&
    a.scrollY === b.scrollY &&
    JSON.stringify(a.matches) === JSON.stringify(b.matches)
  )
}

async function decodeSnapshot(
  result: BrowserScreenshotResult,
  sample: Sample
): Promise<{ file: File; width: number; height: number; dpr: number }> {
  const tooLarge = () =>
    new Error(
      translate(
        'canvas.browser.snapshotBounds',
        'This screenshot exceeds the Canvas preview limits.'
      )
    )
  if (result.data.length > Math.ceil(MAX_BYTES / 3) * 4) {
    throw tooLarge()
  }
  const bytes = decodeBase64Bytes(result.data)
  if (bytes.byteLength > MAX_BYTES) {
    throw tooLarge()
  }
  const image = readPluginImageHeader(bytes, MAX_SIDE)
  if (
    typeof image === 'string' ||
    image.format !== 'png' ||
    image.width * image.height > CLIPBOARD_IMAGE_MAX_PIXELS
  ) {
    throw tooLarge()
  }
  const { width, height } = image
  const dpr = width / sample.width
  if (Math.abs(height - sample.height * dpr) > 1) {
    throw new Error(
      translate(
        'canvas.browser.snapshotScale',
        'The screenshot does not match the browser viewport.'
      )
    )
  }
  const file = new File([bytes], 'browser-snapshot.png', { type: 'image/png' })
  const decoded = await createImageBitmap(file)
  decoded.close()
  return { file, width, height, dpr }
}

export async function captureCanvasSnapshot(
  page: CanvasBrowserItem['page'],
  pinSelectors: readonly string[],
  signal: AbortSignal
): Promise<CapturedSnapshot> {
  const target = canvasBrowserRpcTarget(useAppStore.getState(), page)
  if (!target) {
    throw new Error(translate('canvas.browser.hostUnavailable', 'Browser host unavailable'))
  }
  const params = { worktree: `id:${page.worktreeId}`, page: page.browserTabId }
  const options = { signal, wake: true }
  const selectors = [...new Set(pinSelectors.filter(Boolean))]
  const expression = sampleExpression(selectors)
  const read = async () => {
    const { result } = await callRuntimeRpc<BrowserEvalResult>(
      target,
      'browser.eval',
      { ...params, expression },
      options
    )
    return viewportSample.parse(JSON.parse(result))
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted()
    const before = await read()
    const png = await callRuntimeRpc<BrowserScreenshotResult>(
      target,
      'browser.screenshot',
      { ...params, format: 'png' },
      options
    )
    const after = await read()
    if (!sameViewport(before, after)) {
      continue
    }
    const { file, ...size } = await decodeSnapshot(png, after)
    const matches = new Map(selectors.map((selector, index) => [selector, after.matches[index]]))
    return {
      file,
      url: after.url,
      title: after.title,
      match: (selector) => matches.get(selector) ?? null,
      image: { ...size, scrollX: after.scrollX, scrollY: after.scrollY, capturedAt: Date.now() }
    }
  }
  throw new Error(
    translate('canvas.browser.snapshotMoved', 'The browser page changed during the snapshot.')
  )
}
