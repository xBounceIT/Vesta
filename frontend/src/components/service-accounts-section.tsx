import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  Clock,
  Copy,
  FolderLock,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { ServiceAccountDialog } from '@/components/service-account-dialog'
import { AlertDialog, DestructiveConfirmation } from '@/components/ui/alert-dialog'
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
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { VaultIcon } from '@/components/vault-icon'
import { getVaultDisplayIcon } from '@/lib/vault-icons'
import {
  vaultApi,
  type CreatedServiceAccountKey,
  type ServiceAccount,
  type ServiceAccountKey,
  type ServiceAccountResources,
} from '@/lib/api'
import { cn, copyToClipboard } from '@/lib/utils'
import {
  formatRelativeDate,
  formatShortDate,
  getVaultColor,
} from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

interface ServiceAccountsSectionProps {
  onAccountsChanged?: (accounts: ServiceAccount[]) => void
}

type StatusFilter = '' | 'active' | 'disabled'

interface RevealedSecretState {
  accountId: string
  key: CreatedServiceAccountKey
}

export function ServiceAccountsSection({
  onAccountsChanged,
}: ServiceAccountsSectionProps) {

  const [busyAccountId, setBusyAccountId] = useState<string | null>(null)
  const [pendingDeleteAccount, setPendingDeleteAccount] =
    useState<ServiceAccount | null>(null)

  const directory = useServiceAccounts(onAccountsChanged, setBusyAccountId)

  const keys = useServiceAccountKeys(directory, setBusyAccountId)

  const handleSavedAccount = (
    saved: ServiceAccount,
    initialKey: CreatedServiceAccountKey | null,
  ) => {
    directory.updateAccounts((prev) => {
      const exists = prev.some((a) => a.id === saved.id)
      const next = exists
        ? prev.map((a) => (a.id === saved.id ? saved : a))
        : [saved, ...prev]
      return next
    })
    if (initialKey) {
      keys.setRevealedSecret({ accountId: saved.id, key: initialKey })
    }
  }

  const confirmDeleteAccount = async () => {
    if (!pendingDeleteAccount) return
    const target = pendingDeleteAccount
    setPendingDeleteAccount(null)
    setBusyAccountId(target.id)
    try {
      await vaultApi.deleteServiceAccount(target.id)
      directory.updateAccounts((prev) => {
        return prev.filter((a) => a.id !== target.id)
      })
      keys.setRevealedSecret((current) => current?.accountId === target.id ? null : current)
      toast.success(t('service-accounts-section.service-account-v0-eliminato', { v0: target.name }))
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('service-accounts-section.errore-durante-l-eliminazione-del-service-accoun'),
      )
    } finally {
      setBusyAccountId(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Toolbar */}
      <ServiceAccountToolbar directory={directory} />

      <ScrollArea className="min-h-0 flex-1 px-5 pb-6 sm:px-6">
        <div className="space-y-4">
          {/* One-Time Secret Key Reveal Banner */}
          {keys.revealedSecret && (
            <CreatedAccountKeyBanner
              revealedSecret={keys.revealedSecret}
              setRevealedSecret={keys.setRevealedSecret}
              copyText={keys.copyText}
              setCopiedSecret={keys.setCopiedSecret}
              copiedSecret={keys.copiedSecret}
              revealedCurl={keys.revealedCurl}
              setCopiedCurl={keys.setCopiedCurl}
              copiedCurl={keys.copiedCurl}
            />
          )}

          {/* List */}
          {directory.loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="space-y-3 rounded-xl border border-border/60 bg-card/40 p-4"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-10 rounded-xl" />
                      <div className="space-y-2">
                        <Skeleton className="h-4 w-44" />
                        <Skeleton className="h-3 w-64" />
                      </div>
                    </div>
                    <Skeleton className="h-8 w-36 rounded-lg" />
                  </div>
                  <Skeleton className="h-8 w-full rounded-lg" />
                </div>
              ))}
            </div>
          ) : directory.filteredAccounts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/20 px-6 py-16 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-muted text-foreground sync-security:bg-[#ff9c00]/15 sync-security:text-[#ff9c00]">
                <Bot className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold">
                {directory.accounts.length === 0
                  ? t('service-accounts-section.nessun-service-account-configurato')
                  : t('service-accounts-section.nessun-service-account-corrisponde-ai-filtri')}
              </p>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
                {directory.accounts.length === 0
                  ? t('service-accounts-section.crea-un-utente-di-sistema-dedicato-per-ci-cd-scr')
                  : t('service-accounts-section.prova-a-modificare-i-criteri-di-ricerca-o-il-fil')}
              </p>
              {directory.accounts.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={directory.openCreateDialog}
                  className="mt-4 gap-1.5"
                >
                  <Plus className="size-4" />
                  {t('service-accounts-section.crea-il-primo-service-account')}</Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {directory.filteredAccounts.map((sa) => {
                const isBusy = busyAccountId === sa.id
                return (
                  <ServiceAccountCard key={sa.id}
                    sa={sa}
                    isBusy={isBusy}
                    handleToggleActive={directory.handleToggleActive}
                    openEditDialog={directory.openEditDialog}
                    setKeyDialogAccount={keys.setKeyDialogAccount}
                    setNewKeyName={keys.setNewKeyName}
                    setNewKeyExpiry={keys.setNewKeyExpiry}
                    setPendingDeleteAccount={setPendingDeleteAccount}
                    setPendingRevokeKey={keys.setPendingRevokeKey}
                  />
                )
              })}
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Create / Edit Service Account Dialog */}
      <ServiceAccountDialog
        open={directory.dialogOpen}
        onOpenChange={directory.setDialogOpen}
        editingAccount={directory.editingAccount}
        resources={directory.resources}
        loadingResources={directory.loadingResources}
        onSaved={handleSavedAccount}
      />

      {/* Generate Additional API Key Dialog */}
      <CreateAccountKeyDialog
        keyDialogAccount={keys.keyDialogAccount}
        setKeyDialogAccount={keys.setKeyDialogAccount}
        handleCreateKey={keys.handleCreateKey}
        newKeyName={keys.newKeyName}
        setNewKeyName={keys.setNewKeyName}
        newKeyExpiry={keys.newKeyExpiry}
        setNewKeyExpiry={keys.setNewKeyExpiry}
        creatingKey={keys.creatingKey}
      />

      {/* Delete Service Account Confirmation */}
      <AlertDialog
        open={Boolean(pendingDeleteAccount)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteAccount(null)
        }}
      >
        <DestructiveConfirmation
          title={t('service-accounts-section.eliminare-questo-service-account')}
          actionLabel={t('service-accounts-section.elimina-service-account')}
          cancelLabel={t('service-accounts-section.annulla')}
          onConfirm={confirmDeleteAccount}
        >
          {t('service-accounts-section.il-service-account')}{' '}
          <strong className="text-foreground">
            "{pendingDeleteAccount?.name}"
          </strong>{' '}
          {t('service-accounts-section.e-tutte-le-sue-chiavi-api-verranno-eliminati-def')}
        </DestructiveConfirmation>
      </AlertDialog>

      {/* Revoke Single API Key Confirmation */}
      <AlertDialog
        open={Boolean(keys.pendingRevokeKey)}
        onOpenChange={(open) => {
          if (!open) keys.setPendingRevokeKey(null)
        }}
      >
        <DestructiveConfirmation
          title={t('service-accounts-section.revocare-questa-chiave-api')}
          actionLabel={t('service-accounts-section.revoca-chiave')}
          cancelLabel={t('service-accounts-section.annulla')}
          onConfirm={keys.confirmRevokeKey}
        >
          {t('service-accounts-section.la-chiave')}{' '}
          <strong className="text-foreground">
            "{keys.pendingRevokeKey?.key.name}"
          </strong>{' '}
          (
          <code className="font-mono">
            {keys.pendingRevokeKey?.key.key_prefix}
          </code>
          {t('service-accounts-section.del-service-account')}{' '}
          <strong className="text-foreground">
            {keys.pendingRevokeKey?.account.name}
          </strong>{' '}
          {t('service-accounts-section.verra-disattivata-immediatamente')}
        </DestructiveConfirmation>
      </AlertDialog>
    </div>
  )
}

