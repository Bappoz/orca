// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

import { NoteConflictDialog } from './NoteConflictDialog'

function setup(review: 'waiting' | 'changed' | 'reviewed', saving = false) {
  const editor = {
    draft: 'My edit',
    review,
    saving,
    overwrite: vi.fn(async () => {}),
    discard: vi.fn(),
    acknowledge: vi.fn()
  }
  const onOpenChange = vi.fn()
  render(
    <NoteConflictDialog
      open
      onOpenChange={onOpenChange}
      editor={editor}
      savedText="Agent text"
      trigger={<button type="button">marker</button>}
      restoreFocus={() => false}
    />
  )
  return { editor, onOpenChange }
}

afterEach(cleanup)

const action = (name: string): HTMLButtonElement => {
  const button = document.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)
  if (!button) {
    throw new Error(`missing ${name}`)
  }
  return button
}

describe('NoteConflictDialog', () => {
  it('shows both versions and overwrites once the saved version is reviewed', () => {
    const { editor } = setup('reviewed')
    expect(screen.getByText('Agent text')).toBeInTheDocument()
    expect(screen.getByDisplayValue('My edit')).toBeInTheDocument()
    fireEvent.click(action('overwrite'))
    expect(editor.overwrite).toHaveBeenCalledTimes(1)
  })

  it('names the read-only draft from its heading', () => {
    setup('reviewed')
    expect(screen.getByDisplayValue('My edit')).toHaveAccessibleName()
  })

  it('disables Overwrite while the saved version has not arrived', () => {
    setup('waiting')
    expect(action('overwrite')).toBeDisabled()
  })

  it('requires acknowledging a changed saved version before Overwrite', () => {
    const { editor } = setup('changed')
    expect(action('overwrite')).toBeDisabled()
    fireEvent.click(action('acknowledge'))
    expect(editor.acknowledge).toHaveBeenCalledTimes(1)
  })

  it('disables every decision while saving', () => {
    setup('reviewed', true)
    expect(action('overwrite')).toBeDisabled()
    expect(action('discard')).toBeDisabled()
  })

  it('discards explicitly and closes on Escape while keeping the draft', () => {
    const { editor, onOpenChange } = setup('reviewed')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(editor.discard).not.toHaveBeenCalled()
    fireEvent.click(action('discard'))
    expect(editor.discard).toHaveBeenCalledTimes(1)
  })
})
