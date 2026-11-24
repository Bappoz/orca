// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

import { NoteDraftEditor } from './NoteDraftEditor'

function setup(conflict = false) {
  const editor = {
    editing: true,
    draft: 'Mine',
    conflict,
    review: conflict ? ('reviewed' as const) : null,
    acknowledge: vi.fn(),
    saving: false,
    setDraft: vi.fn(),
    begin: vi.fn(),
    onKey: vi.fn(async () => {}),
    onBlur: vi.fn(async () => {}),
    overwrite: vi.fn(async () => {}),
    discard: vi.fn()
  }
  const view = render(<NoteDraftEditor editor={editor} savedText="Saved" label="Edit note" />)
  return { editor, view }
}

afterEach(cleanup)

describe('NoteDraftEditor', () => {
  it('ignores Escape while the IME composes and commits on a plain Escape', () => {
    const { editor, view } = setup()
    const box = view.getByLabelText('Edit note')
    fireEvent.keyDown(box, { key: 'Escape', isComposing: true })
    expect(editor.onKey).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(editor.onKey).toHaveBeenCalledWith('Escape')
  })

  it('defers a blur during composition until the composition ends', () => {
    const { editor, view } = setup()
    const box = view.getByLabelText('Edit note')
    fireEvent.compositionStart(box)
    fireEvent.blur(box)
    expect(editor.onBlur).not.toHaveBeenCalled()
    fireEvent.compositionEnd(box)
    expect(editor.onBlur).toHaveBeenCalledTimes(1)
  })

  it('keeps a compact marker in the node and opens the decision in a dialog on conflict', () => {
    const { editor, view } = setup(true)
    expect(view.getByRole('dialog')).toBeTruthy()
    expect(view.getByText('Saved')).toBeTruthy()
    const overwrite = document.querySelector<HTMLButtonElement>('[data-action="overwrite"]')
    overwrite?.click()
    expect(editor.overwrite).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(view.getByRole('dialog'), { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('[data-conflict-marker]')).not.toBeNull()
    expect(editor.discard).not.toHaveBeenCalled()
  })
})
