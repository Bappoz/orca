export type RovingFocusKeys = { next: readonly string[]; previous: readonly string[] }

export const VERTICAL_ROVING_KEYS: RovingFocusKeys = {
  next: ['ArrowDown'],
  previous: ['ArrowUp']
}

/** Both axes, so a horizontal toolbar that wrapped into rows still answers Up and Down. */
export const WRAPPING_ROVING_KEYS: RovingFocusKeys = {
  next: ['ArrowRight', 'ArrowDown'],
  previous: ['ArrowLeft', 'ArrowUp']
}

/** APG toolbar keys; null means the key is not a roving key. */
export function nextRovingFocusIndex(
  key: string,
  current: number,
  count: number,
  keys: RovingFocusKeys
): number | null {
  if (count === 0) {
    return null
  }
  if (keys.next.includes(key)) {
    return (current + 1) % count
  }
  if (keys.previous.includes(key)) {
    return (current - 1 + count) % count
  }
  if (key === 'Home') {
    return 0
  }
  return key === 'End' ? count - 1 : null
}
