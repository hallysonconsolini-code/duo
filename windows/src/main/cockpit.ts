import { basename } from 'node:path'
import { Bridge, type BridgeRequest, type BridgeResponse } from './bridge'
import { definitions, instructions } from './mcpTools'
import { AccountStore, WorkspaceStore, newID, syncZones, zoneForNewPane } from './stores'
import { TerminalSession } from './terminal'
import {
  type AppState,
  type PaneKind,
  type PaneRuntime,
  type PaneSpec,
  type Workspace,
  nextPaneName,
  statusLabel,
} from '@shared/types'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface CockpitHost {
  /** Estado mudou (o renderer redesenha). */
  stateChanged(): void
  /** Saída de um terminal. */
  ptyData(paneID: string, data: string): void
  /** Pergunta sim/não ao usuário. */
  confirm(message: string, detail: string): Promise<boolean>
  version: string
  /** Libera a rota /dev/input da ponte (nunca no app empacotado). */
  devInput: boolean
}

interface Waiter {
  resolve(finished: boolean): void
}

/**
 * Estado vivo do app (Cockpit.swift): os processos de cada painel e a ponte que os
 * Claude Code usam para conversar entre si (hooks de status + MCP "duo").
 */
export class Cockpit {
  readonly accounts = new AccountStore()
  readonly workspaces = new WorkspaceStore()
  readonly terminals = new Map<string, TerminalSession>()
  ready = false

  private bridge: Bridge
  private waiters = new Map<string, Waiter[]>()
  /** Retorno automático: painel alvo → painel que mandou a tarefa. */
  private replyTo = new Map<string, string>()
  private replyBaseline = new Map<string, string | undefined>()

  constructor(private readonly host: CockpitHost) {
    this.bridge = new Bridge((req) => this.handle(req))
  }

  async start(): Promise<void> {
    await this.bridge.start()
    this.ready = true
    for (const ws of this.workspaces.workspaces) {
      for (const pane of ws.panes) if (pane.kind === 'claude') this.launch(pane)
    }
    this.host.stateChanged()
  }

  state(): AppState {
    const runtime: Record<string, PaneRuntime> = {}
    for (const [id, t] of this.terminals) {
      runtime[id] = { status: t.status, title: t.title, actualModel: t.actualModel, requestedModel: t.requestedModel }
    }
    return {
      accounts: this.accounts.accounts,
      workspaces: this.workspaces.workspaces,
      selectedID: this.workspaces.selectedID,
      runtime,
      ready: this.ready,
    }
  }

  private changed(): void {
    this.workspaces.save()
    this.host.stateChanged()
  }

  // MARK: Painéis

  private launch(pane: PaneSpec, prompt?: string): TerminalSession | undefined {
    const account = this.accounts.account(pane.accountID) ?? this.accounts.accounts[0]
    if (!account) return undefined
    const term = new TerminalSession(pane, account, { port: this.bridge.port, token: this.bridge.token }, prompt)
    term.on('data', (data: string) => this.host.ptyData(pane.id, data))
    term.on('change', () => this.host.stateChanged())
    term.on('exit', () => this.resumeWaiters(pane.id))
    this.terminals.set(pane.id, term)
    return term
  }

  openWorkspace(directory: string): void {
    const existing = this.workspaces.workspaces.find((w) => w.directory === directory)
    if (existing) {
      this.workspaces.selectedID = existing.id
      if (existing.panes.length === 0) this.addPane('claude', undefined, existing.id)
      this.changed()
      return
    }
    const ws: Workspace = { id: newID(), name: basename(directory) || directory, directory, panes: [] }
    syncZones(ws)
    this.workspaces.workspaces.push(ws)
    this.workspaces.selectedID = ws.id
    this.addPane('claude', undefined, ws.id)
    this.changed()
  }

  async closeWorkspace(id: string): Promise<void> {
    const ws = this.workspaces.workspaces.find((w) => w.id === id)
    if (!ws) return
    const running = ws.panes.filter((p) => this.terminals.get(p.id) && this.terminals.get(p.id)!.status !== 'exited')
    if (running.length > 0) {
      const ok = await this.host.confirm(`Fechar o workspace “${ws.name}”?`, `${running.length} Claude Code será(ão) encerrado(s).`)
      if (!ok) return
    }
    for (const pane of ws.panes) this.dropTerminal(pane.id)
    this.workspaces.workspaces = this.workspaces.workspaces.filter((w) => w.id !== id)
    if (this.workspaces.selectedID === id) this.workspaces.selectedID = this.workspaces.workspaces[0]?.id
    this.changed()
  }

