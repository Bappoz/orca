import React from 'react'
import { Bot, MessageSquare } from 'lucide-react'
import { BotAvatar } from '@/components/bots/BotAvatar'
import {
  BotAvatarStatusBadge,
  botAvatarBadgeCutout,
  useBotAvatarBadgeSleeping
} from '@/components/bots/bot-avatar-status-badge'
import { useWorktreeActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import { foldBotStatus } from '../../../../../shared/bots/bot-row-status'
import type { Bot as AskedBot } from '../../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { useAskedBot, type CanvasAskedBot } from './use-asked-bot'

/** The avatar with the state its sidebar row shows. */
function BotStateFace({ bot }: { bot: AskedBot }): React.JSX.Element {
  const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
  const status = foldBotStatus(useWorktreeActivityStatus(workspaceId), bot.paused)
  const sleeping = useBotAvatarBadgeSleeping(workspaceId, status)
  const badge = { status: status === 'inactive' ? null : status, sleeping }
  return (
    <span className="relative flex shrink-0">
      <BotAvatar
        bot={bot}
        className="size-6 rounded-full text-xs"
        style={botAvatarBadgeCutout(badge)}
      />
      <BotAvatarStatusBadge {...badge} />
    </span>
  )
}

/** The pin's picture: the asked bot's avatar, a generic bot while it is not listed. */
export function AskedBotPinFace({ asked }: { asked: CanvasAskedBot }): React.JSX.Element {
  const bot = useAskedBot(asked)
  if (!asked) {
    return <MessageSquare className="size-4" />
  }
  return bot ? <BotStateFace bot={bot} /> : <Bot className="size-4" />
}
