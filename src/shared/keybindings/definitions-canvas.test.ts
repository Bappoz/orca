import { describe, expect, it } from 'vitest'
import { KEYBINDING_DEFINITIONS, LEGACY_TAB_SWITCH_BINDINGS } from './definitions'
import { KEYBINDING_DEFINITION_CANVAS } from './definitions-canvas'
import { findKeybindingConflictsForDefinitions } from './formatting'
import { keybindingFromInputForAction } from './input'
import { keybindingMatchesAction } from './matching'
import { normalizeKeybindingWithOptions } from './normalization'

describe('canvas keybindings', () => {
  it('accepts a bare character key only with the opt-in flag', () => {
    expect(normalizeKeybindingWithOptions('V').ok).toBe(false)
    expect(normalizeKeybindingWithOptions('V', { allowBareCharacterKeybindings: true }).ok).toBe(
      true
    )
    expect(
      normalizeKeybindingWithOptions('Mod+V', { allowBareCharacterKeybindings: true }).ok
    ).toBe(true)
  })

  it('keeps every canvas default valid', () => {
    for (const definition of KEYBINDING_DEFINITION_CANVAS) {
      for (const binding of definition.defaultBindings.linux) {
        const result = normalizeKeybindingWithOptions(binding, {
          allowBareKeybindings: definition.allowBareKeybindings === true,
          allowBareCharacterKeybindings: definition.allowBareCharacterKeybindings === true,
          allowShiftOnlyKeybindings: definition.allowShiftOnlyKeybindings === true
        })
        expect(result.ok, `${definition.id}: ${binding}`).toBe(true)
      }
    }
  })

  it.each(['darwin', 'linux', 'win32'] as const)(
    'has no default conflict on %s, also for profiles that still inherit the legacy tab chords',
    (platform) => {
      const relevantActionIds = KEYBINDING_DEFINITION_CANVAS.map((definition) => definition.id)
      for (const overrides of [undefined, LEGACY_TAB_SWITCH_BINDINGS]) {
        const conflicts = findKeybindingConflictsForDefinitions(
          KEYBINDING_DEFINITIONS,
          platform,
          overrides,
          { relevantActionIds, includeMainProcessInterception: true }
        )
        expect(conflicts).toEqual([])
      }
    }
  )

  it('matches / from an ABNT2 keyboard, whose slash sits on IntlRo', () => {
    expect(keybindingMatchesAction('canvas.askAi', { key: '/', code: 'IntlRo' }, 'linux')).toBe(
      true
    )
    expect(keybindingMatchesAction('canvas.askAi', { key: '/', code: 'Slash' }, 'linux')).toBe(true)
  })

  it.each(['linux', 'darwin'] as const)(
    'fires Shift+0, Shift+1 and + as typed on %s',
    (platform) => {
      const zoomReset = { key: ')', code: 'Digit0', shiftKey: true }
      const zoomToFit = { key: '!', code: 'Digit1', shiftKey: true }
      const zoomInPlus = { key: '+', code: 'Equal', shiftKey: true }
      expect(keybindingMatchesAction('canvas.zoomReset', zoomReset, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.zoomToFit', zoomToFit, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.zoomIn', zoomInPlus, platform)).toBe(true)
    }
  )

  it.each(['linux', 'darwin', 'win32'] as const)(
    'records Shift+0 and Shift+1 from a US layout on %s',
    (platform) => {
      const zoomReset = { key: ')', code: 'Digit0', shiftKey: true }
      const zoomToFit = { key: '!', code: 'Digit1', shiftKey: true }
      expect(keybindingFromInputForAction('canvas.zoomReset', zoomReset, platform)).toEqual({
        ok: true,
        value: 'Shift+0'
      })
      expect(keybindingFromInputForAction('canvas.zoomToFit', zoomToFit, platform)).toEqual({
        ok: true,
        value: 'Shift+1'
      })
    }
  )

  it('selects a tool by its letter', () => {
    expect(keybindingMatchesAction('canvas.tool.hand', { key: 'h', code: 'KeyH' }, 'linux')).toBe(
      true
    )
    expect(
      keybindingMatchesAction(
        'canvas.tool.hand',
        { key: 'h', code: 'KeyH', ctrlKey: true },
        'linux'
      )
    ).toBe(false)
  })

  it('creates an agent or terminal with Shift+A / Shift+T while bare A and T keep their tools', () => {
    const shiftA = { key: 'A', code: 'KeyA', shiftKey: true }
    const shiftT = { key: 'T', code: 'KeyT', shiftKey: true }
    const bareA = { key: 'a', code: 'KeyA' }
    const bareT = { key: 't', code: 'KeyT' }
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      expect(keybindingMatchesAction('canvas.newAgent', shiftA, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.newTerminal', shiftT, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.tool.arrow', bareA, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.tool.text', bareT, platform)).toBe(true)
      expect(keybindingMatchesAction('canvas.tool.arrow', shiftA, platform)).toBe(false)
      expect(keybindingMatchesAction('canvas.newAgent', bareA, platform)).toBe(false)
    }
  })

  const modifiers: [NodeJS.Platform, { ctrlKey?: boolean; metaKey?: boolean }][] = [
    ['linux', { ctrlKey: true }],
    ['darwin', { metaKey: true }]
  ]
  it.each(modifiers)('undoes on Mod+Z and redoes on Mod+Shift+Z on %s', (platform, mod) => {
    const z = { key: 'z', code: 'KeyZ', ...mod }
    const shiftZ = { key: 'Z', code: 'KeyZ', shiftKey: true, ...mod }
    expect(keybindingMatchesAction('canvas.undo', z, platform)).toBe(true)
    expect(keybindingMatchesAction('canvas.undo', shiftZ, platform)).toBe(false)
    expect(keybindingMatchesAction('canvas.redo', shiftZ, platform)).toBe(true)
    expect(keybindingMatchesAction('canvas.redo', z, platform)).toBe(false)
    expect(keybindingMatchesAction('canvas.undo', { key: 'z', code: 'KeyZ' }, platform)).toBe(false)
  })

  it('deletes on Delete and Backspace only when bare', () => {
    expect(
      keybindingMatchesAction('canvas.delete', { key: 'Delete', code: 'Delete' }, 'linux')
    ).toBe(true)
    expect(
      keybindingMatchesAction('canvas.delete', { key: 'Backspace', code: 'Backspace' }, 'darwin')
    ).toBe(true)
    expect(
      keybindingMatchesAction(
        'canvas.delete',
        { key: 'Delete', code: 'Delete', ctrlKey: true },
        'linux'
      )
    ).toBe(false)
  })
})
