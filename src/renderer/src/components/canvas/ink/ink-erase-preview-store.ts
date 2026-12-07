import { create } from 'zustand'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'

/** Board units, with the zoom so the ring keeps a one-pixel line. */
export type InkEraserRingState = { x: number; y: number; zoom: number }

/** Surviving fragments in a stroke's local coordinates while erasing or in flight; empty = erased whole. */
export type InkErasePreviewFragments = readonly (readonly CanvasInkPoint[])[]

/** Per-stroke live erase preview keyed by id, so untouched stroke nodes never re-render. */
export const useInkErasePreview = create<{
  previews: Readonly<Record<string, InkErasePreviewFragments>>
  ring: InkEraserRingState | null
}>()(() => ({ previews: {}, ring: null }))

export function setInkErasePreviews(
  updates: Readonly<Record<string, InkErasePreviewFragments>>
): void {
  if (Object.keys(updates).length === 0) {
    return
  }
  useInkErasePreview.setState((state) => ({
    previews: { ...state.previews, ...updates }
  }))
}

export function clearInkErasePreviews(ids: readonly string[]): void {
  if (ids.length === 0) {
    return
  }
  const gone = new Set(ids)
  useInkErasePreview.setState((state) => ({
    previews: Object.fromEntries(Object.entries(state.previews).filter(([id]) => !gone.has(id)))
  }))
}
