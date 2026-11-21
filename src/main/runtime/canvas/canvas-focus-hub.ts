import type { CanvasFocusRequest } from '../../../shared/canvas/canvas-ops'

type FocusListener = (request: CanvasFocusRequest) => void

/** Fan-out of `canvas.focus` to the windows streaming `canvas.focusSubscribe`; nothing is queued,
 *  so a request with no window listening is reported as delivered to none. */
export class CanvasFocusHub {
  private readonly listeners = new Set<FocusListener>()
  private seq = 0

  request(target: { boardId: string; nodeId: string | null }): number {
    const request = { ...target, seq: ++this.seq }
    for (const listener of this.listeners) {
      listener(request)
    }
    return this.listeners.size
  }

  subscribe(listener: FocusListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
