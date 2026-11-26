import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as pty from 'node-pty'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'
import { claudeLaunch, envGet } from './claudeCommand'
import { Paths } from './paths'
import { claudeConfigDir } from './stores'
import type { Account, PaneSpec, PaneStatus } from '@shared/types'

const { Terminal } = headless
const { SerializeAddon } = serialize

export interface BridgeInfo {
  port: number
  token: string
}

const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop', 'Notification', 'SessionEnd']

/**
 * Um Claude Code rodando num painel (TerminalSession.swift). O processo vive no main e
 * independe da view: mover o painel ou recarregar a janela não recria o terminal.
 * Um xterm headless espelha a tela para o read_pane e para redesenhar a view.
 */
export class TerminalSession extends EventEmitter {
  readonly paneID: string
  readonly directory: string
  readonly requestedModel?: string
  actualModel?: string
  status: PaneStatus = 'starting'
  title = ''
  sessionID?: string
  transcriptPath?: string
  /** Texto enviado por outro painel que ainda não terminou de ser respondido. */
  injectedSinceStop = false

  private proc?: pty.IPty
  private screen: InstanceType<typeof Terminal>
  private serializer: InstanceType<typeof SerializeAddon>
  private cols = 100
  private rows = 30
  private initialPrompt?: string
  /** Prompt que não pôde ir na linha de comando: digitado quando a sessão começar. */
  pendingPrompt?: string

  constructor(
    pane: PaneSpec,
    private readonly account: Account,
    private readonly bridge: BridgeInfo,
    initialPrompt?: string,
  ) {
    super()
    this.paneID = pane.id
    this.directory = pane.directory
    this.requestedModel = pane.model
    this.sessionID = pane.claudeSessionID
    this.transcriptPath = pane.claudeTranscriptPath
    this.initialPrompt = initialPrompt
    this.pane = pane
    this.screen = new Terminal({ cols: this.cols, rows: this.rows, scrollback: 5000, allowProposedApi: true })
    this.serializer = new SerializeAddon()
    this.screen.loadAddon(this.serializer)
    this.screen.onTitleChange((title) => {
      this.title = title
      this.emit('change')
    })
    const resumable = this.transcriptPath && existsSync(this.transcriptPath) ? this.sessionID : undefined
    this.start(resumable)
  }

  private pane: PaneSpec

  private get runDir(): string {
    return join(Paths.run, this.paneID)
  }

  /** Config MCP (servidor "duo"), hooks que avisam o app do estado e o prompt do papel. */
  private writeLaunchFiles(): { mcp: string; settings: string; systemPrompt?: string } {
    mkdirSync(this.runDir, { recursive: true })
    const base = `http://127.0.0.1:${this.bridge.port}`
    const mcp = {
      mcpServers: {
        duo: {
          type: 'http',
          url: `${base}/mcp`,
          headers: { Authorization: `Bearer ${this.bridge.token}`, 'X-Duo-Pane': this.paneID },
        },
      },
    }
    // Só aspas duplas e nenhum redirecionamento: o mesmo comando roda no bash (Git Bash, que o
    // Claude Code usa no Windows), no cmd.exe e no zsh. O curl vem com o Windows 10+.
    // A resposta da ponte é vazia, então nada vai para o contexto do Claude.
    const hook = (event: string) => ({
      matcher: '*',
      hooks: [
        {
          type: 'command',
          command:
            `curl -s -m 3 -X POST -H "Authorization: Bearer ${this.bridge.token}" ` +
            `-H "X-Duo-Pane: ${this.paneID}" -H "Content-Type: application/json" ` +
            `--data-binary @- "${base}/hook/${event}"`,
        },
      ],
    })
    const settings = {
      hooks: Object.fromEntries(HOOK_EVENTS.map((e) => [e, [hook(e)]])),
      permissions: { allow: ['mcp__duo'] },
    }
    const files = { mcp: join(this.runDir, 'mcp.json'), settings: join(this.runDir, 'settings.json') }
    writeFileSync(files.mcp, JSON.stringify(mcp, null, 2))
    writeFileSync(files.settings, JSON.stringify(settings, null, 2))
    if (this.pane.systemPrompt) {
      // Em arquivo: no Windows a linha de comando não leva bem texto longo com quebras de linha.
      const file = join(this.runDir, 'system-prompt.md')
      writeFileSync(file, this.pane.systemPrompt)
      return { ...files, systemPrompt: file }
    }
    return files
  }

