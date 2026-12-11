import { afterEach, describe, expect, it, vi } from 'vitest'
import { testOrcaSessionId } from '../../../../../../shared/agent-session/identity/orca-session-address-test-fixture'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { gateResolveAccess } from './run-access-rules'

let db: OrchestrationDb | undefined

afterEach(() => {
  db?.close()
  db = undefined
})

function setup() {
  db = new OrchestrationDb(':memory:')
  const runtime = new OrcaRuntimeService()
  runtime.setOrchestrationDb(db)
  const ownPane = 'tab_own:leaf_own'
  vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue(ownPane)
  db.createRun({
    objective: 'Agent run',
    coordinatorHandle: 'term_own',
    coordinatorPaneKey: ownPane
  })
  const run = db.createRun({
    objective: 'Another run',
    coordinatorHandle: 'term_other',
    coordinatorPaneKey: 'tab_other:leaf_other'
  })
  const task = db.createTask({ runId: run.id, spec: 'Check permission' })
  const gate = db.createGate({ taskId: task.id, question: 'Proceed?' })
  return { runtime, db, run, gate, params: { id: gate.id } }
}

describe('Canvas gate access', () => {
  it('lets the desktop resolve a pending gate and hides foreign gates from agent callers', () => {
    const { runtime, params, run } = setup()
    expect(
      gateResolveAccess({
        params,
        ctx: { runtime, caller: { kind: 'desktop' } },
        caller: undefined
      }).run.id
    ).toBe(run.id)
    expect(() =>
      gateResolveAccess({
        params,
        ctx: { runtime, caller: { kind: 'local-cli' } },
        caller: 'term_own'
      })
    ).toThrow(`Gate not found: ${params.id}`)
  })

  it('keeps session callers under the Run binding even on the desktop route', () => {
    const { runtime, params } = setup()
    const sessionId = testOrcaSessionId('4a1f6c2e-8b3d-4e7a-9c15-0d2b6e8f1a37')
    expect(() =>
      gateResolveAccess({
        params,
        ctx: {
          runtime,
          caller: { kind: 'desktop' },
          orchestrationCaller: {
            address: 'term_worker',
            terminalHandle: 'term_worker',
            paneKey: 'tab_worker:leaf_worker',
            orcaSessionId: sessionId,
            sessionId,
            workspaceId: 'wt'
          }
        },
        caller: undefined
      })
    ).toThrow(/No Run is bound/)
  })

  it('keeps a desktop call with a declared coordinator scoped to that coordinator’s Run', () => {
    const { runtime, params } = setup()
    expect(() =>
      gateResolveAccess({
        params,
        ctx: { runtime, caller: { kind: 'desktop' } },
        caller: 'term_own'
      })
    ).toThrow(`Gate not found: ${params.id}`)
  })

  it('requires a Run binding when a desktop call brings agent evidence', () => {
    const { runtime, params } = setup()
    expect(() =>
      gateResolveAccess({
        params,
        ctx: {
          runtime,
          caller: { kind: 'desktop' },
          orchestrationCompatibilityEvidence: { terminalHandle: 'term_own' }
        },
        caller: undefined
      })
    ).toThrow(/No Run is bound/)
  })

  it('refuses a resolved gate for the desktop as already resolved', () => {
    const { runtime, db, gate, params } = setup()
    db.resolveGate(gate.id, 'yes')
    expect(() =>
      gateResolveAccess({
        params,
        ctx: { runtime, caller: { kind: 'desktop' } },
        caller: undefined
      })
    ).toThrow(`Gate ${params.id} is already resolved`)
  })
})
