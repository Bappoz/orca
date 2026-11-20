import React from 'react'
import { LayoutDashboard } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { HideSidebarMenu } from './sidebar-nav-controls'
import { shouldShowCanvasButton } from './canvas-nav-visibility'

export function SidebarCanvasNavButton(): React.JSX.Element | null {
  const t = useTranslate()
  const show = useAppStore((s) => shouldShowCanvasButton(s.settings))
  const active = useAppStore((s) => s.activeView === 'canvas')
  const openCanvasPage = useAppStore((s) => s.openCanvasPage)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const hide = React.useCallback(() => {
    void updateSettings({ showCanvasButton: false })
  }, [updateSettings])
  if (!show) {
    return null
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          onClick={openCanvasPage}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
            active
              ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
              : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
          )}
        >
          <LayoutDashboard
            className={cn('size-4 shrink-0', !active && 'text-worktree-sidebar-foreground/30')}
            strokeWidth={active ? 2.25 : 1.75}
          />
          <span className="flex-1">{t('canvas.sidebar.label', 'Canvas')}</span>
        </button>
      </ContextMenuTrigger>
      <HideSidebarMenu onHide={hide} />
    </ContextMenu>
  )
}