function ServiceAccountCard({
  sa,
  isBusy,
  handleToggleActive,
  openEditDialog,
  setKeyDialogAccount,
  setNewKeyName,
  setNewKeyExpiry,
  setPendingDeleteAccount,
  setPendingRevokeKey,
}: {
  sa: ServiceAccount
  isBusy: boolean
  handleToggleActive: (account: ServiceAccount) => Promise<void>
  openEditDialog: (account: ServiceAccount) => Promise<void>
  setKeyDialogAccount: React.Dispatch<React.SetStateAction<ServiceAccount | null>>
  setNewKeyName: React.Dispatch<React.SetStateAction<string>>
  setNewKeyExpiry: React.Dispatch<React.SetStateAction<string>>
  setPendingDeleteAccount: React.Dispatch<React.SetStateAction<ServiceAccount | null>>
  setPendingRevokeKey: React.Dispatch<React.SetStateAction<{ account: ServiceAccount; key: ServiceAccountKey; } | null>>
}) {
  return (
    <div

      className={cn(
        'space-y-3.5 rounded-2xl border p-4 transition-colors',
        sa.is_active
          ? 'border-border/70 bg-card/45 hover:border-border'
          : 'border-border/50 bg-card/20 opacity-80',
      )}
    >
      {/* Top Row: Identity & Main Actions */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-xl border',
              sa.is_active
                ? 'border-border bg-muted text-foreground sync-security:border-[#ff9c00]/30 sync-security:bg-[#ff9c00]/15 sync-security:text-[#ff9c00]'
                : 'border-border bg-muted text-muted-foreground',
            )}
          >
            <Bot className="size-5" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-foreground">
                {sa.name}
              </h3>
              {sa.is_active ? (
                <Badge
                  variant="secondary"
                  className="border-emerald-500/30 bg-emerald-500/15 px-2 py-0 text-[10px] font-semibold text-emerald-400"
                >
                  {t('service-accounts-section.attivo')}</Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 px-2 py-0 text-[10px] font-semibold text-amber-400"
                >
                  {t('service-accounts-section.disabilitato')}</Badge>
              )}
              <Badge
                variant={
                  sa.permission === 'read_write'
                    ? 'default'
                    : 'outline'
                }
                className="px-2 py-0 text-[10px]"
              >
                {sa.permission === 'read_write'
                  ? t('service-accounts-section.lettura-scrittura')
                  : t('service-accounts-section.sola-lettura')}
              </Badge>
              {sa.allowed_ip_cidrs.length > 0 && (
                <Badge
                  variant="outline"
                  title={sa.allowed_ip_cidrs.join(', ')}
                  className="border-sky-500/40 bg-sky-500/10 px-2 py-0 text-[10px] font-semibold text-sky-400"
                >
                  IP: {sa.allowed_ip_cidrs.length}{' '}
                  {sa.allowed_ip_cidrs.length === 1
                    ? 'regola'
                    : 'regole'}
                </Badge>
              )}
            </div>

            <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
              {sa.email}
            </p>
            {sa.description && (
              <p className="mt-1 text-xs text-muted-foreground">
                {sa.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/50 px-2.5 py-1 text-[11px] text-muted-foreground"
            title={
              sa.is_active
                ? t('service-accounts-section.disabilita-service-account')
                : t('service-accounts-section.riattiva-service-account')
            }
          >
            <span>{sa.is_active ? 'Attivo' : 'Sospeso'}</span>
            <Switch
              checked={sa.is_active}
              disabled={isBusy}
              onCheckedChange={() => handleToggleActive(sa)}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isBusy}
            onClick={() => openEditDialog(sa)}
            className="h-8 gap-1 px-2.5 text-xs"
          >
            <Pencil className="size-3.5" />
            <span>{t('service-accounts-section.modifica-scope')}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isBusy}
            onClick={() => {
              setKeyDialogAccount(sa)
              setNewKeyName('')
              setNewKeyExpiry('90')
            }}
            className="h-8 gap-1 px-2.5 text-xs"
          >
            <Plus className="size-3.5" />
            <span>{t('service-accounts-section.chiave-api')}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isBusy}
            onClick={() => setPendingDeleteAccount(sa)}
            className="size-8 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
            title={t('service-accounts-section.elimina-v0', { v0: sa.name })}
            aria-label={t('service-accounts-section.elimina-v0', { v0: sa.name })}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {/* Scope Section: Assigned Folders & Specific Credentials */}
      <div className="space-y-2 rounded-xl border border-border/60 bg-background/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5 font-semibold tracking-wider uppercase">
            <FolderLock className="size-3.5 text-brand-ink sync-security:text-[#ff9c00]" />
            {t('service-accounts-section.accessi-autorizzati')}</span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1">
              <Calendar className="size-3" />
              {t('service-accounts-section.creato')} {formatShortDate(sa.created_at)}
              {sa.created_by_name
                ? ` da ${sa.created_by_name}`
                : ''}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="size-3 text-emerald-400" />
              {sa.last_used_at
                ? t('service-accounts-section.ultimo-uso-v0-1', { v0: formatRelativeDate(sa.last_used_at) })
                : t('service-accounts-section.mai-utilizzato')}
            </span>
          </div>
        </div>

        {sa.vaults.length === 0 && sa.credentials.length === 0 ? (
          <p className="text-xs text-amber-400">
            {t('service-accounts-section.nessuna-cartella-o-credenziale-assegnata-usa-mod')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {sa.vaults.map((v) => {
              const palette = getVaultColor(v.color)
              return (
                <Badge
                  key={`vault-${v.id}`}
                  variant="secondary"
                  className="gap-1.5 rounded-lg border border-border/70 bg-card px-2 py-0.5 text-[11px] font-medium"
                >
                  <VaultIcon
                    icon={getVaultDisplayIcon(v)}
                    className={cn('size-3', palette.text)}
                    style={palette.style}
                  />
                  <span>{t('service-accounts-section.cartella-colon')} {v.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    ({v.credential_count})
                  </span>
                </Badge>
              )
            })}

            {sa.credentials.map((c) => (
              <Badge
                key={`cred-${c.id}`}
                variant="outline"
                className="gap-1.5 rounded-lg border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground sync-security:text-foreground sync-security:border-[#ff9c00]/30 sync-security:bg-[#ff9c00]/10"
              >
                <KeyRound className="size-3 text-muted-foreground sync-security:text-[#ff9c00]" />
                <span>{c.title}</span>
                <span className="text-[10px] text-muted-foreground">
                  ({c.vault_name})
                </span>
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* API Keys Sub-list */}
      <ServiceAccountKeys
        sa={sa}
        isBusy={isBusy}
        setPendingRevokeKey={setPendingRevokeKey}
      />
    </div>
  )
}

function CreateAccountKeyDialog({
  keyDialogAccount,
  setKeyDialogAccount,
  handleCreateKey,
  newKeyName,
  setNewKeyName,
  newKeyExpiry,
  setNewKeyExpiry,
  creatingKey,
}: {
  keyDialogAccount: ServiceAccount | null
  setKeyDialogAccount: React.Dispatch<React.SetStateAction<ServiceAccount | null>>
  handleCreateKey: (e: React.FormEvent) => Promise<void>
  newKeyName: string
  setNewKeyName: React.Dispatch<React.SetStateAction<string>>
  newKeyExpiry: string
  setNewKeyExpiry: React.Dispatch<React.SetStateAction<string>>
  creatingKey: boolean
}) {
  return (
    <Dialog
      open={Boolean(keyDialogAccount)}
      onOpenChange={(open) => {
        if (!open) setKeyDialogAccount(null)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4.5 text-brand-ink sync-security:text-[#ff9c00]" />
            {t('service-accounts-section.nuova-chiave-api')}</DialogTitle>
          <DialogDescription>
            {t('service-accounts-section.genera-una-nuova-chiave-api')}<code>ve_sa_...</code>{t('service-accounts-section.per')}{' '}
            <strong className="text-foreground">
              {keyDialogAccount?.name}
            </strong>
            {t('service-accounts-section.ideale-per-la-rotazione-a-zero-downtime')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleCreateKey} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sa-new-key-name" className="text-xs">
                {t('service-accounts-section.nome-chiave-api')}</Label>
              <Input
                id="sa-new-key-name"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder={t('service-accounts-section.es-rotazione-q4-cluster-eu-west')}
                maxLength={80}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sa-new-key-expiry" className="text-xs">
                {t('service-accounts-section.scadenza')}</Label>
              <Select value={newKeyExpiry} onValueChange={setNewKeyExpiry}>
                <SelectTrigger id="sa-new-key-expiry" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">{t('service-accounts-section.30-giorni')}</SelectItem>
                  <SelectItem value="90">{t('service-accounts-section.90-giorni')}</SelectItem>
                  <SelectItem value="365">{t('service-accounts-section.1-anno')}</SelectItem>
                  <SelectItem value="never">{t('service-accounts-section.nessuna-scadenza')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setKeyDialogAccount(null)}
              disabled={creatingKey}
            >
              {t('service-accounts-section.annulla')}</Button>
            <Button type="submit" disabled={creatingKey}>
              {creatingKey ? 'Generazione...' : t('service-accounts-section.genera-chiave-api')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CreatedAccountKeyBanner({
  revealedSecret,
  setRevealedSecret,
  copyText,
  setCopiedSecret,
  copiedSecret,
  revealedCurl,
  setCopiedCurl,
  copiedCurl,
}: {
  revealedSecret: RevealedSecretState & { accountName: string }
  setRevealedSecret: React.Dispatch<React.SetStateAction<RevealedSecretState | null>>
  copyText: (text: string, label: string, onFlag?: (v: boolean) => void) => Promise<void>
  setCopiedSecret: React.Dispatch<React.SetStateAction<boolean>>
  copiedSecret: boolean
  revealedCurl: string
  setCopiedCurl: React.Dispatch<React.SetStateAction<boolean>>
  copiedCurl: boolean
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-500 dark:text-emerald-400">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            {t('service-accounts-section.chiave-api-generata-per', {
              account: revealedSecret.accountName,
              keyName: revealedSecret.key.key.name,
            })}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setRevealedSecret(null)}
        >
          {t('service-accounts-section.chiudi')}</Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('service-accounts-section.copia-e-salva-subito-questa-chiave-api-per-motiv')}{' '}
        <strong className="text-foreground">{t('service-accounts-section.una-sola-volta')}</strong> {t('service-accounts-section.ed-e-archiviata-esclusivamente-come-hash-sha-256')}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="flex-1 rounded-lg border bg-background px-3 py-2 font-mono text-xs break-all select-all">
          {revealedSecret.key.secret_key}
        </code>
        <Button
          type="button"
          size="sm"
          onClick={() =>
            copyText(
              revealedSecret.key.secret_key,
              t('service-accounts-section.chiave-api-service-account'),
              setCopiedSecret,
            )
          }
        >
          {copiedSecret ? (
            <>
              <Check className="size-3.5" />
              {t('service-accounts-section.copiata')}</>
          ) : (
            <>
              <Copy className="size-3.5" />
              {t('service-accounts-section.copia-chiave')}</>
          )}
        </Button>
      </div>

      <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/70 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <Terminal className="size-3.5 text-emerald-400" />
            {t('service-accounts-section.esempio-chiamata-api-authorization-bearer-o-x-ap')}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() =>
              copyText(revealedCurl, t('service-accounts-section.comando-curl'), setCopiedCurl)
            }
          >
            {copiedCurl ? (
              <>
                <Check className="size-3 text-emerald-500" />
                {t('service-accounts-section.copiato')}</>
            ) : (
              <>
                <Copy className="size-3" />
                {t('service-accounts-section.copia-curl')}</>
            )}
          </Button>
        </div>
        <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-foreground">
          {revealedCurl}
        </pre>
      </div>
    </div>
  )
}

function useServiceAccounts(onAccountsChanged: ((accounts: ServiceAccount[]) => void) | undefined, setBusyAccountId: React.Dispatch<React.SetStateAction<string | null>>) {
  const [accounts, setAccounts] = useState<ServiceAccount[]>([])
  const accountsSnapshot = useRef<ServiceAccount[]>([])
  const updateAccounts = useCallback((update: (previous: ServiceAccount[]) => ServiceAccount[]) => {
    const next = update(accountsSnapshot.current)
    accountsSnapshot.current = next
    setAccounts(next)
    onAccountsChanged?.(next)
  }, [onAccountsChanged])

  const [resources, setResources] = useState<ServiceAccountResources>({
    vaults: [],
    credentials: [],
  })
  const [loading, setLoading] = useState(true)
  const [loadingResources, setLoadingResources] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<ServiceAccount | null>(
    null,
  )

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      setLoadingResources(true)
      try {
        const [list, resData] = await Promise.all([
          vaultApi.listServiceAccounts(),
          vaultApi.listServiceAccountResources(),
        ])
        updateAccounts(() => list)
        setResources(resData)
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : t('service-accounts-section.errore-nel-caricamento-dei-service-account'),
        )
      } finally {
        setLoading(false)
        setLoadingResources(false)
        setRefreshing(false)
      }
    },
    [updateAccounts],
  )

  useEffect(() => {
    loadData()
  }, [loadData])

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return accounts.filter((sa) => {
      if (statusFilter === 'active' && !sa.is_active) return false
      if (statusFilter === 'disabled' && sa.is_active) return false
      if (q) {
        const vaultNames = sa.vaults.map((v) => v.name).join(' ')
        const credTitles = sa.credentials.map((c) => c.title).join(' ')
        const hay =
          `${sa.name} ${sa.email} ${sa.description} ${vaultNames} ${credTitles}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [accounts, searchQuery, statusFilter])

  const openCreateDialog = async () => {
    setEditingAccount(null)
    setDialogOpen(true)
    setLoadingResources(true)
    try {
      const fresh = await vaultApi.listServiceAccountResources()
      setResources(fresh)
    } catch {
      // keep existing cached resources
    } finally {
      setLoadingResources(false)
    }
  }

  const openEditDialog = async (account: ServiceAccount) => {
    setEditingAccount(account)
    setDialogOpen(true)
    setLoadingResources(true)
    try {
      const fresh = await vaultApi.listServiceAccountResources()
      setResources(fresh)
    } catch {
      // keep existing cached resources
    } finally {
      setLoadingResources(false)
    }
  }

  const handleToggleActive = async (account: ServiceAccount) => {
    setBusyAccountId(account.id)
    try {
      const updated = await vaultApi.updateServiceAccount(account.id, {
        is_active: !account.is_active,
      })
      updateAccounts((prev) => {
        return prev.map((a) => (a.id === updated.id ? updated : a))
      })
      toast.success(
        updated.is_active
          ? t('service-accounts-section.service-account-v0-riattivato', { v0: updated.name })
          : t('service-accounts-section.service-account-v0-disabilitato', { v0: updated.name }),
      )
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('service-accounts-section.errore-durante-aggiornamento-stato'),
      )
    } finally {
      setBusyAccountId(null)
    }
  }

  return {
    updateAccounts,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    refreshing,
    loadData,
    openCreateDialog,
    loading,
    filteredAccounts,
    accounts,
    handleToggleActive,
    openEditDialog,
    dialogOpen,
    setDialogOpen,
    editingAccount,
    resources,
    loadingResources,
  }
}

function ServiceAccountToolbar({
  directory,
}: {
  directory: ReturnType<typeof useServiceAccounts>
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3 sm:px-6">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={t('service-accounts-section.cerca-service-account-cartella-o-credenziale')}
          value={directory.searchQuery}
          onChange={(e) => directory.setSearchQuery(e.target.value)}
          className="h-10 rounded-xl border-border/70 bg-card/50 pr-10 pl-10 text-sm"
        />
        {directory.searchQuery && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => directory.setSearchQuery('')}
            className="absolute top-1/2 right-2.5 size-6 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label={t('service-accounts-section.cancella-ricerca')}
          >
            <X className="size-3.5" />
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-border/70 bg-card/50 p-1">
          {(
            [
              { value: '', label: t('service-accounts-section.tutti') },
              { value: 'active', label: t('service-accounts-section.attivi') },
              { value: 'disabled', label: t('service-accounts-section.disabilitati') },
            ] as const
          ).map((pill) => {
            const active = directory.statusFilter === pill.value
            return (
              <button
                key={pill.label}
                type="button"
                onClick={() => directory.setStatusFilter(pill.value)}
                className={cn(
                  'inline-flex h-8 items-center rounded-md px-3 text-xs font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-foreground shadow-xs sync-security:bg-[#ff9c00] sync-security:text-[#000c20]'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {pill.label}
              </button>
            )
          })}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={directory.refreshing}
          onClick={() => directory.loadData(true)}
          className="h-10 gap-1.5 border-border/70 bg-card/50 px-3.5 text-xs"
        >
          <RefreshCw
            className={cn('size-3.5', directory.refreshing && 'animate-spin')}
          />
          <span className="hidden sm:inline">{t('service-accounts-section.aggiorna')}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          onClick={directory.openCreateDialog}
          className="h-10 gap-1.5 px-4 text-xs font-semibold"
        >
          <Plus className="size-4" />
          <span>{t('service-accounts-section.nuovo-service-account')}</span>
        </Button>
      </div>
    </div>
  )
}

function ServiceAccountKeys({
  sa,
  isBusy,
  setPendingRevokeKey,
}: {
  sa: ServiceAccount
  isBusy: boolean
  setPendingRevokeKey: React.Dispatch<React.SetStateAction<{ account: ServiceAccount; key: ServiceAccountKey; } | null>>
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        <span>{t('service-accounts-section.chiavi-api-associate')}{sa.keys.length})</span>
      </div>

      {sa.keys.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border/60 px-3 py-2 text-xs text-muted-foreground">
          {t('service-accounts-section.nessuna-chiave-api-attiva-premi-chiave-api-per-g')}</p>
      ) : (
        <div className="space-y-1.5">
          {sa.keys.map((key) => (
            <div
              key={key.id}
              className="flex flex-col justify-between gap-2 rounded-lg border border-border/60 bg-background/50 px-3 py-2 text-xs sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">
                    {key.name}
                  </span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {key.key_prefix}••••••••
                  </code>
                  {key.is_expired && (
                    <Badge
                      variant="destructive"
                      className="h-4 px-1.5 py-0 text-[9px]"
                    >
                      {t('service-accounts-section.scaduta')}</Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                  <span>
                    {t('service-accounts-section.creata-il')} {formatShortDate(key.created_at)}
                  </span>
                  <span>
                    {key.expires_at
                      ? t('service-accounts-section.scadenza-v0', { v0: formatShortDate(key.expires_at) })
                      : t('service-accounts-section.nessuna-scadenza')}
                  </span>
                  <span>
                    {key.last_used_at
                      ? t('service-accounts-section.ultimo-uso-v0-2', { v0: formatRelativeDate(key.last_used_at) })
                      : t('service-accounts-section.mai-utilizzata')}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isBusy}
                onClick={() =>
                  setPendingRevokeKey({ account: sa, key })
                }
                className="shrink-0 self-end text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-center"
              >
                <Trash2 className="size-3.5" />
                {t('service-accounts-section.revoca')}</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function useServiceAccountKeys(directory: ReturnType<typeof useServiceAccounts>, setBusyAccountId: React.Dispatch<React.SetStateAction<string | null>>) {
  const [keyDialogAccount, setKeyDialogAccount] =
    useState<ServiceAccount | null>(null)
  const [newKeyName, setNewKeyName] = useState('')
  const [newKeyExpiry, setNewKeyExpiry] = useState('90')
  const [creatingKey, setCreatingKey] = useState(false)

  const [createdKey, setRevealedSecret] = useState<RevealedSecretState | null>(null)
  const account = createdKey && directory.accounts.find((item) => item.id === createdKey.accountId)
  const revealedSecret = account && createdKey && account.keys.some((key) => key.id === createdKey.key.key.id)
    ? { ...createdKey, accountName: account.name }
    : null
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [copiedCurl, setCopiedCurl] = useState(false)

  const [pendingRevokeKey, setPendingRevokeKey] = useState<{
    account: ServiceAccount
    key: ServiceAccountKey
  } | null>(null)

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!keyDialogAccount) return
    const cleanName = newKeyName.trim()
    if (!cleanName) {
      toast.error(t('service-accounts-section.inserisci-un-nome-per-la-chiave-api'))
      return
    }

    setCreatingKey(true)
    try {
      const expiresInDays =
        newKeyExpiry === 'never' ? null : Number.parseInt(newKeyExpiry, 10)
      const created = await vaultApi.createServiceAccountKey(
        keyDialogAccount.id,
        {
          name: cleanName,
          expires_in_days: expiresInDays,
        },
      )
      directory.updateAccounts((prev) => {
        return prev.map((a) =>
          a.id === keyDialogAccount.id
            ? { ...a, keys: [created.key, ...a.keys] }
            : a,
        )
      })
      setRevealedSecret({
        accountId: keyDialogAccount.id,
        key: created,
      })
      toast.success(
        t('service-accounts-section.nuova-chiave-api-v0-generata-per-v1', { v0: created.key.name, v1: keyDialogAccount.name }),
      )
      setKeyDialogAccount(null)
      setNewKeyName('')
      setNewKeyExpiry('90')
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('service-accounts-section.errore-nella-generazione-della-chiave-api'),
      )
    } finally {
      setCreatingKey(false)
    }
  }

  const confirmRevokeKey = async () => {
    if (!pendingRevokeKey) return
    const { account, key } = pendingRevokeKey
    setPendingRevokeKey(null)
    setBusyAccountId(account.id)
    try {
      await vaultApi.deleteServiceAccountKey(account.id, key.id)
      directory.updateAccounts((prev) => {
        return prev.map((a) =>
          a.id === account.id
            ? { ...a, keys: a.keys.filter((k) => k.id !== key.id) }
            : a,
        )
      })
      setRevealedSecret((current) => current?.key.key.id === key.id ? null : current)
      toast.success(t('service-accounts-section.chiave-api-v0-revocata', { v0: key.name }))
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('service-accounts-section.errore-durante-la-revoca-della-chiave-api'),
      )
    } finally {
      setBusyAccountId(null)
    }
  }

  const copyText = async (
    text: string,
    label: string,
    onFlag?: (v: boolean) => void,
  ) => {
    if (await copyToClipboard(text)) {
      onFlag?.(true)
      setTimeout(() => onFlag?.(false), 2000)
      toast.success(`${label} copiato negli appunti`)
    } else {
      toast.error(t('service-accounts-section.impossibile-copiare-negli-appunti'))
    }
  }

  const apiOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost:3000'
  const revealedCurl = revealedSecret
    ? `curl -s -H "Authorization: Bearer ${revealedSecret.key.secret_key}" "${apiOrigin}/api/v1/credentials"`
    : ''

  return {
    setRevealedSecret,
    revealedSecret,
    copyText,
    setCopiedSecret,
    copiedSecret,
    revealedCurl,
    setCopiedCurl,
    copiedCurl,
    setKeyDialogAccount,
    setNewKeyName,
    setNewKeyExpiry,
    setPendingRevokeKey,
    keyDialogAccount,
    handleCreateKey,
    newKeyName,
    newKeyExpiry,
    creatingKey,
    pendingRevokeKey,
    confirmRevokeKey,
  }
}
