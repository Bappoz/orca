import {
  findTerminalPortal,
  setTerminalPortals,
  useTerminalPortals,
  type TerminalPortalTarget
} from '../../terminal/portal-host/terminal-portal-host'

export type ActivityTerminalPortalTarget = TerminalPortalTarget

export function setActivityTerminalPortals(targets: ActivityTerminalPortalTarget[]): void {
  setTerminalPortals('activity', targets)
}

export function useActivityTerminalPortals(enabled: boolean): ActivityTerminalPortalTarget[] {
  return useTerminalPortals(enabled ? 'activity' : null)
}

export const findActivityTerminalPortal = findTerminalPortal
