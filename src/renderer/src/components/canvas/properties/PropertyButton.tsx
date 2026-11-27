import type React from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function PropertyButton({
  icon: Icon,
  label,
  pressed,
  disabled,
  onClick,
  children
}: {
  icon?: LucideIcon
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            size="icon-sm"
            variant={pressed ? 'secondary' : 'ghost'}
            aria-label={label}
            aria-pressed={pressed}
            disabled={disabled}
            onClick={onClick}
          >
            {Icon ? <Icon className="size-4" /> : children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}
