import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

/** Why a paired-web board cannot start an agent: its launch returns a host-published pane the board cannot place. */
export function canAskAgentOnBoard(boardHost: ExecutionHostId | null): boolean {
  return boardHost === LOCAL_EXECUTION_HOST_ID
}
