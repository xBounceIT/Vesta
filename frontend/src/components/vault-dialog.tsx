import { useState } from 'react'
import { User, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { VaultIcon } from '@/components/vault-icon'
import { getVaultDisplayIcon, VAULT_ICON_OPTIONS } from '@/lib/vault-icons'
import { VaultColorPicker } from '@/components/vault-color-picker'
import { vaultApi, type Group, type Vault } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getVaultColor } from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

interface VaultDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingVault?: Vault | null
  groups?: Group[]
  defaultOwnerGroupId?: string | null
  onSaved: (vault: Vault) => void
}

export function VaultDialog(props: VaultDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <VaultForm key={props.editingVault?.id ?? props.defaultOwnerGroupId} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function VaultForm({
  onOpenChange,
  editingVault,
  groups = [],
  defaultOwnerGroupId = null,
  onSaved,
}: VaultDialogProps) {
  const eligibleGroups = groups.filter((g) => g.my_role !== null)
  const [defaults] = useState(() => vaultFormDefaults(editingVault, eligibleGroups, defaultOwnerGroupId))
  const [name, setName] = useState(defaults.name)
  const [description, setDescription] = useState(defaults.description)
  const [icon, setIcon] = useState(defaults.icon)
  const [color, setColor] = useState(defaults.color)
  const [ownerType, setOwnerType] = useState<'personal' | 'group'>(defaults.ownerType)
  const [ownerGroupId, setOwnerGroupId] = useState(defaults.ownerGroupId)
  const [groupRole, setGroupRole] = useState<'editor' | 'viewer'>('editor')
  const [submitting, setSubmitting] = useState(false)

  const selectedGroup = eligibleGroups.find((g) => g.id === ownerGroupId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error(t('vault-dialog.inserisci-un-nome-per-la-cartella'))
      return
    }

    if (!editingVault && ownerType === 'group' && !ownerGroupId) {
      toast.error(t('vault-dialog.seleziona-un-gruppo-proprietario'))
      return
    }

    setSubmitting(true)
    try {
      const saved = editingVault
        ? await vaultApi.updateVault(editingVault.id, {
            name: name.trim(),
            description: description.trim(),
            icon,
            color,
          })
        : await vaultApi.createVault({
            name: name.trim(),
            description: description.trim(),
            icon,
            color,
            owner_group_id: ownerType === 'group' ? ownerGroupId : null,
            group_role: ownerType === 'group' ? groupRole : undefined,
          })

      toast.success(
        editingVault
          ? t('vault-dialog.cartella-v0-aggiornata', { v0: saved.name })
          : saved.owner_group_name
            ? t('vault-dialog.cartella-v0-creata-per-il-gruppo-v1', { v0: saved.name, v1: saved.owner_group_name })
            : t('vault-dialog.cartella-v0-creata', { v0: saved.name }),
      )
      onSaved(saved)
      onOpenChange(false)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault-dialog.errore-nel-salvataggio-cartella'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {editingVault ? t('vault-dialog.modifica-cartella') : t('vault-dialog.nuova-cartella-vault')}
        </DialogTitle>
        <DialogDescription>
          {t('vault-dialog.organizza-le-credenziali-in-cartelle-dedicate-e-')}</DialogDescription>
      </DialogHeader>

      <form
        onSubmit={handleSubmit}
        className="flex min-h-0 flex-1 flex-col gap-4"
      >
        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto pr-1 sm:grid-cols-[1.35fr_1fr]">
          <div className="space-y-4">
            <VaultOwnerBadge
              editingVault={editingVault}
            />

            {!editingVault && eligibleGroups.length > 0 && (
              <VaultOwnershipFields
                setOwnerType={setOwnerType}
                ownerType={ownerType}
                ownerGroupId={ownerGroupId}
                eligibleGroups={eligibleGroups}
                setOwnerGroupId={setOwnerGroupId}
                groupRole={groupRole}
                setGroupRole={setGroupRole}
                selectedGroup={selectedGroup}
              />
            )}

            <div className="space-y-1.5">
              <Label htmlFor="vault-name">{t('vault-dialog.nome-cartella')}</Label>
              <Input
                id="vault-name"
                placeholder={t('vault-dialog.es-infrastruttura-prod-team-marketing')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-desc">{t('vault-dialog.descrizione-opzionale')}</Label>
              <Textarea
                id="vault-desc"
                placeholder={t('vault-dialog.a-cosa-serve-questa-cartella')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-16"
              />
            </div>

          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t('vault-dialog.icona')}</Label>
              <Select value={icon} onValueChange={setIcon}>
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue placeholder={t('vault-dialog.seleziona-icona')} />
                </SelectTrigger>
                <SelectContent>
                  {VAULT_ICON_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className="flex items-center gap-2">
                        <VaultIcon icon={opt.value} className="size-4" />
                        <span>{opt.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{t('vault-dialog.colore')}</Label>
              <VaultColorPicker value={color} onChange={setColor} />
            </div>
          </div>
        </div>

        <DialogFooter className="border-t pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('vault-dialog.annulla')}</Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? 'Salvataggio...'
              : editingVault
                ? t('vault-dialog.salva-modifiche')
                : t('vault-dialog.crea-cartella')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function VaultOwnershipFields({
  setOwnerType,
  ownerType,
  ownerGroupId,
  eligibleGroups,
  setOwnerGroupId,
  groupRole,
  setGroupRole,
  selectedGroup,
}: {
  setOwnerType: React.Dispatch<React.SetStateAction<"personal" | "group">>
  ownerType: "personal" | "group"
  ownerGroupId: string
  eligibleGroups: Group[]
  setOwnerGroupId: React.Dispatch<React.SetStateAction<string>>
  groupRole: "editor" | "viewer"
  setGroupRole: React.Dispatch<React.SetStateAction<"editor" | "viewer">>
  selectedGroup: Group | undefined
}) {
  return (
    <div className="space-y-2">
      <Label>{t('vault-dialog.proprieta-cartella')}</Label>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setOwnerType('personal')}
          className={cn(
            'flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors',
            ownerType === 'personal'
              ? 'border-primary bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-muted',
          )}
        >
          <User className="size-3.5" />{t('vault-dialog.a-mio-nome')}</button>
        <button
          type="button"
          onClick={() => {
            setOwnerType('group')
            if (!ownerGroupId && eligibleGroups[0]) {
              setOwnerGroupId(eligibleGroups[0].id)
            }
          }}
          className={cn(
            'flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors',
            ownerType === 'group'
              ? 'border-primary bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-muted',
          )}
        >
          <Users className="size-3.5" />{t('vault-dialog.a-nome-di-un-gruppo')}</button>
      </div>

      {ownerType === 'group' && (
        <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/30 p-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">{t('vault-dialog.gruppo')}</Label>
              <Select
                value={ownerGroupId}
                onValueChange={setOwnerGroupId}
              >
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue placeholder={t('vault-dialog.seleziona-gruppo')} />
                </SelectTrigger>
                <SelectContent>
                  {eligibleGroups.map((g) => (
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
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{t('vault-dialog.permessi-membri')}</Label>
              <Select
                value={groupRole}
                onValueChange={(v) =>
                  setGroupRole(v as 'editor' | 'viewer')
                }
              >
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="editor">{t('vault-dialog.editor')}</SelectItem>
                  <SelectItem value="viewer">{t('vault-dialog.sola-lettura')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t('vault-dialog.la-cartella-verra-condivisa-automaticamente-con-')}{' '}
            {selectedGroup
              ? t('vault-dialog.v0-membri', { v0: selectedGroup.member_count })
              : t('vault-dialog.membri')}{' '}
            {t('vault-dialog.del-gruppo-inclusi-i-futuri-membri-aggiunti')}</p>
        </div>
      )}
    </div>
  )
}

function VaultOwnerBadge({
  editingVault,
}: {
  editingVault: Vault | null | undefined
}) {
  return (
    editingVault?.owner_group_name && (
      <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs">
        <Users
          className={cn(
            'size-4 shrink-0',
            getVaultColor(editingVault.owner_group_color ?? 'indigo')
              .text,
          )}
          style={
            getVaultColor(editingVault.owner_group_color ?? 'indigo')
              .style
          }
        />
        <span className="text-muted-foreground">
          {t('vault-dialog.cartella-del-gruppo')}</span>
        <Badge variant="secondary" className="font-medium">
          {editingVault.owner_group_name}
        </Badge>
      </div>
    )
  )
}

function vaultFormDefaults(vault: Vault | null | undefined, eligibleGroups: Group[], defaultGroupId: string | null) {
  if (vault) {
    return {
      name: vault.name,
      description: vault.description,
      icon: getVaultDisplayIcon(vault),
      color: vault.color,
      ownerType: vault.owner_group_id ? 'group' : 'personal',
      ownerGroupId: vault.owner_group_id ?? '',
    } as const
  }
  const group = eligibleGroups.find((candidate) => candidate.id === defaultGroupId)
  return {
    name: '',
    description: '',
    icon: 'folder',
    color: group?.color ?? 'indigo',
    ownerType: group ? 'group' : 'personal',
    ownerGroupId: group?.id ?? eligibleGroups[0]?.id ?? '',
  } as const
}
