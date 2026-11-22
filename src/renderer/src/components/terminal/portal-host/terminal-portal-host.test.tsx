// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import {
  setTerminalPortals,
  terminalPortalHostForView,
  useTerminalPortals,
  type TerminalPortalHost,
  type TerminalPortalTarget
} from './terminal-portal-host'

function targetFor(slotId: string): TerminalPortalTarget {
  return {
    slotId,
    requestToken: `req-${slotId}`,
    target: document.createElement('div'),
    worktreeId: 'wt-1',
    tabId: 'tab-1',
    paneKey: 'tab-1:leaf-1',
    active: true
  }
}

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  act(() => {
    setTerminalPortals('activity', [])
    setTerminalPortals('canvas', [])
  })
})

async function readPortals(host: TerminalPortalHost | null): Promise<TerminalPortalTarget[]> {
  let seen: TerminalPortalTarget[] = []
  function Probe(): null {
    seen = useTerminalPortals(host)
    return null
  }
  root = createRoot(document.createElement('div'))
  await act(async () => root?.render(<Probe />))
  return seen
}

describe('terminal portal host', () => {
  it('maps views to hosts', () => {
    expect(terminalPortalHostForView('activity')).toBe('activity')
    expect(terminalPortalHostForView('canvas')).toBe('canvas')
    expect(terminalPortalHostForView('terminal')).toBeNull()
  })

  it('keeps canvas and activity targets isolated', async () => {
    const activityTarget = targetFor('a')
    const canvasTarget = targetFor('c')
    setTerminalPortals('activity', [activityTarget])
    setTerminalPortals('canvas', [canvasTarget])
    expect(await readPortals('canvas')).toEqual([canvasTarget])
    act(() => root?.unmount())
    expect(await readPortals('activity')).toEqual([activityTarget])
    act(() => root?.unmount())
    expect(await readPortals(null)).toEqual([])
  })
})
