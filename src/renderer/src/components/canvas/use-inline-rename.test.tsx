// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useInlineRename } from './use-inline-rename'

function setup(): {
  result: { current: ReturnType<typeof useInlineRename> }
  onCommit: ReturnType<typeof vi.fn>
} {
  const onCommit = vi.fn()
  const { result } = renderHook(() => useInlineRename('Old', onCommit))
  act(() => result.current.start())
  act(() => result.current.setDraft('New'))
  return { result, onCommit }
}

describe('useInlineRename', () => {
  // Chromium blurs a focused field when it leaves the DOM, so blur follows Enter and Escape.
  it('commits once when Enter is followed by the closing blur', () => {
    const { result, onCommit } = setup()
    act(() => result.current.onKey('Enter'))
    act(() => result.current.onBlur())
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith('New')
    expect(result.current.editing).toBe(false)
  })

  it('keeps the old name when Escape is followed by the closing blur', () => {
    const { result, onCommit } = setup()
    act(() => result.current.onKey('Escape'))
    act(() => result.current.onBlur())
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('commits on blur when the user clicks away', () => {
    const { result, onCommit } = setup()
    act(() => result.current.onBlur())
    expect(onCommit).toHaveBeenCalledWith('New')
  })

  it('does not commit an unchanged or blank name', () => {
    const { result, onCommit } = setup()
    act(() => result.current.setDraft('   '))
    act(() => result.current.onKey('Enter'))
    expect(onCommit).not.toHaveBeenCalled()
  })
})
