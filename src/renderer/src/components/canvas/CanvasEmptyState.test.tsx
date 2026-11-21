// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CanvasEmptyState } from './CanvasEmptyState'

afterEach(cleanup)

describe('CanvasEmptyState', () => {
  it('offers the latest board instead of "No boards yet" when boards exist', () => {
    const onOpen = vi.fn()
    render(
      <CanvasEmptyState
        status="ready"
        latestBoard={{ id: 'b1', name: 'Plan' }}
        onCreate={() => {}}
        onRetry={() => {}}
        onOpen={onOpen}
      />
    )
    expect(screen.getByText('No board open.')).toBeTruthy()
    expect(screen.queryByText('No boards yet.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open Plan' }))
    expect(onOpen).toHaveBeenCalledWith('b1')
  })

  it('still says "No boards yet" when there are none', () => {
    render(<CanvasEmptyState status="ready" onCreate={() => {}} onRetry={() => {}} />)
    expect(screen.getByText('No boards yet.')).toBeTruthy()
  })
})
