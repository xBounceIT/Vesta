import { createContext, useContext } from 'react'
import { t } from '@/lib/i18n'

export type Theme = 'light' | 'dark' | 'sync-security'

export const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: 'light', get label() { return t('common.themeLight') } },
  { value: 'dark', get label() { return t('common.themeDark') } },
  { value: 'sync-security', get label() { return t('common.themeSync') } },
]

interface ThemeContextValue {
  theme: Theme
  setTheme: (theme: Theme) => void
  toggleTheme: () => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return ctx
}
