import { expect, test } from 'bun:test'
import { createAdaQuoteReader } from './adaQuote'

test('consulta ADA em BRL e reutiliza a mesma consulta durante o período de cache', async () => {
  let calls = 0
  let now = Date.UTC(2026, 10, 27, 14)
  const mockFetch: typeof fetch = Object.assign(async (url: Parameters<typeof fetch>[0]) => {
    expect(String(url)).toBe('https://api.coinbase.com/v2/exchange-rates?currency=ADA')
    calls++
    return Response.json({ data: { currency: 'ADA', rates: { BRL: '2.456' } } })
  }, { preconnect: fetch.preconnect })
  const read = createAdaQuoteReader(mockFetch, () => now)
  const quote = { brlPerAda: 2.456, retrievedAt: '2026-11-27T14:00:00.000Z' }
  expect(await Promise.all([read(), read()])).toEqual([quote, quote])
  now += 59_999
  expect(await read()).toEqual(quote)
  expect(calls).toBe(1)
  now++
  expect((await read())?.retrievedAt).toBe('2026-11-27T14:01:00.000Z')
  expect(calls).toBe(2)
})

test('rejeita resposta em outra moeda e degrada sem inventar cotação', async () => {
  let calls = 0
  let now = 1000
  const mockFetch: typeof fetch = Object.assign(async () => {
    calls++
    if (calls === 1) return Response.json({ data: { currency: 'USD', rates: { BRL: '5' } } })
    if (calls === 2) return new Response(null, { status: 429 })
    return Response.json({ data: { currency: 'ADA', rates: { BRL: '2' } } })
  }, { preconnect: fetch.preconnect })
  const read = createAdaQuoteReader(mockFetch, () => now)
  expect(await read()).toBeNull()
  expect(await read()).toBeNull()
  expect(calls).toBe(1)
  now += 15_000
  expect(await read()).toBeNull()
  now += 15_000
  expect((await read())?.brlPerAda).toBe(2)
})
