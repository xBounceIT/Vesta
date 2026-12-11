import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import type { GroupMember } from '@/lib/api'
import { getInitials } from '@/lib/vault-utils'

export function MemberIdentity({ member, isSelf, pendingLabel, avatarClassName, initialsClassName }: {
  member: Pick<GroupMember, 'name' | 'email' | 'is_pending'>
  isSelf: boolean
  pendingLabel: string
  avatarClassName: string
  initialsClassName?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar className={avatarClassName}>
        <AvatarFallback className={initialsClassName}>
          {getInitials(member.name || member.email)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-medium">
            {member.name || member.email}
            {isSelf && (
              <span className="ml-1 text-xs text-muted-foreground">
                (tu)
              </span>
            )}
          </p>
          {member.is_pending && (
            <Badge
              variant="outline"
              className="py-0 text-[10px]"
            >
              {pendingLabel}</Badge>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {member.email}
        </p>
      </div>
    </div>
  )
}
