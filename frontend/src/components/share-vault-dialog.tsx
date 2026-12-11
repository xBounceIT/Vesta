import { MemberIdentity } from '@/components/member-identity'
import { useEffect, useMemo, useState } from 'react'
import { Crown, Share2, Trash2, User, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  vaultApi,
  type GroupSummary,
  type UserSummary,
  type Vault,
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { getInitials, getVaultColor } from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

interface ShareVaultDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  vault: Vault | null
  currentUserId: string
  onVaultUpdated: (vault: Vault) => void
  onLeftVault: (vaultId: string) => void
}

export function ShareVaultDialog({
  open,
  onOpenChange,
  vault,
  currentUserId,
  onVaultUpdated,
  onLeftVault,
}: ShareVaultDialogProps) {
  const [shareMode, setShareMode] = useState<'user' | 'group'>('user')
  const [role, setRole] = useState<'editor' | 'viewer'>('editor')
  const [submitting, setSubmitting] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const directory = useSharingDirectory(vault, open, currentUserId)

  if (!vault) return null

  const handleShareUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetUser = directory.availableUsers.find((u) => u.id === directory.selectedUserId)
    if (!targetUser) {
      toast.error(t('share-vault-dialog.seleziona-un-utente-con-cui-condividere-la-carte'))
      return
    }

    setSubmitting(true)
    try {
      const updated = await vaultApi.shareVault(vault.id, {
        user_id: targetUser.id,
        email: targetUser.email,
        role,
      })
      onVaultUpdated(updated)
      directory.setSelectedUserId('')
      toast.success(
        t('share-vault-dialog.cartella-condivisa-con-v0', { v0: targetUser.name || targetUser.email }),
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('share-vault-dialog.errore-durante-la-condivisione'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleShareGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!directory.selectedGroupId) {
      toast.error(t('share-vault-dialog.seleziona-un-gruppo-con-cui-condividere-la-carte'))
      return
    }

    const targetGroup = directory.availableGroups.find((g) => g.id === directory.selectedGroupId)
    setSubmitting(true)
    try {
      const updated = await vaultApi.shareVaultWithGroup(vault.id, {
        group_id: directory.selectedGroupId,
        role: directory.groupRole,
      })
      onVaultUpdated(updated)
      toast.success(
        targetGroup
          ? t('share-vault-dialog.cartella-condivisa-con-il-gruppo-v0', { v0: targetGroup.name })
          : t('share-vault-dialog.cartella-condivisa-con-il-gruppo'),
      )
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('share-vault-dialog.errore-durante-la-condivisione-con-il-gruppo'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleRoleChange = async (
    memberId: string,
    newRole: 'editor' | 'viewer',
  ) => {
    setBusyId(memberId)
    try {
      const updated = await vaultApi.updateMemberRole(
        vault.id,
        memberId,
        newRole,
      )
      onVaultUpdated(updated)
      toast.success(t('share-vault-dialog.permessi-aggiornati'))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('share-vault-dialog.errore-aggiornamento-ruolo'),
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleRemoveMember = async (
    memberId: string,
    memberEmail: string,
    isSelf: boolean,
  ) => {
    setBusyId(memberId)
    try {
      await vaultApi.removeMember(vault.id, memberId)
      if (isSelf) {
        toast.success(t('share-vault-dialog.hai-lasciato-la-cartella-v0', { v0: vault.name }))
        onLeftVault(vault.id)
        onOpenChange(false)
      } else {
        const nextMembers = vault.members.filter((m) => m.id !== memberId)
        onVaultUpdated({
          ...vault,
          members: nextMembers,
          member_count: Math.max(1, vault.member_count - 1),
          is_shared: nextMembers.length > 1 || vault.shared_groups.length > 0,
        })
        toast.success(t('share-vault-dialog.accesso-rimosso-per-v0', { v0: memberEmail }))
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('share-vault-dialog.errore-rimozione-membro'),
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleGroupRoleChange = async (
    groupId: string,
    newRole: 'editor' | 'viewer',
  ) => {
    setBusyId(`group:${groupId}`)
    try {
      const updated = await vaultApi.updateVaultGroupRole(
        vault.id,
        groupId,
        newRole,
      )
      onVaultUpdated(updated)
      toast.success(t('share-vault-dialog.permessi-del-gruppo-aggiornati'))
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('share-vault-dialog.errore-aggiornamento-permessi-gruppo'),
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleRemoveGroup = async (groupId: string, groupName: string) => {
    setBusyId(`group:${groupId}`)
    try {
      await vaultApi.removeVaultGroup(vault.id, groupId)
      const nextGroups = vault.shared_groups.filter(
        (sg) => sg.group_id !== groupId,
      )
      onVaultUpdated({
        ...vault,
        shared_groups: nextGroups,
        group_count: nextGroups.length,
        is_shared: vault.members.length > 1 || nextGroups.length > 0,
      })
      toast.success(t('share-vault-dialog.accesso-rimosso-per-il-gruppo-v0', { v0: groupName }))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('share-vault-dialog.errore-rimozione-gruppo'),
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-5 text-primary" />
            {t('share-vault-dialog.condivisione-cartella')}{vault.name}"
          </DialogTitle>
          <DialogDescription>
            {t('share-vault-dialog.condividi-questa-cartella-con-singoli-utenti-opp')}</DialogDescription>
        </DialogHeader>

        <div
          className={cn(
            'grid flex-1 grid-cols-1 gap-5 overflow-y-auto pr-1',
            directory.isOwner ? 'lg:grid-cols-[1fr_1.15fr]' : 'lg:grid-cols-1',
          )}
        >
          {directory.isOwner && (
            <div className="space-y-3">
              {/* Mode switcher: User vs Group */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-border/70 bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setShareMode('user')}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors',
                    shareMode === 'user'
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <User className="size-3.5" />
                  {t('share-vault-dialog.condividi-con-utente')}</button>
                <button
                  type="button"
                  onClick={() => setShareMode('group')}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors',
                    shareMode === 'group'
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Users className="size-3.5" />
                  {t('share-vault-dialog.condividi-con-gruppo')}</button>
              </div>

              {shareMode === 'user' ? (
                <ShareWithUserForm
                  handleShareUser={handleShareUser}
                  selectedUserId={directory.selectedUserId}
                  setSelectedUserId={directory.setSelectedUserId}
                  loadingUsers={directory.loadingUsers}
                  availableUsers={directory.availableUsers}
                  role={role}
                  setRole={setRole}
                  submitting={submitting}
                  hasDirectoryUsers={directory.hasDirectoryUsers}
                />
              ) : (
                <ShareWithGroupForm
                  handleShareGroup={handleShareGroup}
                  availableGroups={directory.availableGroups}
                  selectedGroupId={directory.selectedGroupId}
                  setSelectedGroupId={directory.setSelectedGroupId}
                  groupRole={directory.groupRole}
                  setGroupRole={directory.setGroupRole}
                  submitting={submitting}
                />
              )}
            </div>
          )}

          <div
            className={cn(
              'space-y-5',
              directory.isOwner && 'lg:border-l lg:border-border/70 lg:pl-5',
            )}
          >
            <Separator className="lg:hidden" />

          {/* Shared Groups List */}
          {vault.shared_groups.length > 0 && (
            <SharedGroups
              vault={vault}
              busyId={busyId}
              isOwner={directory.isOwner}
              handleGroupRoleChange={handleGroupRoleChange}
              handleRemoveGroup={handleRemoveGroup}
            />
          )}

          {/* Direct User Members List */}
          <SharedMembers
            vault={vault}
            currentUserId={currentUserId}
            isOwner={directory.isOwner}
            busyId={busyId}
            handleRoleChange={handleRoleChange}
            handleRemoveMember={handleRemoveMember}
          />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ShareWithUserForm({
  handleShareUser,
  selectedUserId,
  setSelectedUserId,
  loadingUsers,
  availableUsers,
  role,
  setRole,
  submitting,
  hasDirectoryUsers,
}: {
  handleShareUser: (e: React.FormEvent) => Promise<void>
  selectedUserId: string
  setSelectedUserId: (userId: string) => void
  loadingUsers: boolean
  availableUsers: UserSummary[]
  role: "editor" | "viewer"
  setRole: React.Dispatch<React.SetStateAction<"editor" | "viewer">>
  submitting: boolean
  hasDirectoryUsers: boolean
}) {
  return (
    <form onSubmit={handleShareUser} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="share-user">{t('share-vault-dialog.seleziona-utente')}</Label>
        <div className="flex gap-2">
          <Select
            value={selectedUserId}
            onValueChange={setSelectedUserId}
            disabled={loadingUsers || availableUsers.length === 0}
          >
            <SelectTrigger
              id="share-user"
              className="min-w-0 flex-1 *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:overflow-hidden"
            >
              <SelectValue
                placeholder={
                  loadingUsers
                    ? t('share-vault-dialog.caricamento-utenti')
                    : availableUsers.length === 0
                      ? t('share-vault-dialog.nessun-utente-disponibile')
                      : t('share-vault-dialog.seleziona-un-utente')
                }
              />
            </SelectTrigger>
            <SelectContent
              position="popper"
              className="max-h-64 max-w-sm"
            >
              {availableUsers.map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Avatar className="size-5 shrink-0">
                      <AvatarFallback className="text-[10px]">
                        {getInitials(user.name || user.email)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="truncate font-medium">
                      {user.name}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      ({user.email})
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ShareRoleSelect value={role} onChange={setRole} />
          <Button
            type="submit"
            disabled={
              submitting ||
              !selectedUserId ||
              availableUsers.length === 0
            }
            className="shrink-0"
          >
            <UserPlus className="size-4" />
            {t('share-vault-dialog.condividi')}</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {!loadingUsers && availableUsers.length === 0
            ? !hasDirectoryUsers
              ? t('share-vault-dialog.non-ci-sono-altri-utenti-registrati-disponibili-')
              : t('share-vault-dialog.tutti-gli-utenti-registrati-hanno-gia-accesso-di')
            : role === 'editor'
              ? t('share-vault-dialog.editor-puo-visualizzare-copiare-aggiungere-e-mod')
              : t('share-vault-dialog.sola-lettura-puo-visualizzare-e-copiare-le-crede')}
        </p>
      </div>
    </form>
  )
}

function ShareWithGroupForm({
  handleShareGroup,
  availableGroups,
  selectedGroupId,
  setSelectedGroupId,
  groupRole,
  setGroupRole,
  submitting,
}: {
  handleShareGroup: (e: React.FormEvent) => Promise<void>
  availableGroups: GroupSummary[]
  selectedGroupId: string
  setSelectedGroupId: React.Dispatch<React.SetStateAction<string>>
  groupRole: "editor" | "viewer"
  setGroupRole: React.Dispatch<React.SetStateAction<"editor" | "viewer">>
  submitting: boolean
}) {
  return (
    <form onSubmit={handleShareGroup} className="space-y-3">
      <div className="space-y-1.5">
        <Label>{t('share-vault-dialog.seleziona-gruppo')}</Label>
        {availableGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
            {t('share-vault-dialog.nessun-altro-gruppo-disponibile-da-aggiungere-pu')}</div>
        ) : (
          <>
            <div className="flex gap-2">
              <Select
                value={selectedGroupId}
                onValueChange={setSelectedGroupId}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder={t('share-vault-dialog.scegli-un-gruppo')} />
                </SelectTrigger>
                <SelectContent>
                  {availableGroups.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            'size-2 rounded-full',
                            getVaultColor(g.color).dot,
                          )}
                          style={getVaultColor(g.color).style}
                        />
                        <span>{g.name}</span>
                        <span className="text-xs text-muted-foreground">
                          ({g.member_count}{' '}
                          {g.member_count === 1
                            ? t('share-vault-dialog.membro')
                            : t('share-vault-dialog.membri')}
                          )
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <ShareRoleSelect value={groupRole} onChange={setGroupRole} />

              <Button
                type="submit"
                disabled={submitting}
                className="shrink-0"
              >
                <Share2 className="size-4" />
                {t('share-vault-dialog.condividi')}</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('share-vault-dialog.tutti-i-membri-attuali-e-futuri-del-gruppo-avran')}</p>
          </>
        )}
      </div>
    </form>
  )
}

function SharedGroups({
  vault,
  busyId,
  isOwner,
  handleGroupRoleChange,
  handleRemoveGroup,
}: {
  vault: Vault
  busyId: string | null
  isOwner: boolean
  handleGroupRoleChange: (groupId: string, newRole: "editor" | "viewer") => Promise<void>
  handleRemoveGroup: (groupId: string, groupName: string) => Promise<void>
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('share-vault-dialog.gruppi-con-accesso')}{vault.shared_groups.length})
        </span>
      </div>

      <div className="space-y-2">
        {vault.shared_groups.map((sg) => {
          const palette = getVaultColor(sg.group_color)
          const isBusy = busyId === `group:${sg.group_id}`
          return (
            <div
              key={sg.id}
              className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-lg',
                    palette.bg,
                    palette.text,
                  )}
                  style={palette.style}
                >
                  <Users className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium">
                      {sg.group_name}
                    </p>
                    {sg.is_owner_group && (
                      <Badge
                        variant="secondary"
                        className="gap-1 py-0 text-[10px]"
                      >
                        <Crown className="size-2.5 text-amber-500" />
                        {t('share-vault-dialog.gruppo-proprietario')}</Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {sg.member_count}{' '}
                    {sg.member_count === 1 ? t('share-vault-dialog.membro') : t('share-vault-dialog.membri')}
                    {sg.is_owner_group
                      ? t('share-vault-dialog.gestori-del-gruppo-hanno-accesso-completo')
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {isOwner ? (
                  <>
                    <Select
                      value={sg.role}
                      disabled={isBusy}
                      onValueChange={(v) =>
                        handleGroupRoleChange(
                          sg.group_id,
                          v as 'editor' | 'viewer',
                        )
                      }
                    >
                      <SelectTrigger className="h-8 w-32 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="editor">{t('share-vault-dialog.editor')}</SelectItem>
                        <SelectItem value="viewer">
                          {t('share-vault-dialog.sola-lettura')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {!sg.is_owner_group && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={isBusy}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          handleRemoveGroup(sg.group_id, sg.group_name)
                        }
                        title={t('share-vault-dialog.revoca-accesso-al-gruppo')}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </>
                ) : (
                  <Badge variant="outline">
                    {sg.role === 'editor' ? 'Editor' : t('share-vault-dialog.sola-lettura')}
                  </Badge>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SharedMembers({
  vault,
  currentUserId,
  isOwner,
  busyId,
  handleRoleChange,
  handleRemoveMember,
}: {
  vault: Vault
  currentUserId: ShareVaultDialogProps['currentUserId']
  isOwner: boolean
  busyId: string | null
  handleRoleChange: (memberId: string, newRole: "editor" | "viewer") => Promise<void>
  handleRemoveMember: (memberId: string, memberEmail: string, isSelf: boolean) => Promise<void>
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('share-vault-dialog.persone-con-accesso-diretto')}{vault.members.length})
        </span>
      </div>

      {vault.members.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-muted/20 p-3 text-center text-xs text-muted-foreground">
          {vault.owner_group_name
            ? t('share-vault-dialog.nessun-utente-individuale-extra-tutti-i-membri-d', { v0: vault.owner_group_name })
            : t('share-vault-dialog.nessun-membro-diretto-configurato')}
        </p>
      ) : (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {vault.members.map((member) => {
            const isSelf = member.user_id === currentUserId
            return (
              <div
                key={member.id}
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2"
              >
                <MemberIdentity
                  member={member}
                  isSelf={isSelf}
                  pendingLabel={t('share-vault-dialog.in-attesa-di-accesso')}
                  avatarClassName="size-8"
                />

                <div className="flex shrink-0 items-center gap-1.5">
                  {member.role === 'owner' ? (
                    <Badge variant="secondary" className="gap-1">
                      <Crown className="size-3 text-amber-500" />
                      {t('share-vault-dialog.proprietario')}</Badge>
                  ) : isOwner ? (
                    <>
                      <Select
                        value={member.role}
                        disabled={busyId === member.id}
                        onValueChange={(v) =>
                          handleRoleChange(
                            member.id,
                            v as 'editor' | 'viewer',
                          )
                        }
                      >
                        <SelectTrigger className="h-8 w-32 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="editor">{t('share-vault-dialog.editor')}</SelectItem>
                          <SelectItem value="viewer">
                            {t('share-vault-dialog.sola-lettura')}</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busyId === member.id}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          handleRemoveMember(
                            member.id,
                            member.email,
                            false,
                          )
                        }
                        title={t('share-vault-dialog.revoca-accesso')}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {member.role === 'editor'
                          ? 'Editor'
                          : t('share-vault-dialog.sola-lettura')}
                      </Badge>
                      {isSelf && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busyId === member.id}
                          className="h-7 text-xs text-destructive hover:text-destructive"
                          onClick={() =>
                            handleRemoveMember(
                              member.id,
                              member.email,
                              true,
                            )
                          }
                        >
                          {t('share-vault-dialog.lascia')}</Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function useSharingDirectory(
  vault: Vault | null,
  open: boolean,
  currentUserId: string,
) {
  const [directory, setDirectory] = useState<{
    users: UserSummary[] | null
    requestedUserId: string
  }>({ users: null, requestedUserId: '' })
  const { users, requestedUserId } = directory
  const setSelectedUserId = (requestedUserId: string) => {
    setDirectory((previous) => ({ ...previous, requestedUserId }))
  }
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [groupRole, setGroupRole] = useState<'editor' | 'viewer'>('editor')
  const [availableGroups, setAvailableGroups] = useState<GroupSummary[]>([])

  const isOwner = vault?.role === 'owner'

  useEffect(() => {
    if (!open || !isOwner) return

    let active = true
    setDirectory({ users: null, requestedUserId: '' })
    vaultApi
      .searchUsers()
      .catch(() => {
        if (active) toast.error(t('share-vault-dialog.errore-nel-caricamento-degli-utenti'))
        return []
      })
      .then((users) => {
        if (active) setDirectory({ users, requestedUserId: '' })
      })

    return () => {
      active = false
    }
  }, [open, isOwner, vault?.id])

  const availableUsers = useMemo(() => {
    const memberUserIds = new Set<string>()
    const memberEmails = new Set<string>()
    for (const member of vault?.members ?? []) {
      if (member.user_id) memberUserIds.add(member.user_id)
      memberEmails.add(member.email.toLowerCase())
    }

    return (users ?? []).filter(
      (u) =>
        u.id !== currentUserId &&
        !memberUserIds.has(u.id) &&
        !memberEmails.has(u.email.toLowerCase()),
    )
  }, [users, vault?.members, currentUserId])

  const selectedUserId = availableUsers.find((user) => user.id === requestedUserId)?.id ?? ''

  useEffect(() => {
    if (!open || !isOwner) return
    let active = true
    vaultApi
      .searchGroups('')
      .then((list) => {
        if (!active) return
        const alreadyShared = new Set(
          (vault?.shared_groups ?? []).map((sg) => sg.group_id),
        )
        const filtered = list.filter((g) => !alreadyShared.has(g.id))
        setAvailableGroups(filtered)
        setSelectedGroupId((prev) =>
          filtered.some((g) => g.id === prev) ? prev : (filtered[0]?.id ?? ''),
        )
      })
      .catch(() => {
        // ignore group directory errors
      })

    return () => {
      active = false
    }
  }, [open, isOwner, vault?.shared_groups])

  return {
    availableUsers,
    selectedUserId,
    setSelectedUserId,
    selectedGroupId,
    availableGroups,
    groupRole,
    isOwner,
    loadingUsers: open && isOwner && users === null,
    hasDirectoryUsers: Boolean(users?.length),
    setSelectedGroupId,
    setGroupRole,
  }
}

function ShareRoleSelect({ value, onChange }: {
  value: 'editor' | 'viewer'
  onChange: (value: 'editor' | 'viewer') => void
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => onChange(v as 'editor' | 'viewer')}
    >
      <SelectTrigger className="w-36 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="editor">{t('share-vault-dialog.editor')}</SelectItem>
        <SelectItem value="viewer">{t('share-vault-dialog.sola-lettura')}</SelectItem>
      </SelectContent>
    </Select>
  )
}
