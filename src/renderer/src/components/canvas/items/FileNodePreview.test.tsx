// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CanvasFileSource } from './FileNodes'

const read = vi.hoisted(() => vi.fn())
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: read }))

const { useFileNodePreview } = await import('./FileNodePreview')

afterEach(() => {
  cleanup()
  read.mockReset()
})

it('keeps a loaded preview across equal serialized sources and resets it for a different item', async () => {
  const image = { kind: 'image', bytes: 7, contentBase64: 'cHJldmlldw==' }
  read.mockResolvedValueOnce(image)
  const source: CanvasFileSource = {
    kind: 'asset',
    assetId: 'a'.repeat(64),
    mime: 'image/png',
    name: 'image.png',
    bytes: 7
  }
  const { result, rerender } = renderHook(
    ({ id, source }) => useFileNodePreview('cb_proof', id, source, 0),
    { initialProps: { id: 'ci_first', source } }
  )
  await waitFor(() => expect(result.current).toEqual(image))
  read.mockImplementation(() => new Promise(() => {}))
  rerender({ id: 'ci_first', source: structuredClone(source) })
  expect(result.current).toEqual(image)
  expect(read).toHaveBeenCalledTimes(1)
  rerender({ id: 'ci_second', source })
  expect(result.current).toEqual({ kind: 'loading' })
  expect(read).toHaveBeenCalledTimes(2)
})
