import { describe, expect, it } from 'vitest'
import { agentCardActions, type AgentCardActionInput } from './agent-card-actions'

const plain: AgentCardActionInput = {
  local: true,
  hasTab: true,
  hasPty: true,
  worker: null,
  keepOpenSupported: true,
  interactivePrompt: false
}
const worker = { dispatchId: 'dispatch-1' }

describe('agentCardActions', () => {
  it('offers a plain agent send, open and close but no worker actions', () => {
    expect(agentCardActions(plain)).toEqual({
      send: true,
      reply: false,
      openTab: true,
      close: true,
      stop: false,
      keepOpen: false,
      release: false
    })
  })

  it('offers a worker stop, keep open and release', () => {
    expect(agentCardActions({ ...plain, worker })).toMatchObject({
      stop: true,
      keepOpen: true,
      release: true
    })
  })

  it('withholds keep open from a host that lacks it', () => {
    expect(agentCardActions({ ...plain, worker, keepOpenSupported: false })).toMatchObject({
      keepOpen: false,
      stop: true,
      release: true
    })
  })

  it('reply needs a pending question', () => {
    expect(agentCardActions({ ...plain, interactivePrompt: true })).toMatchObject({
      send: true,
      reply: true
    })
  })

  it('send and reply need a tab and a pty', () => {
    expect(agentCardActions({ ...plain, hasPty: false, interactivePrompt: true })).toMatchObject({
      send: false,
      reply: false,
      openTab: true,
      close: true
    })
    expect(agentCardActions({ ...plain, hasTab: false, interactivePrompt: true })).toMatchObject({
      send: false,
      reply: false,
      openTab: false,
      close: false
    })
  })

  it('offers a remote card nothing', () => {
    expect(agentCardActions({ ...plain, local: false, worker, interactivePrompt: true })).toEqual({
      send: false,
      reply: false,
      openTab: false,
      close: false,
      stop: false,
      keepOpen: false,
      release: false
    })
  })
})
