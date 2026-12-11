import { useCallback, useEffect, useMemo, useState } from 'react'
import { ThemeContext, type Theme } from '@/lib/theme'

const STORAGE_KEY = 'vesta-theme'

function isValidTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark' || value === 'sync-security'
}

function applyThemeClasses(theme: Theme) {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark' || theme === 'sync-security')
  root.classList.toggle('sync-security', theme === 'sync-security')
  root.dataset.theme = theme
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('dark')

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    const resolved: Theme = isValidTheme(saved) ? saved : 'dark'
    setThemeState(resolved)
    applyThemeClasses(resolved)
  }, [])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    applyThemeClasses(next)
    localStorage.setItem(STORAGE_KEY, next)
  }, [])

  const toggleTheme = useCallback(() => {
    const order: Theme[] = ['dark', 'light', 'sync-security']
    setTheme(order[(order.indexOf(theme) + 1) % order.length])
  }, [theme, setTheme])

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
