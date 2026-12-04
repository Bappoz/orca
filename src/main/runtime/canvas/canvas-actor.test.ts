import { describe, expect, it } from 'vitest'
import type { Bot } from '../../../shared/bot-types'
import {
  createOrcaSessionId,
  formatOrcaSessionAddress
} from '../../../shared/agent-session/identity/orca-session-address'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { OrchestrationCompatibilityEvidence } from '../../../shared/orchestration/orchestration-compatibility-evidence'
import { ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY } from '../../../shared/orchestration/orchestration-runtime-capabilities'
import { resolveCanvasActor, type CanvasActorContext } from './canvas-actor'

const BOT: Bot = {
  id: 'bot_a',
  name: 'Ada',
  folder: 'ada',
  folderWorkspaceId: 'home_a',
  hostId: 'local',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}
const LIVE = { terminalHandle: 'term_1', paneKey: 'tab_1:leaf_1', launchToken: 'token-1' }

// The runtime attests only the terminal whose launch token it issued.
function ctx(overrides: Partial<CanvasActorContext>): CanvasActorContext {
  return {
    runtime: {
      bots: {
        list: () => [BOT]
      },
      verifyOrchestrationCompatibilityCaller: (
        evidence: OrchestrationCompatibilityEvidence | null | undefined
      ) =>
        evidence?.launchToken === LIVE.launchToken &&
        evidence.terminalHandle === LIVE.terminalHandle
          ? {
              hostScope: { kind: 'local', hostId: 'local' },
              paneKey: LIVE.paneKey,
              terminalHandle: LIVE.terminalHandle,
              processIncarnation: 'p1',
              launchTokenHash: 'h'
            }
          : null
    },
    caller: { kind: 'local-cli' },
    orchestrationCaller: undefined,
    orchestrationCompatibilityEvidence: undefined,
    ...overrides
  }
}

describe('resolveCanvasActor', () => {
  it('treats a person window as the user', () => {
    expect(resolveCanvasActor(ctx({ caller: { kind: 'desktop' } }), undefined)).toEqual({
      kind: 'user'
    })
    expect(
      resolveCanvasActor(
        ctx({ caller: { kind: 'paired-device', deviceId: 'd1' }, clientKind: 'mobile' }),
        undefined
      )
    ).toEqual({ kind: 'user' })
  })

  it('stamps a verified terminal as its pane', () => {
    expect(resolveCanvasActor(ctx({ orchestrationCompatibilityEvidence: LIVE }), 'term_1')).toEqual(
      {
        kind: 'agent',
        id: LIVE.paneKey,
        label: null
      }
    )
  })

  it('treats a paired window declaring person approvals as the user', () => {
    expect(
      resolveCanvasActor(
        ctx({
          caller: { kind: 'paired-device', deviceId: 'd1' },
          clientCapabilities: [ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY]
        }),
        undefined
      )
    ).toEqual({ kind: 'user' })
  })

  it('treats a paired caller without a person-client claim as a CLI', () => {
    expect(
      resolveCanvasActor(ctx({ caller: { kind: 'paired-device', deviceId: 'd1' } }), undefined)
    ).toEqual({ kind: 'cli' })
  })

  it('falls back to cli without verifiable evidence', () => {
    expect(resolveCanvasActor(ctx({}), undefined)).toEqual({ kind: 'cli' })
    // A handle alone proves nothing, even one naming a live terminal.
    expect(resolveCanvasActor(ctx({}), 'term_1')).toEqual({ kind: 'cli' })
    expect(
      resolveCanvasActor(
        ctx({ orchestrationCompatibilityEvidence: { ...LIVE, launchToken: 'forged' } }),
        'term_1'
      )
    ).toEqual({ kind: 'cli' })
    // Evidence for one terminal cannot speak for another.
    expect(resolveCanvasActor(ctx({ orchestrationCompatibilityEvidence: LIVE }), 'term_2')).toEqual(
      {
        kind: 'cli'
      }
    )
    expect(
      resolveCanvasActor(
        ctx({ caller: { kind: 'paired-device', deviceId: 'd1', agent: true } }),
        undefined
      )
    ).toEqual({ kind: 'cli' })
  })

  it('names a bot only for a verified session in its home, under the same author id', () => {
    const sessionId = createOrcaSessionId(() => '00000000-0000-4000-8000-000000000001')
    const session = (workspaceId: string) =>
      ctx({
        orchestrationCaller: {
          address: formatOrcaSessionAddress(sessionId),
          terminalHandle: null,
          paneKey: 'tab_s:leaf_s',
          orcaSessionId: sessionId,
          sessionId,
          workspaceId
        }
      })
    expect(resolveCanvasActor(session(folderWorkspaceKey('home_a')), undefined)).toEqual({
      kind: 'agent',
      id: 'tab_s:leaf_s',
      label: 'Ada',
      botId: 'bot_a'
    })
    expect(resolveCanvasActor(session('wt_1'), undefined)).toEqual({
      kind: 'agent',
      id: 'tab_s:leaf_s',
      label: null
    })
  })
})