  selectWorkspace(id: string): void {
    if (!this.workspaces.workspaces.some((w) => w.id === id)) return
    this.workspaces.selectedID = id
    this.changed()
  }

  /** O painel novo entra na zona com menos painéis. */
  addPane(kind: PaneKind, accountID: string | undefined, workspaceID?: string, prompt?: string): PaneSpec | undefined {
    const ws = this.workspaces.workspaces.find((w) => w.id === (workspaceID ?? this.workspaces.selectedID))
    const account = (accountID && this.accounts.account(accountID)) || this.accounts.accounts[0]
    if (!ws || !account) return undefined
    const pane: PaneSpec = { id: newID(), kind, name: nextPaneName(ws), accountID: account.id, directory: ws.directory }
    syncZones(ws)
    pane.zone = zoneForNewPane(ws)
    ws.panes.push(pane)
    if (kind === 'claude') this.launch(pane, prompt)
    this.changed()
    return pane
  }

  async closePane(id: string, confirm = true): Promise<void> {
    const ws = this.workspaces.workspaceContaining(id)
    const pane = ws?.panes.find((p) => p.id === id)
    if (!ws || !pane) return
    const term = this.terminals.get(id)
    if (confirm && term && term.status !== 'exited') {
      const ok = await this.host.confirm(`Fechar ${pane.name}?`, 'O Claude Code deste painel será encerrado.')
      if (!ok) return
    }
    this.dropTerminal(id)
    ws.panes = ws.panes.filter((p) => p.id !== id)
    this.changed()
  }

  restartPane(id: string, resume: boolean): void {
    this.terminals.get(id)?.restart(resume)
    this.host.stateChanged()
  }

  private dropTerminal(id: string): void {
    const term = this.terminals.get(id)
    if (!term) return
    this.terminals.delete(id)
    this.resumeWaiters(id)
    term.terminate()
  }

  terminateAll(): void {
    for (const t of this.terminals.values()) t.terminate()
    this.terminals.clear()
    this.workspaces.flush()
  }

  // MARK: Ponte (hooks e MCP)

  private async handle(req: BridgeRequest): Promise<BridgeResponse> {
    const paneID = String(req.headers['x-duo-pane'] ?? '').toUpperCase()
    if (!paneID || !this.workspaces.pane(paneID)) return { status: 400 }
    if (req.path.startsWith('/hook/')) {
      this.handleHook(decodeURIComponent(req.path.slice('/hook/'.length)), paneID, req.body)
      return { status: 200 }
    }
    if (req.path.startsWith('/mcp')) return this.handleMCP(req, paneID)
    // Só em desenvolvimento, com DUO_DEV_INPUT=1: digita bytes crus no painel (testes de fumaça).
    if (req.path === '/dev/input' && this.host.devInput) {
      this.terminals.get(paneID)?.input(req.body.toString('utf8'))
      return { status: 200 }
    }
    return { status: 404 }
  }

  private handleHook(event: string, paneID: string, body: Buffer): void {
    const term = this.terminals.get(paneID)
    if (!term) return
    let json: Record<string, unknown> = {}
    try {
      json = JSON.parse(body.toString('utf8') || '{}')
    } catch {
      // corpo vazio ou inválido: só o evento conta
    }
    const sid = typeof json.session_id === 'string' ? json.session_id : undefined
    const path = typeof json.transcript_path === 'string' ? json.transcript_path : undefined
    if (sid || path) {
      if (sid) term.sessionID = sid
      if (path) term.transcriptPath = path
      const pane = this.workspaces.pane(paneID)
      if (pane) {
        pane.claudeSessionID = term.sessionID
        pane.claudeTranscriptPath = term.transcriptPath
        this.workspaces.save()
      }
    }

    switch (event) {
      case 'SessionStart':
        term.status = 'idle'
        if (term.pendingPrompt) {
          const prompt = term.pendingPrompt
          term.pendingPrompt = undefined
          setTimeout(() => term.inject(prompt), 800)
        }
        break
      case 'UserPromptSubmit':
      case 'PreToolUse':
        term.status = 'working'
        break
      case 'Stop':
        term.status = 'idle'
        term.refreshActualModel()
        term.injectedSinceStop = false
        this.resumeWaiters(paneID)
        void this.deliverReply(paneID)
        break
      case 'Notification': {
        // O aviso de "esperando sua mensagem" chega com o painel já parado; só permissões contam.
        const message = String(json.message ?? '').toLowerCase()
        if (!message.includes('waiting for your input')) term.status = 'attention'
        break
      }
      case 'SessionEnd': {
        term.status = 'exited'
        this.resumeWaiters(paneID)
        const sender = this.replyTo.get(paneID)
        if (sender) {
          this.replyTo.delete(paneID)
          this.replyBaseline.delete(paneID)
          this.injectReply(sender, paneID, 'O painel encerrou sem responder.')
        }
        break
      }
    }
    this.host.stateChanged()
  }

