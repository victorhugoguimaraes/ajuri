import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../backend/client'
import { clearVaultWallet, signInVaultWallet, useWalletConnection } from '../backend/walletSession'
import { WalletChooser } from '../backend/WalletChooser'
import { installedWallets, walletError } from '../cardano/browserWallet'
import { explorerTx, networkName } from '../domain/api'
import { isSupportAction, vaultAmount, type VaultAction, type VaultArea, type VaultDraft, type VaultStatus } from '../domain/vault'
import { Icon } from '../ui/Icon'
import { AdaQuote } from './AdaQuote'
import './campaignVault.css'

const actions: Record<VaultAction, { title: string; button: string; help: string }> = {
  reference: { title: 'Preparar o cofre', button: 'Publicar contrato', help: 'Use a carteira do Coletivo Aurora para publicar as regras na Cardano.' },
  fund: { title: 'Apoiar a compra das estantes', button: 'Depositar 10 tADA', help: 'O valor fica no cofre até a compra ser aprovada.' },
  organizer: { title: 'Aprovação do Coletivo Aurora', button: 'Aprovar pelo coletivo', help: 'Use a carteira do Coletivo Aurora para registrar a primeira aprovação.' },
  community: { title: 'Aprovação da comunidade', button: 'Aprovar pela comunidade', help: 'A pessoa que representa a comunidade dá a segunda aprovação com a própria carteira.' },
  release: { title: 'Liberar o valor para a compra', button: 'Liberar 10 tADA', help: 'O valor sai do cofre e vai para a carteira do Coletivo Aurora.' },
  refund: { title: 'Solicitar devolução', button: 'Receber 10 tADA de volta', help: 'O prazo terminou. Quem fez o depósito pode pedir os 10 tADA de volta.' },
}

const campaignActions: Partial<Record<VaultAction, Partial<typeof actions[VaultAction]>>> = {
  reference: { title: 'Publicar na Cardano', button: 'Preparar publicação', help: 'Confira a taxa em tADA e assine com a carteira responsável. A campanha aparece no catálogo após a confirmação da Cardano.' },
  fund: { title: 'Apoiar a campanha', help: 'Os 10 tADA ficam no cofre até a etapa ser aprovada.' },
  organizer: { title: 'Primeira aprovação', button: 'Aprovar etapa', help: 'A carteira responsável registra a primeira aprovação.' },
  community: { title: 'Segunda aprovação', button: 'Aprovar etapa', help: 'A carteira da comunidade registra a segunda aprovação.' },
  release: { title: 'Liberar o valor para a campanha', help: 'O valor sai do cofre e vai para a carteira responsável pela campanha.' },
}

type PendingTransaction = NonNullable<VaultStatus['pending']>

