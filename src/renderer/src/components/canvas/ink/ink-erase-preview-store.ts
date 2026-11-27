import { create } from 'zustand'

/** Board units, with the zoom so the ring keeps a one-pixel line. */
export type InkEraserRingState = { x: number; y: number; zoom: number }

/** Strokes dimmed by the eraser (drag in progress or delete in flight). Per id, so only those
 *  stroke nodes re-render. */
export const useInkErasePreview = create<{
  marked: Readonly<Record<string, true>>
  ring: InkEraserRingState | null
}>()(() => ({ marked: {}, ring: null }))

export function markErasedStrokes(ids: readonly string[]): void {
  useInkErasePreview.setState((state) => ({
    marked: { ...state.marked, ...Object.fromEntries(ids.map((id) => [id, true as const])) }
  }))
}

export function unmarkErasedStrokes(ids: readonly string[]): void {
  if (ids.length === 0) {
    return
  }
  const gone = new Set(ids)
  useInkErasePreview.setState((state) => ({
    marked: Object.fromEntries(Object.entries(state.marked).filter(([id]) => !gone.has(id)))
  }))
}
