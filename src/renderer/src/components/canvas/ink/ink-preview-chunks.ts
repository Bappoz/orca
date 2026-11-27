import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'

const CHUNK_POINTS = 256
const JOIN_POINTS = 64

export class InkPreviewChunks {
  private source: CanvasInkPoint[] | null = null
  private complete = 0
  private chunks: CanvasInkPoint[][] = []

  update(points: CanvasInkPoint[]): CanvasInkPoint[][] {
    if (points !== this.source || points.length < this.complete) {
      this.source = points
      this.complete = 0
      this.chunks = []
    }
    while (points.length - this.complete > CHUNK_POINTS) {
      this.chunks.push(
        points.slice(Math.max(0, this.complete - JOIN_POINTS), this.complete + CHUNK_POINTS)
      )
      this.complete += CHUNK_POINTS
    }
    return points.length
      ? [...this.chunks, points.slice(Math.max(0, this.complete - JOIN_POINTS))]
      : []
  }
}