  // MARK: Retorno automático

  /** O transcript pode atrasar em relação ao Stop: repete até a resposta mudar. */
  private async waitForNewReply(term: TerminalSession, previous: string | undefined): Promise<string | undefined> {
    let reply = term.lastReply()
    for (let i = 0; i < 15 && (reply === undefined || reply === previous); i++) {
      await sleep(200)
      reply = term.lastReply()
    }
    return reply
  }

  private async deliverReply(paneID: string): Promise<void> {
    const sender = this.replyTo.get(paneID)
    const term = this.terminals.get(paneID)
    if (!sender || !term) return
    this.replyTo.delete(paneID)
    const previous = this.replyBaseline.get(paneID)
    this.replyBaseline.delete(paneID)
    const reply = await this.waitForNewReply(term, previous)
    let text = reply ?? term.screenText(60)
    if (text.length > 6000) text = text.slice(0, 6000) + '\n(cortada; use read_pane para ver tudo)'
    this.injectReply(sender, paneID, text)
  }

  /** Não cria entrada em replyTo, para não virar pingue-pongue. */
  private injectReply(sender: string, paneID: string, text: string): void {
    const name = this.workspaces.pane(paneID)?.name
    const target = this.terminals.get(sender)
    if (!name || !target || target.status === 'exited') return
    target.inject(`[resposta de ${name}]\n${text}`)
  }

  private resumeWaiters(paneID: string): void {
    const list = this.waiters.get(paneID)
    this.waiters.delete(paneID)
    list?.forEach((w) => w.resolve(true))
  }

