import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store'
import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

export function canvasBoardHost(
  state: Pick<ReturnType<typeof useAppStore.getState>, 'runtimeEnvironments'>
): ExecutionHostId | null {
  if (!isWebClientLocation()) {
    return LOCAL_EXECUTION_HOST_ID
  }
  const environment = state.runtimeEnvironments[0]
  return environment ? toRuntimeExecutionHostId(environment.id) : null
}

export function useCanvasBoardHost(): ExecutionHostId | null {
  return useAppStore(canvasBoardHost)
}

// A paired browser lists its serving runtime under a client-side environment id.
export function canvasTargetOfHost(
  hostId: ExecutionHostId,
  boardHost: ExecutionHostId | null
): CanvasTarget | null {
  if (hostId === boardHost) {
    return { kind: 'local' }
  }
  const host = parseExecutionHostId(hostId)
  return boardHost === LOCAL_EXECUTION_HOST_ID && host?.kind === 'runtime'
    ? { kind: 'environment', environmentId: host.environmentId }
    : null
}

export function canvasHostOfTarget(
  target: CanvasTarget,
  boardHost: ExecutionHostId | null
): ExecutionHostId | null {
  if (target.kind === 'local') {
    return boardHost
  }
  return boardHost === LOCAL_EXECUTION_HOST_ID
    ? toRuntimeExecutionHostId(target.environmentId)
    : null
}
