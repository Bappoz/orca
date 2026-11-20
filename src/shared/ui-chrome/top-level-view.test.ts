import { describe, expect, it } from 'vitest'
import { isTopLevelView } from './top-level-view'
import { TopLevelViewSchema } from '../rpc-contract/client-ui/client-ui-params'

describe('top-level views', () => {
  it('accepts canvas from persistence and from a peer', () => {
    expect(isTopLevelView('canvas')).toBe(true)
    expect(TopLevelViewSchema.parse('canvas')).toBe('canvas')
  })

  it('still rejects inherited prototype keys', () => {
    expect(isTopLevelView('toString')).toBe(false)
  })
})
