import { platformBindings } from './definitions-support'
import type { KeybindingActionId, KeybindingDefinition } from './types'

// Why: global and tab chords run first wherever focus is, so a rebind there would shadow these.
const CANVAS_CONFLICT_GROUPS = ['global', 'tabs', 'canvas'] as const

function canvasTool(
  id: KeybindingActionId,
  title: string,
  key: string,
  keywords: readonly string[]
): KeybindingDefinition {
  return {
    id,
    title,
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'tool', ...keywords],
    defaultBindings: platformBindings([key]),
    // The canvas refuses these while a note, input or terminal has focus (canvasShortcutAllowed).
    allowBareCharacterKeybindings: true
  }
}

export const KEYBINDING_DEFINITION_CANVAS: readonly KeybindingDefinition[] = [
  {
    id: 'view.canvas',
    title: 'Open Canvas',
    group: 'Global',
    scope: 'global',
    searchKeywords: ['shortcut', 'canvas', 'board', 'whiteboard'],
    // Unbound like Open Tasks: the view is experimental and every free chord is someone's habit.
    defaultBindings: platformBindings([])
  },
  canvasTool('canvas.tool.select', 'Select tool', 'V', ['select', 'pointer', 'move']),
  canvasTool('canvas.tool.hand', 'Hand tool', 'H', ['hand', 'pan']),
  canvasTool('canvas.tool.note', 'Note tool', 'N', ['note', 'sticky']),
  canvasTool('canvas.tool.text', 'Text tool', 'T', ['text', 'label']),
  canvasTool('canvas.tool.shape', 'Shape tool', 'R', ['shape', 'rectangle', 'ellipse']),
  canvasTool('canvas.tool.pen', 'Pen tool', 'P', ['pen', 'ink', 'draw']),
  canvasTool('canvas.tool.eraser', 'Eraser tool', 'E', ['eraser', 'erase', 'ink']),
  canvasTool('canvas.tool.arrow', 'Arrow tool', 'A', ['arrow', 'connector']),
  canvasTool('canvas.tool.frame', 'Frame tool', 'F', ['frame', 'section']),
  canvasTool('canvas.tool.comment', 'Comment tool', 'C', ['comment', 'pin']),
  {
    ...canvasTool('canvas.zoomIn', 'Zoom in', 'Equal', ['zoom', 'in']),
    // `+` is Shift+= on US layouts and its own key on others.
    defaultBindings: platformBindings(['Equal', 'Plus'])
  },
  canvasTool('canvas.zoomOut', 'Zoom out', 'Minus', ['zoom', 'out']),
  {
    ...canvasTool('canvas.zoomReset', 'Zoom to 100%', 'Shift+0', ['zoom', 'reset', '100']),
    allowBareCharacterKeybindings: undefined,
    allowShiftOnlyKeybindings: true
  },
  {
    ...canvasTool('canvas.zoomToFit', 'Zoom to fit', 'Shift+1', ['zoom', 'fit']),
    allowBareCharacterKeybindings: undefined,
    allowShiftOnlyKeybindings: true
  },
  canvasTool('canvas.toggleMinimap', 'Toggle minimap', 'M', ['minimap', 'map']),
  canvasTool('canvas.askAi', 'Ask AI', 'Slash', ['ask', 'ai', 'prompt']),
  {
    ...canvasTool('canvas.newAgent', 'New agent', 'Shift+A', ['agent', 'new', 'launch']),
    allowBareCharacterKeybindings: undefined,
    allowShiftOnlyKeybindings: true
  },
  {
    ...canvasTool('canvas.newTerminal', 'New terminal', 'Shift+T', ['terminal', 'new', 'shell']),
    allowBareCharacterKeybindings: undefined,
    allowShiftOnlyKeybindings: true
  },
  canvasTool('canvas.newBot', 'Add bot', 'B', ['bot', 'add']),
  {
    ...canvasTool('canvas.askBot', 'Ask bot', 'Shift+B', ['bot', 'ask']),
    allowBareCharacterKeybindings: undefined,
    allowShiftOnlyKeybindings: true
  },
  {
    id: 'canvas.board.new',
    title: 'New board',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'board', 'new', 'create'],
    defaultBindings: platformBindings(['Mod+Alt+N'])
  },
  {
    id: 'canvas.board.next',
    title: 'Next board',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'board', 'next'],
    // Mod+Alt+[ / ] belong to tab switching on profiles that still inherit the legacy chords.
    defaultBindings: platformBindings(['Ctrl+Alt+PageDown'])
  },
  {
    id: 'canvas.board.previous',
    title: 'Previous board',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'board', 'previous'],
    defaultBindings: platformBindings(['Ctrl+Alt+PageUp'])
  },
  {
    id: 'canvas.undo',
    title: 'Undo canvas change',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'undo', 'revert'],
    defaultBindings: platformBindings(['Mod+Z'])
  },
  {
    id: 'canvas.redo',
    title: 'Redo canvas change',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'redo'],
    defaultBindings: platformBindings(['Mod+Shift+Z'])
  },
  {
    id: 'canvas.delete',
    title: 'Delete selected items',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'delete', 'remove'],
    defaultBindings: platformBindings(['Delete', 'Backspace']),
    // The canvas refuses these while a note, input or terminal has focus (canvasShortcutAllowed).
    allowBareKeybindings: true
  },
  {
    id: 'canvas.focusProperties',
    title: 'Focus item properties',
    group: 'Canvas',
    scope: 'canvas',
    conflictGroups: CANVAS_CONFLICT_GROUPS,
    searchKeywords: ['shortcut', 'canvas', 'properties', 'toolbar', 'focus', 'keyboard'],
    // Not Alt+F10: GNOME maximizes the window with it, and macOS opens Sound settings on Option+F10.
    defaultBindings: platformBindings(['Shift+P']),
    allowShiftOnlyKeybindings: true
  }
]
