import React from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { tabAgentLaunchOptionDisabled } from '@/components/tab-bar/create-entry/tab-agent-launch-options'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore, reportCanvasFailure } from '../state/canvas-store'
import { setBoardSettings } from '../state/canvas-board-client'
import {
  createCanvasPane,
  useCanvasAgentOptions,
  useCanvasWorkspaces,
  type CanvasCreateWhat
} from './use-canvas-create'

function WorkspaceRow({
  boardId,
  worktreeId,
  onPick
}: {
  boardId: string
  worktreeId: string | null
  onPick: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { workspaces } = useCanvasWorkspaces(true)
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const [listOpen, setListOpen] = React.useState(worktreeId === null)
  const current = workspaces.find((workspace) => workspace.id === worktreeId)
  const isDefault = !worktreeId || board?.defaultWorkspace?.worktreeId === worktreeId
  const saveDefault = async (): Promise<void> => {
    if (!worktreeId) {
      return
    }
    try {
      const saved = await setBoardSettings(boardId, {
        defaultWorkspace: { target: { kind: 'local' }, worktreeId }
      })
      useCanvasStore.getState().applyFrame(boardId, { type: 'snapshot', board: saved })
      toast.success(t('canvas.create.defaultSaved', 'Saved as the board default.'))
    } catch (error) {
      reportCanvasFailure(error, t('canvas.create.defaultFailed', 'Could not save the default.'))
    }
  }
  return (
    <div className="flex flex-col gap-1 border-b border-border p-1.5">
      <Button
        variant="ghost"
        size="sm"
        className="justify-between"
        aria-expanded={listOpen}
        onClick={() => setListOpen((open) => !open)}
      >
        <span className="truncate">
          {current?.name ?? t('canvas.create.pickWorkspace', 'Choose a workspace')}
        </span>
        <ChevronsUpDown className="size-4" />
      </Button>
      {listOpen ? (
        <Command>
          <CommandInput
            autoFocus
            placeholder={t('canvas.create.searchWorkspaces', 'Search workspaces')}
          />
          <CommandList>
            <CommandGroup>
              {workspaces.map((workspace) => (
                <CommandItem
                  key={workspace.id}
                  value={workspace.id}
                  keywords={[workspace.name]}
                  onSelect={() => {
                    onPick(workspace.id)
                    setListOpen(false)
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                  {workspace.id === worktreeId ? <Check className="size-4" /> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      ) : null}
      {!isDefault ? (
        <Button variant="ghost" size="sm" onClick={() => void saveDefault()}>
          {t('canvas.create.useAsDefault', 'Use as board default')}
        </Button>
      ) : null}
    </div>
  )
}

function AgentList({
  worktreeId,
  onSelect
}: {
  worktreeId: string
  onSelect: (what: CanvasCreateWhat) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = React.useState('')
  const options = useCanvasAgentOptions(worktreeId, true, query)
  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        autoFocus
        placeholder={t('canvas.create.searchAgents', 'Search agents and setups')}
      />
      <CommandList>
        <CommandGroup>
          {options.map((option) => {
            const disabled = tabAgentLaunchOptionDisabled(option)
            return (
              <CommandItem
                key={option.id ?? option.agent}
                value={option.id ?? option.agent}
                disabled={disabled}
                onSelect={() => {
                  if (!disabled) {
                    onSelect({ kind: 'agent', option })
                  }
                }}
              >
                <AgentIcon agent={option.agent} size={16} />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
              </CommandItem>
            )
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

/** Module-level so the component stays compiler-friendly: no try/finally in render scope. */
function startCreate(
  args: Parameters<typeof createCanvasPane>[0],
  setBusy: (busy: boolean) => void,
  onDone: () => void
): void {
  setBusy(true)
  void createCanvasPane(args)
    .then((done) => {
      if (done) {
        onDone()
      }
    })
    .finally(() => setBusy(false))
}

/** New agent / Terminal chooser, opened by `createRequest` at the requested board point. */
export function CanvasCreatePopover({ boardId }: { boardId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const flow = useReactFlow()
  const request = useCanvasStore((s) => s.createRequest)
  const clearCreate = useCanvasStore((s) => s.clearCreate)
  const board = useCanvasStore((s) => s.boardsById[boardId])
  // Bot requests open BotNodePicker instead.
  const paneRequest = request?.kind === 'bot' ? null : request
  const { workspaces, activeId } = useCanvasWorkspaces(paneRequest !== null)
  const [picked, setPicked] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    if (!request) {
      setPicked(null)
    }
  }, [request])
  if (!paneRequest) {
    return null
  }
  const known = (id: string | null | undefined): string | null =>
    id && workspaces.some((workspace) => workspace.id === id) ? id : null
  const worktreeId =
    known(picked) ?? known(board?.defaultWorkspace?.worktreeId) ?? known(activeId) ?? null
  const screen = flow.flowToScreenPosition(paneRequest.point)
  const run = (what: CanvasCreateWhat): void => {
    if (worktreeId && !busy) {
      startCreate({ boardId, worktreeId, point: paneRequest.point, what }, setBusy, clearCreate)
    }
  }
  return (
    <Popover open onOpenChange={(open) => (open ? undefined : clearCreate())}>
      <PopoverAnchor asChild>
        <span aria-hidden className="fixed size-0" style={{ left: screen.x, top: screen.y }} />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-64" data-canvas-node-controls>
        {workspaces.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            {t('canvas.create.noWorkspace', 'No local workspace to open it in.')}
          </p>
        ) : (
          <>
            <WorkspaceRow boardId={boardId} worktreeId={worktreeId} onPick={setPicked} />
            {!worktreeId ? null : paneRequest.kind === 'agent' ? (
              <AgentList worktreeId={worktreeId} onSelect={run} />
            ) : (
              <div className="p-1.5">
                <Button
                  size="sm"
                  className="w-full"
                  autoFocus
                  disabled={busy}
                  onClick={() => run({ kind: 'terminal' })}
                >
                  {t('canvas.create.openTerminal', 'Open terminal')}
                </Button>
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
