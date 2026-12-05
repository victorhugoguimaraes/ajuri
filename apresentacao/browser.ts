import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import ApresentacaoAjuri, { PrintableAjuri } from './apresentacao-ajuri.canvas'

const root = document.getElementById('root')
if (root) createRoot(root).render(createElement(new URLSearchParams(location.search).has('imprimir') ? PrintableAjuri : ApresentacaoAjuri))
