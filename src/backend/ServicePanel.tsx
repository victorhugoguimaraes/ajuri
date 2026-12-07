import { useEffect, useState } from 'react'
import { enableWallet, installedWallets, utf8Hex, walletError, type Cip30Wallet } from '../cardano/browserWallet'
import { api } from './client'
import { WalletChooser } from './WalletChooser'
import { useBackend } from './BackendContext'
import { Icon } from '../ui/Icon'
import { eventTitles } from '../domain/auditLabels'
import { explorerTx, networkName, type ChainJob } from '../domain/api'

export function ServicePanel({ active }: { active: boolean }) {
  const {state,refresh,flash}=useBackend()
  const network = networkName(state.blockchain.network)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [extension, setExtension] = useState<{ wallet: Cip30Wallet; rawAddress: string; address: string } | null>(null)
  const [wallets,setWallets]=useState<{id:string;name:string}[]>([])
  const [searchedWallets, setSearchedWallets] = useState(false)
  const [localBalance,setLocalBalance]=useState<number|null>(null)
  const [prepared,setPrepared]=useState<ChainJob|null>(null)
  const run=async(action:()=>Promise<void>)=>{setBusy(true);setError('');try{await action();await refresh()}catch(e){setError(walletError(e,'Não foi possível concluir a operação. Tente novamente.'));await refresh().catch(()=>{})}finally{setBusy(false)}}
  function discover() {
    setError('')
    setWallets(installedWallets())
    setSearchedWallets(true)
  }
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => { void refresh().catch(() => {}) }, 15000)
    return () => clearInterval(timer)
  }, [active, refresh])
  const connect = (id: string) => run(async () => {
    const wallet = await enableWallet(id, state.blockchain.network)
    if (await wallet.getNetworkId() !== 0) throw new Error(`Selecione a rede ${network} na sua carteira e tente novamente.`)
    const rawAddress = await wallet.getChangeAddress()
    const challenge = await api<{ message: string; address: string }>('/wallet/challenge', { address: rawAddress })
    const signature = await wallet.signData(rawAddress, utf8Hex(challenge.message)).catch(error => {
      throw new Error(walletError(error, 'A extensão não conseguiu assinar a mensagem de conexão.', 'signData'))
    })
    await api('/wallet/verify', { signature })
    setExtension({ wallet, rawAddress, address: challenge.address })
    setPrepared(null)
    setSearchedWallets(false)
    flash('Sua carteira foi conectada.')
  })
  const localMode=state.session.signingMode==='local'
  const activeExtension = state.session.signingMode === 'extension' && extension?.address === state.session.walletAddress ? extension : null
  const localConnect=()=>run(async()=>{const result=await api<{balance:number}>('/wallet/local',{});setLocalBalance(result.balance);setExtension(null);setPrepared(null);setSearchedWallets(false)})
  const prepare=()=>run(async()=>{
    if(localMode){setPrepared(await api<ChainJob>('/blockchain/prepare-local',{}));return}
    if(!activeExtension)throw new Error('Reconecte sua carteira neste navegador')
    const { wallet, rawAddress } = activeExtension

    if(await wallet.getNetworkId()!==0)throw new Error(`Selecione ${network}`)
    if(await wallet.getChangeAddress()!==rawAddress)throw new Error('A conta da carteira mudou. Reconecte antes de publicar')
    const utxos=await wallet.getUtxos(),collateral=await wallet.getCollateral()
    const job=await api<ChainJob>('/blockchain/prepare',{utxos:utxos||[],collateral:collateral||[]})
    setPrepared(job)
  })
  const sign=()=>run(async()=>{
    if(localMode&&prepared){await api('/blockchain/sign-local',{id:prepared.id});setPrepared(null);flash(`Transação enviada à rede ${network}. Para acompanhar, clique em Verificar confirmação.`);return}
    if(!activeExtension||!prepared?.unsignedTx)throw new Error('Prepare a transação novamente')
    const { wallet, rawAddress } = activeExtension
    if(await wallet.getNetworkId()!==0)throw new Error(`Reconecte a conta responsável na ${network}`)
    if(await wallet.getChangeAddress()!==rawAddress)throw new Error('A conta da carteira mudou. Reconecte antes de assinar')
    const witnesses=await wallet.signTx(prepared.unsignedTx,false).catch(error => {
      throw new Error(walletError(error, 'A extensão não conseguiu assinar a transação.', 'signTx'))
    })
    await api('/blockchain/submit',{id:prepared.id,witnesses});setPrepared(null);flash(`Transação enviada à rede ${network}. Para acompanhar, clique em Verificar confirmação.`)
  })
  const { events, blockchain, session } = state
  const { reference, job, configured } = blockchain
  const published = events.filter(event => event.txHash).length
  const pending = events.length - published
  const initialPublished = Boolean(events[0]?.txHash)
  const connected = localMode || Boolean(activeExtension)
  const draft = prepared?.id === job?.id && job?.status === 'prepared' ? prepared : null
  const waiting = job?.status === 'submitted'
  const queueComplete = Boolean(reference && pending === 0)
  const balanceUnknown = localMode && localBalance === null
  const needsFunds = localMode && localBalance === 0
  const nextAction = !reference ? 'Preparar o contrato' : initialPublished ? 'Preparar o próximo registro' : 'Preparar o primeiro registro'
  const nextDescription = !reference
    ? 'Publique o contrato uma vez. Os próximos registros vão usar o mesmo contrato.'
    : 'Publique o código de verificação para que qualquer pessoa possa conferir o registro.'
  const walletOptions = (
    <>
      <div className="cardano-actions">
        {session.localWalletAvailable && !balanceUnknown && !needsFunds && (
          <button className={localMode ? 'button secondary' : 'button primary'} disabled={busy || !configured} onClick={localConnect}>
            {localMode ? 'Atualizar saldo' : 'Usar carteira local'}
          </button>
        )}
        <button className="button secondary" disabled={busy} onClick={discover}>
          {activeExtension ? 'Trocar extensão' : session.signingMode === 'extension' ? 'Reconectar extensão' : 'Conectar minha carteira'}
        </button>
      </div>
      {searchedWallets && <WalletChooser wallets={wallets} network={state.blockchain.network} busy={busy} onRefresh={discover} onSelect={id => void connect(id)} />}
    </>
  )

  function checkNetwork() {
    void run(async () => {
      const result = await api<typeof blockchain>('/blockchain/sync', {})
      if (result.job?.status === 'confirmed') flash('Publicação confirmada.')
      else if (result.job?.status === 'failed') flash('A Cardano confirmou uma falha de execução. O registro não foi publicado; prepare uma nova transação.')
      else if (result.job?.status === 'expired') flash('O prazo expirou. Prepare uma nova publicação.')
      else flash('A publicação ainda aguarda confirmação.')
    })
  }

  return (
    <section className="page cardano-page" aria-labelledby="publications-title">
      <header className="cardano-heading">
        <div>
          <h1 id="publications-title">Publicações</h1>
          <p>Publique os registros da campanha na Cardano e acompanhe a confirmação.</p>
        </div>
        <p className="cardano-network">Rede {network}</p>
      </header>

      <section className="cardano-next" aria-labelledby="cardano-next-title">
        <div className="cardano-next-header">
          <span className="cardano-progress">{published} de {events.length} {events.length === 1 ? 'registro publicado' : 'registros publicados'}</span>
          <span><Icon name="wallet" />{localMode ? 'Carteira local conectada' : connected ? 'Carteira conectada' : 'Carteira desconectada'}</span>
        </div>
        <div className="cardano-next-body">
          {error && <p className="cardano-feedback service-error" role="alert">{error}</p>}
          {busy && <p className="cardano-feedback" role="status">Aguarde. Se a carteira abrir uma janela, confira o pedido.</p>}
          {waiting ? <>
            <h2 id="cardano-next-title">Aguardando confirmação</h2>
            <p>A transação foi enviada. Consulte a rede para saber se ela foi confirmada.</p>
            <div className="cardano-actions">
              <button className="button primary" disabled={busy || !configured} onClick={checkNetwork}>Verificar confirmação</button>
              {job.txHash && <a className="button secondary" href={explorerTx(blockchain.network, job.txHash)} target="_blank" rel="noreferrer">Ver transação</a>}
            </div>
            {connected && <details className="cardano-retry"><summary>Opções da transação</summary><button className="cardano-link" disabled={busy} onClick={() => run(async () => {
              await api('/blockchain/retry', { id: job.id })
            })}>Reenviar transação</button></details>}
          </> : queueComplete ? <>
            <h2 id="cardano-next-title">Tudo publicado</h2>
            <p>Todos os registros da campanha estão na Cardano.</p>
            <a className="cardano-link" href="/campanhas/biblioteca#transparencia">Ver histórico público</a>
          </> : !configured ? <>
            <h2 id="cardano-next-title">Rede Cardano indisponível</h2>
            <p>Tente publicar quando o Ajuri voltar a se conectar à rede {network}.</p>
          </> : !connected ? <>
            <h2 id="cardano-next-title">Conecte uma carteira</h2>
            <p>Use a carteira local do Ajuri ou conecte uma carteira Cardano na rede {network}.</p>
            {walletOptions}
          </> : balanceUnknown ? <>
            <h2 id="cardano-next-title">Confira o saldo da carteira</h2>
            <p>Veja quanto tADA há na carteira antes de publicar.</p>
            <div className="cardano-actions">
              <button className="button primary" disabled={busy} onClick={localConnect}>Consultar saldo</button>
            </div>
          </> : needsFunds ? <>
            <h2 id="cardano-next-title">Coloque tADA na carteira</h2>
            <p>Sua carteira está vazia. Copie o endereço abaixo, peça tADA na rede {network} e atualize o saldo.</p>
            <div className="cardano-actions">
              <a className="button primary" href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">Obter tADA</a>
              <button className="button secondary" disabled={busy} onClick={localConnect}>Atualizar saldo</button>
            </div>
          </> : draft ? <>
            <h2 id="cardano-next-title">Revise e assine</h2>
            <p>{draft.kind === 'reference' ? 'Publicação do contrato da campanha.' : draft.sequence === 0
              ? 'Ao publicar o primeiro registro, 2 tADA ficam no contrato e 5 tADA ficam separados na carteira.'
              : `Publicação do código de verificação do registro ${draft.sequence}.`}</p>
            {draft.feeLovelace && <p>Taxa estimada de {(Number(draft.feeLovelace) / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 6 })} tADA.</p>}
            <p>Assine até {new Date(draft.expiresAt).toLocaleTimeString('pt-BR')}.</p>
            <div className="cardano-actions">
              <button className="button primary" disabled={busy} onClick={sign}>Assinar e enviar</button>
              <button className="button secondary" disabled={busy} onClick={() => setPrepared(null)}>Voltar</button>
            </div>
          </> : <>
            <h2 id="cardano-next-title">{nextAction}</h2>
            <p>{job?.status === 'failed' ? 'A última operação falhou na Cardano. O registro continua salvo no Ajuri e pode ser preparado novamente.' : job?.status === 'expired' ? 'O prazo da última transação expirou. Prepare uma nova para continuar.' : nextDescription}</p>
            <div className="cardano-actions">
              <button className="button primary" disabled={busy} onClick={prepare}>{job?.status === 'prepared' ? 'Revisar publicação' : nextAction}</button>
            </div>
          </>}
        </div>
      </section>

      {(session.walletAddress || waiting && configured) && (
        <details className="cardano-secondary" open={needsFunds || undefined}>
          <summary>Detalhes da carteira</summary>
          <div className="cardano-wallet-details">
            {localMode && localBalance !== null && <strong>Saldo da carteira: {localBalance.toLocaleString('pt-BR')} tADA</strong>}
            {session.walletAddress && <>
              <span>Endereço em {network}</span>
              <code>{session.walletAddress}</code>
              <button className="cardano-link" disabled={busy} onClick={() => run(async () => {
                await navigator.clipboard.writeText(session.walletAddress!)
                flash('Endereço copiado.')
              })}>Copiar endereço</button>
            </>}
            {(connected || waiting && configured) && walletOptions}
          </div>
        </details>
      )}
      <details className="cardano-secondary cardano-history">
        <summary>Histórico da campanha ({events.length} {events.length === 1 ? 'registro' : 'registros'})</summary>
        <ol>
          {events.slice().reverse().map(event => (
            <li key={event.sequence}>
              <strong>{eventTitles[event.kind] ?? 'Atualização da campanha'}</strong>
              <span>{new Date(event.createdAt).toLocaleString('pt-BR')}</span>
              {event.txHash
                ? <a href={explorerTx(blockchain.network, event.txHash)} target="_blank" rel="noreferrer">Ver publicação</a>
                : <span>Aguardando publicação</span>}
              <details><summary>Ver código de verificação</summary><code>{event.eventHash}</code></details>
            </li>
          ))}
        </ol>
        {reference && <p><a href={explorerTx(blockchain.network, reference.txHash)} target="_blank" rel="noreferrer">Ver contrato publicado</a></p>}
        <a href="/api/audit" target="_blank" rel="noreferrer">Ver dados do histórico (JSON)</a>
      </details>
    </section>
  )
}
