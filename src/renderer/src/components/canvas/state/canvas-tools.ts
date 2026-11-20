export const CANVAS_TOOLS = [
  'select',
  'hand',
  'note',
  'text',
  'shape',
  'pen',
  'arrow',
  'frame',
  'comment'
] as const

export type CanvasTool = (typeof CANVAS_TOOLS)[number]
