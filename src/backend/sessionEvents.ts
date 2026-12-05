const key = 'ajuri.account-change'
const sessionEvent = 'ajuri:session-change'

/** Only a random notification is shared between tabs, never cookies or credentials. */
export function accountChanged() {
  window.dispatchEvent(new Event(sessionEvent))
  try { localStorage.setItem(key, crypto.randomUUID()) } catch { /* Storage can be disabled. */ }
}

export function observeAccountChanges(callback: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === key) callback() }
  window.addEventListener(sessionEvent, callback)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(sessionEvent, callback)
    window.removeEventListener('storage', onStorage)
  }
}
