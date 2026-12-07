import { eventTitles } from '../domain/auditLabels'
import { useState } from 'react'
import { useBackend } from '../backend/BackendContext'
import { explorerTx, networkName, type AuditEvent } from '../domain/api'

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

function ProofRecord({ event }: { event: AuditEvent }) {
  const { state } = useBackend()
  const [result, setResult] = useState<{ message: string; hash?: string }>()
  const network = state.blockchain.network

  async function verify() {
    try {
      const recordHash = await sha256(event.payload)
      const hash = await sha256(JSON.stringify(['ajuri:audit:v1', state.campaign.id, event.sequence, event.kind, recordHash]))
      setResult({
        message: hash === event.eventHash ? 'O conteúdo bate com o registro salvo no Ajuri.' : 'O conteúdo não corresponde à impressão digital do registro.',
        hash,
      })
    } catch {
      setResult({ message: 'Este navegador não conseguiu conferir o registro.' })
    }
  }

  return <details className="proof-record">
    <summary><div><strong>{eventTitles[event.kind] ?? 'Atualização da campanha'}</strong><small>Registro {event.sequence}, de {new Date(event.createdAt).toLocaleDateString('pt-BR')}</small></div><span className="proof-state">{event.txHash ? 'Publicado na Cardano' : 'Salvo no Ajuri'}</span></summary>
    <div className="proof-record-body">
      <p>Impressão digital do registro (hash)</p><code>{event.eventHash}</code>
      {event.txHash && <p><a href={explorerTx(network, event.txHash)} target="_blank" rel="noreferrer">Ver transação na {networkName(network)} ↗</a></p>}
      <div className="proof-actions">
        <button onClick={() => void verify()}>Conferir registro</button>
      </div>
      {result && <div className="proof-result" role="status"><p>{result.message}</p>{result.hash && <code>{result.hash}</code>}</div>}
      <details className="proof-data"><summary>Ver conteúdo do registro</summary><pre tabIndex={0}>{JSON.stringify(JSON.parse(event.payload), null, 2)}</pre></details>
    </div>
  </details>
}

export function CampaignProof() {
  const { state } = useBackend()
  const { reference, network } = state.blockchain
  const published = state.events.filter(event => event.txHash).length

  return <section className="campaign-proof" id="transparencia" aria-labelledby="campaign-proof-title">
    <div className="proof-intro">
      <div><h2 id="campaign-proof-title">Histórico da campanha</h2>
        <p>Aqui ficam as contribuições e as decisões da campanha. Cada registro tem um código que muda se alguém editar o conteúdo.</p>
        <span className="proof-tally">{published} de {state.events.length} registros publicados na Cardano {networkName(network)}</span>
      </div>
      <img src="/assets/3d/ajuri-blockchain.png" alt="" width="1254" height="1254" loading="lazy" />
    </div>
    <div className="proof-library"><strong>Contrato da campanha (CIP-33)</strong>{reference
      ? <a href={explorerTx(network, reference.txHash)} target="_blank" rel="noreferrer">Ver contrato publicado</a>
      : <span>O contrato aguarda publicação na Cardano.</span>}</div>
    <div className="proof-history">{state.events.slice().reverse().map(event => <ProofRecord key={event.eventHash} event={event} />)}</div>
    <p className="proof-caption">O código ajuda a conferir o conteúdo publicado. A equipe da campanha é quem verifica os pagamentos.</p>
  </section>
}
