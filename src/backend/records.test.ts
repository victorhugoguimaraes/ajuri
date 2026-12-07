import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { saveRecord } from './records'
afterEach(() => { mock.restore() })
test('salvamento confirmado não é reportado como falha quando a leitura seguinte falha', async () => {
  const writes = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }, { status: 201 }))
  expect(await saveRecord({ kind: 'expense', amount: 10 }, async () => { throw new Error('offline') })).toContain('Registro salvo')
  expect(writes).toHaveBeenCalledTimes(1)
})
test('falha no salvamento continua rejeitando a operação', async () => {
  spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'Sem acesso' }, { status: 401 }))
  await expect(saveRecord({}, async () => {})).rejects.toThrow('Sem acesso')
})
