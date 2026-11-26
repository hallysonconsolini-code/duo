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
  /** Número do último pedido de snapshot: só a resposta dele vale. */
  sync: number
  /** Redesenhando a tela a partir de um snapshot: o que o xterm responder agora não é digitação. */
  replaying: boolean
  /** Texto que o Claude Code selecionou com o mouse (OSC 52), à espera de um Ctrl+C. */
  held?: string
  mouseDown: boolean
  lastMouseUp: number
}

const isMac = () => window.duo.platform === 'darwin'

/** Base64 (UTF-8) do OSC 52. */
function decodeBase64(data: string): string | undefined {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return undefined
  }
}

/**
 * Copiar só com Ctrl+C (ClipboardGuard + InputSelection do Mac).
 * - Selecionar com o mouse não copia. Com o mouse tracking ligado, quem seleciona é o Claude
 *   Code, que manda o texto por OSC 52 ao soltar o botão: logo depois de um gesto de mouse,
 *   o texto fica guardado para o Ctrl+C; fora disso (o /copy do Claude Code) vai direto para
 *   a área de transferência, como pedido explícito.
 * - Ctrl+C copia a seleção do xterm ou a guardada; sem seleção, manda a interrupção (^C).
 * - Ctrl+V cola texto; com só imagem na área de transferência, deixa o ^V passar para o
 *   Claude Code ler a imagem.
 * No Mac, Cmd+C/Cmd+V já vêm do menu Editar.
 */
function guardClipboard(paneID: string, entry: Entry): void {
  const { term } = entry
  term.parser.registerOscHandler(52, (data) => {
    const payload = data.slice(data.indexOf(';') + 1)
    if (payload === '?') return true
    const text = decodeBase64(payload)
    if (text === undefined) return true
    const gesture = entry.mouseDown || Date.now() - entry.lastMouseUp < 1500
    if (gesture) entry.held = text
    else void window.duo.clipboardWriteText(text)
    return true
  })
  entry.host.addEventListener('mousedown', () => {
    // Clicar desfaz a seleção do Claude Code; uma nova chega pelo próximo OSC 52.
    entry.held = undefined
    entry.mouseDown = true
  }, true)
  window.addEventListener('mouseup', () => {
    if (!entry.mouseDown) return
    entry.mouseDown = false
    entry.lastMouseUp = Date.now()
  }, true)
  term.attachCustomKeyEventHandler((e) => {
    if (isMac() || e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true
    const key = e.key.toLowerCase()
    if (key === 'c' && !e.shiftKey) {
      const text = term.getSelection() || entry.held
      if (!text) return true // sem seleção: ^C vai para o Claude Code
      void window.duo.clipboardWriteText(text)
      term.clearSelection()
      entry.held = undefined
      e.preventDefault()
      return false
    }
    if (key === 'v' && !e.shiftKey) {
      e.preventDefault()
      void (async () => {
        if (await window.duo.clipboardHasOnlyImage()) window.duo.ptyInput(paneID, '\x16')
        else {
          const text = await window.duo.clipboardReadText()
          if (text) term.paste(text)
        }
      })()
      return false
    }
    return true
  })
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
  term.onData((data) => {
    // Redesenhar a tela religa modos como o relatório de foco, e o xterm responde sozinho. Isso
    // não pode ir ao PTY: contaria como digitação e mudaria quem manda no tamanho.
    if (!entries.get(paneID)?.replaying) window.duo.ptyInput(paneID, data)
  })
  entry = { term, fit, host, pending: [], sync: 0, replaying: false, mouseDown: false, lastMouseUp: 0 }
  entries.set(paneID, entry)
  guardClipboard(paneID, entry)
  // O processo pode estar rodando há tempo (janela recarregada): começa da tela atual.
  loadScreen(paneID, entry)
  return entry
}

/** Troca o conteúdo do xterm pela tela atual do PTY. */
function loadScreen(paneID: string, entry: Entry): void {
  const sync = ++entry.sync
  entry.pending ??= []
  void window.duo.ptySnapshot(paneID).then((snapshot) => {
    if (sync !== entry.sync) return
    const pending = entry.pending ?? []
    entry.pending = null
    if (snapshot) {
      // Limpa na mesma fila de escrita, para não sobrar nada da tela anterior.
      entry.replaying = true
      entry.term.write(`\x1bc${snapshot}`, () => {
        entry.replaying = false
      })
    } else {
      // Sem snapshot, a saída que esperou não pode se perder.
      for (const data of pending) entry.term.write(data)
    }
  })
}

/**
 * Depois de uma reconexão com o anfitrião: o que saiu durante a queda não chegou aqui, e o
 * anfitrião esqueceu o tamanho que esta tela tinha. Busca a tela de novo e reenvia o tamanho.
 */
export function resyncTerminal(paneID: string): void {
  const entry = entries.get(paneID)
  if (!entry) return
  loadScreen(paneID, entry)
  fitTerminal(paneID)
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
  // Esta tela só informa o tamanho que tem; o tamanho real do PTY vem do estado (applyPtySize),
  // porque com várias telas vale a última que digitou (ver docs/remoto.md).
  try {
    const dims = entry.fit.proposeDimensions()
    if (dims && dims.cols > 1 && dims.rows > 1) window.duo.ptyResize(paneID, dims.cols, dims.rows)
  } catch {
    // container ainda sem tamanho
  }
}

export function focusTerminal(paneID: string): void {
  entries.get(paneID)?.term.focus()
}

/** Aplica o tamanho real do PTY (do estado) ao xterm desta tela. */
export function applyPtySize(paneID: string, cols?: number, rows?: number): void {
  const entry = entries.get(paneID)
  if (!entry || !cols || !rows) return
  if (entry.term.cols !== cols || entry.term.rows !== rows) entry.term.resize(cols, rows)
}
