import {
  defineOrchestrationMethod,
  defineOrchestrationStreamingMethod
} from '../access/orchestration-method-access'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { readRunGraph } from '../../../../orchestration/db/runs/run-graph-read'
import { streamUntilClosed } from '../stream-until-closed'
import {
  RunGraphParams,
  RunGraphSubscribeParams,
  RunGraphUnsubscribeParams
} from '../../../../../../shared/rpc-contract/orchestration/orchestration-runs-params'
import type { RunGraphFrame } from '../../../../../../shared/orchestration/orchestration-run-graph'

export const ORCHESTRATION_RUN_GRAPH_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.runGraph',
    access: { kind: 'reads', targets: { id: 'run' } },
    permission: 'workspace',
    params: RunGraphParams,
    handler: (params, { runtime }) => {
      const graph = readRunGraph(runtime.getOrchestrationDb(), params.id)
      if (!graph) {
        throw new OrchestrationError('run_not_found', `Run ${params.id} was not found.`)
      }
      return { graph }
    }
  }),
  defineOrchestrationStreamingMethod({
    name: 'orchestration.runGraphSubscribe',
    access: { kind: 'reads', targets: { id: 'run' } },
    permission: 'workspace',
    params: RunGraphSubscribeParams,
    handler: ({ id }, context, emit) => {
      const send = (frame: RunGraphFrame) => emit(frame)
      return streamUntilClosed(
        'run-graph',
        context,
        () => send({ type: 'end' }),
        () => {
          // Read the database bound now: a reset rebinds it and the relay follows the new one.
          const snapshot = () =>
            send({
              type: 'snapshot',
              graph: readRunGraph(context.runtime.getOrchestrationDb(), id)
            })
          snapshot()
          return context.runtime.watchOrchestrationRunGraph((runIds) => {
            if (runIds.has(id)) {
              snapshot()
            }
          })
        }
      )
    }
  }),
  defineOrchestrationMethod({
    name: 'orchestration.runGraphUnsubscribe',
    access: { kind: 'localOnly', targets: {} },
    permission: 'workspace',
    params: RunGraphUnsubscribeParams,
    handler: ({ subscriptionId }, { runtime, connectionId }) => {
      runtime.releaseSubscriptionByRequest(connectionId, subscriptionId)
      return { unsubscribed: true }
    }
  })
]
