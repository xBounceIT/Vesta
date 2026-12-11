import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { OtpCodeCard } from '@/components/otp-code-card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CredentialBrandIcon } from '@/components/vault-icon'
import type { Credential, CustomField } from '@/lib/api'
import {
  getCategoryConfig,
  getCategoryLabel,
  getCredentialQuickCopy,
  getCustomFieldDisplayValue,
  getCustomFieldTypeOption,
  getLinkedFieldLabel,
  getSelectOptionLabel,
  isLinkedFieldSecret,
  maskSecretValue,
  parseCredentialTags,
  resolveLinkedFieldValue,
  type CredentialCategoryConfig,
  type CredentialFieldDef,
} from '@/lib/credential-types'
import { generateTotpFromRaw } from '@/lib/otp'
import { cn, copyToClipboard } from '@/lib/utils'
import {
  formatAccessTimestamp,
  formatShortDate,
  type VaultColorPalette,
  getVaultColor,
} from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

interface CredentialDetailProps {
  credential: Credential | null
  lastAccessedAt?: string
  onEdit: (cred: Credential) => void
  onDelete: (cred: Credential) => void
  onToggleFavorite: (cred: Credential) => void
  onUpdateTags: (cred: Credential, nextTags: string[]) => void
  onSelectVault: (vaultId: string) => void
  onClose?: () => void
}

function getCoreValue(cred: Credential, key: string): string {
  switch (key) {
    case 'username':
      return cred.username
    case 'password':
      return cred.password
    case 'url':
      return cred.url
    case 'notes':
      return cred.notes
    default:
      return ''
  }
}

function getDetailFieldLabel(category: string, field: CredentialFieldDef): string {
  if (category === 'login') {
    if (field.key === 'username') return 'Username'
    if (field.key === t('credential-detail.password-1')) return t('credential-detail.password-2')
    if (field.key === 'url') return 'URL'
    if (field.key === 'notes') return t('credential-detail.note-1')
  }
  if (field.key === 'totp') return t('credential-detail.codice-otp-2fa')
  if (field.key === 'notes') return t('credential-detail.note-1')
  return field.label
}

export function CredentialDetail(props: CredentialDetailProps) {
  return <CredentialPanel key={props.credential?.id} {...props} />
}

