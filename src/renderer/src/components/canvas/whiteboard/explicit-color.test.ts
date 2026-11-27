import { describe, expect, it } from 'vitest'
import { explicitColor } from './explicit-color'

describe('explicitColor', () => {
  it('treats default exactly like an absent colour', () => {
    expect(explicitColor('default')).toBe(explicitColor(undefined))
    expect(explicitColor(undefined)).toBeNull()
  })

  it('passes a palette colour through', () => {
    expect(explicitColor('red')).toBe('red')
  })
})
