import { CANVAS_COLORS, type CanvasColor } from '../../../../../shared/canvas/canvas-model'

export const CANVAS_VIEW_OPTIONS_STORAGE_KEY = 'orca.canvas.viewOptions.v1'

export const CANVAS_BACKGROUNDS = ['dots', 'lines', 'none'] as const
export const CANVAS_EDGE_STYLES = ['default', 'curved', 'step', 'straight'] as const

export type CanvasViewOptions = {
  background: (typeof CANVAS_BACKGROUNDS)[number]
  snapToGrid: boolean
  /** `default` keeps each edge kind's own shape; the others force one for all. */
  edgeStyle: (typeof CANVAS_EDGE_STYLES)[number]
  messageAnimations: boolean
  defaultNoteColor: CanvasColor
  minimapDefault: boolean
}

type ViewOptionsStorage = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export function defaultCanvasViewOptions(): CanvasViewOptions {
  return {
    background: 'dots',
    snapToGrid: false,
    edgeStyle: 'default',
    messageAnimations: true,
    defaultNoteColor: 'default',
    minimapDefault: false
  }
}

/** The member of `values` equal to `value`, or null; a menu's radio value is a plain string. */
export function pickOneOf<T extends string>(values: readonly T[], value: unknown): T | null {
  return values.find((candidate) => candidate === value) ?? null
}

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return pickOneOf(values, value) ?? fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Any stored shape is accepted; each field falls back alone so one bad value keeps the rest. */
export function normalizeCanvasViewOptions(value: unknown): CanvasViewOptions {
  const defaults = defaultCanvasViewOptions()
  const record = isRecord(value) ? value : {}
  return {
    background: oneOf(CANVAS_BACKGROUNDS, record.background, defaults.background),
    snapToGrid: flag(record.snapToGrid, defaults.snapToGrid),
    edgeStyle: oneOf(CANVAS_EDGE_STYLES, record.edgeStyle, defaults.edgeStyle),
    messageAnimations: flag(record.messageAnimations, defaults.messageAnimations),
    defaultNoteColor: oneOf(CANVAS_COLORS, record.defaultNoteColor, defaults.defaultNoteColor),
    minimapDefault: flag(record.minimapDefault, defaults.minimapDefault)
  }
}

function rendererStorage(): ViewOptionsStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function readCanvasViewOptions(
  storage: ViewOptionsStorage | null = rendererStorage()
): CanvasViewOptions {
  try {
    const raw = storage?.getItem(CANVAS_VIEW_OPTIONS_STORAGE_KEY)
    return normalizeCanvasViewOptions(raw ? JSON.parse(raw) : null)
  } catch {
    return defaultCanvasViewOptions()
  }
}

export function writeCanvasViewOptions(
  options: CanvasViewOptions,
  storage: ViewOptionsStorage | null = rendererStorage()
): void {
  try {
    storage?.setItem(CANVAS_VIEW_OPTIONS_STORAGE_KEY, JSON.stringify(options))
  } catch {
    // A full or blocked store only loses persistence; the session keeps its options.
  }
}
