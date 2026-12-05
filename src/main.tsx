import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './workspace.css'
import './pages.css'
import './presentation.css'
import './resource-design.css'
import './responsive.css'
import './brand.css'
import './views/landing.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)
