import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { Groups3d } from './groups-app'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Groups3d ai />
  </StrictMode>,
)
