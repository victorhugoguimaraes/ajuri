import type { AdaQuote } from '../src/domain/adaQuote'

const exchangeRates = 'https://api.coinbase.com/v2/exchange-rates?currency=ADA'
const freshnessMs = 60_000
const retryDelayMs = 15_000

export function createAdaQuoteReader(fetchRates: typeof fetch = fetch, now = Date.now) {
  let quote: AdaQuote | null = null
  let refreshAt = 0
  let inFlight: Promise<AdaQuote | null> | undefined

  async function updateQuote() {
    try {
      const response = await fetchRates(exchangeRates, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error('Exchange rate unavailable')
      const { data } = await response.json() as { data?: { currency?: string; rates?: { BRL?: string } } }
      const brlPerAda = Number(data?.rates?.BRL)
      if (data?.currency !== 'ADA' || !Number.isFinite(brlPerAda) || brlPerAda <= 0) throw new Error('Invalid ADA quote')
      const retrievedAt = now()
      quote = { brlPerAda, retrievedAt: new Date(retrievedAt).toISOString() }
      refreshAt = retrievedAt + freshnessMs
    } catch {
      quote = null
      refreshAt = now() + retryDelayMs
    }
    return quote
  }

  return async () => {
    if (now() < refreshAt) return quote
    inFlight ??= updateQuote().finally(() => { inFlight = undefined })
    return inFlight
  }
}