function VaultControls({ status, area, base, publicPage, refresh, canRetry }: {
  status?: VaultStatus
  area: VaultArea
  base: string
  publicPage: string
  refresh: () => Promise<void>
  canRetry: (pending: PendingTransaction, walletAddress: VaultStatus['walletAddress']) => boolean
}) {
  const [options, setOptions] = useState<ReturnType<typeof installedWallets> | null>(null)
  const connection = useWalletConnection()
  const [draft, setDraft] = useState<VaultDraft>()
  const [demoDraft, setDemoDraft] = useState(false)
  const [demoWallets, setDemoWallets] = useState<{ role: 'organizer' | 'community'; address: string }[]>()
  const [copiedAddress, setCopiedAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!status) return null
  const { walletAddress, network } = status
  const next = status.next
  const pending = status.pending
  const management = area !== 'support'
  const demoAvailable = management && status.demoAvailable
  const actionMatchesArea = (action: VaultAction) => area === 'review' ? action === 'community' : isSupportAction(action) !== management
  const canUseWallet = status.available && !pending && next !== null && actionMatchesArea(next)
  const canReconnectForPending = pending && !pending.demo && actionMatchesArea(pending.action)
  const showWalletLogin = !management || canUseWallet || canReconnectForPending || Boolean(status.walletAddress)
  const ControlHeading = management ? 'h3' : 'h4'
  const endpoint = area === 'review' ? `${base}/review` : management ? `${base}/manage` : base
  const actionCopy = next ? { ...actions[next], ...(base !== '/vault' ? campaignActions[next] : undefined) } : undefined
  const connected = connection && connection.address === status.walletAddress ? connection : undefined
  const currentDraft = draft?.action === next && (demoDraft ? demoAvailable : connected && canUseWallet) ? draft : undefined

  async function run(operation: () => Promise<void>, signature?: 'signData' | 'signTx') {
    setError('')
    setBusy(true)
    try {
      await operation()
    } catch (failure) {
      setError(walletError(failure, 'A carteira não conseguiu concluir a operação.', signature))
    } finally {
      setBusy(false)
    }
  }

  function chooseWallet() {
    setError('')
    setOptions(installedWallets())
  }

  async function connect(id: string, name: string) {
    await run(async () => {
      await signInVaultWallet(id, network, name)
      setDraft(undefined)
      setDemoDraft(false)
      setOptions(null)
      await refresh()
    }, 'signData')
  }

  async function logout() {
    await run(async () => {
      await api('/vault/wallet/logout', {})
      clearVaultWallet()
      setDraft(undefined)
      setOptions(null)
      await refresh()
    })
  }

  async function activeWallet() {
    if (!connected) throw new Error('Entre com sua carteira para continuar.')
    const { wallet, rawAddress } = connected
    if (await wallet.getNetworkId() !== 0 || await wallet.getChangeAddress() !== rawAddress) {
      clearVaultWallet()
      setDraft(undefined)
      throw new Error(`A conta ou a rede da carteira mudou. Reconecte na ${networkName(network)}.`)
    }
    return connected
  }

  async function prepare() {
    await run(async () => {
      const { wallet } = await activeWallet()
      const [utxos, collateral] = await Promise.all([
        wallet.getUtxos(),
        next === 'fund' || next === 'reference' || typeof wallet.getCollateral !== 'function' ? Promise.resolve([]) : wallet.getCollateral().catch(() => []),
      ])
      setDraft(await api<VaultDraft>(`${endpoint}/prepare`, { action: next, utxos: utxos ?? [], collateral: collateral ?? [] }))
      setDemoDraft(false)
    })
  }

  async function prepareDemo() {
    await run(async () => {
      setDraft(await api<VaultDraft>('/vault/demo/prepare', { action: next }))
      setDemoDraft(true)
    })
  }

  async function submit(draft: VaultDraft) {
    await run(async () => {
      let witnesses: string | undefined
      if (!demoDraft) {
        const { wallet } = await activeWallet()
        witnesses = await wallet.signTx(draft.unsignedTx, false)
      }
      try {
        await api(demoDraft ? '/vault/demo/submit' : `${endpoint}/submit`, { id: draft.id, witnesses })
      } finally {
        setDraft(undefined)
        await refresh()
      }
    }, 'signTx')
  }

  return (
    <div className="vault-control">
      {showWalletLogin && <div className="vault-login" aria-label="Acesso com carteira">
        <div>
          {(management || status.walletAddress || canReconnectForPending) && <ControlHeading>
            {status.walletAddress ? 'Sua carteira' : canReconnectForPending ? 'Carteira da transação' : 'Carteira responsável'}
          </ControlHeading>}
          <p>{status.walletAddress
            ? <code title={status.walletAddress}>{connected?.name && `${connected.name}: `}{status.walletAddress.slice(0, 14)}…{status.walletAddress.slice(-8)}</code>
            : canReconnectForPending
              ? 'Use a mesma carteira que enviou a transação para acompanhar ou tentar reenviá-la.'
              : management
              ? 'Conecte a carteira de quem precisa assinar esta etapa.'
              : 'Confirme a conexão na extensão. Você revisa e assina o envio na sua carteira.'}</p>
          {status.walletAddress && !connected && <p>Reconecte a extensão neste navegador para assinar transações.</p>}
        </div>
        <div className="vault-actions">
          <button type="button" className={connected ? 'vault-text-button' : 'button primary'} disabled={busy} onClick={chooseWallet}>
            {connected ? 'Trocar carteira' : status.walletAddress ? 'Reconectar carteira' : 'Conectar carteira'}
          </button>
          {status.walletAddress && <button type="button" className="vault-text-button" disabled={busy} onClick={() => void logout()}>Desconectar carteira</button>}
        </div>
        {options && <WalletChooser wallets={options} network={status.network} busy={busy} onRefresh={() => setOptions(installedWallets())} onSelect={(id, name) => void connect(id, name)} />}
      </div>}
      {pending ? <div role="status">
        <ControlHeading>Aguardando confirmação</ControlHeading>
        <p>Assim que a Cardano confirmar, esta etapa aparece no histórico.</p>
        <a href={explorerTx(status.network, pending.txHash)} target="_blank" rel="noreferrer">Acompanhar na Cardano</a>
        {((pending.demo && demoAvailable) || (connected && canReconnectForPending)) && <div className="vault-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => void run(async () => {
            if (!pending.demo) await activeWallet()
            if (!canRetry(pending, walletAddress)) return
            try { await api(pending.demo ? '/vault/demo/submit' : `${endpoint}/submit`, { id: pending.id }) }
            finally { await refresh() }
          })}>Tentar enviar novamente</button>
          <p>Reenvia a mesma transação, sem criar outro depósito.</p>
        </div>}
      </div> : next && (canUseWallet || demoAvailable) ? <>
        <ControlHeading>{currentDraft ? 'Revise antes de assinar' : management && isSupportAction(next) ? 'Apoiar pelo cofre' : actionCopy?.title}</ControlHeading>
        <p>{management && isSupportAction(next) ? 'Quem apoia faz o depósito pela página pública. Nesta área, você pode usar a carteira local.' : actionCopy?.help}</p>
        {!management && next === 'fund' && !currentDraft && <details className="vault-details">
          <summary>Como obter tADA?</summary>
          <p>Na sua carteira, abra “Receber” e copie o endereço da rede {networkName(network)}. Use o endereço para pedir tADA no <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">distribuidor oficial da Cardano</a>. Depois volte para apoiar.</p>
        </details>}
        {currentDraft ? <>
          <p>Taxa estimada de {Number(currentDraft.feeLovelace) / 1e6 > 0
            ? (Number(currentDraft.feeLovelace) / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 6 })
            : '0'} tADA.</p>
          <div className="vault-actions">
            <button type="button" className="button primary" disabled={busy} onClick={() => void submit(currentDraft)}>Assinar e enviar</button>
            <button type="button" className="vault-text-button" disabled={busy} onClick={() => setDraft(undefined)}>Voltar</button>
          </div>
        </> : connected && canUseWallet && <div className="vault-actions">
          <button type="button" className="button primary" disabled={busy} onClick={() => void prepare()}>{actionCopy?.button}</button>
        </div>}
        {demoAvailable && !currentDraft && <details className="vault-demo" onToggle={event => {
          if (event.currentTarget.open && !demoWallets) {
            void run(async () => setDemoWallets(await api<typeof demoWallets>('/vault/demo/wallets')))
          }
        }}>
          <summary>Usar as carteiras da apresentação</summary>
          <p>Envie 5 tADA para cada carteira como garantia. Em outro envio, separe o saldo para as taxas. A carteira do coletivo também precisa de 10 tADA para o depósito.</p>
          <p><a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">Obter tADA na rede {networkName(status.network)}</a></p>
          <dl>{demoWallets?.map(wallet => <div key={wallet.role}>
            <dt>{wallet.role === 'organizer' ? 'Coletivo Aurora' : 'Representante da comunidade'}</dt>
            <dd><code>{wallet.address}</code><button type="button" className="vault-text-button" disabled={busy} onClick={() => void run(async () => {
              await navigator.clipboard.writeText(wallet.address)
              setCopiedAddress(wallet.address)
            })}>{copiedAddress === wallet.address ? 'Endereço copiado' : 'Copiar endereço'}</button></dd>
          </div>)}</dl>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void prepareDemo()}>{actions[next].button} com a carteira local</button>
        </details>}
      </> : next === 'reference' ? <p>O depósito pelo cofre abre assim que a Cardano confirmar a publicação.</p>
        : area === 'review' ? <p>{status.receipts.some(receipt => receipt.action === 'community')
          ? 'A segunda aprovação já foi registrada.'
          : 'Aguarde o primeiro apoio e a aprovação do responsável para dar a segunda aprovação.'}</p>
        : management && next === 'fund' && <p>Aguardando o primeiro apoio na <a href={publicPage}>página pública</a>.</p>}
      {busy && <p role="status">Aguarde. Se a carteira abrir uma janela, confira o pedido.</p>}
      {error && <p className="vault-error" role="alert">{error}</p>}
    </div>
  )
}

