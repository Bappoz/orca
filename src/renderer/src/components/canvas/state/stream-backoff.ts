const RETRY_BASE_MS = 1_000
const RETRY_MAX_MS = 30_000

/** Delay before the next subscribe attempt after `failures` consecutive failures: 1 s doubling to 30 s. */
export function retryDelayMs(failures: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** failures, RETRY_MAX_MS)
}
