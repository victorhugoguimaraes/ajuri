import { expect, test } from 'bun:test'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, MeshWallet, resolveTxHash } from '@meshsdk/core'
import { deserializeTx, toTxUnspentOutput } from '@meshsdk/core-cst'
import { Blockchain } from './blockchain'
import { LibraryDonations } from './libraryDonations'
import { Store } from './store'
import { paymentDestination } from './vaultTransactions'

test('prepara e assina uma doação cotada e confirma também o envio direto como anônimo', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const recipient = paymentDestination('1'.repeat(56))
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
    await wallet.init()
    const address = await wallet.getChangeAddress()
    const funds = { input: { txHash: '2'.repeat(64), outputIndex: 0 }, output: {
      address, amount: [{ unit: 'lovelace', quantity: '50000000' }],
    } }
    chain.provider = {
      fetchAddressUTxOs: async () => [funds],
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [],
      submitTx: async (tx: string) => resolveTxHash(tx),
    } as never
    const makeService = () => new LibraryDonations(store, chain, async () => recipient,
      async () => ({ brlPerAda: 2, retrievedAt: new Date().toISOString() }))
    const service = makeService()
    const request = { address, utxos: [toTxUnspentOutput(funds).toCbor()], amountBrl: 10, brlPerAda: 2 }
    await expect(service.prepare({ ...request, brlPerAda: 3 })).rejects.toThrow('cotação mudou')
    const prepared = await service.prepare(request)
    expect(prepared.isFirstDonation).toBe(true)
    const outputs = [...deserializeTx(prepared.unsignedTx).body().outputs().values()]
    expect(outputs.find(output => output.address().toBech32() === recipient)?.amount().coin()).toBe(5_000_000n)
    const witnesses = await wallet.signTx(prepared.unsignedTx, false, false)
    const sent = await service.submit({ id: prepared.id, witnesses })

    const direct = '3'.repeat(64), change = '4'.repeat(64), failed = '5'.repeat(64)
    const hashes = [sent.txHash, direct, change, failed]
    chain.addressTransactions = async () => hashes.map((tx_hash, tx_index) => ({ tx_hash, block_height: 400, tx_index }))
    chain.transactionStatus = async hash => hash === failed ? 'failed' : 'confirmed'
    chain.transactionTransfers = async hash => ({
      inputs: [{ address: hash === change ? recipient : address }],
      outputs: [{ address: recipient, amount: [{ unit: 'lovelace', quantity: hash === sent.txHash ? '5000000' : '7000000' }] }],
    })
    const expected = [
      { txHash: direct, amountLovelace: 7_000_000, source: 'direct' as const },
      { txHash: sent.txHash, amountLovelace: 5_000_000, source: 'lace' as const },
    ]
    expect(await service.status()).toMatchObject({ donations: expected, mine: null, count: 2, totalLovelace: 12_000_000 })
    store.db.run('UPDATE library_donations SET payer_keys=NULL WHERE tx_hash=?', [sent.txHash])
    expect((await makeService().status(address)).mine).toEqual(expected)
    expect((await service.status(recipient)).mine).toEqual([])
    expect((await service.prepare(request)).isFirstDonation).toBe(false)
  } finally { store.db.close() }
})