const timeline = [
  { action: 'fund', title: 'Depósito', caption: 'O valor em tADA entra no cofre.' },
  { action: 'organizer', title: 'Coletivo Aurora', caption: 'O coletivo aprova a compra.' },
  { action: 'community', title: 'Comunidade', caption: 'A comunidade dá a segunda aprovação.' },
  { action: 'release', title: 'Liberação', caption: 'O contrato libera o valor para a compra.' },
] as const

function SupportLink({ status, error }: { status?: VaultStatus; error: string }) {
  const canFund = !error && status?.available && !status.pending && status.next === 'fund'
  const message = error ? 'Não foi possível consultar o cofre.'
    : !status ? 'Consultando o cofre…'
    : status.pending?.action === 'reference' ? 'Aguardando a confirmação do cofre na Cardano.'
    : status.pending?.action === 'fund' ? 'Um apoio aguarda confirmação na Cardano.'
    : status.receipts.some(receipt => receipt.action === 'fund') ? 'O cofre desta etapa já recebeu um apoio.'
    : status.next === 'reference' || !status.receipts.some(receipt => receipt.action === 'reference') ? 'O cofre aguarda publicação na Cardano.'
    : 'O cofre não recebe novos apoios neste momento.'

  return <>
    <p role="status">{canFund ? `O cofre está aberto para um depósito de ${vaultAmount} tADA.` : message}</p>
    <a className="button primary" href="#apoio">Escolher como apoiar</a>
  </>
}

