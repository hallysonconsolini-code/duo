import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'

/**
 * Um xterm por painel, criado uma vez e guardado fora do React. A view do painel só
 * pendura o `host` deste registro no lugar dela: reordenar o grid, trocar de workspace
 * ou mudar de zona move o elemento, sem recriar o terminal nem o processo.
 */
interface Entry {
  term: Terminal
  fit: FitAddon
  host: HTMLDivElement
  /** Saída que chegou antes do snapshot do main (já está nele). */
  pending: string[] | null
}

const entries = new Map<string, Entry>()

export function startTerminalRouting(): void {
  window.duo.onPtyData((paneID, data) => {
    const entry = entries.get(paneID)
    if (!entry) return
    if (entry.pending) entry.pending.push(data)
    else entry.term.write(data)
  })
}

export function terminalFor(paneID: string): Entry {
  let entry = entries.get(paneID)
  if (entry) return entry
  const term = new Terminal({
    fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, "SF Mono", Menlo, monospace',
    fontSize: 13,
    cursorBlink: false,
    allowProposedApi: true,
    scrollback: 5000,
    theme: { background: '#000000', foreground: '#E2E8F0', cursor: '#EF4444' },
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  const host = document.createElement('div')
  host.className = 'term-host'
  term.open(host)
  // O Claude Code manda BEL ao terminar; o Duo vai ter o próprio som.
  term.onData((data) => window.duo.ptyInput(paneID, data))
  term.onResize(({ cols, rows }) => window.duo.ptyResize(paneID, cols, rows))
  entry = { term, fit, host, pending: [] }
  entries.set(paneID, entry)
  const created = entry
  // O processo pode estar rodando há tempo (janela recarregada): começa da tela atual.
  void window.duo.ptySnapshot(paneID).then((snapshot) => {
    if (snapshot) created.term.write(snapshot)
    created.pending = null
  })
  return entry
}

/** Fecha os terminais de painéis que não existem mais. */
export function pruneTerminals(alive: Set<string>): void {
  for (const [id, entry] of entries) {
    if (alive.has(id)) continue
    entry.term.dispose()
    entry.host.remove()
    entries.delete(id)
  }
}

export function fitTerminal(paneID: string): void {
  const entry = entries.get(paneID)
  if (!entry || !entry.host.isConnected || entry.host.clientWidth === 0) return
  try {
    entry.fit.fit()
  } catch {
    // container ainda sem tamanho
  }
}

export function focusTerminal(paneID: string): void {
  entries.get(paneID)?.term.focus()
}
