import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './client'
import { useBackend } from './BackendContext'
import type { BadgeNotifications } from '../domain/badges'

const activityEvent = 'ajuri:badge-activity'
const badgeEvents = new EventTarget()
const empty: BadgeNotifications = { unread: 0, items: [] }
const NotificationsContext = createContext<BadgeNotifications>(empty)

export function refreshBadgeNotifications() {
  badgeEvents.dispatchEvent(new Event(activityEvent))
}

export function useBadgeNotifications() {
  return useContext(NotificationsContext)
}

export function BadgeNotificationsProvider({ children }: { children: ReactNode }) {
  const { state, flash } = useBackend()
  const username = state.account?.username
  const [snapshot, setSnapshot] = useState<{ username: string; data: BadgeNotifications }>()

  useEffect(() => {
    if (!username) return
    let active = true
    let version = 0
    let previousUnread: number | undefined
    async function refresh() {
      if (document.hidden) return
      const request = ++version
      try {
        const data = await api<BadgeNotifications>('/badge-notifications')
        if (!active || request !== version || !username) return
        if (previousUnread !== undefined && data.unread > previousUnread) flash('Você ganhou uma nova badge!')
        previousUnread = data.unread
        setSnapshot({ username, data })
      } catch { /* Preserve the last successful read and try again on the next poll. */ }
    }
    void refresh()
    const timer = window.setInterval(refresh, 20000)
    badgeEvents.addEventListener(activityEvent, refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      badgeEvents.removeEventListener(activityEvent, refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [username, flash])

  return <NotificationsContext.Provider value={snapshot && snapshot.username === username ? snapshot.data : empty}>
    {children}
  </NotificationsContext.Provider>
}
