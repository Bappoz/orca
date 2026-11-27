import React from 'react'
import { INK_ERASE_RADIUS_SCREEN_PX } from './ink-erase-hit-test'
import { useInkErasePreview } from './ink-erase-preview-store'

/** The eraser's reach while pressed; rendered inside the viewport portal. */
export function InkEraserRing(): React.JSX.Element | null {
  const ring = useInkErasePreview((state) => state.ring)
  if (!ring) {
    return null
  }
  const radius = INK_ERASE_RADIUS_SCREEN_PX / ring.zoom
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute rounded-full border-muted-foreground"
      style={{
        left: ring.x - radius,
        top: ring.y - radius,
        width: radius * 2,
        height: radius * 2,
        borderStyle: 'solid',
        borderWidth: 1 / ring.zoom
      }}
    />
  )
}
