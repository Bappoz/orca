import { useRef, useState } from 'react'

/** Inline rename of a tab. Chromium blurs a focused field as it leaves the DOM, so the blur that
 *  follows Enter or Escape must neither save twice nor save what Escape discarded. */
export function useInlineRename(
  name: string,
  onCommit: (next: string) => void
): {
  editing: boolean
  draft: string
  setDraft: (draft: string) => void
  start: () => void
  onKey: (key: string) => void
  onBlur: () => void
} {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const settled = useRef(true)
  const finish = (save: boolean): void => {
    if (settled.current) {
      return
    }
    settled.current = true
    setEditing(false)
    const next = draft.trim()
    if (save && next && next !== name) {
      onCommit(next)
    }
  }
  return {
    editing,
    draft,
    setDraft,
    start: () => {
      settled.current = false
      setDraft(name)
      setEditing(true)
    },
    onKey: (key) => {
      if (key === 'Enter') {
        finish(true)
      } else if (key === 'Escape') {
        finish(false)
      }
    },
    onBlur: () => finish(true)
  }
}
