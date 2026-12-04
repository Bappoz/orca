import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { CANVAS_MAX_TEXT_CHARS } from '../../../../../shared/canvas/canvas-model'

export function CommentTextArea({
  label,
  placeholder,
  text,
  onChange,
  onSubmit,
  disabled = false,
  maxLength = CANVAS_MAX_TEXT_CHARS
}: {
  label: string
  placeholder?: string
  text: string
  onChange: (text: string) => void
  onSubmit: () => void
  disabled?: boolean
  maxLength?: number
}): React.JSX.Element {
  return (
    <Textarea
      autoFocus
      aria-label={label}
      placeholder={placeholder}
      value={text}
      maxLength={maxLength}
      disabled={disabled}
      className="min-h-20 resize-none"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') {
          event.stopPropagation()
        }
        if (isImeOwnedKeyboardEvent(event)) {
          event.stopPropagation()
          return
        }
        const mod = getShortcutPlatform() === 'darwin' ? event.metaKey : event.ctrlKey
        if (event.key === 'Enter' && mod) {
          event.preventDefault()
          event.stopPropagation()
          onSubmit()
        }
      }}
    />
  )
}