function DirectSupport({ address, network }: { address: string; network: VaultStatus['network'] }) {
  const [notice, setNotice] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address)
      setNotice('Endereço copiado.')
    } catch {
      field.current?.focus()
      field.current?.select()
      setNotice('Endereço selecionado. Copie pelo navegador.')
    }
  }

  return <>
    <p>Copie o endereço abaixo e envie <strong>tADA na rede {networkName(network)}</strong> usando o app da sua carteira.</p>
    <label className="vault-direct-address">
      Endereço da carteira da campanha
      <textarea readOnly ref={field} value={address} rows={2} spellCheck={false} />
    </label>
    <button type="button" className="button secondary" onClick={() => void copyAddress()}>Copiar endereço</button>
    {notice && <p className="vault-copy-notice" role="status">{notice}</p>}
    <small>O valor vai direto para a carteira responsável. Esse envio fica fora das aprovações, do histórico e das badges do cofre. A Cardano mostra publicamente o endereço de origem do envio.</small>
  </>
}

type CampaignVaultProps = {
  area: VaultArea
  campaign?: { id: string; page: string; reviewPage: string }
  beforeVault?: (supportLink: ReactNode) => ReactNode
}

export function CampaignVault(props: CampaignVaultProps) {
  const base = props.campaign ? `/vault/campaigns/${encodeURIComponent(props.campaign.id)}` : '/vault'
  return <CampaignVaultForBase key={base} base={base} {...props} />
}

