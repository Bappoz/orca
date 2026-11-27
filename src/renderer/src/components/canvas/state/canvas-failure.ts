import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { BoardClosedError } from '../undo/board-write-queue'

export function errorCode(error: unknown): string | null {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null
}

export function reportCanvasFailure(error: unknown, failedMessage: string): void {
  if (error instanceof BoardClosedError) {
    return
  }
  if (errorCode(error) === 'stale_rev') {
    toast.error(
      translate(
        'canvas.toast.staleRev',
        'This board changed in the meantime. Check it and try again.'
      )
    )
    return
  }
  toast.error(failedMessage, { description: error instanceof Error ? error.message : undefined })
}
