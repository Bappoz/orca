import { describe, expect, it } from 'vitest'
import { createUIStore } from './ui-slice-test-harness'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { shouldShowCanvasButton } from '@/components/sidebar/chrome/canvas-nav-visibility'

describe('canvas view', () => {
  it('returns to the view it was opened from', () => {
    const store = createUIStore()
    store.getState().setActiveView('tasks')
    store.getState().openCanvasPage()
    expect(store.getState().activeView).toBe('canvas')
    // Reopening while open must not overwrite the view to return to.
    store.getState().openCanvasPage()
    store.getState().closeCanvasPage()
    expect(store.getState().activeView).toBe('tasks')
  })

  it('suppresses the right sidebar', () => {
    expect(canShowRightSidebarForView('canvas')).toBe(false)
  })

  it('shows the nav button only when the setting is on', () => {
    expect(shouldShowCanvasButton(undefined)).toBe(false)
    expect(shouldShowCanvasButton({})).toBe(false)
    expect(shouldShowCanvasButton({ showCanvasButton: true })).toBe(true)
  })
})