  /** Espera o painel terminar a vez dele. false = timeout. */
  private waitForStop(paneID: string, timeoutSeconds: number): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false
      const waiter: Waiter = {
        resolve: (finished) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve(finished)
        },
      }
      const timer = setTimeout(() => {
        const list = this.waiters.get(paneID)
        if (list) this.waiters.set(paneID, list.filter((w) => w !== waiter))
        waiter.resolve(false)
      }, timeoutSeconds * 1000)
      this.waiters.set(paneID, [...(this.waiters.get(paneID) ?? []), waiter])
    })
  }

  // MARK: MCP (Streamable HTTP, só respostas JSON)

  private async handleMCP(req: BridgeRequest, caller: string): Promise<BridgeResponse> {
    if (req.method === 'GET') return { status: 405 }
    if (req.method === 'DELETE') return { status: 200 }
    let parsed: unknown
    try {
      parsed = JSON.parse(req.body.toString('utf8'))
    } catch {
      return { status: 400 }
    }
    const messages = (Array.isArray(parsed) ? parsed : [parsed]) as Record<string, unknown>[]
    const responses: unknown[] = []
    for (const message of messages) {
      const response = await this.handleRPC(message ?? {}, caller)
      if (response) responses.push(response)
    }
    if (responses.length === 0) return { status: 202 }
    return { status: 200, json: Array.isArray(parsed) ? responses : responses[0] }
  }

  private async handleRPC(message: Record<string, unknown>, caller: string): Promise<unknown> {
    if (message.id === undefined || message.id === null) return undefined // notificação
    const id = message.id
    const method = String(message.method ?? '')
    const params = (message.params ?? {}) as Record<string, unknown>
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result })
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'duo', version: this.host.version },
          instructions,
        })
      case 'ping':
        return reply({})
      case 'tools/list':
        return reply({ tools: definitions })
      case 'tools/call': {
        const name = String(params.name ?? '')
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const [text, isError] = await this.callTool(name, args, caller)
        return reply({ content: [{ type: 'text', text }], isError })
      }
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `método desconhecido: ${method}` } }
    }
  }

  private async callTool(name: string, args: Record<string, unknown>, caller: string): Promise<[string, boolean]> {
    const ws = this.workspaces.workspaceContaining(caller)
    const me = ws?.panes.find((p) => p.id === caller)
    if (!ws || !me) return ['Este painel não pertence a nenhum workspace.', true]

    const target = (): { pane: PaneSpec; term: TerminalSession } | string => {
      const wanted = String(args.pane ?? '').trim().toLowerCase()
      const pane = ws.panes.find((p) => p.name.toLowerCase() === wanted)
      if (!pane) return `Painel “${wanted}” não existe. Use list_panes.`
      if (pane.id === caller) return 'Esse é o seu próprio painel.'
      if (pane.awaitingRole) return `${pane.name} ainda está escolhendo papel.`
      const term = this.terminals.get(pane.id)
      if (pane.kind !== 'claude' || !term) return `${pane.name} não é um Claude Code.`
      return { pane, term }
    }

    switch (name) {
      case 'list_panes': {
        const lines = ws.panes.map((pane) => {
          const account = this.accounts.account(pane.accountID)?.name ?? '?'
          const status =
            pane.kind === 'web'
              ? 'claude.ai'
              : pane.awaitingRole
                ? 'escolhendo papel'
                : statusLabel[this.terminals.get(pane.id)?.status ?? 'exited']
          let who = pane.name
          if (pane.role) who += ` (${pane.role})`
          if (pane.model) who += ` · ${pane.model}`
          return `${who} · ${account} · ${status}${pane.id === caller ? '  ← você' : ''}`
        })
        return [`Workspace ${ws.name} (${ws.directory})\n${lines.join('\n')}`, false]
      }

      case 'send_to_pane': {
        const t = target()
        if (typeof t === 'string') return [t, true]
        const text = typeof args.message === 'string' ? args.message : ''
        if (!text) return ['Falta message.', true]
        if (t.term.status === 'exited') return [`${t.pane.name} está encerrado.`, true]
        const raw = args.raw === true
        if (!raw) {
          this.replyTo.set(t.pane.id, caller)
          this.replyBaseline.set(t.pane.id, t.term.lastReply())
        }
        t.term.inject(raw ? text : `[mensagem de ${me.name}]\n${text}`)
        return [
          raw
            ? `Enviado para ${t.pane.name}.`
            : `Enviado para ${t.pane.name}. Termine seu turno: a resposta chega sozinha como [resposta de ${t.pane.name}]. Use wait_for_pane só se precisar do resultado neste mesmo turno.`,
          false,
        ]
      }

      case 'read_pane': {
        const t = target()
        if (typeof t === 'string') return [t, true]
        const label = statusLabel[t.term.status]
        if (args.source === 'screen') {
          const lines = typeof args.lines === 'number' ? args.lines : 80
          return [`Tela de ${t.pane.name} (${label}):\n${t.term.screenText(lines)}`, false]
        }
        return [`Última resposta de ${t.pane.name} (${label}):\n${t.term.lastReply() ?? '(sem resposta ainda)'}`, false]
      }

      case 'wait_for_pane': {
        const t = target()
        if (typeof t === 'string') return [t, true]
        const timeout = typeof args.timeout_seconds === 'number' ? args.timeout_seconds : 900
        // Quem espera aqui já recebe a resposta: evita entrega duplicada.
        if (this.replyTo.get(t.pane.id) === caller) {
          this.replyTo.delete(t.pane.id)
          this.replyBaseline.delete(t.pane.id)
        }
        const previous = t.term.lastReply()
        let waited = false
        if (t.term.status === 'working' || t.term.status === 'starting' || t.term.injectedSinceStop) {
          const finished = await this.waitForStop(t.pane.id, timeout)
          if (!finished) return [`${t.pane.name} ainda está ${statusLabel[t.term.status]} após ${timeout}s.`, true]
          waited = true
        }
        if (t.term.status === 'attention') return [`${t.pane.name} está esperando uma permissão do usuário.`, false]
        const reply = waited ? await this.waitForNewReply(t.term, previous) : t.term.lastReply()
        return [`${t.pane.name} terminou. Resposta:\n${reply ?? t.term.screenText(60)}`, false]
      }

      case 'spawn_pane': {
        let accountID = me.accountID
        const wanted = typeof args.account === 'string' ? args.account.toLowerCase() : ''
        if (wanted) {
          const list = this.accounts.accounts
          const match = list.find((a) => a.name.toLowerCase() === wanted)
          if (match) accountID = match.id
          else if (wanted === 'outra' || wanted === 'other') {
            const i = list.findIndex((a) => a.id === me.accountID)
            if (i >= 0) accountID = list[(i + 1) % list.length].id
          }
        }
        const prompt = typeof args.prompt === 'string' && args.prompt ? `[tarefa de ${me.name}]\n${args.prompt}` : undefined
        const pane = this.addPane('claude', accountID, ws.id, prompt)
        if (!pane) return ['Não consegui criar o painel.', true]
        const term = this.terminals.get(pane.id)
        if (prompt && term) term.injectedSinceStop = true
        return [`Criado ${pane.name} (${this.accounts.account(accountID)?.name ?? '?'}) em ${ws.directory}.`, false]
      }

      default:
        return [`Ferramenta desconhecida: ${name}`, true]
    }
  }
}
