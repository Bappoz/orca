import { describe, expect, it } from 'vitest'
import { agentPromptDeliveryTracker } from './canvas-agent-prompt-delivery'

describe('agent prompt delivery', () => {
  it('is confirmed only when the launch reports delivery and never flagged it unconfirmed', async () => {
    const clean = agentPromptDeliveryTracker()
    await expect(clean.confirmed(Promise.resolve({ delivered: true }))).resolves.toBe(true)

    // The no-readiness fallback warns "may not have reached it", then reports PTY success.
    const warned = agentPromptDeliveryTracker()
    warned.markUnconfirmed()
    await expect(warned.confirmed(Promise.resolve({ delivered: true }))).resolves.toBe(false)
  })

  it('is unconfirmed without a delivery result or when it rejects', async () => {
    await expect(agentPromptDeliveryTracker().confirmed(undefined)).resolves.toBe(false)
    await expect(
      agentPromptDeliveryTracker().confirmed(Promise.reject(new Error('gone')))
    ).resolves.toBe(false)
  })
})
