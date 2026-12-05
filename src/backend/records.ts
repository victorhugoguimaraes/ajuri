import { api } from './client'

/** A failed read must not turn an acknowledged write into a retryable failure. */
export async function saveRecord(record: Record<string, unknown>, refresh: () => Promise<void>) {
  await api('/records', record)
  try {
    await refresh()
    return 'Registro salvo no histórico da campanha.'
  } catch {
    return 'Registro salvo. Não foi possível atualizar a tela; recarregue para consultar o histórico.'
  }
}
