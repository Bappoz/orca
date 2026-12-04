import { CLIPBOARD_IMAGE_THUMBNAIL_MAX_EDGE } from '../clipboard/clipboard-image'

export const CANVAS_FILE_PREVIEW_MAX_EDGE = CLIPBOARD_IMAGE_THUMBNAIL_MAX_EDGE

export type CanvasFilePreview =
  | { kind: 'image'; bytes: number; contentBase64: string }
  | { kind: 'text'; bytes: number; text: string }
  | { kind: 'file'; bytes: number }
  | { kind: 'preview-unavailable'; bytes: number }
  | { kind: 'missing' }

/** A workspace preview may carry a version for a metadata-only refresh. Older hosts omit it. */
export type CanvasWorkspaceFilePreview =
  | (CanvasFilePreview & { version?: string })
  | { kind: 'unchanged' }
