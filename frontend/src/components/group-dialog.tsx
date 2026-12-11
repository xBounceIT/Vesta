import { useEffect, useState } from 'react'
import { UserCheck, Users, X } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import { VaultColorPicker } from '@/components/vault-color-picker'
import { vaultApi, type Group, type UserSummary } from '@/lib/api'
import { t } from '@/lib/i18n'

interface GroupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingGroup?: Group | null
  onSaved: (group: Group) => void
}

export function GroupDialog(props: GroupDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <GroupForm key={props.editingGroup?.id} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function GroupForm({
  open,
  onOpenChange,
  editingGroup,
  onSaved,
}: GroupDialogProps) {
  const [details, setDetails] = useState(() => ({
    name: editingGroup?.name ?? '',
    description: editingGroup?.description ?? '',
    color: editingGroup?.color ?? 'indigo',
  }))
  const { name, description, color } = details
  const updateDetails = (patch: Partial<typeof details>) => {
    setDetails((previous) => ({ ...previous, ...patch }))
  }
  const [members, setMembers] = useState<{ query: string; selected: UserSummary[] }>({ query: '', selected: [] })
  const { query: memberInput, selected: selectedMembers } = members
  const [result, setResult] = useState<{ query: string; users: UserSummary[] } | null>(null)
  const added = new Set(selectedMembers.map((user) => user.id))
  const suggestions = result?.query === memberInput ? result.users.filter((user) => !added.has(user.id)) : []
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open || editingGroup) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const users = await vaultApi.searchUsers(memberInput)
        if (!active) return
        setResult({ query: memberInput, users })
      } catch {
        // ignore autocomplete errors
      }
    }, 150)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [memberInput, open, editingGroup])

  const addMember = (user: UserSummary) => {
    setMembers(({ selected }) => ({
      query: '',
      selected: selected.some((member) => member.id === user.id) ? selected : [...selected, user],
    }))
  }

  const removeMember = (userId: string) => {
    setMembers((previous) => ({
      ...previous,
      selected: previous.selected.filter((member) => member.id !== userId),
    }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error(t('group-dialog.inserisci-un-nome-per-il-gruppo'))
      return
    }

    setSubmitting(true)
    try {
      const saved = editingGroup
        ? await vaultApi.updateGroup(editingGroup.id, {
            name: name.trim(),
            description: description.trim(),
            color,
          })
        : await vaultApi.createGroup({
            name: name.trim(),
            description: description.trim(),
            color,
            member_ids: selectedMembers.map((u) => u.id),
          })

      toast.success(
        editingGroup
          ? t('group-dialog.gruppo-v0-aggiornato', { v0: saved.name })
          : t('group-dialog.gruppo-v0-creato', { v0: saved.name }),
      )
      onSaved(saved)
      onOpenChange(false)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('group-dialog.errore-nel-salvataggio-del-gruppo'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Users className="size-5 text-primary" />
          {editingGroup ? t('group-dialog.modifica-gruppo') : t('group-dialog.nuovo-gruppo')}
        </DialogTitle>
        <DialogDescription>
          {editingGroup
            ? t('group-dialog.aggiorna-il-nome-la-descrizione-o-il-colore-del-')
            : t('group-dialog.raggruppa-gli-utenti-per-condividere-cartelle-o-')}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="group-name">{t('group-dialog.nome-gruppo')}</Label>
            <Input
              id="group-name"
              placeholder={t('group-dialog.es-devops-engineering-marketing')}
              value={name}
              onChange={(e) => updateDetails({ name: e.target.value })}
              data-initial-focus
              required
            />
          </div>

          <div className="space-y-2">
            <Label>{t('group-dialog.colore')}</Label>
            <VaultColorPicker value={color} onChange={(color) => updateDetails({ color })} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="group-desc">{t('group-dialog.descrizione-opzionale')}</Label>
          <Textarea
            id="group-desc"
            placeholder={t('group-dialog.chi-fa-parte-di-questo-gruppo-o-quale-area-gesti')}
            value={description}
            onChange={(e) => updateDetails({ description: e.target.value })}
            className="min-h-16"
          />
        </div>

        {!editingGroup && (
          <div className="space-y-2">
            <Label htmlFor="group-initial-member">
              {t('group-dialog.aggiungi-membri-iniziali-opzionale')}</Label>
            <Input
              id="group-initial-member"
              type="text"
              placeholder={t('group-dialog.cerca-utenti-per-nome-o-email')}
              value={memberInput}
              onChange={(e) => {
                const query = e.target.value
                setMembers((previous) => ({ ...previous, query }))
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (suggestions.length > 0) {
                    addMember(suggestions[0])
                  }
                }
              }}
            />

            {selectedMembers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedMembers.map((u) => (
                  <Badge
                    key={u.id}
                    variant="secondary"
                    className="gap-1 pr-1 pl-2 text-xs"
                  >
                    <span>
                      {u.name}{' '}
                      <span className="text-muted-foreground">
                        ({u.email})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeMember(u.id)}
                      className="rounded-md p-0.5 hover:bg-background/60"
                      aria-label={t('group-dialog.rimuovi-v0', { v0: u.name })}
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            {suggestions.length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-2">
                <p className="mb-1.5 px-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                  {t('group-dialog.utenti-della-piattaforma')}</p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {suggestions.slice(0, 8).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => addMember(u)}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                    >
                      <UserCheck className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium">{u.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {u.email}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('group-dialog.annulla')}</Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? 'Salvataggio...'
              : editingGroup
                ? t('group-dialog.salva-modifiche')
                : t('group-dialog.crea-gruppo')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
