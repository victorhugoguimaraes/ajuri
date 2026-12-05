import { useId, useRef, useState, type SubmitEvent } from 'react'
import { useBackend } from './BackendContext'

const titles = {
  contribution: 'Registrar contribuição',
  proposal: 'Nova proposta',
  expense: 'Registrar despesa',
}

export function RecordForm({ kind }: { kind: keyof typeof titles }) {
  const { mutate } = useBackend()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = titles[kind]

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await mutate({
        kind,
        amount: Number(data.get('amount')),
        label: data.get('label'),
        title: data.get('title'),
        description: data.get('description'),
      })
      form.reset()
      dialog.current?.close()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível salvar.')
    } finally {
      setBusy(false)
    }
  }

  return <><button className="button primary" onClick={()=>{setError('');dialog.current?.showModal()}}>{title}</button>
    <dialog ref={dialog} className="record-dialog" aria-labelledby={titleId} onCancel={event=>{if(busy)event.preventDefault()}}>
      <form className="record-form" onSubmit={save}>
        <div className="record-dialog-heading"><div><span>Coletivo Aurora</span><h3 id={titleId}>{title}</h3></div><button type="button" className="dialog-close" aria-label="Fechar formulário" disabled={busy} onClick={()=>dialog.current?.close()}>×</button></div>
        {kind==='contribution'?<label>Nome no registro público<input name="label" required maxLength={80} placeholder="Nome da pessoa ou Contribuição anônima" autoFocus /></label>:<><label>{kind==='proposal'?'Título da proposta':'Descrição da despesa'}<input name={kind==='proposal'?'title':'description'} required maxLength={200} autoFocus /></label>{kind==='proposal'&&<label>O que será feito<textarea name="description" required maxLength={2000} rows={4} /></label>}</>}
        <label>Valor em reais<input name="amount" type="number" min="0.01" max="10000000" step="0.01" required placeholder="0,00" /></label>
        <p>{kind==='contribution'?'A contribuição fica pendente até a equipe confirmar o recebimento.':'Você poderá publicar este registro na Cardano depois de salvá-lo.'}</p>
        {error&&<p role="alert" className="service-error">{error}</p>}
        <div className="record-dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>dialog.current?.close()}>Cancelar</button><button className="button primary" disabled={busy}>{busy?'Salvando…':'Salvar registro'}</button></div>
      </form>
    </dialog>
  </>
}
