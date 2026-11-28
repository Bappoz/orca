import { useEffect, type RefObject } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { canvasShortcutAllowed } from '../toolbar/canvas-shortcut-policy'

export type CanvasDrawGesture = {
  root: RefObject<HTMLElement | null>
  enabled: boolean
  scopeId: string
  acceptTarget?: (target: EventTarget | null) => boolean
  onStart: (event: PointerEvent) => void
  onMove: (events: readonly PointerEvent[]) => void
  onEnd: (event: PointerEvent) => void
  onCancel: () => void
}

/** A stylus flipped to its eraser end (button 5, `buttons` bit 32). */
export function isPenEraserEnd(event: PointerEvent): boolean {
  return (
    event.pointerType === 'pen' &&
    (event.button === 5 || (event.button === 0 && (event.buttons & 32) !== 0))
  )
}

function drawingTarget(target: EventTarget | null, root: HTMLElement): boolean {
  return (
    target instanceof Element &&
    root.contains(target) &&
    !isEditableTarget(target) &&
    !target.closest(
      '.react-flow__panel, .react-flow__minimap, .react-flow__node-toolbar, [data-canvas-node-controls], .xterm, [data-terminal-pane], button, a, input, textarea, select, [contenteditable]'
    ) &&
    target.closest('.react-flow__pane, .react-flow__node') !== null
  )
}

export function useCanvasDrawGesture({
  root,
  enabled,
  scopeId,
  acceptTarget,
  onStart,
  onMove,
  onEnd,
  onCancel
}: CanvasDrawGesture): void {
  const start = useLatestHandler(onStart)
  const move = useLatestHandler(onMove)
  const end = useLatestHandler(onEnd)
  const discard = useLatestHandler(onCancel)
  const accepts = useLatestHandler(acceptTarget ?? (() => true))
  const customTarget = acceptTarget !== undefined
  useEffect(() => {
    const node = root.current
    if (!node || !enabled) {
      return
    }
    const targetAllowed = (target: EventTarget | null): boolean =>
      customTarget
        ? target instanceof Element && node.contains(target) && accepts(target)
        : drawingTarget(target, node)
    let active: { id: number; type: string } | null = null
    const touches = new Set<number>()
    const palms = new Set<number>()
    const consume = (event: Event): void => {
      event.preventDefault()
      event.stopPropagation()
    }
    const release = (id: number): void => {
      if (node.hasPointerCapture?.(id)) {
        node.releasePointerCapture(id)
      }
    }
    const cancel = (): void => {
      if (!active) {
        return
      }
      const { id } = active
      active = null
      release(id)
      discard()
    }
    const down = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        if (active?.type === 'pen') {
          palms.add(event.pointerId)
          consume(event)
          return
        }
        touches.add(event.pointerId)
        if (touches.size > 1) {
          cancel()
          return
        }
      }
      const contact = event.button === 0 || isPenEraserEnd(event)
      if (
        contact &&
        event.isPrimary &&
        targetAllowed(event.target) &&
        event.pointerType === 'pen' &&
        (active === null || active.type === 'touch')
      ) {
        for (const id of touches) {
          palms.add(id)
        }
        touches.clear()
        cancel()
      }
      if (active?.id === event.pointerId) {
        cancel()
      }
      if (active || !contact || !event.isPrimary || !targetAllowed(event.target)) {
        return
      }
      active = { id: event.pointerId, type: event.pointerType }
      node.setPointerCapture?.(event.pointerId)
      node.focus({ preventScroll: true })
      consume(event)
      start(event)
    }
    const drag = (event: PointerEvent): void => {
      if (palms.has(event.pointerId)) {
        consume(event)
        return
      }
      if (event.pointerId !== active?.id) {
        return
      }
      if (active.type !== 'touch' && event.buttons === 0) {
        cancel()
        return
      }
      consume(event)
      const coalesced = event.getCoalescedEvents?.() ?? []
      move(coalesced.length ? [...coalesced, event] : [event])
    }
    const up = (event: PointerEvent): void => {
      touches.delete(event.pointerId)
      if (palms.delete(event.pointerId)) {
        consume(event)
        return
      }
      if (event.pointerId !== active?.id) {
        return
      }
      active = null
      release(event.pointerId)
      consume(event)
      end(event)
    }
    const lost = (event: PointerEvent): void => {
      if (event.type === 'pointercancel') {
        touches.delete(event.pointerId)
        palms.delete(event.pointerId)
      }
      if (event.pointerId === active?.id) {
        cancel()
      }
    }
    const blur = (): void => {
      cancel()
      touches.clear()
      palms.clear()
    }
    const key = (event: KeyboardEvent): void => {
      if (active && event.key === 'Escape' && canvasShortcutAllowed(event, node)) {
        consume(event)
        cancel()
      }
    }
    const touchMove = (event: TouchEvent): void => {
      if (palms.size > 0 || (active && (active.type === 'pen' || event.touches.length < 2))) {
        consume(event)
      }
    }
    const touchStart = (event: TouchEvent): void => {
      if (active?.type === 'pen') {
        consume(event)
      }
    }
    const click = (event: MouseEvent): void => {
      if (targetAllowed(event.target)) {
        consume(event)
      }
    }
    node.addEventListener('pointerdown', down, true)
    node.addEventListener('pointermove', drag, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', lost, true)
    window.addEventListener('blur', blur)
    node.addEventListener('lostpointercapture', lost, true)
    node.addEventListener('touchmove', touchMove, { capture: true, passive: false })
    node.addEventListener('touchstart', touchStart, { capture: true, passive: false })
    node.addEventListener('click', click, true)
    node.addEventListener('dblclick', click, true)
    addAppKeyListener('keydown', key, { first: true })
    return () => {
      cancel()
      node.removeEventListener('pointerdown', down, true)
      node.removeEventListener('pointermove', drag, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', lost, true)
      window.removeEventListener('blur', blur)
      node.removeEventListener('lostpointercapture', lost, true)
      node.removeEventListener('touchmove', touchMove, true)
      node.removeEventListener('touchstart', touchStart, true)
      node.removeEventListener('click', click, true)
      node.removeEventListener('dblclick', click, true)
      removeAppKeyListener('keydown', key)
    }
  }, [accepts, customTarget, discard, enabled, end, move, root, scopeId, start])
}
