import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { AdminPanel } from '@/components/admin-panel'
import { AppSidebar, type VaultSelection } from '@/components/app-sidebar'
import { AuditDialog } from '@/components/audit-dialog'
import { CredentialDetail } from '@/components/credential-detail'
import { CredentialDialog } from '@/components/credential-dialog'
import {
  CredentialList,
  type CredentialListStats,
  type CredentialSortOption,
} from '@/components/credential-list'
import { GroupDetailPanel } from '@/components/group-detail-panel'
import { GroupDialog } from '@/components/group-dialog'
import { ImportVaultDialog } from '@/components/import-vault-dialog'
import { ShareVaultDialog } from '@/components/share-vault-dialog'
import { AlertDialog, DestructiveConfirmation } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import {
  UserSettingsDialog,
  type SettingsTab,
} from '@/components/user-settings-dialog'
import { VaultDialog } from '@/components/vault-dialog'
import {
  vaultApi,
  type Credential,
  type Group,
  type UserSettings,
  type UserSummary,
  type Vault,
} from '@/lib/api'
import { authClient } from '@/lib/auth-client'
import { getServerSessionFn } from '@/lib/auth-server'
import {
  getSearchableMetadata,
  hasCredentialTotp,
  serializeCredentialTags,
  TOTP_FILTER_VALUE,
} from '@/lib/credential-types'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { isRecentlyAdded, type PasswordOptions } from '@/lib/vault-utils'
import { t } from '@/lib/i18n'

const LAST_ACCESSED_STORAGE_KEY = 'vesta-last-accessed'
const DETAIL_PANEL_WIDTH_STORAGE_KEY = 'vesta-detail-panel-width'
const DEFAULT_DETAIL_WIDTH = 430
const MIN_DETAIL_WIDTH = 340
const MAX_DETAIL_WIDTH = 920
const MIN_LIST_WIDTH = 360

function getMaxAllowedDetailWidth(containerWidth: number): number {
  if (containerWidth <= 0) return MAX_DETAIL_WIDTH
  return Math.max(
    MIN_DETAIL_WIDTH,
    Math.min(MAX_DETAIL_WIDTH, Math.floor(containerWidth - MIN_LIST_WIDTH)),
  )
}

function clampDetailWidth(width: number, containerWidth: number): number {
  const maxAllowed = getMaxAllowedDetailWidth(containerWidth)
  return Math.round(Math.min(maxAllowed, Math.max(MIN_DETAIL_WIDTH, width)))
}

export const Route = createFileRoute('/vault')({
  beforeLoad: async () => {
    const session = await getServerSessionFn()
    if (!session?.user) {
      throw redirect({ to: '/login' })
    }
    return { user: session.user }
  },
  component: VaultWorkspace,
})

