// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

type IntervalArgs = { run: () => void; intervalMs: number }
const installed = vi.hoisted((): { args: IntervalArgs | null; stop: ReturnType<typeof vi.fn> } => ({
  args: null,
  stop: vi.fn()
}))
vi.mock('@/lib/window-activity/window-visibility-interval', () => ({
  installWindowVisibilityInterval: (args: IntervalArgs) => {
    installed.args = args
    return installed.stop
  }
}))

const { useMinuteClock } = await import('./use-minute-clock')

afterEach(cleanup)

describe('useMinuteClock', () => {
  // A fixed interval would keep ticking in a hidden window; the visibility interval pauses there.
  it('ticks once a minute through the visibility-aware interval and stops on unmount', () => {
    const { result, unmount } = renderHook(() => useMinuteClock())
    expect(installed.args?.intervalMs).toBe(60_000)
    const before = result.current
    vi.spyOn(Date, 'now').mockReturnValue(before + 60_000)
    act(() => installed.args?.run())
    expect(result.current).toBe(before + 60_000)
    unmount()
    expect(installed.stop).toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
