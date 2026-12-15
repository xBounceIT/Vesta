import { t } from '@/lib/i18n'

// Una cartella di un gruppo resta una cartella: se ha l'icona "Team" (users)
// salvata nel DB, la mostriamo come cartella per non confonderla col gruppo.
// Nessuna migrazione: la normalizzazione avviene solo in fase di render.
export function getVaultDisplayIcon(vault: {
  icon: string
  owner_group_id?: string | null
}): string {
  if (vault.owner_group_id && vault.icon === 'users') return 'folder'
  return vault.icon
}

export const VAULT_ICON_OPTIONS = [
  { value: 'folder', get label() { return t('vault-icon.cartella') } },
  { value: 'lock', get label() { return t('vault-icon.privata') } },
  { value: 'users', get label() { return t('vault-icon.team') } },
  { value: 'shield', get label() { return t('vault-icon.sicurezza') } },
  { value: 'server', get label() { return t('vault-icon.server') } },
  { value: 'globe', get label() { return t('vault-icon.web') } },
  { value: 'key', get label() { return t('vault-icon.chiavi') } },
  { value: 'building', get label() { return t('vault-icon.azienda') } },
] as const
