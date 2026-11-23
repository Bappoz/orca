import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toasts = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))

import { releaseOrchestrationWorker } from './release-orchestration-worker'

const call = vi.fn()

beforeEach(() => {
  vi.stubGlobal('window', { api: { runtime: { call } } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  call.mockReset()
  toasts.error.mockReset()
  toasts.info.mockReset()
})

function reply(result: Record<string, string>): void {
  call.mockResolvedValue({ id: '1', ok: true, result })
}

describe('releaseOrchestrationWorker', () => {
  it.each(['released', 'already_released'])(
    'stays quiet when the host reports %s',
    async (state) => {
      reply({ state })
      await releaseOrchestrationWorker('ctx_1')
      expect(toasts.error).not.toHaveBeenCalled()
      expect(toasts.info).not.toHaveBeenCalled()
    }
  )

  it('tells a pending release what the host will do, without an error', async () => {
    reply({
      state: 'release_pending',
      recovery: 'Retries when it reconnects.',
      lastError: 'offline'
    })
    await releaseOrchestrationWorker('ctx_1')
    expect(toasts.info).toHaveBeenCalledWith('Retries when it reconnects.', {
      description: 'offline'
    })
    expect(toasts.error).not.toHaveBeenCalled()
  })

  it('names the retention reason when no error or recovery came back', async () => {
    reply({ state: 'retained', reason: 'identity_unproven' })
    await releaseOrchestrationWorker('ctx_1')
    expect(toasts.error).toHaveBeenCalledWith(expect.any(String), {
      description: 'identity_unproven'
    })
  })
})