function CredentialPanel({
  credential,
  lastAccessedAt,
  onEdit,
  onDelete,
  onToggleFavorite,
  onUpdateTags,
  onSelectVault,
  onClose,
}: CredentialDetailProps) {
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>(
    {},
  )
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [addingTag, setAddingTag] = useState(false)
  const [newTagValue, setNewTagValue] = useState('')
  const tagInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (addingTag) {
      tagInputRef.current?.focus()
    }
  }, [addingTag])

  if (!credential) {
    return (
      <section className="hidden h-full w-full min-w-0 flex-col overflow-hidden border-l border-border/80 bg-card/20 sync-security:border-white/20 sync-security:bg-[#000c20] lg:flex">
        {onClose && (
          <div className="flex justify-end px-5 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              title={t('credential-detail.chiudi-pannello')}
              aria-label={t('credential-detail.chiudi-pannello')}
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="flex size-14 items-center justify-center bg-muted text-foreground rounded-full sync-security:bg-[#ff9c00] sync-security:text-[#1a2c4b]">
            <ShieldCheck className="size-7" />
          </div>
          <h3 className="mt-4 font-semibold text-sm sync-security:text-[#ff9c00]">
            {t('credential-detail.seleziona-una-credenziale')}</h3>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            {t('credential-detail.scegli-una-voce-dalla-lista-per-visualizzare-i-d')}</p>
        </div>
      </section>
    )
  }

  // Imported custom fields may have duplicate labels and have no persistent ID.
  const labelCounts = new Map<string, number>()
  const customFields = (credential.custom_fields ?? []).map((field) => {
    const identity = JSON.stringify([field.field_type, field.label])
    const occurrence = labelCounts.get(identity) ?? 0
    labelCounts.set(identity, occurrence + 1)
    return { field, key: `cf-${identity}-${occurrence}` }
  })

  const canWrite =
    credential.vault_role === 'owner' || credential.vault_role === 'editor'
  const categoryConfig = getCategoryConfig(credential.category)
  const vaultPalette = getVaultColor(credential.vault_color)
  const extraFields = credential.fields ?? {}
  const tags = parseCredentialTags(credential)
  const quickCopy = getCredentialQuickCopy(credential)

  const toggleReveal = (key: string) => {
    setRevealedFields((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const copyField = async (field: string, value: string, label: string) => {
    if (!value) return
    if (await copyToClipboard(value)) {
      setCopiedField(field)
      toast.success(`${label} copiato negli appunti`)
      setTimeout(() => setCopiedField(null), 1800)
    } else {
      toast.error(t('credential-detail.impossibile-copiare-negli-appunti'))
    }
  }

  const normalizedUrl = credentialHref(credential.url)

  const { visibleMainFields, legacyCoreFallbacks } = detailFields(credential, categoryConfig, extraFields)

  const handleCommitNewTag = () => {
    const cleaned = newTagValue.trim().toLowerCase()
    setAddingTag(false)
    setNewTagValue('')
    if (!cleaned) return
    if (tags.includes(cleaned)) return
    onUpdateTags(credential, [...tags, cleaned])
  }

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateTags(
      credential,
      tags.filter((t) => t !== tagToRemove),
    )
  }

  const renderCustomFieldBox = (field: CustomField, revealKey: string) => (
    <CustomFieldDetail key={revealKey}
      field={field}
      revealKey={revealKey}
      revealedFields={revealedFields}
      credential={credential}
      toggleReveal={toggleReveal}
      copyField={copyField}
      copiedField={copiedField}
    />
  )

  const renderFieldBox = (field: CredentialFieldDef) => (
    <CredentialFieldDetail key={field.key}
      field={field}
      credential={credential}
      extraFields={extraFields}
      revealedFields={revealedFields}
      toggleReveal={toggleReveal}
      copyField={copyField}
      copiedField={copiedField}
    />
  )

  return (
    <section className="flex h-full w-full min-w-0 flex-col overflow-hidden border-l border-border/80 bg-card/25 sync-security:border-white/20 sync-security:bg-[#000c20]">
      {/* Top Close bar & Header */}
      <CredentialDetailHeader
        onClose={onClose}
        credential={credential}
        canWrite={canWrite}
        onToggleFavorite={onToggleFavorite}
        onEdit={onEdit}
        onSelectVault={onSelectVault}
        vaultPalette={vaultPalette}
        copyField={copyField}
        extraFields={extraFields}
        onDelete={onDelete}
      />

      {/* Main Fields Content */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="min-w-0 space-y-4 px-5 pt-4 pb-5">
          {/* Titolo Field */}
          <div className="min-w-0 space-y-1.5">
            <p className="text-muted-foreground text-[11px] font-bold tracking-wider sync-security:text-[#ff9c00] uppercase">
              {t('credential-detail.titolo')}</p>
            <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden border border-border/70 bg-card/50 px-3.5 py-2.5 rounded-lg sync-security:border-white/15 sync-security:bg-[#0e1b33]">
              <span
                title={credential.title}
                className="min-w-0 flex-1 truncate text-sm text-foreground select-all"
              >
                {credential.title}
              </span>
              <button
                type="button"
                onClick={() => copyField('title', credential.title, 'Titolo')}
                className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                title={t('credential-detail.copia-titolo')}
              >
                {copiedField === 'title' ? (
                  <Check className="size-3.5 text-emerald-400" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Primary Category Fields */}
          {visibleMainFields.map(renderFieldBox)}
          {legacyCoreFallbacks.map(renderFieldBox)}
          {!categoryConfig.fields.some((f) => f.key === 'totp') &&
            extraFields.totp?.trim() && (
              <OtpCodeCard totpValue={extraFields.totp.trim()} />
            )}

          {/* Note Field */}
          <CredentialNotes
            credential={credential}
            categoryConfig={categoryConfig}
            copyField={copyField}
            copiedField={copiedField}
          />

          {/* Custom Fields Section */}
          {customFields.map(({ field, key }) =>
            renderCustomFieldBox(field, key),
          )}

          {/* Tag Section */}
          <CredentialTags
            tags={tags}
            canWrite={canWrite}
            handleRemoveTag={handleRemoveTag}
            addingTag={addingTag}
            tagInputRef={tagInputRef}
            newTagValue={newTagValue}
            setNewTagValue={setNewTagValue}
            handleCommitNewTag={handleCommitNewTag}
            setAddingTag={setAddingTag}
          />

          {/* Dates & Access Metadata */}
          <div className="space-y-2.5 border-t border-border/60 pt-4 text-xs">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <Plus className="size-3.5 shrink-0" />
                <span>{t('credential-detail.creata')}</span>
              </div>
              <span className="shrink-0 font-medium text-foreground/90">
                {formatShortDate(credential.created_at)}
              </span>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <Pencil className="size-3.5 shrink-0" />
                <span>{t('credential-detail.ultima-modifica')}</span>
              </div>
              <span className="shrink-0 font-medium text-foreground/90">
                {formatShortDate(credential.updated_at)}
              </span>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <Clock className="size-3.5 shrink-0" />
                <span>{t('credential-detail.ultimo-accesso')}</span>
              </div>
              <span className="shrink-0 font-medium text-foreground/90">
                {formatAccessTimestamp(
                  lastAccessedAt || credential.updated_at,
                )}
              </span>
            </div>
          </div>
        </div>
      </ScrollArea>

      {/* Bottom Action Bar */}
      <CredentialDetailFooter
        quickCopy={quickCopy}
        credential={credential}
        copyField={copyField}
        normalizedUrl={normalizedUrl}
      />
    </section>
  )
}

function CredentialDetailHeader({
  onClose,
  credential,
  canWrite,
  onToggleFavorite,
  onEdit,
  onSelectVault,
  vaultPalette,
  copyField,
  extraFields,
  onDelete,
}: {
  onClose: CredentialDetailProps['onClose']
  credential: Credential
  canWrite: boolean
  onToggleFavorite: CredentialDetailProps['onToggleFavorite']
  onEdit: CredentialDetailProps['onEdit']
  onSelectVault: CredentialDetailProps['onSelectVault']
  vaultPalette: VaultColorPalette
  copyField: (field: string, value: string, label: string) => Promise<void>
  extraFields: Record<string, string>
  onDelete: CredentialDetailProps['onDelete']
}) {
  return (
    <div className="px-5 pt-3 pb-4 border-b sync-security:border-white/15">
      {onClose && (
        <div className="mb-1 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            title={t('credential-detail.chiudi-pannello')}
            aria-label={t('credential-detail.chiudi-pannello')}
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <CredentialBrandIcon
            credential={credential}
            className="size-12 rounded-lg"
            iconClassName="size-6"
          />
          <div className="min-w-0 flex-1">
            <h2
              title={credential.title}
              className="truncate font-bold leading-tight text-base tracking-normal"
            >
              {credential.title}
            </h2>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="truncate text-xs text-muted-foreground">
                {getCategoryLabel(credential.category)}
              </span>
              {!canWrite && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                  {t('credential-detail.sola-lettura')}</Badge>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {canWrite && (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="size-8 border-border/80 bg-card/60 hover:bg-card"
                onClick={() => onToggleFavorite(credential)}
                title={
                  credential.favorite
                    ? t('credential-detail.rimuovi-dai-preferiti')
                    : t('credential-detail.aggiungi-ai-preferiti')
                }
              >
                <Star
                  className={cn(
                    'size-4',
                    credential.favorite
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-muted-foreground',
                  )}
                />
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-border/80 bg-card/60 px-3 text-xs font-medium hover:bg-card"
                onClick={() => onEdit(credential)}
              >
                <Pencil className="size-3.5" />
                {t('credential-detail.modifica')}</Button>
            </>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="size-8 border-border/80 bg-card/60 hover:bg-card"
                aria-label={t('credential-detail.altre-opzioni')}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                onClick={() => onSelectVault(credential.vault_id)}
              >
                <Folder
                  className={cn('size-4', vaultPalette.text)}
                  style={vaultPalette.style}
                />
                <span className="truncate">
                  {t('credential-detail.cartella-colon')} {credential.vault_name}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  copyField('title', credential.title, 'Titolo')
                }
              >
                <Copy className="size-4" />
                {t('credential-detail.copia-titolo')}</DropdownMenuItem>
              {extraFields.totp?.trim() &&
                generateTotpFromRaw(extraFields.totp.trim()) && (
                  <DropdownMenuItem
                    onClick={() => {
                      const freshOtp = generateTotpFromRaw(
                        extraFields.totp!.trim(),
                      )
                      if (freshOtp) {
                        void copyField('otp', freshOtp.code, t('credential-detail.codice-otp'))
                      }
                    }}
                  >
                    <ShieldCheck className="size-4" />
                    {t('credential-detail.copia-codice-otp')}</DropdownMenuItem>
                )}
              {canWrite && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onDelete(credential)}
                  >
                    <Trash2 className="size-4" />
                    {t('credential-detail.elimina-credenziale')}</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  )
}

function CredentialTags({
  tags,
  canWrite,
  handleRemoveTag,
  addingTag,
  tagInputRef,
  newTagValue,
  setNewTagValue,
  handleCommitNewTag,
  setAddingTag,
}: {
  tags: string[]
  canWrite: boolean
  handleRemoveTag: (tagToRemove: string) => void
  addingTag: boolean
  tagInputRef: React.RefObject<HTMLInputElement | null>
  newTagValue: string
  setNewTagValue: React.Dispatch<React.SetStateAction<string>>
  handleCommitNewTag: () => void
  setAddingTag: React.Dispatch<React.SetStateAction<boolean>>
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-muted-foreground text-[11px] font-bold tracking-wider sync-security:text-[#ff9c00] uppercase">
        {t('credential-detail.tag')}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-7 max-w-full items-center gap-1.5 border border-border/80 bg-card/60 px-2.5 text-xs text-foreground/90 rounded-[5px] sync-security:border-[#ff9c00]/35 sync-security:bg-[#0e1b33]"
          >
            <span className="truncate" title={tag}>
              {tag}
            </span>
            {canWrite && (
              <button
                type="button"
                onClick={() => handleRemoveTag(tag)}
                className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                aria-label={t('credential-detail.rimuovi-tag-v0', { v0: tag })}
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}

        {canWrite &&
          (addingTag ? (
            <input
              ref={tagInputRef}
              type="text"
              value={newTagValue}
              onChange={(e) => setNewTagValue(e.target.value)}
              onBlur={handleCommitNewTag}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleCommitNewTag()
                } else if (e.key === 'Escape') {
                  setAddingTag(false)
                  setNewTagValue('')
                }
              }}
              placeholder={t('credential-detail.nuovo-tag')}
              className="h-7 w-28 rounded-lg border border-ring bg-card px-2.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sync-security:border-[#ff9c00]/60"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAddingTag(true)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border/70 bg-card/30 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-card/70 hover:text-foreground"
            >
              <Plus className="size-3" />
              <span>{t('credential-detail.aggiungi-tag')}</span>
            </button>
          ))}
      </div>
    </div>
  )
}

function CredentialDetailFooter({
  quickCopy,
  credential,
  copyField,
  normalizedUrl,
}: {
  quickCopy: { primary?: { label: string; value: string; }; secondary?: { label: string; value: string; }; }
  credential: Credential
  copyField: (field: string, value: string, label: string) => Promise<void>
  normalizedUrl: string | null
}) {
  return (
    <div className="flex items-center gap-2 border-t border-border/70 bg-card/30 px-5 py-3.5 sync-security:border-white/20 sync-security:bg-[#000c20]">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!quickCopy.primary && !credential.username}
        onClick={() => {
          const val = quickCopy.primary?.value || credential.username
          const lbl = quickCopy.primary?.label || 'Username'
          if (val) copyField('quick-primary', val, lbl)
        }}
        className="h-9 min-w-0 flex-1 gap-1.5 border-border/80 bg-card/70 px-2.5 text-xs font-medium hover:bg-card"
      >
        <Copy className="size-3.5 shrink-0" />
        <span className="truncate">
          {t('credential-detail.copia')} {quickCopy.primary?.label.toLowerCase() ?? 'username'}
        </span>
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!quickCopy.secondary && !credential.password}
        onClick={() => {
          const val = quickCopy.secondary?.value || credential.password
          const lbl = quickCopy.secondary?.label || t('credential-detail.password-2')
          if (val) copyField('quick-secondary', val, lbl)
        }}
        className="h-9 min-w-0 flex-1 gap-1.5 border-border/80 bg-card/70 px-2.5 text-xs font-medium hover:bg-card"
      >
        <Copy className="size-3.5 shrink-0" />
        <span className="truncate">
          {t('credential-detail.copia')} {quickCopy.secondary?.label.toLowerCase() ?? t('credential-detail.password-1')}
        </span>
      </Button>

      {normalizedUrl ? (
        <a
          href={normalizedUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 bg-primary px-3.5 text-xs text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 rounded-md border sync-security:border-[#ff9c00] sync-security:bg-[#ff9c00] font-bold sync-security:text-[#1a2c4b] sync-security:hover:bg-[#000c20] sync-security:hover:text-[#ff9c00]"
        >
          <ExternalLink className="size-3.5 shrink-0" />
          <span>{t('credential-detail.apri-url')}</span>
        </a>
      ) : (
        <button
          type="button"
          disabled
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 bg-primary px-3.5 text-xs font-semibold text-primary-foreground opacity-50 rounded-md border sync-security:border-[#ff9c00]/40 sync-security:bg-[#ff9c00]/40 sync-security:text-[#1a2c4b]/70"
        >
          <ExternalLink className="size-3.5 shrink-0" />
          <span>{t('credential-detail.apri-url')}</span>
        </button>
      )}
    </div>
  )
}

function CustomFieldDetail({
  field,
  revealKey,
  revealedFields,
  credential,
  toggleReveal,
  copyField,
  copiedField,
}: {
  field: CustomField
  revealKey: string
  revealedFields: Record<string, boolean>
  credential: Credential
  toggleReveal: (key: string) => void
  copyField: (field: string, value: string, label: string) => Promise<void>
  copiedField: string | null
}) {
  const isRevealed = Boolean(revealedFields[revealKey])
  const isSecret =
    field.field_type === 'hidden' || isLinkedFieldSecret(field.linked_id)
  const rawValue =
    field.field_type === 'linked'
      ? resolveLinkedFieldValue(credential, field.linked_id)
      : field.value
  const displayValue = getCustomFieldDisplayValue(credential, field)
  const copyValue = field.field_type === 'checkbox' ? displayValue : rawValue
  const typeOption = getCustomFieldTypeOption(field.field_type)

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-muted-foreground text-[11px] font-bold tracking-wider sync-security:text-[#ff9c00] uppercase">
          {field.label}
        </p>
        <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
          {typeOption.label}
          {field.field_type === 'linked'
            ? ` · ${getLinkedFieldLabel(field.linked_id)}`
            : ''}
        </Badge>
      </div>

      <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden border border-border/70 bg-card/50 px-3.5 py-2.5 rounded-lg sync-security:border-white/15 sync-security:bg-[#0e1b33]">
        <div className="min-w-0 flex-1 overflow-hidden">
          <CustomFieldValue
            field={field}
            displayValue={displayValue}
            rawValue={rawValue}
            isSecret={isSecret}
            isRevealed={isRevealed}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isSecret && rawValue && (
            <button
              type="button"
              onClick={() => toggleReveal(revealKey)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              title={isRevealed ? 'Nascondi' : 'Mostra'}
            >
              {isRevealed ? (
                <EyeOff className="size-3.5" />
              ) : (
                <Eye className="size-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => copyField(revealKey, copyValue, field.label)}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            title={`Copia ${field.label.toLowerCase()}`}
          >
            {copiedField === revealKey ? (
              <Check className="size-3.5 text-emerald-400" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

function CredentialFieldDetail({
  field,
  credential,
  extraFields,
  revealedFields,
  toggleReveal,
  copyField,
  copiedField,
}: {
  field: CredentialFieldDef
  credential: Credential
  extraFields: Record<string, string>
  revealedFields: Record<string, boolean>
  toggleReveal: (key: string) => void
  copyField: (field: string, value: string, label: string) => Promise<void>
  copiedField: string | null
}) {
  const rawValue =
    field.storage === 'core'
      ? getCoreValue(credential, field.key)
      : (extraFields[field.key] ?? '')

  const label = getDetailFieldLabel(credential.category, field)

  if (field.type === 'totp') {
    if (!rawValue) return null
    return <OtpCodeCard totpValue={rawValue} label={label} />
  }

  const displayValue =
    field.type === 'select' && rawValue
      ? getSelectOptionLabel(field, rawValue)
      : rawValue

  const isRevealed = Boolean(revealedFields[field.key])
  const isMultiline =
    field.type === 'textarea' || field.type === 'secret-textarea'
  // A masked secret renders as a single line of dots, so it must stay
  // vertically centered instead of being top-aligned like a multiline value
  const isMaskedSecret = Boolean(rawValue) && Boolean(field.secret) && !isRevealed

  const externalHref = field.isLink || field.key === 'url' ? credentialHref(rawValue) : null

  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-muted-foreground text-[11px] font-bold tracking-wider sync-security:text-[#ff9c00] uppercase">
        {label}
      </p>

      <div
        className={cn(
          'flex min-w-0 items-center justify-between gap-2 overflow-hidden border border-border/70 bg-card/50 px-3.5 py-2.5 rounded-lg sync-security:border-white/15 sync-security:bg-[#0e1b33]',
          isMultiline && !isMaskedSecret && 'items-start',
        )}
      >
        <div className="min-w-0 flex-1 overflow-hidden">
          <CredentialFieldValue
            rawValue={rawValue}
            isMaskedSecret={isMaskedSecret}
            field={field}
            externalHref={externalHref}
            displayValue={displayValue}
            isMultiline={isMultiline}
          />
        </div>

        <CredentialFieldActions
          rawValue={rawValue}
          field={field}
          toggleReveal={toggleReveal}
          isRevealed={isRevealed}
          externalHref={externalHref}
          copyField={copyField}
          label={label}
          copiedField={copiedField}
        />
      </div>
    </div>
  )
}

function CustomFieldValue({
  field,
  displayValue,
  rawValue,
  isSecret,
  isRevealed,
}: {
  field: CustomField
  displayValue: string
  rawValue: string
  isSecret: boolean
  isRevealed: boolean
}) {
  if (field.field_type === 'checkbox') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-foreground select-all">
        {field.value === 'true' && (
          <Check className="size-3.5 text-emerald-400" />
        )}
        {displayValue}
      </span>
    )
  }
  if (!rawValue) {
    return (
      <span className="text-xs italic text-muted-foreground">
        Non specificato
      </span>
    )
  }
  if (isSecret && !isRevealed) {
    return (
      <span className="block truncate font-mono text-sm tracking-widest text-foreground select-none">
        {maskSecretValue(rawValue)}
      </span>
    )
  }
  return (
    <span
      title={isSecret ? undefined : displayValue}
      className="block truncate text-sm text-foreground select-all"
    >
      {displayValue}
    </span>
  )
}

function CredentialFieldValue({
  rawValue,
  isMaskedSecret,
  field,
  externalHref,
  displayValue,
  isMultiline,
}: {
  rawValue: string
  isMaskedSecret: boolean
  field: CredentialFieldDef
  externalHref: string | null
  displayValue: string
  isMultiline: boolean
}) {
  if (!rawValue) {
    return (
      <span className="text-xs italic text-muted-foreground">
        {t('credential-detail.non-specificato')}</span>
    )
  }
  if (isMaskedSecret) {
    return (
      <span className="block truncate font-mono text-sm tracking-widest text-foreground select-none">
        {field.type === 'secret-textarea'
          ? '••••••••••••••••••••••••'
          : maskSecretValue(rawValue, field.maskMode)}
      </span>
    )
  }
  if (externalHref) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <Link2 className="size-3.5 shrink-0 text-muted-foreground sync-security:text-[#ff9c00]" />
        <a
          href={externalHref}
          target="_blank"
          rel="noreferrer"
          title={displayValue}
          className="min-w-0 flex-1 truncate text-sm text-primary underline-offset-4 hover:underline sync-security:text-[#ff9c00]"
        >
          {displayValue}
        </a>
      </div>
    )
  }
  if (isMultiline) {
    return (
      <p
        className={cn(
          'max-h-48 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-foreground/90 select-all',
          field.mono && 'font-mono text-xs break-all',
        )}
      >
        {displayValue}
      </p>
    )
  }
  return (
    <span
      title={field.secret ? undefined : displayValue}
      className={cn(
        'block truncate text-sm text-foreground select-all',
        field.mono && 'font-mono',
      )}
    >
      {displayValue}
    </span>
  )
}

function CredentialFieldActions({
  rawValue,
  field,
  toggleReveal,
  isRevealed,
  externalHref,
  copyField,
  label,
  copiedField,
}: {
  rawValue: string
  field: CredentialFieldDef
  toggleReveal: (key: string) => void
  isRevealed: boolean
  externalHref: string | null
  copyField: (field: string, value: string, label: string) => Promise<void>
  label: string
  copiedField: string | null
}) {
  return (
    rawValue && (
      <div className="flex shrink-0 items-center gap-1">
        {field.secret && (
          <button
            type="button"
            onClick={() => toggleReveal(field.key)}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            title={isRevealed ? 'Nascondi' : 'Mostra'}
          >
            {isRevealed ? (
              <EyeOff className="size-3.5" />
            ) : (
              <Eye className="size-3.5" />
            )}
          </button>
        )}

        {externalHref && (
          <a
            href={externalHref}
            target="_blank"
            rel="noreferrer"
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            title={t('credential-detail.apri-url')}
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}

        <button
          type="button"
          onClick={() => copyField(field.key, rawValue, label)}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          title={t('credential-detail.copia-v0', { v0: label.toLowerCase() })}
        >
          {copiedField === field.key ? (
            <Check className="size-3.5 text-emerald-400" />
          ) : (
            <Copy className="size-3.5" />
          )}
        </button>
      </div>
    )
  )
}

function CredentialNotes({
  credential,
  categoryConfig,
  copyField,
  copiedField,
}: {
  credential: Credential
  categoryConfig: CredentialCategoryConfig
  copyField: (field: string, value: string, label: string) => Promise<void>
  copiedField: string | null
}) {
  return (
    (credential.notes || categoryConfig.value === 'login' || categoryConfig.value === 'note') && (
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-muted-foreground text-[11px] font-bold tracking-wider sync-security:text-[#ff9c00] uppercase">
            {t('credential-detail.note-1')}</p>
          {credential.notes && (
            <button
              type="button"
              onClick={() => copyField('notes', credential.notes, t('credential-detail.note-1'))}
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              {copiedField === 'notes' ? (
                <Check className="size-3 text-emerald-400" />
              ) : (
                <Copy className="size-3" />
              )}
              {t('credential-detail.copia')}</button>
          )}
        </div>
        <div className="min-w-0 overflow-hidden border border-border/70 bg-card/50 px-3.5 py-2.5 rounded-lg sync-security:border-white/15 sync-security:bg-[#0e1b33]">
          {credential.notes ? (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-foreground/90">
              {credential.notes}
            </p>
          ) : (
            <p className="text-xs italic text-muted-foreground">
              {t('credential-detail.nessuna-nota')}</p>
          )}
        </div>
      </div>
    )
  )
}

function detailFields(credential: Credential, categoryConfig: CredentialCategoryConfig, extraFields: Record<string, string>) {
  const mainFieldDefs = categoryConfig.fields.filter((f) => f.key !== 'notes')

  const visibleMainFields = mainFieldDefs.filter((field) => {
    const val =
      field.storage === 'core'
        ? getCoreValue(credential, field.key)
        : (extraFields[field.key] ?? '')
    if (val) return true
    if (
      categoryConfig.value === 'login' &&
      (field.key === 'username' ||
        field.key === t('credential-detail.password-1') ||
        field.key === 'url')
    ) {
      return true
    }
    return false
  })

  // Backwards compatibility for legacy items created before category-specific schemas
  const configuredCoreKeys = new Set(
    categoryConfig.fields
      .filter((f) => f.storage === 'core')
      .map((f) => f.key),
  )
  const legacyCoreFallbacks: CredentialFieldDef[] = (
    [
      {
        key: 'username',
        storage: 'core',
        label: t('credential-detail.username'),
        placeholder: '',
        type: 'text',
      },
      {
        key: t('credential-detail.password-1'),
        storage: 'core',
        label: t('credential-detail.password-2'),
        placeholder: '',
        type: t('credential-detail.password-1'),
        mono: true,
        secret: true,
      },
      {
        key: 'url',
        storage: 'core',
        label: 'URL',
        placeholder: '',
        type: 'url',
        isLink: true,
      },
    ] as CredentialFieldDef[]
  ).filter(
    (f) =>
      !configuredCoreKeys.has(f.key) &&
      Boolean(getCoreValue(credential, f.key)),
  )
  return { visibleMainFields, legacyCoreFallbacks }
}

function credentialHref(value: string) {
  if (!value) return null
  return /^https?:\/\//i.test(value) ? value : `https://${value}`
}
