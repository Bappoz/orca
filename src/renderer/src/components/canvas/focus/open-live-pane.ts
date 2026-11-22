import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { AgentCardData } from '../live/live-node-types'
import { paneTabLocation, type PanePtyState } from '../live/pane-pty'
import { useCanvasLivePane } from './canvas-live-pane'

/** Puts a card live when it can be; a refusal says why (toast) and leaves the store as it was. */
export function openLivePane(
  boardId: string,
  nodeId: string,
  data: AgentCardData,
  state: PanePtyState
): boolean {
  if (data.ended) {
    return false
  }
  if (data.target.kind !== 'local') {
    toast.error(
      translate(
        'canvas.live.remoteFocus',
        "Live terminals from another host can't open on the board yet."
      )
    )
    return false
  }
  if (!paneTabLocation(data.paneKey, state)) {
    toast.error(translate('canvas.live.notOpenHere', 'This terminal is not open in this window.'))
    return false
  }
  useCanvasLivePane.getState().open(boardId, nodeId)
  return true
}