function VaultWorkspace() {
  const navigate = useNavigate()

  const data = useVaultData()
  const { selection, setSelection } = data

  const [selectedCredentialId, setSelectedCredentialId] = useState<
    string | null
  >(null)
  // Parte chiuso: il pannello dettaglio si apre solo quando l'utente
  // seleziona una credenziale (o ne salva una), non subito dopo il login.
  const [detailClosed, setDetailClosed] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [sortBy, setSortBy] = useState<CredentialSortOption>('updated_desc')
  const history = useCredentialAccessHistory()

  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)

  const dialogs = useWorkspaceDialogs(
    data,
    selectedCredentialId,
    setSelectedCredentialId,
    setMobileDetailOpen,
  )

  const { activeVault, activeGroup, adminTab } = data
  const resize = useDetailPaneResize(!adminTab && !activeGroup)

  const results = useCredentialSearch(
    selection,
    data.allCredentials,
    data.vaults,
    searchQuery,
    categoryFilter,
    sortBy,
    detailClosed,
    selectedCredentialId,
  )

  const handleSelectNavigation = (next: VaultSelection) => {
    setSelection(next)
    setMobileDetailOpen(false)
  }

  const handleSignOut = async () => {
    await authClient.signOut()
    await navigate({ to: '/login' })
  }

  const handleSelectCredential = useCallback(
    (cred: Credential) => {
      setSelectedCredentialId(cred.id)
      setDetailClosed(false)
      setMobileDetailOpen(true)
      history.recordAccess(cred.id)
    },
    [history.recordAccess],
  )

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar
        user={data.currentUser}
        vaults={data.vaults}
        groups={data.groups}
        totalCredentialsCount={data.allCredentials.length}
        favoritesCount={results.favoritesCount}
        selection={selection}
        onSelect={handleSelectNavigation}
        onNewCredential={(vaultId) => {
          dialogs.setCredDefaultVaultId(vaultId)
          dialogs.setEditingCredential(null)
          dialogs.setCredDialogOpen(true)
        }}
        onImportVault={(vault) => dialogs.handleOpenImport(vault)}
        onNewVault={() => {
          dialogs.setEditingVault(null)
          dialogs.setVaultDefaultOwnerGroupId(null)
          dialogs.setVaultDialogOpen(true)
        }}
        onEditVault={(vault) => {
          dialogs.setEditingVault(vault)
          dialogs.setVaultDefaultOwnerGroupId(null)
          dialogs.setVaultDialogOpen(true)
        }}
        onShareVault={(vault) => dialogs.setShareVaultTarget(vault)}
        onOpenAudit={(vault) => dialogs.setAuditVaultTarget(vault)}
        onDeleteVault={(vault) => dialogs.setPendingDeleteVault(vault)}
        onNewGroup={() => {
          dialogs.setEditingGroup(null)
          dialogs.setGroupDialogOpen(true)
        }}
        onEditGroup={(group) => {
          dialogs.setEditingGroup(group)
          dialogs.setGroupDialogOpen(true)
        }}
        onDeleteGroup={(group) => dialogs.setPendingDeleteGroup(group)}
        onNewGroupVault={(group) => {
          dialogs.setEditingVault(null)
          dialogs.setVaultDefaultOwnerGroupId(group.id)
          dialogs.setVaultDialogOpen(true)
        }}
        onOpenSettings={(tab = 'profile') => {
          dialogs.setSettingsTab(tab)
          dialogs.setSettingsOpen(true)
        }}
        onSignOut={handleSignOut}
      />

      <SidebarInset className="flex h-svh min-h-0 flex-col overflow-hidden">
        {/* Mobile & Tablet Header */}
        <MobileVaultHeader
          selection={selection}
          mobileDetailOpen={mobileDetailOpen}
          setMobileDetailOpen={setMobileDetailOpen}
          activeGroup={activeGroup}
          dialogs={dialogs}
        />

        {adminTab ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <AdminPanel
              currentUser={data.currentUser}
              activeTab={adminTab}
              onUsersChanged={data.refreshData}
            />
          </div>
        ) : activeGroup ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <GroupDetailPanel
              group={activeGroup}
              vaults={data.vaults}
              currentUserId={data.currentUser.id}
              onGroupUpdated={data.handleGroupUpdated}
              onLeftGroup={async () => {
                setSelection({ type: 'all' })
                await data.refreshData()
              }}
              onEditGroup={(group) => {
                dialogs.setEditingGroup(group)
                dialogs.setGroupDialogOpen(true)
              }}
              onDeleteGroup={(group) => dialogs.setPendingDeleteGroup(group)}
              onNewGroupVault={(group) => {
                dialogs.setEditingVault(null)
                dialogs.setVaultDefaultOwnerGroupId(group.id)
                dialogs.setVaultDialogOpen(true)
              }}
              onSelectVault={(vaultId) =>
                handleSelectNavigation({ type: 'vault', vaultId })
              }
              onDataChanged={data.refreshData}
            />
          </div>
        ) : (
          <div
            ref={resize.splitContainerRef}
            className="flex min-h-0 flex-1 overflow-hidden"
          >
            {/* Center Credential List */}
            <div
              className={
                mobileDetailOpen
                  ? 'hidden h-full min-w-0 flex-1 lg:flex'
                  : 'flex h-full min-w-0 flex-1'
              }
            >
              <CredentialList
                selection={selection}
                activeVault={activeVault}
                credentials={results.filteredCredentials}
                stats={results.stats}
                selectedCredentialId={results.selectedCredential?.id ?? null}
                searchQuery={searchQuery}
                categoryFilter={categoryFilter}
                sortBy={sortBy}
                loading={data.loading}
                onSearchChange={setSearchQuery}
                onCategoryFilterChange={setCategoryFilter}
                onSortChange={setSortBy}
                onSelectCredential={handleSelectCredential}
                onToggleFavorite={data.handleToggleFavorite}
                onEditCredential={dialogs.handleEditCredential}
                onDeleteCredential={dialogs.handleDeleteCredential}
                hasWritableVault={data.defaultImportVault !== null}
                onNewCredential={dialogs.handleNewCredential}
                onImportVault={dialogs.handleOpenImport}
                onShareVault={dialogs.handleShareVault}
                onEditVault={dialogs.handleEditVault}
                onDeleteVault={dialogs.handleDeleteVault}
                onOpenAudit={dialogs.handleOpenAudit}
              />
            </div>

            {/* Right Detail Panel */}
            {!detailClosed && (
              <ResizableCredentialPane resize={resize} mobileDetailOpen={mobileDetailOpen}>
                <CredentialDetail
                  credential={results.selectedCredential}
                  lastAccessedAt={
                    results.selectedCredential
                      ? history.lastAccessedMap?.[results.selectedCredential.id]
                      : undefined
                  }
                  onEdit={(cred) => {
                    dialogs.setEditingCredential(cred)
                    dialogs.setCredDialogOpen(true)
                  }}
                  onDelete={(cred) => dialogs.setPendingDeleteCred(cred)}
                  onToggleFavorite={data.handleToggleFavorite}
                  onUpdateTags={data.handleUpdateTags}
                  onSelectVault={(vaultId) =>
                    handleSelectNavigation({ type: 'vault', vaultId })
                  }
                  onClose={() => {
                    setMobileDetailOpen(false)
                    setDetailClosed(true)
                    setSelectedCredentialId(null)
                  }}
                />
              </ResizableCredentialPane>
            )}
          </div>
        )}
      </SidebarInset>

      <WorkspaceDialogs
        data={data}
        dialogs={dialogs}
        onCredentialSaved={async (saved) => {
          await data.refreshData()
          setSelectedCredentialId(saved.id)
          setDetailClosed(false)
          history.recordAccess(saved.id)
        }}
      />
    </SidebarProvider>
  )
}

