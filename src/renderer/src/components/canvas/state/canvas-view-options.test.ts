import { describe, expect, it } from 'vitest'
import {
  CANVAS_VIEW_OPTIONS_STORAGE_KEY,
  defaultCanvasViewOptions,
  normalizeCanvasViewOptions,
  readCanvasViewOptions,
  writeCanvasViewOptions
} from './canvas-view-options'

function memoryStorage(initial?: string): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  data: Map<string, string>
} {
  const data = new Map<string, string>()
  if (initial !== undefined) {
    data.set(CANVAS_VIEW_OPTIONS_STORAGE_KEY, initial)
  }
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, v) => void data.set(key, v)
  }
}

describe('canvas view options persistence', () => {
  it('keeps the valid fields and defaults only the invalid ones', () => {
    expect(
      normalizeCanvasViewOptions({
        background: 'lines',
        snapToGrid: 'yes',
        edgeStyle: 'zigzag',
        messageAnimations: false,
        defaultNoteColor: 'blue',
        minimapDefault: true
      })
    ).toEqual({
      background: 'lines',
      snapToGrid: false,
      edgeStyle: 'default',
      messageAnimations: false,
      defaultNoteColor: 'blue',
      minimapDefault: true
    })
  })

  it('falls back to defaults for corrupt or missing storage', () => {
    expect(readCanvasViewOptions(memoryStorage('{not json'))).toEqual(defaultCanvasViewOptions())
    expect(readCanvasViewOptions(memoryStorage())).toEqual(defaultCanvasViewOptions())
    expect(readCanvasViewOptions(memoryStorage('42'))).toEqual(defaultCanvasViewOptions())
    expect(readCanvasViewOptions(null)).toEqual(defaultCanvasViewOptions())
  })

  it('round-trips through the versioned key', () => {
    const storage = memoryStorage()
    const options = { ...defaultCanvasViewOptions(), background: 'none' as const, snapToGrid: true }
    writeCanvasViewOptions(options, storage)
    expect([...storage.data.keys()]).toEqual(['orca.canvas.viewOptions.v1'])
    expect(readCanvasViewOptions(storage)).toEqual(options)
  })
})
