import { useEffect, useState } from 'react'
import { vaultApi, type GroupMember, type UserSummary } from '@/lib/api'

export function useGroupMemberSuggestions(
  query: string | null,
  members: readonly (GroupMember | UserSummary)[],
) {
  const [result, setResult] = useState<{ query: string; users: UserSummary[] } | null>(null)

  useEffect(() => {
    if (query === null) return
    let active = true
    const timer = setTimeout(async () => {
      const users = await vaultApi.searchUsers(query).catch(() => [])
      if (active) setResult({ query, users })
    }, 150)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query])

  // Enter selects the first suggestion, so a previous query must never supply it.
  if (!result || result.query !== query) return []
  const memberKeys = new Set(members.map((member) =>
    'user_id' in member ? member.user_id ?? member.email.toLowerCase() : member.id,
  ))
  return result.users.filter((user) =>
    !memberKeys.has(user.id) && !memberKeys.has(user.email.toLowerCase()),
  )
}
