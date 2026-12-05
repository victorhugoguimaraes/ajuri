import { useId, useState } from 'react'
import { installedWallets } from '../cardano/browserWallet'
import { networkName, type TestNetwork } from '../domain/api'

export function WalletChooser({ wallets, network, busy, onSelect, onRefresh }: {
  wallets: ReturnType<typeof installedWallets>; network: TestNetwork; busy: boolean
  onSelect: (id: string, name: string) => void; onRefresh: () => void
}) {
  const [setup, setSetup] = useState<'lace' | 'metamask'>()
  const [notice, setNotice] = useState('')
  const setupId = useId()
  const laceInstalled = wallets.some(wallet => wallet.id === 'lace')
  const otherWallets = wallets.filter(wallet => wallet.id !== 'lace' && wallet.id !== 'nufiSnap')
  const label = networkName(network)

  function connectLace() {
    if (installedWallets().some(wallet => wallet.id === 'lace')) {
      setNotice('')
      onRefresh()
      onSelect('lace', 'Lace')
    } else {
      setSetup('lace')
      setNotice('A Lace ainda não apareceu. Confira se a extensão está instalada neste navegador e recarregue a página se precisar.')
    }
  }

  function showSetup(wallet: 'lace' | 'metamask') {
    setNotice('')
    setSetup(current => current === wallet ? undefined : wallet)
  }

  return <div className="wallet-chooser">
    <h3>Escolha sua carteira</h3>
    <p>Você pode usar uma carteira que já tem ou criar uma agora. Depois, volte ao Ajuri e confirme a conexão na carteira.</p>
    <div className="wallet-brands" role="group" aria-label="Opções de carteira">
      <button type="button" className="wallet-brand-option" disabled={busy} aria-expanded={laceInstalled ? undefined : setup === 'lace'} aria-controls={setup === 'lace' ? setupId : undefined} onClick={() => {
        if (laceInstalled) connectLace()
        else showSetup('lace')
      }}>
        <img src="/brand/wallets/lace.svg" alt="" width="40" height="40" />
        <span><strong>{laceInstalled ? 'Conectar com Lace' : 'Preparar carteira Lace'}</strong><small>Carteira da Cardano</small></span>
      </button>
      <button type="button" className="wallet-brand-option" disabled={busy} aria-expanded={setup === 'metamask'} aria-controls={setup === 'metamask' ? setupId : undefined} onClick={() => showSetup('metamask')}>
        <img src="/brand/wallets/metamask-cardano.svg" alt="" width="40" height="40" />
        <span><strong>Usar MetaMask</strong><small>Com Cardano Wallet da NuFi</small></span>
      </button>
    </div>
    {setup === 'lace' && <div className="wallet-install" id={setupId}>
      <h4>Comece com a Lace</h4>
      <ol>
        <li><a href="https://www.lace.io/" target="_blank" rel="noreferrer">Instale a Lace pelo site oficial</a>.</li>
        <li>Abra a extensão e escolha a opção de criar uma carteira.</li>
        <li>Na Lace, selecione <strong>{label}</strong> no menu de redes. Volte aqui para conectar.</li>
      </ol>
      <button type="button" className="button primary" disabled={busy} onClick={connectLace}>Já tenho a Lace · Conectar</button>
      {notice && <p role="status">{notice}</p>}
    </div>}
    {setup === 'metamask' && <div className="wallet-install" id={setupId}>
      <h4>Comece com a MetaMask</h4>
      <p>Se ainda não tem carteira, <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">instale a extensão oficial da MetaMask</a> e crie sua carteira nela.</p>
      <p>Depois, volte aqui. O assistente da NuFi vai ajudar a ativar a Cardano na MetaMask e selecionar a rede <strong>{label}</strong>.</p>
      <button type="button" className="button primary" disabled={busy} onClick={() => onSelect('nufiSnap', 'MetaMask com Cardano')}>Já tenho a MetaMask · Continuar</button>
    </div>}
    {busy && <p role="status">Confira o pedido na carteira. Depois de confirmar, volte ao Ajuri.</p>}
    {otherWallets.length > 0 && <div className="wallet-choices" role="group" aria-label="Outras carteiras Cardano">
      {otherWallets.map(wallet => <button key={wallet.id} type="button" className="button secondary" disabled={busy} onClick={() => onSelect(wallet.id, wallet.name)}>Conectar com {wallet.name}</button>)}
    </div>}
    <button type="button" className="wallet-refresh" disabled={busy} onClick={() => { onRefresh(); setNotice('') }}>Atualizar carteiras instaladas</button>
    <small>Conectar é gratuito. Na {label}, você usa tADA, sem valor monetário. Guarde suas palavras de recuperação com você.</small>
  </div>
}