  private environment(): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
    // Não herdar variáveis de outra sessão do Claude Code, de outro terminal nem do Electron.
    const drop = ['TERM_PROGRAM', 'TERM_PROGRAM_VERSION', 'TERM_SESSION_ID', 'ITERM_SESSION_ID',
      '__CFBundleIdentifier', 'NODE_ENV', 'NODE_OPTIONS']
    for (const key of Object.keys(env)) {
      const upper = key.toUpperCase()
      if (upper.startsWith('CLAUDE') || upper.startsWith('ELECTRON_') || upper.startsWith('VITE_') || drop.includes(upper)) {
        delete env[key]
      }
    }
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'
    if (process.platform !== 'win32' && !env.LANG) env.LANG = 'en_US.UTF-8'
    env.DUO_ACCOUNT = this.account.name
    env.DUO_PANE = this.paneID
    const configDir = claudeConfigDir(this.account)
    if (configDir) {
      mkdirSync(configDir, { recursive: true })
      env.CLAUDE_CONFIG_DIR = configDir
    }
    return env
  }

  private startedAt = 0
  private resumedThisStart = false

  private start(resume?: string): void {
    const env = this.environment()
    const args: string[] = []
    try {
      const files = this.writeLaunchFiles()
      args.push('--mcp-config', files.mcp, '--settings', files.settings)
      if (files.systemPrompt) args.push('--append-system-prompt-file', files.systemPrompt)
    } catch (error) {
      console.error('Duo: falha ao gravar arquivos do painel:', error)
    }
    if (this.pane.model) args.push('--model', this.pane.model)
    if (this.pane.effort) args.push('--effort', this.pane.effort)
    if (resume) args.push('--resume', resume)

    const probe = claudeLaunch([], env)
    const prompt = resume ? undefined : this.initialPrompt
    this.initialPrompt = undefined
    if (prompt) {
      if (probe.viaCmd || prompt.includes('\n')) this.pendingPrompt = prompt
      else args.push(prompt)
    }
    const launch = claudeLaunch(args, env)
    const cwd = existsSync(this.directory) ? this.directory : homedir()

    this.resumedThisStart = !!resume
    this.startedAt = Date.now()
    this.status = 'starting'
    let proc: pty.IPty
    try {
      proc = pty.spawn(launch.file, launch.viaCmd ? launch.args.join(' ') : launch.args, {
        name: 'xterm-256color',
        cols: this.cols,
        rows: this.rows,
        cwd,
        env,
        useConpty: true,
      })
    } catch (error) {
      this.status = 'exited'
      this.write(`\r\n\x1b[31mNão consegui iniciar o Claude Code: ${String(error)}\x1b[0m\r\n` +
        `\x1b[2mConfira se o comando "claude" está no PATH (${envGet(env, 'PATH')?.slice(0, 200) ?? ''}…).\x1b[0m\r\n`)
      this.emit('change')
      return
    }
    this.proc = proc
    proc.onData((data) => {
      if (this.proc !== proc) return
      this.write(data)
    })
    proc.onExit(({ exitCode }) => {
      if (this.proc !== proc) return
      this.proc = undefined
      // Mesmo comportamento do `claude --resume X || claude` do Mac: sessão sumiu, abre nova.
      if (this.resumedThisStart && exitCode !== 0 && Date.now() - this.startedAt < 8000) {
        this.sessionID = undefined
        this.start(undefined)
        return
      }
      this.status = 'exited'
      this.write('\r\n\x1b[2m[processo encerrado — use ↻ para reiniciar]\x1b[0m\r\n')
      this.emit('change')
      this.emit('exit')
    })
    this.emit('change')
  }

  private write(data: string): void {
    this.screen.write(data)
    this.emit('data', data)
  }

  /**
   * Regra de tamanho com várias telas (a janela local e cada cliente remoto): cada tela informa
   * o tamanho que tem para o painel, e o PTY usa o tamanho da última tela que digitou nele
   * (como o tmux com window-size latest). As outras telas mostram o mesmo tamanho, cortado ou
   * com sobra. Sem entrada ainda, vale a primeira tela que informou um tamanho.
   */
  private sizes = new Map<string, { cols: number; rows: number }>()
  private owner?: string

  get size(): { cols: number; rows: number } {
    return { cols: this.cols, rows: this.rows }
  }

  /** Teclas vindas de uma tela (`source`: "local" ou o id do dispositivo remoto). */
  input(data: string, source = 'local'): void {
    if (this.owner !== source && this.sizes.has(source)) {
      this.owner = source
      this.applySize(this.sizes.get(source)!)
    }
    this.proc?.write(data)
  }

  /** Tamanho que uma tela tem para este painel. */
  setSize(source: string, cols: number, rows: number): void {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2 || cols > 1000 || rows > 500) return
    this.sizes.set(source, { cols, rows })
    if (this.owner === undefined || !this.sizes.has(this.owner)) this.owner = source
    if (this.owner === source) this.applySize({ cols, rows })
  }

  /** A tela saiu (cliente desconectou): o tamanho volta para outra tela que ainda mostra o painel. */
  dropSource(source: string): void {
    if (!this.sizes.delete(source) || this.owner !== source) return
    const next = this.sizes.has('local') ? 'local' : this.sizes.keys().next().value
    this.owner = next
    if (next) this.applySize(this.sizes.get(next)!)
  }

  private applySize({ cols, rows }: { cols: number; rows: number }): void {
    if (cols === this.cols && rows === this.rows) return
    this.cols = cols
    this.rows = rows
    this.screen.resize(cols, rows)
    try {
      this.proc?.resize(cols, rows)
    } catch {
      // o processo pode ter acabado de sair
    }
    this.emit('change')
  }

  /** Estado completo da tela em sequências VT, para uma view nova começar igual. */
  snapshot(): string {
    return this.serializer.serialize({ scrollback: 2000 })
  }

  /** Digita um texto no Claude Code como colagem (preserva quebras de linha) e envia. */
  inject(text: string, submit = true): void {
    this.proc?.write(`\x1b[200~${text}\x1b[201~`)
    this.injectedSinceStop = true
    if (submit) setTimeout(() => this.proc?.write('\r'), 300)
  }

  /** Últimas linhas da tela. */
  screenText(lines: number): string {
    const buffer = this.screen.buffer.active
    const rows: string[] = []
    for (let i = 0; i < buffer.length; i++) rows.push(buffer.getLine(i)?.translateToString(true) ?? '')
    while (rows.length && rows[rows.length - 1].trim() === '') rows.pop()
    return rows.slice(-lines).join('\n')
  }

  private transcriptLines(): string[] {
    if (!this.transcriptPath) return []
    try {
      return readFileSync(this.transcriptPath, 'utf8').split('\n')
    } catch {
      return []
    }
  }

  /** Texto da última resposta do Claude, lido do transcript da sessão. */
  lastReply(): string | undefined {
    const lines = this.transcriptLines()
    for (let i = lines.length - 1; i >= 0; i--) {
      const obj = parseLine(lines[i])
      if (obj?.type !== 'assistant' || !Array.isArray(obj.message?.content)) continue
      const texts = obj.message.content
        .filter((b: { type?: string; text?: string }) => b.type === 'text' && typeof b.text === 'string')
        .map((b: { text: string }) => b.text)
      if (texts.length) return texts.join('\n')
    }
    return undefined
  }

  /** Atualiza o modelo que o Claude Code realmente usou na última resposta. */
  refreshActualModel(): void {
    if (!this.requestedModel) return
    const lines = this.transcriptLines()
    for (let i = lines.length - 1; i >= 0; i--) {
      const obj = parseLine(lines[i])
      const model = obj?.type === 'assistant' ? obj.message?.model : undefined
      if (typeof model === 'string' && model.startsWith('claude')) {
        if (this.actualModel !== model) {
          this.actualModel = model
          this.emit('change')
        }
        return
      }
    }
  }

  /** true quando o Claude Code está rodando outro modelo que não o pedido (ex.: conta sem Opus). */
  get modelMismatch(): boolean {
    const requested = this.requestedModel?.toLowerCase()
    const actual = this.actualModel?.toLowerCase()
    if (!requested || !actual || !['opus', 'sonnet', 'haiku', 'fable'].includes(requested)) return false
    return !actual.includes(requested)
  }

  /** Reinicia o Claude Code. Com `resume`, continua a mesma conversa. */
  restart(resume: boolean): void {
    const old = this.proc
    this.proc = undefined
    old?.kill()
    this.screen.reset()
    this.title = ''
    this.emit('data', '\x1bc')
    const canResume = resume && !!this.transcriptPath && existsSync(this.transcriptPath)
    if (!canResume) this.sessionID = undefined
    this.start(canResume ? this.sessionID : undefined)
  }

  terminate(): void {
    const old = this.proc
    this.proc = undefined
    old?.kill()
    this.status = 'exited'
    this.screen.dispose()
    rmSync(this.runDir, { recursive: true, force: true })
    this.removeAllListeners()
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseLine(line: string): any {
  if (!line.trim()) return undefined
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}
