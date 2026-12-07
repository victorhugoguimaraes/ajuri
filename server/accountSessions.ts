import { timingSafeEqual } from 'node:crypto'
import type { Account } from '../src/domain/api'
import { demoAdministrator } from '../src/domain/admin'
import { accountCookies, cookieToken, newToken, revokeWalletAccess } from './authCookies'
import { readProfile } from './community'
import { readJsonObject } from './requestBody'
import { ApiError, sha256, text, type Store } from './store'

type Session = {
  token: string
  wallet: string | null
  mode: 'local' | 'extension'
  account_id: number | null
}
const sessionSeconds = 8 * 60 * 60

export function createAccountSessions(store: Store, password: string, origin: string) {
  const attempts = new Map<string, { count: number; until: number }>()

  function session(req: Request) {
    const token = cookieToken(req, 'ajuri_admin_session')
    if (!token) return null
    return store.db.query<Session, [string, number]>(
      'SELECT token,wallet,mode,account_id FROM sessions WHERE token=? AND expires>?',
    ).get(token, Date.now())
  }
  function startSession(id: number | null, previous: Session | null, req: Request, verifiedHash?: string) {
    const token = newToken()
    const now = Date.now()
    store.db.transaction(() => {
      if (verifiedHash) {
        const account = store.db.query('SELECT password_hash FROM accounts WHERE id=?').get(id) as { password_hash: string } | null
        if (account?.password_hash !== verifiedHash) throw new ApiError(401, 'A senha foi alterada. Entre novamente com a senha atual.')
      }
      revokeWalletAccess(store, req, previous?.token ?? null)
      store.db.run('DELETE FROM sessions WHERE expires<=? OR token=?', [now, previous?.token ?? null])
      store.db.run('INSERT INTO sessions(token,expires,account_id) VALUES(?,?,?)', [sha256(token), now + sessionSeconds * 1000, id])
    })()
    return accountCookies(token, sessionSeconds, origin)
  }
  function publicAccount(current: Session | null): Account | null {
    if (!current) return null
    if (current.account_id === null) return {
      username: demoAdministrator.username, name: store.get('admin-profile-name') ?? demoAdministrator.name, canManage: true, ...readProfile(store, demoAdministrator.username),
    }
    const account = store.db.query('SELECT name,username FROM accounts WHERE id=?').get(current.account_id) as Omit<Account, 'canManage'> | null
    return account ? { ...account, canManage: false, ...readProfile(store, account.username) } : null
  }

  async function login(req: Request, current: Session | null) {
    const body = await readJsonObject(req)
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
    for (const [key, attempt] of attempts) if (attempt.until <= Date.now()) attempts.delete(key)
    const key = sha256(username.slice(0, 100))
    const entry = attempts.get(key)
    if (entry && entry.count >= 10) throw new ApiError(429, 'Muitas tentativas neste usuário. Aguarde um minuto e tente de novo.')
    const candidate = username === demoAdministrator.username
      ? null
      : store.db.query('SELECT id,password_hash FROM accounts WHERE username=?').get(username) as { id: number; password_hash: string } | null
    const valid = typeof body.password === 'string' && body.password.length <= 128 && (
      username === demoAdministrator.username
        ? timingSafeEqual(Buffer.from(sha256(body.password), 'hex'), Buffer.from(sha256(password), 'hex'))
        : candidate && await Bun.password.verify(body.password, candidate.password_hash)
    )
    if (!valid) {
      const now = Date.now()
      const latest = attempts.get(key)
      if (!latest && attempts.size >= 1000) attempts.delete(attempts.keys().next().value!)
      const count = latest && latest.until > now ? latest.count + 1 : 1
      attempts.set(key, { count, until: now + 60_000 })
      throw new ApiError(401, 'Usuário ou senha incorretos')
    }
    attempts.delete(key)
    return startSession(candidate?.id ?? null, current, req, candidate?.password_hash)
  }

  async function register(req: Request, current: Session | null) {
    const body = await readJsonObject(req)
    const name = text(body.name, 'Nome', 80)
    const username = text(body.username, 'Usuário', 32).toLowerCase()
    if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) {
      throw new ApiError(400, 'Use de 3 a 32 caracteres no usuário: letras sem acento, números, ponto, hífen ou sublinhado.')
    }
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) {
      throw new ApiError(400, 'Escolha uma senha com 8 a 128 caracteres.')
    }
    if (username === demoAdministrator.username || store.db.query('SELECT 1 FROM accounts WHERE username=?').get(username)) {
      throw new ApiError(409, 'Esse nome de usuário já está em uso.')
    }
    const hash = await Bun.password.hash(body.password)
    return store.db.transaction(() => {
      const account = store.db.query('INSERT INTO accounts(username,name,password_hash) VALUES(?,?,?) ON CONFLICT(username) DO NOTHING RETURNING id')
        .get(username, name, hash) as { id: number } | null
      if (!account) throw new ApiError(409, 'Esse nome de usuário já está em uso.')
      return startSession(account.id, current, req)
    })()
  }

  async function changePassword(req: Request, current: Session | null) {
    if (!current) throw new ApiError(401, 'Entre na sua conta para alterar a senha.')
    if (current.account_id === null) throw new ApiError(400, 'A senha da administração é configurada no servidor.')
    const body = await readJsonObject(req)
    if (typeof body.currentPassword !== 'string' || body.currentPassword.length > 128) throw new ApiError(400, 'Informe sua senha atual.')
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) throw new ApiError(400, 'A nova senha deve ter de 8 a 128 caracteres.')
    const saved = store.db.query('SELECT password_hash FROM accounts WHERE id=?').get(current.account_id) as { password_hash: string } | null
    if (!saved || !await Bun.password.verify(body.currentPassword, saved.password_hash)) throw new ApiError(401, 'A senha atual não está correta.')
    const hash = await Bun.password.hash(body.password)
    return store.db.transaction(() => {
      const updated = store.db.run('UPDATE accounts SET password_hash=? WHERE id=? AND password_hash=?', [hash, current.account_id, saved.password_hash])
      if (!updated.changes) throw new ApiError(409, 'Sua senha mudou durante este pedido. Entre novamente.')
      store.db.run('DELETE FROM sessions WHERE account_id=? AND token<>?', [current.account_id, current.token])
      return startSession(current.account_id, current, req)
    })()
  }

  function logout(req: Request, current: Session | null) {
    store.db.transaction(() => {
      revokeWalletAccess(store, req, current?.token ?? null)
      if (current) store.db.run('DELETE FROM sessions WHERE token=?', [current.token])
    })()
    return accountCookies('', 0, origin)
  }

  return { session, publicAccount, login, register, changePassword, logout }
}
