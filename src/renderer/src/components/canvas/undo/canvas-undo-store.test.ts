import { expect, it } from 'vitest'
import { createCanvasUndoStore } from './canvas-undo-store'

it('caps history, clears redo on a new step, and isolates and forgets boards', () => {
  const store = createCanvasUndoStore()
  for (let i = 0; i < 101; i++) {
    store.push('a', { undo: [], redo: [], rev: i })
  }
  store.push('b', { undo: [], redo: [], rev: 400 })
  expect(store.popUndo('a')?.rev).toBe(100)
  store.pushRedo('a', { undo: [], redo: [], rev: 100 })
  expect(store.popRedo('a')?.rev).toBe(100)
  store.pushUndo('a', { undo: [], redo: [], rev: 100 })
  store.popUndo('a')
  store.pushRedo('a', { undo: [], redo: [], rev: 100 })
  store.push('a', { undo: [], redo: [], rev: 500 })
  expect(store.popRedo('a')).toBeUndefined()
  for (let i = 0; i < 100; i++) {
    store.popUndo('a')
  }
  expect(store.popUndo('a')).toBeUndefined()
  store.forgetBoard('b')
  expect(store.popUndo('b')).toBeUndefined()
  for (let i = 0; i < 101; i++) {
    store.pushRedo('b', { undo: [], redo: [], rev: i })
  }
  for (let i = 100; i >= 1; i--) {
    expect(store.popRedo('b')?.rev).toBe(i)
  }
  expect(store.popRedo('b')).toBeUndefined()
})

it('does not recreate forgotten or unknown board histories when reading', () => {
  const store = createCanvasUndoStore()
  store.push('forgotten', { undo: [], redo: [], rev: 1 })
  store.forgetBoard('forgotten')
  expect(store.hasBoard('forgotten')).toBe(false)
  expect(store.popUndo('forgotten')).toBeUndefined()
  expect(store.hasBoard('forgotten')).toBe(false)
  expect(store.popRedo('forgotten')).toBeUndefined()
  expect(store.hasBoard('forgotten')).toBe(false)
  expect(store.popRedo('unknown')).toBeUndefined()
  expect(store.hasBoard('unknown')).toBe(false)
})
