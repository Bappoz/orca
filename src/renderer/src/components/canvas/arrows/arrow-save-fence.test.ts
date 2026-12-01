// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveArrowBehindFence } from './arrow-save-fence'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** A save whose receipt arrives only when the test says so. */
function heldSave() {
  let settle = () => {}
  const receipt = new Promise<{ rev: number; upserted: []; removed: [] }>((resolve) => {
    settle = () => resolve({ rev: 2, upserted: [], removed: [] })
  })
  return { save: vi.fn(() => receipt), settle: () => settle() }
}

it('opens at the limit even when the receipt never arrives', async () => {
  const stuck = heldSave()
  const next = heldSave()
  void saveArrowBehindFence('b1', 'stuck', stuck.save)
  await vi.advanceTimersByTimeAsync(4999)
  void saveArrowBehindFence('b1', 'stuck', next.save)
  expect(next.save).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  void saveArrowBehindFence('b1', 'stuck', next.save)
  expect(next.save).toHaveBeenCalledTimes(1)
})

it('does not let an expired holder free the one that took the fence after it', async () => {
  const [old, holder, third] = [heldSave(), heldSave(), heldSave()]
  const first = saveArrowBehindFence('b1', 'late', old.save)
  await vi.advanceTimersByTimeAsync(5000)
  void saveArrowBehindFence('b1', 'late', holder.save)
  old.settle()
  await first
  void saveArrowBehindFence('b1', 'late', third.save)
  expect(holder.save).toHaveBeenCalledTimes(1)
  expect(third.save).not.toHaveBeenCalled()
})

it('times the same arrow id on two boards separately', async () => {
  const [one, two, nextOne, nextTwo] = [heldSave(), heldSave(), heldSave(), heldSave()]
  void saveArrowBehindFence('b1', 'twin', one.save)
  await vi.advanceTimersByTimeAsync(3000)
  void saveArrowBehindFence('b2', 'twin', two.save)
  await vi.advanceTimersByTimeAsync(2000)
  void saveArrowBehindFence('b1', 'twin', nextOne.save)
  void saveArrowBehindFence('b2', 'twin', nextTwo.save)
  expect(nextOne.save).toHaveBeenCalledTimes(1)
  expect(nextTwo.save).not.toHaveBeenCalled()
})
