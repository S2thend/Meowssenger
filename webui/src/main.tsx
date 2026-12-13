import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installAbortCompatibility } from './abort-compat'
import AccountRoot from './AccountRoot'

installAbortCompatibility()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AccountRoot />
  </StrictMode>,
)