function CampaignVaultForBase({ area, campaign, beforeVault, base }: CampaignVaultProps & { base: string }) {
  const management = area !== 'support'
  const publicPage = campaign?.page ?? '/campanhas/biblioteca#cofre'
  const [{ status, error }, setRead] = useState<{ status?: VaultStatus; error: string }>({ error: '' })
  const readSession = useRef<{ latest: number; current?: VaultStatus } | null>(null)
  const refresh = useCallback(async () => {
    const session = readSession.current
    if (!session) return
    const request = ++session.latest
    try {
      const next = await api<VaultStatus>(base)
      if (readSession.current !== session || request !== session.latest) return
      session.current = next
      setRead({ status: next, error: '' })
    } catch {
      if (readSession.current !== session || request !== session.latest) return
      session.current = undefined
      setRead(previous => ({ ...previous, error: 'Não conseguimos consultar o cofre agora.' }))
    }
  }, [base])

  useEffect(() => {
    readSession.current = { latest: 0 }
    void refresh()
    const id = window.setInterval(() => { if (!document.hidden) void refresh() }, 12000)
    return () => {
      readSession.current = null
      window.clearInterval(id)
    }
  }, [refresh])

  function canRetry(pending: PendingTransaction, walletAddress: VaultStatus['walletAddress']) {
    const current = readSession.current?.current
    return current?.pending?.id === pending.id && current.pending.demo === pending.demo
      && (pending.demo ? Boolean(current.demoAvailable) : current.walletAddress === walletAddress)
  }

  const receipts = status?.receipts ?? []
  const approvals = Number(receipts.some(r => r.action === 'organizer')) + Number(receipts.some(r => r.action === 'community'))
  const refunded = receipts.find(r => r.action === 'refund')
  const released = receipts.find(r => r.action === 'release')
  const reference = receipts.find(r => r.action === 'reference')
  const storedBalance = !error && status?.available ? status.balance : null
  const preparingPublication = Boolean(campaign && area === 'management' && !reference)
  const controls = status && <VaultControls area={area} base={base} publicPage={publicPage} status={error ? undefined : status} refresh={refresh} canRetry={canRetry} />
  const directAddress = !error && status?.available && status.destination !== status.address ? status.destination : null

  return <>
    {beforeVault?.(<SupportLink status={status} error={error} />)}
    <section className="vault" id={management ? 'cofre-gestao' : 'cofre'} aria-labelledby="vault-title" tabIndex={-1}>
      <header className="vault-header">
        <div>
          <h2 id="vault-title">{area === 'review' ? 'Aprovar etapa' : management ? 'Gerenciar cofre' : campaign ? 'Cofre da campanha' : 'Cofre da biblioteca'}</h2>
          <p>{area === 'review' ? 'Use a carteira escolhida para dar a segunda aprovação.' : management ? 'Ative o cofre na Cardano e acompanhe as aprovações e a liberação do valor.' : campaign ? 'O apoio fica guardado na Cardano até duas pessoas aprovarem a liberação.' : 'O apoio para comprar as estantes fica guardado na Cardano até duas pessoas aprovarem a compra.'}</p>
        </div>
        <div className="vault-balance">
          <span>Saldo no cofre</span>
          <strong>{storedBalance == null ? 'Saldo indisponível' : `${storedBalance.toLocaleString('pt-BR')} tADA`}</strong>
          <small>{status ? `Rede ${networkName(status.network)} · tADA sem valor monetário` : 'Rede Cardano'}</small>
        </div>
      </header>

      <div className="vault-ledger">
        {!management && !campaign && <details className="vault-details"><summary>Usar o cofre de aprovação das estantes</summary>{controls}</details>}
        {!management && campaign && <section className="vault-support-options" id="apoio" aria-labelledby="vault-support-title" tabIndex={-1}>
          <h3 id="vault-support-title">Apoiar sem conta</h3>
          <p>Escolha o cofre ou faça o envio direto pela sua carteira. Os dois caminhos usam tADA.</p>
          <div className="vault-support-grid">
            <section className="vault-support-choice" aria-labelledby="vault-wallet-choice">
              <h4 id="vault-wallet-choice">Conectar carteira para usar o cofre</h4>
              <p>O valor fica no cofre até duas pessoas aprovarem a liberação. Para conectar, basta o endereço público da carteira e uma assinatura na extensão.</p>
              {controls}
              {!status && !error && <p role="status">Consultando o cofre…</p>}
            </section>
            <section className="vault-support-choice" aria-labelledby="vault-direct-choice">
              <h4 id="vault-direct-choice">Enviar sem conectar</h4>
              {directAddress && status
                ? <DirectSupport key={directAddress} address={directAddress} network={status.network} />
                : <p>{!error && !status ? 'Consultando o endereço da campanha…' : 'O endereço para envio direto está indisponível.'}</p>}
            </section>
          </div>
        </section>}
        {preparingPublication && controls}
        <div className="vault-milestone">
          <h3>{campaign ? 'Primeira etapa' : 'Comprar estantes'}</h3>
          <p>{vaultAmount} tADA. {approvals} de 2 aprovações registradas.</p>
        </div>
        <ol className="vault-timeline" aria-label="Andamento do cofre">
          {timeline.map((step, index) => {
            const receipt = receipts.find(item => item.action === step.action)
            const pending = !error && status?.pending?.action === step.action
            const current = !error && (status?.next === step.action || pending)
            return (
              <li key={step.action} data-progress={receipt ? 'done' : current ? 'current' : 'waiting'} aria-current={current ? 'step' : undefined}>
                <span className="vault-marker" aria-hidden="true">{receipt ? <Icon name="check" /> : index + 1}</span>
                <div className="vault-step-copy"><strong>{campaign && step.action === 'organizer' ? 'Responsável pela campanha' : step.title}</strong><p>{campaign && step.action === 'organizer' ? 'O responsável dá a primeira aprovação.' : campaign && step.action === 'release' ? 'O contrato libera o valor para a campanha.' : step.caption}</p></div>
                <span className="vault-step-status">
                  {receipt && status ? <a href={explorerTx(status.network, receipt.txHash)} target="_blank" rel="noreferrer" aria-label={`Ver transação da etapa ${step.title}`}>Ver transação <Icon name="external" /></a>
                    : refunded ? 'Encerrado' : pending ? 'Confirmando' : current ? 'Próxima etapa' : 'Aguardando'}
                </span>
              </li>
            )
          })}
        </ol>
        {refunded && status && <p className="vault-outcome">O valor voltou à carteira de quem apoiou. <a href={explorerTx(status.network, refunded.txHash)} target="_blank" rel="noreferrer">Ver devolução</a></p>}
        {released && <p className="vault-outcome">Os 10 tADA foram liberados para a {campaign ? 'carteira responsável pela campanha' : 'carteira do Coletivo Aurora'}.</p>}
        {campaign && area === 'management' && status && <div className="vault-outcome">
          <strong>{reference ? 'Ativa na Cardano' : 'Rascunho'}</strong>
          {reference && <div className="vault-actions"><a href={publicPage}>Ver campanha pública</a><a href={campaign.reviewPage}>Link para a segunda aprovação</a></div>}
        </div>}
        {error && <p className="vault-error" role="status">{error} <button className="vault-text-button" onClick={() => void refresh()}>Tentar novamente</button></p>}
        {error && status?.pending && <p><a href={explorerTx(status.network, status.pending.txHash)} target="_blank" rel="noreferrer">Ver última transação consultada</a></p>}
        {!error && !status && <p role="status">Consultando o cofre…</p>}
        {!error && status && !status.available && <p className="vault-outcome">O cofre está indisponível na rede atual.</p>}
        {!error && status?.available && status.balance === null && !status.pending && <p className="vault-error" role="status">Ainda não encontramos o saldo na rede. O Ajuri vai tentar novamente.</p>}
        {!error && status?.notice && <p className="vault-error" role="status">{status.notice}</p>}
        {management && !preparingPublication && controls}
        {area === 'support' && campaign && <AdaQuote />}
        {status?.available && <details className="vault-details">
          <summary>Endereços e regras do cofre</summary>
          <p>O cofre recebe um depósito de {vaultAmount} tADA. Se o valor ficar sete dias no cofre, quem depositou pode pedir a devolução.</p>
          {status.refundAfter && <p>Devolução disponível após {new Date(status.refundAfter).toLocaleString('pt-BR')}.</p>}
          <span>Endereço do contrato</span><code>{status.address}</code>
          <span>Carteira que recebe o valor</span><code>{status.destination}</code>
          {reference && <a href={explorerTx(status.network, reference.txHash)} target="_blank" rel="noreferrer">Ver publicação do contrato</a>}
        </details>}
      </div>
    </section>
  </>
}