function useCredentialSearch(
  selection: VaultSelection,
  allCredentials: Credential[],
  vaults: Vault[],
  searchQuery: string,
  categoryFilter: string,
  sortBy: CredentialSortOption,
  detailClosed: boolean,
  selectedCredentialId: string | null,
) {
  const scopedCredentials = useMemo(() => {
    if (selection.type === 'vault') {
      return allCredentials.filter((c) => c.vault_id === selection.vaultId)
    }
    return allCredentials
  }, [allCredentials, selection])

  const stats: CredentialListStats = useMemo(
    () => ({
      total: scopedCredentials.length,
      favorites: scopedCredentials.filter((c) => c.favorite).length,
      vaults: vaults.length,
      recent: scopedCredentials.filter((c) =>
        isRecentlyAdded(c.created_at, 7),
      ).length,
    }),
    [scopedCredentials, vaults.length],
  )

  const filteredCredentials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const matching = allCredentials.filter((cred) => {
      if (selection.type === 'favorites' && !cred.favorite) return false
      if (selection.type === 'vault' && cred.vault_id !== selection.vaultId)
        return false
      if (categoryFilter === TOTP_FILTER_VALUE) {
        if (!hasCredentialTotp(cred)) return false
      } else if (categoryFilter && cred.category !== categoryFilter) {
        return false
      }
      if (q) {
        const hay =
          `${cred.title} ${cred.username} ${cred.url} ${cred.vault_name} ${getSearchableMetadata(cred)}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...matching].sort((a, b) => {
      switch (sortBy) {
        case 'created_desc':
          return (
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )
        case 'title_asc':
          return a.title.localeCompare(b.title, 'it')
        case 'title_desc':
          return b.title.localeCompare(a.title, 'it')
        case 'updated_desc':
        default:
          return (
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
          )
      }
    })
  }, [allCredentials, selection, searchQuery, categoryFilter, sortBy])

  const selectedCredential = useMemo(() => {
    if (detailClosed) return null
    return (
      filteredCredentials.find((c) => c.id === selectedCredentialId) ??
      filteredCredentials[0] ??
      null
    )
  }, [filteredCredentials, selectedCredentialId, detailClosed])

  const favoritesCount = useMemo(
    () => allCredentials.filter((c) => c.favorite).length,
    [allCredentials],
  )

  return { favoritesCount, filteredCredentials, stats, selectedCredential }
}

function useDetailPaneResize(isCredentialView: boolean) {
  const [detailWidth, setDetailWidth] = useState(DEFAULT_DETAIL_WIDTH)
  const [maxDetailWidth, setMaxDetailWidth] = useState(MAX_DETAIL_WIDTH)
  const [isResizingDetail, setIsResizingDetail] = useState(false)

  const splitContainerRef = useRef<HTMLDivElement>(null)
  const detailWrapperRef = useRef<HTMLDivElement>(null)
  const liveDetailWidthRef = useRef<number>(DEFAULT_DETAIL_WIDTH)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    try {
      const savedWidthRaw = localStorage.getItem(DETAIL_PANEL_WIDTH_STORAGE_KEY)
      if (savedWidthRaw) {
        const parsedWidth = Number(savedWidthRaw)
        if (Number.isFinite(parsedWidth) && parsedWidth > 0) {
          const initial = Math.round(
            Math.min(MAX_DETAIL_WIDTH, Math.max(MIN_DETAIL_WIDTH, parsedWidth)),
          )
          setDetailWidth(initial)
          liveDetailWidthRef.current = initial
        }
      }
    } catch {
      // ignore localStorage errors
    }
  }, [])

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
    }
  }, [])

  const persistDetailWidth = useCallback((width: number) => {
    try {
      localStorage.setItem(DETAIL_PANEL_WIDTH_STORAGE_KEY, String(width))
    } catch {
      // ignore storage errors
    }
  }, [])

  useEffect(() => {
    if (!isCredentialView) return
    const el = splitContainerRef.current
    if (!el) return

    const updateMax = () => {
      const nextMax = getMaxAllowedDetailWidth(el.clientWidth)
      setMaxDetailWidth((prev) => (prev === nextMax ? prev : nextMax))
    }

    updateMax()
    const observer = new ResizeObserver(updateMax)
    observer.observe(el)
    return () => observer.disconnect()
  }, [isCredentialView])

  const effectiveDetailWidth = Math.min(
    Math.max(detailWidth, MIN_DETAIL_WIDTH),
    maxDetailWidth,
  )
  const renderedDetailWidth = isResizingDetail
    ? liveDetailWidthRef.current
    : effectiveDetailWidth

  const handleDetailResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()

      dragCleanupRef.current?.()

      const startX = e.clientX
      const startWidth = effectiveDetailWidth
      const containerWidth = splitContainerRef.current?.clientWidth ?? 0
      liveDetailWidthRef.current = startWidth

      setIsResizingDetail(true)
      const prevCursor = document.body.style.cursor
      const prevUserSelect = document.body.style.userSelect
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      let rafId: number | null = null
      let latestClientX = startX

      const applyLiveWidth = () => {
        rafId = null
        const nextWidth = clampDetailWidth(
          startWidth + (startX - latestClientX),
          containerWidth,
        )
        liveDetailWidthRef.current = nextWidth
        detailWrapperRef.current?.style.setProperty(
          '--detail-panel-width',
          `${nextWidth}px`,
        )
      }

      const onPointerMove = (moveEvent: PointerEvent) => {
        latestClientX = moveEvent.clientX
        if (rafId === null) {
          rafId = window.requestAnimationFrame(applyLiveWidth)
        }
      }

      const finishResize = () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId)
          rafId = null
        }
        const finalWidth = clampDetailWidth(
          startWidth + (startX - latestClientX),
          containerWidth,
        )
        liveDetailWidthRef.current = finalWidth
        detailWrapperRef.current?.style.setProperty(
          '--detail-panel-width',
          `${finalWidth}px`,
        )

        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', finishResize)
        window.removeEventListener('pointercancel', finishResize)
        document.body.style.cursor = prevCursor
        document.body.style.userSelect = prevUserSelect
        dragCleanupRef.current = null

        setIsResizingDetail(false)
        setDetailWidth(finalWidth)
        persistDetailWidth(finalWidth)
      }

      dragCleanupRef.current = () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId)
          rafId = null
        }
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', finishResize)
        window.removeEventListener('pointercancel', finishResize)
        document.body.style.cursor = prevCursor
        document.body.style.userSelect = prevUserSelect
      }

      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', finishResize)
      window.addEventListener('pointercancel', finishResize)
    },
    [effectiveDetailWidth, persistDetailWidth],
  )

  const handleDetailResizeDoubleClick = useCallback(() => {
    setDetailWidth(DEFAULT_DETAIL_WIDTH)
    persistDetailWidth(DEFAULT_DETAIL_WIDTH)
  }, [persistDetailWidth])

  const handleDetailResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 64 : 24
      let next: number | null = null
      if (e.key === 'ArrowLeft') {
        next = effectiveDetailWidth + step
      } else if (e.key === 'ArrowRight') {
        next = effectiveDetailWidth - step
      } else if (e.key === 'Home') {
        next = MIN_DETAIL_WIDTH
      } else if (e.key === 'End') {
        next = maxDetailWidth
      }
      if (next === null) return
      e.preventDefault()
      const containerWidth = splitContainerRef.current?.clientWidth ?? 0
      const clamped = clampDetailWidth(next, containerWidth)
      setDetailWidth(clamped)
      persistDetailWidth(clamped)
    },
    [effectiveDetailWidth, maxDetailWidth, persistDetailWidth],
  )

  return {
    splitContainerRef,
    detailWrapperRef,
    isResizingDetail,
    renderedDetailWidth,
    handleDetailResizeStart,
    handleDetailResizeDoubleClick,
    handleDetailResizeKeyDown,
    maxDetailWidth,
    effectiveDetailWidth,
  }
}

function useVaultData() {
  const [selection, setSelection] = useState<VaultSelection>({ type: 'all' })
  const { user: initialUser } = Route.useRouteContext()

  const { setTheme } = useTheme()

  const [currentUser, setCurrentUser] = useState<UserSummary>(() => ({
    id: initialUser.id,
    email: initialUser.email,
    name: initialUser.name,
    image: initialUser.image ?? null,
    role: 'user',
  }))
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null)
  const [vaults, setVaults] = useState<Vault[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [allCredentials, setAllCredentials] = useState<Credential[]>([])
  const [loading, setLoading] = useState(true)

  const refreshData = useCallback(async () => {
    try {
      const [meProfile, vaultList, groupList, credList, settingsData] =
        await Promise.all([
          vaultApi.me(),
          vaultApi.listVaults(),
          vaultApi.listGroups(),
          vaultApi.listCredentials(),
          vaultApi.getSettings().catch(() => null),
        ])
      setCurrentUser(meProfile)
      setVaults(vaultList)
      setGroups(groupList)
      setSelection((current) => {
        if (current.type === 'admin' && meProfile.role !== 'admin') return { type: 'all' }
        if (current.type === 'group' && !groupList.some((group) => group.id === current.groupId)) return { type: 'all' }
        return current
      })
      setAllCredentials(credList)
      if (settingsData) {
        setUserSettings(settingsData)
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('vault.errore-di-connessione-al-backend-rust'),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshData()
  }, [refreshData])

  useEffect(() => {
    if (userSettings?.theme) {
      setTheme(userSettings.theme)
    }
  }, [userSettings?.theme, setTheme])

  const defaultPasswordOptions: PasswordOptions | undefined = useMemo(() => {
    if (!userSettings) return undefined
    return {
      length: userSettings.password_generator_length,
      uppercase: userSettings.password_generator_uppercase,
      lowercase: userSettings.password_generator_lowercase,
      numbers: userSettings.password_generator_numbers,
      symbols: userSettings.password_generator_symbols,
    }
  }, [userSettings])

  const defaultImportVault = useMemo(() => {
    const writable = vaults.filter(
      (v) => v.role === 'owner' || v.role === 'editor',
    )
    if (userSettings?.default_vault_id) {
      const preferred = writable.find(
        (v) => v.id === userSettings.default_vault_id,
      )
      if (preferred) return preferred
    }
    return writable.find((v) => v.is_personal) ?? writable[0] ?? null
  }, [vaults, userSettings?.default_vault_id])

  const handleVaultUpdated = (updated: Vault) => {
    setVaults((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
  }

  const handleGroupUpdated = (updated: Group) => {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)))
  }

  const handleToggleFavorite = useCallback(async (cred: Credential) => {
    try {
      const updated = await vaultApi.updateCredential(cred.id, {
        favorite: !cred.favorite,
      })
      setAllCredentials((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault.errore-aggiornamento-preferito'),
      )
    }
  }, [])

  const handleUpdateTags = async (cred: Credential, nextTags: string[]) => {
    try {
      const nextFields: Record<string, string> = { ...cred.fields }
      const serialized = serializeCredentialTags(nextTags)
      if (serialized) {
        nextFields.tags = serialized
      } else {
        delete nextFields.tags
      }
      const updated = await vaultApi.updateCredential(cred.id, {
        fields: nextFields,
      })
      setAllCredentials((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault.errore-aggiornamento-tag'),
      )
    }
  }

  const activeVault = useMemo(() => {
    if (selection.type !== 'vault') return null
    return vaults.find((v) => v.id === selection.vaultId) ?? null
  }, [vaults, selection])

  const activeGroup = useMemo(() => {
    if (selection.type !== 'group') return null
    return groups.find((g) => g.id === selection.groupId) ?? null
  }, [groups, selection])

  const adminTab = selection.type === 'admin' && currentUser.role === 'admin' ? selection.tab : null

  return {
    selection, setSelection, activeVault, activeGroup, adminTab,
    defaultImportVault,
    vaults,
    groups,
    currentUser,
    allCredentials,
    refreshData,
    handleToggleFavorite,
    handleUpdateTags,
    handleGroupUpdated,
    loading,
    userSettings,
    defaultPasswordOptions,
    setCurrentUser,
    setUserSettings,
    handleVaultUpdated,
  }
}

function useCredentialAccessHistory() {
  const [lastAccessedMap, setLastAccessedMap] = useState<
    Record<string, string> | null
  >(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_ACCESSED_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          setLastAccessedMap(parsed)
        }
      }
    } catch {
      // Storage is optional.
    }
  }, [])

  useEffect(() => {
    if (!lastAccessedMap) return
    try {
      localStorage.setItem(LAST_ACCESSED_STORAGE_KEY, JSON.stringify(lastAccessedMap))
    } catch {
      // Storage is optional.
    }
  }, [lastAccessedMap])

  const recordAccess = useCallback((credentialId: string) => {
    const accessedAt = new Date().toISOString()
    setLastAccessedMap((previous) => ({ ...previous, [credentialId]: accessedAt }))
  }, [])

  return { recordAccess, lastAccessedMap }
}

function useWorkspaceDialogs(
  data: ReturnType<typeof useVaultData>,
  selectedCredentialId: string | null,
  setSelectedCredentialId: React.Dispatch<React.SetStateAction<string | null>>,
  setMobileDetailOpen: React.Dispatch<React.SetStateAction<boolean>>,
) {
  const { selection, setSelection } = data
  const [credDialogOpen, setCredDialogOpen] = useState(false)
  const [credDefaultVaultId, setCredDefaultVaultId] = useState<
    string | undefined
  >(undefined)
  const [editingCredential, setEditingCredential] =
    useState<Credential | null>(null)
  const [vaultDialogOpen, setVaultDialogOpen] = useState(false)
  const [editingVault, setEditingVault] = useState<Vault | null>(null)
  const [vaultDefaultOwnerGroupId, setVaultDefaultOwnerGroupId] = useState<
    string | null
  >(null)
  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<Group | null>(null)
  const [shareVaultTarget, setShareVaultTarget] = useState<Vault | null>(null)
  const [importDialogOpen, setImportDialogOpen] = useState(false)
  const [importVaultTarget, setImportVaultTarget] = useState<Vault | null>(null)
  const [auditVaultTarget, setAuditVaultTarget] = useState<Vault | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile')
  const [pendingDeleteCred, setPendingDeleteCred] =
    useState<Credential | null>(null)
  const [pendingDeleteVault, setPendingDeleteVault] = useState<Vault | null>(
    null,
  )
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<Group | null>(
    null,
  )

  const handleOpenImport = useCallback(
    (vault: Vault | null) => {
      const target = vault ?? data.defaultImportVault
      if (!target) {
        toast.error(
          t('vault.nessuna-cartella-con-permessi-di-scrittura-dispo'),
        )
        return
      }
      setImportVaultTarget(target)
      setImportDialogOpen(true)
    },
    [data.defaultImportVault],
  )

  const confirmDeleteCredential = async () => {
    if (!pendingDeleteCred) return
    const cred = pendingDeleteCred
    setPendingDeleteCred(null)
    try {
      await vaultApi.deleteCredential(cred.id)
      toast.success(t('vault.credenziale-v0-eliminata', { v0: cred.title }))
      if (selectedCredentialId === cred.id) {
        setSelectedCredentialId(null)
        setMobileDetailOpen(false)
      }
      await data.refreshData()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault.errore-eliminazione-credenziale'),
      )
    }
  }

  const handleEditCredential = useCallback((cred: Credential) => {
    setEditingCredential(cred)
    setCredDialogOpen(true)
  }, [])

  const handleDeleteCredential = useCallback((cred: Credential) => {
    setPendingDeleteCred(cred)
  }, [])

  const handleNewCredential = useCallback(() => {
    setEditingCredential(null)
    setCredDialogOpen(true)
  }, [])

  const handleShareVault = useCallback((vault: Vault) => {
    setShareVaultTarget(vault)
  }, [])

  const handleEditVault = useCallback((vault: Vault) => {
    setEditingVault(vault)
    setVaultDialogOpen(true)
  }, [])

  const handleDeleteVault = useCallback((vault: Vault) => {
    setPendingDeleteVault(vault)
  }, [])

  const handleOpenAudit = useCallback((vault: Vault) => {
    setAuditVaultTarget(vault)
  }, [])

  const confirmDeleteVault = async () => {
    if (!pendingDeleteVault) return
    const vault = pendingDeleteVault
    setPendingDeleteVault(null)
    try {
      await vaultApi.deleteVault(vault.id)
      toast.success(t('vault.cartella-v0-eliminata', { v0: vault.name }))
      if (selection.type === 'vault' && selection.vaultId === vault.id) {
        setSelection({ type: 'all' })
      }
      await data.refreshData()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault.errore-eliminazione-cartella'),
      )
    }
  }

  const confirmDeleteGroup = async () => {
    if (!pendingDeleteGroup) return
    const group = pendingDeleteGroup
    setPendingDeleteGroup(null)
    try {
      await vaultApi.deleteGroup(group.id)
      toast.success(t('vault.gruppo-v0-eliminato', { v0: group.name }))
      if (selection.type === 'group' && selection.groupId === group.id) {
        setSelection({ type: 'all' })
      }
      await data.refreshData()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('vault.errore-eliminazione-gruppo'),
      )
    }
  }

  return {
    setCredDefaultVaultId,
    setEditingCredential,
    setCredDialogOpen,
    handleOpenImport,
    setEditingVault,
    setVaultDefaultOwnerGroupId,
    setVaultDialogOpen,
    setShareVaultTarget,
    setAuditVaultTarget,
    setPendingDeleteVault,
    setEditingGroup,
    setGroupDialogOpen,
    setPendingDeleteGroup,
    setSettingsTab,
    setSettingsOpen,
    handleEditCredential,
    handleDeleteCredential,
    handleNewCredential,
    handleShareVault,
    handleEditVault,
    handleDeleteVault,
    handleOpenAudit,
    setPendingDeleteCred,
    credDialogOpen,
    credDefaultVaultId,
    editingCredential,
    settingsOpen,
    settingsTab,
    vaultDialogOpen,
    editingVault,
    vaultDefaultOwnerGroupId,
    groupDialogOpen,
    editingGroup,
    shareVaultTarget,
    auditVaultTarget,
    importDialogOpen,
    setImportDialogOpen,
    setImportVaultTarget,
    importVaultTarget,
    pendingDeleteCred,
    confirmDeleteCredential,
    pendingDeleteVault,
    confirmDeleteVault,
    pendingDeleteGroup,
    confirmDeleteGroup,
  }
}

function MobileVaultHeader({
  selection,
  mobileDetailOpen,
  setMobileDetailOpen,
  activeGroup,
  dialogs,
}: {
  selection: VaultSelection
  mobileDetailOpen: boolean
  setMobileDetailOpen: React.Dispatch<React.SetStateAction<boolean>>
  activeGroup: Group | null
  dialogs: ReturnType<typeof useWorkspaceDialogs>
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b px-3 sync-security:border-white/20 sync-security:bg-[#000c20] lg:hidden">
      <div className="flex items-center gap-2">
        {selection.type !== 'admin' &&
        selection.type !== 'group' &&
        mobileDetailOpen ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMobileDetailOpen(false)}
          >
            <ArrowLeft className="size-4" />
            {t('vault.lista')}</Button>
        ) : (
          <>
            <SidebarTrigger className="md:hidden" />
            <Separator
              orientation="vertical"
              className="mr-1 h-4 md:hidden"
            />
          </>
        )}
        <span className="font-sans text-sm font-semibold">
          {selection.type === 'admin'
            ? t('vault.pannello-admin')
            : selection.type === 'group' && activeGroup
              ? t('vault.gruppo-v0', { v0: activeGroup.name })
              : t('vault.vesta-vault')}
        </span>
      </div>
      {selection.type !== 'admin' && selection.type !== 'group' && (
        <Button
          size="sm"
          onClick={() => {
            dialogs.setEditingCredential(null)
            dialogs.setCredDialogOpen(true)
          }}
        >
          {t('vault.nuova')}</Button>
      )}
    </header>
  )
}

function WorkspaceDialogs({
  data, dialogs, onCredentialSaved,
}: {
  data: ReturnType<typeof useVaultData>
  dialogs: ReturnType<typeof useWorkspaceDialogs>
  onCredentialSaved: (credential: Credential) => Promise<void>
}) {
  const { selection, setSelection } = data
  return (
    <>
      <CredentialDialog
        open={dialogs.credDialogOpen}
        onOpenChange={(open) => {
          dialogs.setCredDialogOpen(open)
          if (!open) dialogs.setCredDefaultVaultId(undefined)
        }}
        vaults={data.vaults}
        defaultVaultId={
          dialogs.credDefaultVaultId ??
          (selection.type === 'vault'
            ? selection.vaultId
            : (data.userSettings?.default_vault_id ?? undefined))
        }
        defaultPasswordOptions={data.defaultPasswordOptions}
        editingCredential={dialogs.editingCredential}
        onSaved={onCredentialSaved}
      />

      <UserSettingsDialog
        open={dialogs.settingsOpen}
        onOpenChange={dialogs.setSettingsOpen}
        initialTab={dialogs.settingsTab}
        user={data.currentUser}
        vaults={data.vaults}
        settings={data.userSettings}
        onUserUpdated={(updated) => {
          data.setCurrentUser((prev) => ({
            ...prev,
            name: updated.name,
            email: updated.email,
            image: updated.image,
          }))
        }}
        onSettingsUpdated={(updated) => {
          data.setUserSettings(updated)
        }}
      />

      <VaultDialog
        open={dialogs.vaultDialogOpen}
        onOpenChange={(open) => {
          dialogs.setVaultDialogOpen(open)
          if (!open) dialogs.setVaultDefaultOwnerGroupId(null)
        }}
        editingVault={dialogs.editingVault}
        groups={data.groups}
        defaultOwnerGroupId={dialogs.vaultDefaultOwnerGroupId}
        onSaved={async (saved) => {
          await data.refreshData()
          setSelection({ type: 'vault', vaultId: saved.id })
        }}
      />

      <GroupDialog
        open={dialogs.groupDialogOpen}
        onOpenChange={dialogs.setGroupDialogOpen}
        editingGroup={dialogs.editingGroup}
        onSaved={async (saved) => {
          await data.refreshData()
          setSelection({ type: 'group', groupId: saved.id })
        }}
      />

      <ShareVaultDialog
        open={Boolean(dialogs.shareVaultTarget)}
        onOpenChange={(open) => {
          if (!open) dialogs.setShareVaultTarget(null)
        }}
        vault={dialogs.shareVaultTarget}
        currentUserId={data.currentUser.id}
        onVaultUpdated={(updated) => {
          data.handleVaultUpdated(updated)
          dialogs.setShareVaultTarget((current) => current?.id === updated.id ? updated : current)
        }}
        onLeftVault={async (leftVaultId) => {
          if (
            selection.type === 'vault' &&
            selection.vaultId === leftVaultId
          ) {
            setSelection({ type: 'all' })
          }
          await data.refreshData()
        }}
      />

      <AuditDialog
        open={Boolean(dialogs.auditVaultTarget)}
        onOpenChange={(open) => {
          if (!open) dialogs.setAuditVaultTarget(null)
        }}
        vault={dialogs.auditVaultTarget}
      />

      <ImportVaultDialog
        open={dialogs.importDialogOpen}
        onOpenChange={(open) => {
          dialogs.setImportDialogOpen(open)
          if (!open) dialogs.setImportVaultTarget(null)
        }}
        vault={dialogs.importVaultTarget}
        vaults={data.vaults}
        onImported={async (vaultId) => {
          await data.refreshData()
          setSelection({ type: 'vault', vaultId })
        }}
      />

      {/* Delete Credential Confirmation */}
      <AlertDialog
        open={Boolean(dialogs.pendingDeleteCred)}
        onOpenChange={(open) => {
          if (!open) dialogs.setPendingDeleteCred(null)
        }}
      >
        <DestructiveConfirmation
          title={t('vault.eliminare-questa-credenziale')}
          actionLabel={t('vault.elimina')}
          cancelLabel={t('vault.annulla')}
          onConfirm={dialogs.confirmDeleteCredential}
        >
          {t('vault.la-credenziale')}{' '}
          <strong className="text-foreground">
            "{dialogs.pendingDeleteCred?.title}"
          </strong>{' '}
          {t('vault.verra-eliminata-definitivamente-dal-vault-questa')}
        </DestructiveConfirmation>
      </AlertDialog>

      {/* Delete Vault Confirmation */}
      <AlertDialog
        open={Boolean(dialogs.pendingDeleteVault)}
        onOpenChange={(open) => {
          if (!open) dialogs.setPendingDeleteVault(null)
        }}
      >
        <DestructiveConfirmation
          title={t('vault.eliminare-questa-cartella')}
          actionLabel={t('vault.elimina-cartella')}
          cancelLabel={t('vault.annulla')}
          onConfirm={dialogs.confirmDeleteVault}
        >
          {t('vault.la-cartella')}{' '}
          <strong className="text-foreground">
            "{dialogs.pendingDeleteVault?.name}"
          </strong>{' '}
          {t('vault.e-tutte-le-credenziali-al-suo-interno-verranno-e')}
        </DestructiveConfirmation>
      </AlertDialog>
      {/* Delete Group Confirmation */}
      <AlertDialog
        open={Boolean(dialogs.pendingDeleteGroup)}
        onOpenChange={(open) => {
          if (!open) dialogs.setPendingDeleteGroup(null)
        }}
      >
        <DestructiveConfirmation
          title={t('vault.eliminare-questo-gruppo')}
          actionLabel={t('vault.elimina-gruppo')}
          cancelLabel={t('vault.annulla')}
          onConfirm={dialogs.confirmDeleteGroup}
        >
          {t('vault.il-gruppo')}{' '}
          <strong className="text-foreground">
            "{dialogs.pendingDeleteGroup?.name}"
          </strong>{' '}
          {t('vault.verra-eliminato-le-condivisioni-delle-cartelle-v')}
        </DestructiveConfirmation>
      </AlertDialog>
    </>
  )
}

function ResizableCredentialPane({ resize, mobileDetailOpen, children }: {
  resize: ReturnType<typeof useDetailPaneResize>
  mobileDetailOpen: boolean
  children: React.ReactNode
}) {
  return (
    <div
      ref={resize.detailWrapperRef}
      style={
        {
          '--detail-panel-width': `${resize.renderedDetailWidth}px`,
        } as React.CSSProperties
      }
      className={cn(
        'relative h-full min-w-0 lg:w-[var(--detail-panel-width)] lg:shrink-0',
        mobileDetailOpen ? 'flex w-full' : 'hidden lg:flex',
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('vault.ridimensiona-pannello-anteprima')}
        aria-valuemin={MIN_DETAIL_WIDTH}
        aria-valuemax={resize.maxDetailWidth}
        aria-valuenow={resize.effectiveDetailWidth}
        tabIndex={0}
        title={t('vault.trascina-per-ridimensionare-doppio-clic-per-ripr')}
        onPointerDown={resize.handleDetailResizeStart}
        onDoubleClick={resize.handleDetailResizeDoubleClick}
        onKeyDown={resize.handleDetailResizeKeyDown}
        className="group/resize absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize items-center justify-center outline-none lg:flex"
      >
        <div
          className={cn(
            'h-full w-0.5 transition-colors',
            resize.isResizingDetail
              ? 'bg-primary sync-security:bg-[#ff9c00]'
              : 'bg-transparent group-hover/resize:bg-primary/60 group-focus-visible/resize:bg-primary sync-security:group-hover/resize:bg-[#ff9c00]/70 sync-security:group-focus-visible/resize:bg-[#ff9c00]',
          )}
        />
        <div
          className={cn(
            'pointer-events-none absolute top-1/2 h-8 w-1 -translate-y-1/2 rounded-full transition-colors',
            resize.isResizingDetail
              ? 'bg-primary sync-security:bg-[#ff9c00]'
              : 'bg-border/80 group-hover/resize:bg-primary group-focus-visible/resize:bg-primary sync-security:bg-white/25 sync-security:group-hover/resize:bg-[#ff9c00] sync-security:group-focus-visible/resize:bg-[#ff9c00]',
          )}
        />
      </div>

      {children}
    </div>
  )
}
