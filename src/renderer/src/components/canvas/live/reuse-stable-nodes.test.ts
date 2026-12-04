import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { reuseStableNodes } from './reuse-stable-nodes'

function node(id: string, x = 0, data: Record<string, unknown> = { kind: 'task', n: 1 }): Node {
  return { id, type: 'canvasTask', position: { x, y: 0 }, data, width: 10, height: 10 }
}

describe('reuseStableNodes', () => {
  it('returns the previous array when nothing changed', () => {
    const previous = [node('a'), node('b', 0, { kind: 'run', summary: { done: 1 } })]
    const rebuilt = [node('a'), node('b', 0, { kind: 'run', summary: { done: 1 } })]
    expect(reuseStableNodes(previous, rebuilt)).toBe(previous)
  })

  it('reuses an equivalent workspace file from a new board snapshot', () => {
    const previous = [
      node('file', 0, {
        kind: 'file',
        source: {
          kind: 'worktree',
          target: { kind: 'environment', environmentId: 'paired' },
          worktreeId: 'workspace',
          path: 'notes.txt'
        }
      })
    ]
    expect(reuseStableNodes(previous, structuredClone(previous))).toBe(previous)
  })

  it('replaces only the node that changed', () => {
    const previous = [node('a'), node('b')]
    const next = reuseStableNodes(previous, [node('a'), node('b', 0, { kind: 'task', n: 2 })])
    expect(next[0]).toBe(previous[0])
    expect(next[1]).not.toBe(previous[1])
  })

  it('keeps selection across a rebuild', () => {
    expect(reuseStableNodes([{ ...node('a'), selected: true }], [node('a', 40)])[0].selected).toBe(
      true
    )
  })

  it('keeps a node that is being dragged where the pointer has it', () => {
    const dragging = { ...node('a', 90), dragging: true }
    expect(reuseStableNodes([dragging], [node('a', 0)])[0]).toBe(dragging)
  })
})
