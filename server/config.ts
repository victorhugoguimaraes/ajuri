const localOrigin = 'http://localhost:5173'
const demoPassword = 'admin'

function flag(env: Record<string, string | undefined>, key: string, fallback: boolean) {
  const value = env[key]
  if (value === undefined) return fallback
  if (value === '0' || value === '1') return value === '1'
  throw new Error(`${key} deve ser 0 ou 1.`)
}

export function readServerConfig(env: Record<string, string | undefined>) {
  const origin = env.APP_ORIGIN ?? localOrigin
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    throw new Error('APP_ORIGIN deve ser uma origem HTTP ou HTTPS canônica.')
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || origin !== url.origin) {
    throw new Error('APP_ORIGIN deve ser uma origem HTTP ou HTTPS canônica, sem / final, caminho, credenciais, consulta ou fragmento.')
  }

  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname)
  const password = env.AJURI_ADMIN_PASSWORD || demoPassword
  const auditLocalWallet = flag(env, 'AJURI_AUDIT_LOCAL_WALLET', loopback)
  const vaultLocalDemo = flag(env, 'AJURI_VAULT_LOCAL_DEMO', false)
  const badgesEnabled = flag(env, 'AJURI_BADGES_ENABLED', false)
  const organizerAddress = env.AJURI_VAULT_ORGANIZER_ADDRESS
  const communityAddress = env.AJURI_VAULT_COMMUNITY_ADDRESS

  if (!loopback) {
    if (url.protocol !== 'https:') throw new Error('APP_ORIGIN fora de loopback exige HTTPS.')
    if (!password.trim() || password.trim().toLowerCase() === demoPassword || password.length > 128) {
      throw new Error('Configure AJURI_ADMIN_PASSWORD com uma senha explícita, diferente da senha de demonstração e com até 128 caracteres.')
    }
    if (auditLocalWallet || vaultLocalDemo || badgesEnabled || env.AJURI_PREVIEW_MNEMONIC || env.AJURI_PREPROD_MNEMONIC) {
      throw new Error('APP_ORIGIN fora de loopback não permite assinadores custodiados ou mnemonics locais (AJURI_AUDIT_LOCAL_WALLET, AJURI_VAULT_LOCAL_DEMO, AJURI_BADGES_ENABLED, AJURI_PREVIEW_MNEMONIC, AJURI_PREPROD_MNEMONIC).')
    }
  }
  if (vaultLocalDemo && (organizerAddress || communityAddress)) {
    throw new Error('AJURI_VAULT_LOCAL_DEMO=1 requer que os dois endereços de cofre estejam vazios.')
  }
  if ((vaultLocalDemo || badgesEnabled) && !env.BLOCKFROST_PROJECT_ID?.trim()) {
    throw new Error('Configure BLOCKFROST_PROJECT_ID para usar AJURI_VAULT_LOCAL_DEMO=1 ou AJURI_BADGES_ENABLED=1.')
  }

  return { origin, password, auditLocalWallet, vaultLocalDemo, badgesEnabled, organizerAddress, communityAddress }
}
