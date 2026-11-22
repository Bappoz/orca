import React from 'react'
import { AgentTerminalPreview } from '@/components/dashboard/terminal-preview/AgentTerminalPreview'

/** A read-only view of a local agent's terminal; it never resizes the pty or takes focus. */
export const AgentCardMirror = React.memo(function AgentCardMirror({
  ptyId
}: {
  ptyId: string
}): React.JSX.Element {
  return (
    <div
      aria-hidden
      inert
      className="pointer-events-none min-h-0 flex-1 overflow-hidden rounded-sm border border-border"
    >
      <AgentTerminalPreview ptyId={ptyId} mode="mirror" className="h-full" />
    </div>
  )
})
