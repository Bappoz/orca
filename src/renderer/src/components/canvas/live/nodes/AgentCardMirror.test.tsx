// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

vi.mock('@/components/dashboard/terminal-preview/AgentTerminalPreview', () => ({
  AgentTerminalPreview: () => <div data-testid="preview" />
}))

import { AgentCardMirror } from './AgentCardMirror'

afterEach(cleanup)

describe('AgentCardMirror', () => {
  it('leaves drags, wheel and clicks to the canvas and hides itself from assistive tech', () => {
    const { getByTestId } = render(<AgentCardMirror ptyId="pty-1" />)
    const wrapper = getByTestId('preview').parentElement
    expect(wrapper?.className).toContain('pointer-events-none')
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true')
  })

  it('takes the preview out of the tab order', () => {
    const { getByTestId } = render(<AgentCardMirror ptyId="pty-1" />)
    expect(getByTestId('preview').parentElement?.hasAttribute('inert')).toBe(true)
  })
})
