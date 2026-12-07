import { sha256, type Store } from './store'

export const newToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')

export function cookieToken(req: Request, name: string) {
  const token = (req.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})(?:;|$)`))?.[1]
  return token ? sha256(token) : null
}

function cookie(name: string, token: string, seconds: number, origin: string, path = '/api') {
  return `${name}=${token}; HttpOnly; SameSite=Strict; Path=${path}; Max-Age=${seconds}${origin.startsWith('https://') ? '; Secure' : ''}`
}

export function clearWalletCookies(headers: Headers, origin: string) {
  for (const name of ['ajuri_vault_session', 'ajuri_vault_challenge']) {
    headers.append('Set-Cookie', cookie(name, '', 0, origin))
    // Expire cookies created before account and wallet sessions shared the same path.
    headers.append('Set-Cookie', cookie(name, '', 0, origin, '/api/vault'))
  }
  return headers
}

export function walletCookies(name: string, token: string, seconds: number, origin: string) {
  const headers = new Headers()
  headers.append('Set-Cookie', cookie(name, token, seconds, origin))
  headers.append('Set-Cookie', cookie(name, '', 0, origin, '/api/vault'))
  return headers
}

export function accountCookies(token: string, seconds: number, origin: string) {
  const headers = new Headers()
  headers.append('Set-Cookie', cookie('ajuri_admin_session', token, seconds, origin))
  return clearWalletCookies(headers, origin)
}

export function revokeWalletAccess(store: Store, req: Request, accountToken: string | null) {
  store.db.run('DELETE FROM vault_logins WHERE token IN (?,?) OR (account_token IS NOT NULL AND account_token=?)', [
    cookieToken(req, 'ajuri_vault_session'), cookieToken(req, 'ajuri_vault_challenge'), accountToken,
  ])
}
