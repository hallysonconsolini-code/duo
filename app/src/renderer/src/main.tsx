import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import './styles.css'
import { App } from './App'
import { startTerminalRouting } from './terminals'

startTerminalRouting()
createRoot(document.getElementById('root')!).render(<App />)
