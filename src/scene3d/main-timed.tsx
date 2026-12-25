import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { Scene3d } from './app'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Scene3d timed />
  </StrictMode>,
)
