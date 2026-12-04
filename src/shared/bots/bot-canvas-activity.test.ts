import { describe, expect, it } from 'vitest'
import type { BotWorkerRow } from './bot-activity-model'
import { botCanvasWorkers, type BotCanvasPane } from './bot-canvas-activity'

function worker(dispatchId: string, paneKey: string | null, hostId?: `runtime:${string}`) {
  const row: BotWorkerRow = {
    kind: 'worker',
    key: dispatchId ? `worker:${dispatchId}` : `agent:${hostId ?? 'local'}:${paneKey}`,
    dispatchId,
    title: dispatchId,
    dot: 'working',
    origin: { kind: 'chat' },
    paneKey,
    workspaceId: null,
    ...(hostId ? { hostId } : {}),
    at: 0,
    worker: null
  }
  return row
}

const PANES: BotCanvasPane[] = [
  { nodeId: 'here', target: { kind: 'local' }, paneKey: 'tab:leaf' },
  { nodeId: 'there', target: { kind: 'environment', environmentId: 'e1' }, paneKey: 'tab:leaf' }
]

const nodes = (
  botTarget: Parameters<typeof botCanvasWorkers>[0],
  workers: BotWorkerRow[],
  inProgress: BotWorkerRow[] = []
) => botCanvasWorkers(botTarget, { workers, inProgress }, PANES).map((w) => w.nodeId)

describe('botCanvasWorkers', () => {
  it('links the same pane key only to the node on the host the worker runs on', () => {
    expect(nodes({ kind: 'local' }, [worker('a', 'tab:leaf')])).toEqual(['here'])
    expect(nodes({ kind: 'local' }, [worker('b', 'tab:leaf', 'runtime:e1')])).toEqual(['there'])
    expect(nodes({ kind: 'environment', environmentId: 'e1' }, [worker('c', 'tab:leaf')])).toEqual([
      'there'
    ])
  })

  it("leaves a worker on a server's own paired computer unlinked", () => {
    // The id names a pairing of that server, which says nothing about this board's environments.
    expect(
      nodes({ kind: 'environment', environmentId: 'e2' }, [worker('a', 'tab:leaf', 'runtime:e1')])
    ).toEqual([null])
  })

  it('keeps a worker with no pane or no node, unlinked', () => {
    expect(nodes({ kind: 'local' }, [worker('a', null), worker('b', 'tab:other')])).toEqual([
      null,
      null
    ])
  })

  it('counts a dispatch listed twice once, and keeps handed agents apart', () => {
    const rows = [worker('a', 'tab:leaf'), worker('', 'tab:x'), worker('', 'tab:y')]
    expect(
      botCanvasWorkers({ kind: 'local' }, { workers: rows, inProgress: [rows[0]!] }, PANES).map(
        (w) => w.key
      )
    ).toEqual(['worker:a', 'agent:local:tab:x', 'agent:local:tab:y'])
  })
})
