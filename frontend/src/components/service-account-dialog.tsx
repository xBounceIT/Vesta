import { useMemo, useState } from 'react'
import {
  AlertCircle,
  Bot,
  Check,
  Folder,
  Globe,
  KeyRound,
  Search,
  Shield,
  X,
} from 'lucide-react'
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
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { VaultIcon } from '@/components/vault-icon'
import { getVaultDisplayIcon } from '@/lib/vault-icons'
import {
  vaultApi,
  type ApiKeyPermission,
  type CreatedServiceAccountKey,
  type ServiceAccount,
  type ServiceAccountResources,
  type ServiceAccountScopedVault,
  type ServiceAccountScopedCredential,
} from '@/lib/api'
import { getCategoryLabel } from '@/lib/credential-types'
import { cn } from '@/lib/utils'
import { getVaultColor } from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

interface ServiceAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingAccount: ServiceAccount | null
  resources: ServiceAccountResources
  loadingResources?: boolean
  onSaved: (
    account: ServiceAccount,
    initialKey: CreatedServiceAccountKey | null,
  ) => void
}

const ALL_VAULTS_FILTER = '__all__'

export function ServiceAccountDialog(props: ServiceAccountDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-4xl">
        <ServiceAccountForm key={props.editingAccount?.id} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function ServiceAccountForm({
  onOpenChange,
  editingAccount,
  resources,
  loadingResources = false,
  onSaved,
}: ServiceAccountDialogProps) {
  const isEditing = Boolean(editingAccount)

  const [name, setName] = useState(editingAccount?.name ?? '')
  const [description, setDescription] = useState(editingAccount?.description ?? '')
  const [permission, setPermission] = useState<ApiKeyPermission>(editingAccount?.permission ?? 'read')
  const [isActive, setIsActive] = useState(editingAccount?.is_active ?? true)
  const scope = useServiceAccountScope(editingAccount, resources)
  // IP allowlist, one entry (IP or CIDR) per line. Empty = any IP allowed.
  const [ipAllowlist, setIpAllowlist] = useState(() => editingAccount?.allowed_ip_cidrs.join('\n') ?? '')

  // Initial key options (create mode only)
  const [generateInitialKey, setGenerateInitialKey] = useState(true)
  const [initialKeyName, setInitialKeyName] = useState(() => t('service-account-dialog.chiave-primaria'))
  const [initialKeyExpiry, setInitialKeyExpiry] = useState('90')

  // Picker filters

  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      toast.error(t('service-account-dialog.inserisci-un-nome-per-il-service-account'))
      return
    }
    if (!isEditing && generateInitialKey && !initialKeyName.trim()) {
      toast.error(t('service-account-dialog.inserisci-un-nome-per-la-chiave-api-iniziale'))
      return
    }
    // One entry per line; the backend validates IP/CIDR format (400 on error).
    const allowedIpCidrs = ipAllowlist.split('\n').flatMap((line) => {
      const cidr = line.trim()
      return cidr ? [cidr] : []
    })

    setSubmitting(true)
    try {
      if (editingAccount) {
        const updated = await vaultApi.updateServiceAccount(editingAccount.id, {
          name: cleanName,
          description: description.trim(),
          permission,
          is_active: isActive,
          vault_ids: scope.selectedVaultIds,
          credential_ids: scope.selectedCredentialIds,
          allowed_ip_cidrs: allowedIpCidrs,
        })
        toast.success(t('service-account-dialog.service-account-v0-aggiornato', { v0: updated.name }))
        onSaved(updated, null)
        onOpenChange(false)
      } else {
        const expiresInDays =
          initialKeyExpiry === 'never'
            ? null
            : Number.parseInt(initialKeyExpiry, 10)
        const created = await vaultApi.createServiceAccount({
          name: cleanName,
          description: description.trim(),
          permission,
          vault_ids: scope.selectedVaultIds,
          credential_ids: scope.selectedCredentialIds,
          allowed_ip_cidrs: allowedIpCidrs,
          generate_initial_key: generateInitialKey,
          initial_key_name: generateInitialKey
            ? initialKeyName.trim()
            : undefined,
          initial_key_expires_in_days: generateInitialKey
            ? expiresInDays
            : undefined,
        })
        toast.success(
          t('service-account-dialog.service-account-v0-creato', { v0: created.service_account.name }),
        )
        onSaved(created.service_account, created.initial_key)
        onOpenChange(false)
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('service-account-dialog.errore-durante-il-salvataggio-del-service-accoun'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Bot className="size-5 text-brand-ink sync-security:text-[#ff9c00]" />
          {isEditing
            ? t('service-account-dialog.modifica-service-account-v0', { v0: editingAccount?.name })
            : t('service-account-dialog.nuovo-service-account')}
        </DialogTitle>
        <DialogDescription>
          {t('service-account-dialog.configura-un-utente-di-sistema-autenticato-trami')}</DialogDescription>
      </DialogHeader>

      <form
        onSubmit={handleSubmit}
        className="flex min-h-0 flex-1 flex-col gap-4"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.2fr]">
          <div className="space-y-4">
          {/* Base Info */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sa-name" className="text-xs">
                {t('service-account-dialog.nome-service-account')}</Label>
              <Input
                id="sa-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('service-account-dialog.es-ci-cd-produzione-kubernetes-sync')}
                maxLength={80}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sa-permission" className="text-xs">
                {t('service-account-dialog.livello-di-permessi')}</Label>
              <Select
                value={permission}
                onValueChange={(v) => setPermission(v as ApiKeyPermission)}
              >
                <SelectTrigger id="sa-permission" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="read">
                    {t('service-account-dialog.sola-lettura-read-recupero-credenziali')}</SelectItem>
                  <SelectItem value="read_write">
                    {t('service-account-dialog.lettura-e-scrittura-read-write')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sa-description" className="text-xs">
              {t('service-account-dialog.descrizione-opzionale')}</Label>
            <Textarea
              id="sa-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('service-account-dialog.indica-quale-servizio-pipeline-o-automazione-uti')}
              maxLength={300}
              rows={2}
              className="min-h-14 resize-none text-sm"
            />
          </div>

          {isEditing && (
            <label htmlFor="sa-active" className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-medium text-foreground">
                  {t('service-account-dialog.service-account-attivo')}</span>
                <p className="text-muted-foreground">
                  {t('service-account-dialog.disattivandolo-tutte-le-chiavi-api-associate-ven')}</p>
              </div>
              <Switch id="sa-active" checked={isActive} onCheckedChange={setIsActive} />
            </label>
          )}

          <div className="space-y-1.5">
            <Label
              htmlFor="sa-ip-allowlist"
              className="flex items-center gap-1.5 text-xs"
            >
              <Globe className="size-3.5 text-brand-ink sync-security:text-[#ff9c00]" />
              Allowlist IP (opzionale)
            </Label>
            <Textarea
              id="sa-ip-allowlist"
              value={ipAllowlist}
              onChange={(e) => setIpAllowlist(e.target.value)}
              placeholder={'192.168.1.10\n10.0.0.0/8\n2001:db8::/32'}
              rows={3}
              className="min-h-14 resize-none font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              {t('service-account-dialog.ip-help-1')}{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-[10px]">
                ve_sa_...
              </code>{' '}
              {t('service-account-dialog.ip-help-2')}
            </p>
          </div>

          <Separator />
          </div>

          <ServiceAccountScopePicker
            scope={scope}
            loadingResources={loadingResources}
            resources={resources}
          />
        </div>

          {/* Initial API Key section (Create mode) */}
          {!isEditing && (
            <InitialKeyOptions
              generateInitialKey={generateInitialKey}
              setGenerateInitialKey={setGenerateInitialKey}
              initialKeyName={initialKeyName}
              setInitialKeyName={setInitialKeyName}
              initialKeyExpiry={initialKeyExpiry}
              setInitialKeyExpiry={setInitialKeyExpiry}
            />
          )}
        </div>

        <DialogFooter className="border-t border-border/70 pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {t('service-account-dialog.annulla')}</Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? 'Salvataggio...'
              : isEditing
                ? t('service-account-dialog.salva-modifiche')
                : t('service-account-dialog.crea-service-account')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function ServiceAccountVaultPicker({
  vaultSearch,
  setVaultSearch,
  selectedVaultIds,
  setSelectedVaultIds,
  loadingResources,
  filteredVaults,
  selectedVaultSet,
  toggleVault,
}: {
  vaultSearch: string
  setVaultSearch: React.Dispatch<React.SetStateAction<string>>
  selectedVaultIds: string[]
  setSelectedVaultIds: React.Dispatch<React.SetStateAction<string[]>>
  loadingResources: boolean
  filteredVaults: ServiceAccountScopedVault[]
  selectedVaultSet: Set<string>
  toggleVault: (vaultId: string) => void
}) {
  return (
    <TabsContent value="vaults" className="mt-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('service-account-dialog.filtra-cartelle-per-nome-o-proprietario')}
            value={vaultSearch}
            onChange={(e) => setVaultSearch(e.target.value)}
            className="h-8 pr-8 pl-8 text-xs"
          />
          {vaultSearch && (
            <button
              type="button"
              aria-label={t('credential-list.cancella-ricerca')}
              onClick={() => setVaultSearch('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        {selectedVaultIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSelectedVaultIds([])}
          >
            {t('service-account-dialog.deseleziona')}{selectedVaultIds.length})
          </Button>
        )}
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 bg-muted/15 p-2">
        {loadingResources ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t('service-account-dialog.caricamento-cartelle')}</p>
        ) : filteredVaults.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t('service-account-dialog.nessuna-cartella-trovata')}</p>
        ) : (
          filteredVaults.map((vault) => {
            const checked = selectedVaultSet.has(vault.id)
            const palette = getVaultColor(vault.color)
            return (
              <button
                key={vault.id}
                type="button"
                onClick={() => toggleVault(vault.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors',
                  checked
                    ? 'border-brand-ink/50 bg-brand-ink/10 sync-security:border-[#ff9c00]/50 sync-security:bg-[#ff9c00]/10'
                    : 'border-transparent bg-card/60 hover:border-border/70 hover:bg-card',
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                      checked
                        ? 'border-brand-ink bg-primary text-primary-foreground sync-security:border-[#ff9c00] sync-security:bg-[#ff9c00] sync-security:text-[#000c20]'
                        : 'border-muted-foreground/40 bg-background',
                    )}
                  >
                    {checked && <Check className="size-3" />}
                  </span>
                  <VaultIcon
                    icon={getVaultDisplayIcon(vault)}
                    className={cn('size-4 shrink-0', palette.text)}
                    style={palette.style}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {vault.name}
                      </span>
                      {vault.is_personal && (
                        <Badge
                          variant="outline"
                          className="h-4 px-1 py-0 text-[9px]"
                        >
                          {t('service-account-dialog.personale')}</Badge>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {t('service-account-dialog.proprietario-colon')} {vault.owner_name} ·{' '}
                      {vault.credential_count}{' '}
                      {vault.credential_count === 1
                        ? t('service-account-dialog.credenziale')
                        : t('service-account-dialog.credenziali')}
                    </p>
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </TabsContent>
  )
}

function ServiceAccountCredentialPicker({
  credSearch,
  setCredSearch,
  credVaultFilter,
  setCredVaultFilter,
  resources,
  selectedCredentialIds,
  setSelectedCredentialIds,
  loadingResources,
  filteredCredentials,
  selectedCredSet,
  selectedVaultSet,
  toggleCredential,
}: {
  credSearch: string
  setCredSearch: React.Dispatch<React.SetStateAction<string>>
  credVaultFilter: string
  setCredVaultFilter: React.Dispatch<React.SetStateAction<string>>
  resources: ServiceAccountDialogProps['resources']
  selectedCredentialIds: string[]
  setSelectedCredentialIds: React.Dispatch<React.SetStateAction<string[]>>
  loadingResources: boolean
  filteredCredentials: ServiceAccountScopedCredential[]
  selectedCredSet: Set<string>
  selectedVaultSet: Set<string>
  toggleCredential: (credentialId: string) => void
}) {
  return (
    <TabsContent value="credentials" className="mt-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('service-account-dialog.cerca-credenziale-per-titolo-username-cartella')}
            value={credSearch}
            onChange={(e) => setCredSearch(e.target.value)}
            className="h-8 pr-8 pl-8 text-xs"
          />
          {credSearch && (
            <button
              type="button"
              aria-label={t('credential-list.cancella-ricerca')}
              onClick={() => setCredSearch('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <Select
          value={credVaultFilter}
          onValueChange={setCredVaultFilter}
        >
          <SelectTrigger className="h-8 w-44 text-xs">
            <SelectValue placeholder={t('service-account-dialog.tutte-le-cartelle')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_VAULTS_FILTER}>
              {t('service-account-dialog.tutte-le-cartelle')}</SelectItem>
            {resources.vaults.map((v) => (
              <SelectItem key={v.id} value={v.id}>
                {v.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {selectedCredentialIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSelectedCredentialIds([])}
          >
            {t('service-account-dialog.deseleziona')}{selectedCredentialIds.length})
          </Button>
        )}
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 bg-muted/15 p-2">
        {loadingResources ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t('service-account-dialog.caricamento-credenziali')}</p>
        ) : filteredCredentials.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t('service-account-dialog.nessuna-credenziale-trovata')}</p>
        ) : (
          filteredCredentials.map((cred) => {
            const checked = selectedCredSet.has(cred.id)
            const coveredByVault = selectedVaultSet.has(
              cred.vault_id,
            )
            const palette = getVaultColor(cred.vault_color)
            return (
              <button
                key={cred.id}
                type="button"
                onClick={() => toggleCredential(cred.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors',
                  checked
                    ? 'border-brand-ink/50 bg-brand-ink/10 sync-security:border-[#ff9c00]/50 sync-security:bg-[#ff9c00]/10'
                    : 'border-transparent bg-card/60 hover:border-border/70 hover:bg-card',
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                      checked
                        ? 'border-brand-ink bg-primary text-primary-foreground sync-security:border-[#ff9c00] sync-security:bg-[#ff9c00] sync-security:text-[#000c20]'
                        : 'border-muted-foreground/40 bg-background',
                    )}
                  >
                    {checked && <Check className="size-3" />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {cred.title}
                      </span>
                      <Badge
                        variant="outline"
                        className="h-4 px-1.5 py-0 text-[9px] text-muted-foreground"
                      >
                        {getCategoryLabel(cred.category)}
                      </Badge>
                      {coveredByVault && (
                        <Badge
                          variant="secondary"
                          className="h-4 border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400"
                        >
                          {t('service-account-dialog.inclusa-nella-cartella')}</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                      <span
                        className={cn('font-medium', palette.text)}
                        style={palette.style}
                      >
                        {cred.vault_name}
                      </span>
                      {cred.username && (
                        <>
                          <span>·</span>
                          <span className="truncate">
                            {cred.username}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </TabsContent>
  )
}

function InitialKeyOptions({
  generateInitialKey,
  setGenerateInitialKey,
  initialKeyName,
  setInitialKeyName,
  initialKeyExpiry,
  setInitialKeyExpiry,
}: {
  generateInitialKey: boolean
  setGenerateInitialKey: React.Dispatch<React.SetStateAction<boolean>>
  initialKeyName: string
  setInitialKeyName: React.Dispatch<React.SetStateAction<string>>
  initialKeyExpiry: string
  setInitialKeyExpiry: React.Dispatch<React.SetStateAction<string>>
}) {
  return (
    <>
      <Separator />
      <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
        <label htmlFor="sa-initial-key" className="flex cursor-pointer items-center justify-between gap-2 text-xs">
          <div>
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <KeyRound className="size-3.5 text-brand-ink sync-security:text-[#ff9c00]" />
              {t('service-account-dialog.genera-subito-la-chiave-api-iniziale')}</span>
            <p className="mt-0.5 text-muted-foreground">
              {t('service-account-dialog.potrai-comunque-generare-ruotare-o-revocare-altr')}</p>
          </div>
          <Switch id="sa-initial-key"
            checked={generateInitialKey}
            onCheckedChange={setGenerateInitialKey}
          />
        </label>

        {generateInitialKey && (
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sa-init-key-name" className="text-xs">
                {t('service-account-dialog.nome-chiave-api')}</Label>
              <Input
                id="sa-init-key-name"
                value={initialKeyName}
                onChange={(e) => setInitialKeyName(e.target.value)}
                placeholder={t('service-account-dialog.es-chiave-primaria')}
                maxLength={80}
                required={generateInitialKey}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sa-init-key-exp" className="text-xs">
                {t('service-account-dialog.scadenza-chiave')}</Label>
              <Select
                value={initialKeyExpiry}
                onValueChange={setInitialKeyExpiry}
              >
                <SelectTrigger
                  id="sa-init-key-exp"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">{t('service-account-dialog.30-giorni')}</SelectItem>
                  <SelectItem value="90">{t('service-account-dialog.90-giorni')}</SelectItem>
                  <SelectItem value="365">{t('service-account-dialog.1-anno')}</SelectItem>
                  <SelectItem value="never">
                    {t('service-account-dialog.nessuna-scadenza')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function useServiceAccountScope(editingAccount: ServiceAccount | null, resources: ServiceAccountResources) {
  const [selectedVaultIds, setSelectedVaultIds] = useState<string[]>(() => editingAccount?.vault_ids ?? [])
  const [selectedCredentialIds, setSelectedCredentialIds] = useState<string[]>(() => editingAccount?.credential_ids ?? [])

  const [scopeTab, setScopeTab] = useState<'vaults' | 'credentials'>('vaults')
  const [vaultSearch, setVaultSearch] = useState('')
  const [credSearch, setCredSearch] = useState('')
  const [credVaultFilter, setCredVaultFilter] = useState(ALL_VAULTS_FILTER)

  const selectedVaultSet = useMemo(
    () => new Set(selectedVaultIds),
    [selectedVaultIds],
  )
  const selectedCredSet = useMemo(
    () => new Set(selectedCredentialIds),
    [selectedCredentialIds],
  )

  const filteredVaults = useMemo(() => {
    const q = vaultSearch.trim().toLowerCase()
    if (!q) return resources.vaults
    return resources.vaults.filter((v) =>
      `${v.name} ${v.description} ${v.owner_name} ${v.owner_email}`
        .toLowerCase()
        .includes(q),
    )
  }, [resources.vaults, vaultSearch])

  const filteredCredentials = useMemo(() => {
    const q = credSearch.trim().toLowerCase()
    return resources.credentials.filter((c) => {
      if (credVaultFilter !== ALL_VAULTS_FILTER && c.vault_id !== credVaultFilter) {
        return false
      }
      if (q) {
        const hay =
          `${c.title} ${c.username} ${c.url} ${c.vault_name} ${getCategoryLabel(c.category)}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [resources.credentials, credSearch, credVaultFilter])

  const toggleVault = (vaultId: string) => {
    setSelectedVaultIds((prev) =>
      prev.includes(vaultId)
        ? prev.filter((id) => id !== vaultId)
        : [...prev, vaultId],
    )
  }

  const toggleCredential = (credentialId: string) => {
    setSelectedCredentialIds((prev) =>
      prev.includes(credentialId)
        ? prev.filter((id) => id !== credentialId)
        : [...prev, credentialId],
    )
  }

  const hasAnyScope =
    selectedVaultIds.length > 0 || selectedCredentialIds.length > 0

  return {
    selectedVaultIds,
    selectedCredentialIds,
    scopeTab,
    setScopeTab,
    vaultSearch,
    setVaultSearch,
    setSelectedVaultIds,
    filteredVaults,
    selectedVaultSet,
    toggleVault,
    credSearch,
    setCredSearch,
    credVaultFilter,
    setCredVaultFilter,
    setSelectedCredentialIds,
    filteredCredentials,
    selectedCredSet,
    toggleCredential,
    hasAnyScope,
  }
}

function ServiceAccountScopePicker({
  scope,
  loadingResources,
  resources,
}: {
  scope: ReturnType<typeof useServiceAccountScope>
  loadingResources: boolean
  resources: ServiceAccountDialogProps['resources']
}) {
  return (
    <div className="space-y-2.5 lg:border-l lg:border-border/70 lg:pl-5">
      {/* Scope Selection: Specific Folders & Specific Credentials */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label className="flex items-center gap-1.5 text-sm font-semibold">
            <Shield className="size-4 text-brand-ink sync-security:text-[#ff9c00]" />
            {t('service-account-dialog.ambito-di-accesso-cartelle-e-credenziali')}</Label>
          <p className="text-xs text-muted-foreground">
            {t('service-account-dialog.seleziona-intere-cartelle-e-o-singole-credenzial')}</p>
        </div>
      </div>

      <Tabs
        value={scope.scopeTab}
        onValueChange={(v) =>
          scope.setScopeTab(v as 'vaults' | 'credentials')
        }
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="vaults" className="gap-1.5 text-xs">
            <Folder className="size-3.5" />
            <span>{t('service-account-dialog.cartelle-specifiche')}</span>
            <Badge
              variant={
                scope.selectedVaultIds.length > 0 ? 'default' : 'secondary'
              }
              className="ml-1 h-4 px-1.5 text-[10px]"
            >
              {scope.selectedVaultIds.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="credentials" className="gap-1.5 text-xs">
            <KeyRound className="size-3.5" />
            <span>{t('service-account-dialog.credenziali-specifiche-1')}</span>
            <Badge
              variant={
                scope.selectedCredentialIds.length > 0
                  ? 'default'
                  : 'secondary'
              }
              className="ml-1 h-4 px-1.5 text-[10px]"
            >
              {scope.selectedCredentialIds.length}
            </Badge>
          </TabsTrigger>
        </TabsList>

        {/* VAULTS PICKER */}
        <ServiceAccountVaultPicker
          vaultSearch={scope.vaultSearch}
          setVaultSearch={scope.setVaultSearch}
          selectedVaultIds={scope.selectedVaultIds}
          setSelectedVaultIds={scope.setSelectedVaultIds}
          loadingResources={loadingResources}
          filteredVaults={scope.filteredVaults}
          selectedVaultSet={scope.selectedVaultSet}
          toggleVault={scope.toggleVault}
        />

        {/* SPECIFIC CREDENTIALS PICKER */}
        <ServiceAccountCredentialPicker
          credSearch={scope.credSearch}
          setCredSearch={scope.setCredSearch}
          credVaultFilter={scope.credVaultFilter}
          setCredVaultFilter={scope.setCredVaultFilter}
          resources={resources}
          selectedCredentialIds={scope.selectedCredentialIds}
          setSelectedCredentialIds={scope.setSelectedCredentialIds}
          loadingResources={loadingResources}
          filteredCredentials={scope.filteredCredentials}
          selectedCredSet={scope.selectedCredSet}
          selectedVaultSet={scope.selectedVaultSet}
          toggleCredential={scope.toggleCredential}
        />
      </Tabs>

      {/* Scope summary */}
      {scope.hasAnyScope ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {t('service-account-dialog.riepilogo-accesso')}</span>
          <span>
            <strong className="text-foreground">
              {scope.selectedVaultIds.length}
            </strong>{' '}
            {scope.selectedVaultIds.length === 1 ? t('service-account-dialog.cartella') : t('service-account-dialog.cartelle')}
          </span>
          <span>+</span>
          <span>
            <strong className="text-foreground">
              {scope.selectedCredentialIds.length}
            </strong>{' '}
            {scope.selectedCredentialIds.length === 1
              ? t('service-account-dialog.credenziale-specifica')
              : t('service-account-dialog.credenziali-specifiche-2')}
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {t('service-account-dialog.nessuna-cartella-o-credenziale-selezionata-il-se')}</span>
        </div>
      )}
    </div>
  )
}
