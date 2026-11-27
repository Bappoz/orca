import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'

export class InkSampleBuffer {
  points: CanvasInkPoint[] = []
  private lastScreen: { x: number; y: number } | null = null
  constructor(private readonly pen: boolean) {}

  add(
    sample: { clientX: number; clientY: number; pressure: number },
    point: { x: number; y: number },
    force = false
  ): void {
    const distance = this.lastScreen
      ? Math.hypot(sample.clientX - this.lastScreen.x, sample.clientY - this.lastScreen.y)
      : Infinity
    if (distance === 0 || (!force && distance < 0.5)) {
      return
    }
    if (this.points.length >= 20000) {
      this.points = this.points.filter(
        (_point, index) => index % 2 === 0 || index === this.points.length - 1
      )
    }
    const pressure =
      force && sample.pressure === 0 ? (this.points.at(-1)?.[2] ?? 0) : sample.pressure
    this.points.push(this.pen ? [point.x, point.y, pressure] : [point.x, point.y])
    this.lastScreen = { x: sample.clientX, y: sample.clientY }
  }
}
