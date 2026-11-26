import { homedir } from 'node:os'
import { basename, resolve } from 'node:path'
import { Bridge, type BridgeRequest, type BridgeResponse } from './bridge'
import { definitions, instructions } from './mcpTools'
import { Paths } from './paths'
import { RoleStore } from './roleStore'
import { AccountStore, WorkspaceStore, newID, sanitizeNoticePrefs } from './stores'
import { LayoutStore } from './layoutStore'
import * as Zones from './zones'
import { syncZones, zoneForNewPane } from './zones'
import { type Edge, balanced as balancedZones, isBuiltInLayout, sameShape } from '@shared/layout'
import { TeamStore } from './teamStore'
import { readSwift, summarize, swiftDir } from './swiftImport'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadRoles } from '@shared/roles'
import { loadTeams } from '@shared/teams'
import type { ZoneTemplate } from '@shared/layout'
import type { SwiftImportResult, SwiftImportSummary } from '@shared/swiftImport'
import { TerminalSession } from './terminal'
import { createWorktree } from './worktrees'
import { type RoleID, buildTeamPrompt, isBuiltInRole } from '@shared/roles'
import { type TeamSlot, slotFor } from '@shared/teams'
import {
  type Catalog,
  type LocalState,
  type NewMemberRequest,
  type NoticeEvent,
  type TeamDoneEvent,
  type NoticePrefs,
  type OpenTeamRequest,
  type RoleInfo,
  modelFamily,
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
  /** Papéis, equipes ou contas por papel mudaram. */
  catalogChanged(): void
  /** Zonas, modelos ou barra lateral mudaram (o menu Painel > Layout se refaz). */
  layoutChanged?(): void
  /** Saída de um terminal. */
  ptyData(paneID: string, data: string): void
  /** Aviso de "painel terminou" (o renderer não mostra o do painel em foco). */
  notice(event: NoticeEvent): void
  /** Toca o som de "equipe terminou" (no renderer, com o notices/sounds.ts). */
  playSound(id: string, volume: number): void
  /** Notificação do sistema; clicar nela vai até o painel. `key` substitui a anterior. */
  systemNotify(title: string, body: string, paneID: string, key: string): void
  /** Para o anfitrião remoto: "painel terminou" e "equipe terminou", sem filtro de preferências. */
  remoteNotice?(event: NoticeEvent): void
  remoteTeamDone?(event: TeamDoneEvent): void
  /** A janela do Duo está em primeiro plano. */
  isAppActive(): boolean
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
  readonly roles = new RoleStore(Paths.rolesFile)
  readonly teams = new TeamStore(Paths.teamsFile, Paths.teamAccountsFile)
  readonly layouts = new LayoutStore(Paths.layoutsFile)
  readonly terminals = new Map<string, TerminalSession>()
  ready = false

  private bridge: Bridge
  private waiters = new Map<string, Waiter[]>()
  /** Retorno automático: painel alvo → painel que mandou a tarefa. */
  private replyTo = new Map<string, string>()
  private replyBaseline = new Map<string, string | undefined>()
  /** Desde quando cada painel está trabalhando (para avisar só depois de trabalho real). */
  private workingSince = new Map<string, number>()
  private lastSound = 0
  /** Tempo mínimo de trabalho para avisar quando o painel termina, e intervalo entre sons. */
  static readonly minWorkForNoticeMs = 5000
  static readonly soundGapMs = 3000

  constructor(readonly host: CockpitHost) {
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

  state(): LocalState {
    const runtime: Record<string, PaneRuntime> = {}
    for (const [id, t] of this.terminals) {
      const mismatch = t.modelMismatch
      runtime[id] = {
        status: t.status,
        cols: t.size.cols,
        rows: t.size.rows,
        title: t.title,
        requestedModel: t.requestedModel,
        actualModel: t.actualModel,
        modelMismatch: mismatch,
        modelWarning: mismatch ? `pediu ${t.requestedModel} · rodando ${modelFamily(t.actualModel ?? '?')}` : undefined,
      }
    }
    return {
      accounts: this.accounts.infos,
      workspaces: this.workspaces.workspaces,
      selectedID: this.workspaces.selectedID,
      version: this.host.version,
      offerSwiftImport: this.offerSwiftImport,
      noticePrefs: this.workspaces.noticePrefs,
      sidebarVisible: this.workspaces.sidebarVisible,
      runtime,
      ready: this.ready,
    }
  }

  catalog(): Catalog {
    const info = (id: RoleID): RoleInfo => ({
      ...this.roles.role(id),
      builtIn: isBuiltInRole(id),
      edited: this.roles.isEdited(id),
    })
    const inUse = new Set(this.workspaces.workspaces.flatMap((w) => w.panes.flatMap((p) => (p.role ? [p.role] : []))))
    return {
      roles: this.roles.all.map((r) => info(r.id)),
      archivedInUse: [...inUse].filter((id) => !this.roles.isAvailable(id)).map(info),
      teams: this.teams.all,
      lastAccounts: this.teams.lastAccounts,
      layouts: this.layouts.all.map((t) => ({ ...t, builtIn: isBuiltInLayout(t.id) })),
    }
  }

  private changed(): void {
    this.workspaces.save()
    this.host.stateChanged()
    this.host.layoutChanged?.()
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
    // Retomada: o aviso de modelo já aparece com a última resposta gravada.
    term.refreshActualModel()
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

  /** `confirm` false: quem pediu já confirmou (ex.: o cliente remoto, na tela dele). */
  async closeWorkspace(id: string, confirm = true): Promise<void> {
    const ws = this.workspaces.workspaces.find((w) => w.id === id)
    if (!ws) return
    const running = ws.panes.filter((p) => this.terminals.get(p.id) && this.terminals.get(p.id)!.status !== 'exited')
    if (confirm && running.length > 0) {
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
    this.host.layoutChanged?.()
  }

  /** O painel novo entra na zona com menos painéis. */
  addPane(
    kind: PaneKind,
    accountID: string | undefined,
    workspaceID?: string,
    prompt?: string,
    askRole = false,
  ): PaneSpec | undefined {
    const ws = this.workspaces.workspaces.find((w) => w.id === (workspaceID ?? this.workspaces.selectedID))
    const account = (accountID && this.accounts.account(accountID)) || this.accounts.accounts[0]
    if (!ws || !account) return undefined
    // O claude.ai de uma conta é uma view só: se já está aberto, devolve o existente.
    if (kind === 'web') {
      for (const w of this.workspaces.workspaces) {
        const existing = w.panes.find((p) => p.kind === 'web' && p.accountID === account.id)
        if (existing) {
          this.workspaces.selectedID = w.id
          this.changed()
          return existing
        }
      }
    }
    const pane: PaneSpec = { id: newID(), kind, name: nextPaneName(ws), accountID: account.id, directory: ws.directory }
    syncZones(ws)
    pane.zone = zoneForNewPane(ws)
    // Com askRole, o painel aparece em "escolher papel" e o claude só inicia em chooseRole.
    if (kind === 'claude' && askRole) pane.awaitingRole = true
    ws.panes.push(pane)
    if (kind === 'claude' && !pane.awaitingRole) this.launch(pane, prompt)
    this.changed()
    return pane
  }

  // MARK: Zonas e layout

  private workspace(id?: string): Workspace | undefined {
    return this.workspaces.workspaces.find((w) => w.id === (id ?? this.workspaces.selectedID))
  }

  /** Mexe nas zonas de um workspace. Só os frames mudam: os terminais continuam os mesmos. */
  private editZones(workspaceID: string | undefined, change: (ws: Workspace) => void): void {
    const ws = this.workspace(workspaceID)
    if (!ws) return
    change(ws)
    syncZones(ws)
    this.changed()
    this.host.layoutChanged?.()
  }

  /** Modelo pronto ou salvo cuja forma é a do workspace (para marcar no menu e nas miniaturas). */
  currentTemplateID(workspaceID?: string): string | undefined {
    const ws = this.workspace(workspaceID)
    if (!ws) return undefined
    return this.layouts.all.find((t) => sameShape(t.layout, Zones.zoneLayout(ws)))?.id
  }

  applyTemplate(workspaceID: string | undefined, templateID: string): void {
    const template = this.layouts.template(templateID)
    if (template) this.editZones(workspaceID, (ws) => Zones.applyTemplate(ws, template.layout))
  }

  balanceZones(workspaceID?: string): void {
    this.editZones(workspaceID, (ws) => (ws.zones = balancedZones(Zones.zoneLayout(ws))))
  }

  removeEmptyZones(workspaceID?: string): void {
    this.editZones(workspaceID, (ws) => Zones.removeEmptyZones(ws))
  }

  hasEmptyZone(workspaceID?: string): boolean {
    const ws = this.workspace(workspaceID)
    return !!ws && Zones.hasEmptyZone(ws)
  }

  setZones(workspaceID: string, zones: unknown): void {
    const ws = this.workspace(workspaceID)
    if (ws && Zones.setZones(ws, zones)) {
      this.changed()
      this.host.layoutChanged?.()
    }
  }

  movePaneToZone(paneID: string, zone: string): void {
    this.editZones(this.workspaces.workspaceContaining(paneID)?.id, (ws) => Zones.movePane(ws, paneID, zone))
  }

  movePaneToNewZone(paneID: string, edge: Edge, target: string): void {
    this.editZones(this.workspaces.workspaceContaining(paneID)?.id, (ws) => Zones.splitZone(ws, target, edge, paneID))
  }

  swapPanes(a: string, b: string): void {
    const ws = this.workspaces.workspaceContaining(a)
    if (!ws || !ws.panes.some((p) => p.id === b)) return
    this.editZones(ws.id, (w) => Zones.swapPanes(w, a, b))
  }

  saveLayout(workspaceID: string | undefined, name: string): void {
    const ws = this.workspace(workspaceID)
    if (!ws) return
    this.layouts.save(name, Zones.zoneLayout(ws))
    this.host.catalogChanged()
    this.host.layoutChanged?.()
  }

  removeLayout(id: string): void {
    if (isBuiltInLayout(id)) return
    this.layouts.remove(id)
    this.host.catalogChanged()
    this.host.layoutChanged?.()
  }

  setSidebarVisible(visible: boolean): void {
    this.workspaces.sidebarVisible = visible
    this.changed()
    this.host.layoutChanged?.()
  }

  // MARK: Importação do Duo Swift

  /** O que a importação do Duo Swift traria (undefined = não há Duo Swift). */
  swiftSummary(): SwiftImportSummary | undefined {
    const data = readSwift()
    if (!data) return undefined
    return summarize(data, {
      accountIDs: new Set(this.accounts.accounts.map((a) => a.id)),
      workspaceIDs: new Set(this.workspaces.workspaces.map((w) => w.id)),
      directories: new Set(this.workspaces.workspaces.map((w) => w.directory)),
      teamIDs: new Set(this.teams.custom.map((t) => t.id)),
      layoutIDs: new Set(this.layouts.custom.map((l) => l.id)),
    })
  }

  /** Oferecer a importação ao abrir: primeira abertura (sem workspaces) e ainda não decidida. */
  get offerSwiftImport(): boolean {
    if (this.workspaces.swiftImport || this.workspaces.workspaces.length > 0) return false
    // Lê a pasta do Swift uma vez só (o estado é montado várias vezes por segundo).
    this.swiftAvailable ??= !!readSwift()
    return this.swiftAvailable
  }
  private swiftAvailable?: boolean

  dismissSwiftImport(): void {
    this.workspaces.swiftImport = 'declined'
    this.changed()
  }

  /**
   * Importa do Duo Swift sem duplicar. Na primeira abertura (sem workspaces), as contas do Swift
   * substituem as contas padrão criadas pelo Duo Next; depois disso, só entram contas novas.
   * Os painéis sobem com a retomada das conversas, como ao reabrir o app.
   */
  importSwift(): SwiftImportResult {
    const data = readSwift()
    const result: SwiftImportResult = { accounts: 0, workspaces: 0, panes: 0, roles: 0, teams: 0, layouts: 0 }
    if (!data) return result
    const fresh = this.workspaces.workspaces.length === 0
    if (fresh && data.accounts.length) {
      this.accounts.accounts = data.accounts
      result.accounts = data.accounts.length
    } else {
      const known = new Set(this.accounts.accounts.map((a) => a.id))
      const added = data.accounts.filter((a) => !known.has(a.id))
      this.accounts.accounts = [...this.accounts.accounts, ...added]
      result.accounts = added.length
    }
    this.accounts.save()

    const swiftRoles = join(swiftDir(), 'roles.json')
    if (existsSync(swiftRoles)) result.roles = this.roles.merge(loadRoles(swiftRoles))
    result.teams = this.teams.merge(loadTeams(join(swiftDir(), 'teams.json')))
    result.layouts = this.layouts.merge(data.layouts as ZoneTemplate[])

    const ids = new Set(this.workspaces.workspaces.map((w) => w.id))
    const dirs = new Set(this.workspaces.workspaces.map((w) => w.directory))
    const fallbackAccount = this.accounts.accounts[0]?.id
    for (const ws of data.workspaces) {
      if (ids.has(ws.id) || dirs.has(ws.directory)) continue
      for (const pane of ws.panes) {
        if (!this.accounts.account(pane.accountID) && fallbackAccount) pane.accountID = fallbackAccount
      }
      syncZones(ws)
      this.workspaces.workspaces.push(ws)
      result.workspaces++
      result.panes += ws.panes.length
      for (const pane of ws.panes) if (pane.kind === 'claude') this.launch(pane)
    }
    if (!this.workspaces.selectedID) this.workspaces.selectedID = this.workspaces.workspaces[0]?.id
    this.workspaces.swiftImport = 'done'
    this.changed()
    this.host.catalogChanged()
    return result
  }

  // MARK: Equipes

  /** Workspace já aberto nesta pasta, se houver. */
  workspaceAt(directory: string): Workspace | undefined {
    const wanted = resolve(directory)
    const same = (a: string) =>
      process.platform === 'win32' ? resolve(a).toLowerCase() === wanted.toLowerCase() : resolve(a) === wanted
    return this.workspaces.workspaces.find((w) => same(w.directory))
  }

  /** Membros com papel (para o prompt de equipe). */
  private static team(ws: Workspace): PaneSpec[] {
    return ws.panes.filter((p) => p.kind === 'claude' && p.role !== undefined)
  }

  private teamPrompt(pane: PaneSpec, team: PaneSpec[], projectDir: string): string | undefined {
    return buildTeamPrompt(pane, team, projectDir, this.roles.data, homedir())
  }

  /** Dá papel, modelo e esforço a um painel. Quem edita código, com `isolate`, ganha worktree. */
  private async assign(slot: TeamSlot, pane: PaneSpec, isolate: boolean, projectDir: string): Promise<void> {
    pane.role = slot.role
    pane.model = slot.model
    pane.effort = slot.effort
    if (isolate && this.roles.role(slot.role).editsCode) {
      const tree = await createWorktree(projectDir, pane.name)
      if (tree) {
        pane.directory = tree.directory
        pane.branch = tree.branch
      }
    }
  }

  /**
   * Abre uma equipe numa pasta (finishTeamSetup + createTeam do Mac). Pasta já aberta:
   * a equipe entra no workspace dela. Com 2 ou mais que editam código, cada um ganha um
   * git worktree em .claude/worktrees/duo-pN, branch duo/pN.
   */
  /** `select` false: pedido de um cliente remoto (a aba selecionada é de cada máquina). */
  async openTeam(request: OpenTeamRequest, select = true): Promise<string | undefined> {
    const byID = request.workspaceID
      ? this.workspaces.workspaces.find((w) => w.id === request.workspaceID)
      : undefined
    let ws = byID ?? this.workspaceAt(request.directory)
    if (!ws) {
      const directory = resolve(request.directory)
      ws = { id: newID(), name: basename(directory) || directory, directory, panes: [] }
      syncZones(ws)
      this.workspaces.workspaces.push(ws)
    }
    if (select || !this.workspaces.selectedID) this.workspaces.selectedID = ws.id

    const slots = request.slots.filter((s) => this.roles.isAvailable(s.role) || isBuiltInRole(s.role))
    if (slots.length === 0) {
      this.addPane('claude', request.singleAccountID, ws.id)
      return ws.id
    }
    this.teams.remember(slots)
    this.host.catalogChanged()

    const devCount = slots.filter((s) => this.roles.role(s.role).editsCode).length
    const draft: Workspace = { ...ws, panes: [...ws.panes] }
    const specs: PaneSpec[] = []
    for (const slot of slots) {
      const accountID = (slot.accountID && this.accounts.account(slot.accountID)?.id) ?? this.accounts.accounts[0]?.id
      if (!accountID) continue
      const pane: PaneSpec = { id: newID(), kind: 'claude', name: nextPaneName(draft), accountID, directory: ws.directory }
      await this.assign(slot, pane, devCount >= 2, ws.directory)
      draft.panes.push(pane)
      specs.push(pane)
    }
    // A equipe inteira deste workspace (inclui membros que já estavam lá).
    const team = Cockpit.team(draft)
    for (const pane of specs) pane.systemPrompt = this.teamPrompt(pane, team, ws.directory)
    // O workspace pode ter mudado enquanto o git rodava: acrescenta ao estado atual.
    const live = this.workspaces.workspaces.find((w) => w.id === ws.id)
    if (!live) return undefined
    for (const pane of specs) {
      pane.zone = zoneForNewPane(live)
      live.panes.push(pane)
      this.launch(pane)
    }
    this.changed()
    return live.id
  }

  /** Novo membro com a equipe rodando: painel em "escolher papel" (⌘T / ⌘⇧T do Mac). */
  newMember(request: NewMemberRequest): string | undefined {
    const list = this.accounts.accounts
    const focused = request.focusedPaneID ? this.workspaces.pane(request.focusedPaneID) : undefined
    let accountID = focused?.accountID ?? list[0]?.id
    if (request.otherAccount && list.length > 0) {
      const i = list.findIndex((a) => a.id === accountID)
      accountID = list[(i + 1) % list.length].id
    }
    return this.addPane('claude', accountID, request.workspaceID, undefined, true)?.id
  }

  /** Conclui o "escolher papel" e inicia o claude. `roleID` null = Claude Code comum. */
  async chooseRole(paneID: string, roleID: RoleID | null): Promise<void> {
    const ws = this.workspaces.workspaceContaining(paneID)
    const pane = ws?.panes.find((p) => p.id === paneID)
    if (!ws || !pane || !pane.awaitingRole) return
    const updated: PaneSpec = { ...pane }
    delete updated.awaitingRole
    if (roleID) {
      const role = this.roles.role(roleID)
      // Com este, 2+ que editam código no workspace: o novo ganha worktree. Os que já existem não mudam.
      const devs =
        ws.panes.filter((p) => p.id !== paneID && p.role !== undefined && this.roles.role(p.role).editsCode).length +
        (role.editsCode ? 1 : 0)
      await this.assign(slotFor(role, pane.accountID), updated, devs >= 2, ws.directory)
      const draft = ws.panes.map((p) => (p.id === paneID ? updated : p))
      updated.systemPrompt = this.teamPrompt(updated, Cockpit.team({ ...ws, panes: draft }), ws.directory)
    }
    // Pode ter sido fechado enquanto o git rodava.
    const i = ws.panes.findIndex((p) => p.id === paneID)
    if (i < 0 || !ws.panes[i].awaitingRole) return
    ws.panes[i] = updated
    this.launch(updated)
    this.changed()
    this.host.catalogChanged()
  }

  // MARK: Contas

  async removeAccount(id: string): Promise<boolean> {
    const account = this.accounts.account(id)
    if (!account || this.accounts.accounts.length <= 1) return false
    const ok = await this.host.confirm(
      `Remover “${account.name}”?`,
      'Os painéis desta conta serão fechados. O login do Claude Code fica salvo em disco até você apagar a pasta da conta.',
    )
    if (!ok) return false
    for (const ws of this.workspaces.workspaces) {
      for (const pane of ws.panes.filter((p) => p.accountID === id)) await this.closePane(pane.id, false)
    }
    this.accounts.remove(id)
    this.host.stateChanged()
    return true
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
        this.workingSince.delete(paneID)
        if (term.pendingPrompt) {
          const prompt = term.pendingPrompt
          term.pendingPrompt = undefined
          setTimeout(() => term.inject(prompt), 800)
        }
        break
      case 'UserPromptSubmit':
      case 'PreToolUse':
        term.status = 'working'
        if (!this.workingSince.has(paneID)) this.workingSince.set(paneID, Date.now())
        break
      case 'Stop':
        term.status = 'idle'
        term.refreshActualModel()
        term.injectedSinceStop = false
        this.resumeWaiters(paneID)
        void this.deliverReply(paneID)
        {
          const since = this.workingSince.get(paneID)
          this.workingSince.delete(paneID)
          if (since !== undefined && Date.now() - since >= Cockpit.minWorkForNoticeMs) {
            this.notifyFinished(paneID)
            if (this.isTeamDone(paneID)) this.teamFinished(paneID)
          }
        }
        break
      case 'Notification': {
        // O aviso de "esperando sua mensagem" chega com o painel já parado; só permissões contam.
        const message = String(json.message ?? '').toLowerCase()
        if (!message.includes('waiting for your input')) term.status = 'attention'
        break
      }
      case 'SessionEnd': {
        term.status = 'exited'
        this.workingSince.delete(paneID)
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

  // MARK: Avisos (Notices.swift)

  setNoticePrefs(patch: Partial<NoticePrefs>): void {
    this.workspaces.noticePrefs = sanitizeNoticePrefs({ ...this.workspaces.noticePrefs, ...patch })
    this.changed()
  }

  /** Aviso no app de que um painel terminou. O renderer não mostra o do painel em foco. */
  private notifyFinished(paneID: string): void {
    const ws = this.workspaces.workspaceContaining(paneID)
    const pane = ws?.panes.find((p) => p.id === paneID)
    if (!ws || !pane) return
    const role = pane.role ? this.roles.role(pane.role) : undefined
    const account = this.accounts.account(pane.accountID)
    const event: NoticeEvent = {
      paneID,
      workspaceID: ws.id,
      paneName: pane.name,
      detail: role?.short ?? '',
      colorHex: role?.colorHex ?? account?.colorHex ?? '#B6B7C0',
      workspaceName: ws.name,
    }
    // Os clientes remotos recebem sempre e aplicam as preferências deles.
    this.host.remoteNotice?.(event)
    if (this.workspaces.noticePrefs.enabled) this.host.notice(event)
  }

  /**
   * A equipe do workspace terminou depois do Stop deste painel?
   * - Com gerente: quando o turno de um gerente termina (um dev terminando não conta).
   * - Sem gerente: quando nenhum painel fica trabalhando nem esperando permissão.
   */
  private isTeamDone(paneID: string): boolean {
    const ws = this.workspaces.workspaceContaining(paneID)
    if (!ws) return false
    if (ws.panes.some((p) => p.role === 'manager')) return ws.panes.find((p) => p.id === paneID)?.role === 'manager'
    return !ws.panes.some((p) => {
      const status = this.terminals.get(p.id)?.status
      return status === 'working' || status === 'attention'
    })
  }

  /** Som (no máximo um a cada 3s) e, com o Duo em segundo plano, notificação do sistema. */
  private teamFinished(paneID: string): void {
    const ws = this.workspaces.workspaceContaining(paneID)
    const pane = ws?.panes.find((p) => p.id === paneID)
    if (!ws || !pane) return
    const event: TeamDoneEvent = {
      workspaceID: ws.id,
      workspaceName: ws.name,
      paneID,
      paneName: pane.name,
      manager: pane.role === 'manager',
    }
    this.host.remoteTeamDone?.(event)
    this.alertTeamDone(event)
  }

  /**
   * Som (no máximo um a cada 3s) e, com o Duo em segundo plano, notificação do sistema, pelas
   * preferências deste Duo. Vale para equipes locais e para as de um anfitrião remoto.
   */
  alertTeamDone(event: TeamDoneEvent): void {
    const prefs = this.workspaces.noticePrefs
    const active = this.host.isAppActive()
    if (prefs.sound && !(prefs.soundOnlyInBackground && active) && Date.now() - this.lastSound >= Cockpit.soundGapMs) {
      this.lastSound = Date.now()
      this.host.playSound(prefs.soundChoice, prefs.volume)
    }
    if (!active && prefs.background) {
      const who = event.manager ? `${event.paneName} (gerente) encerrou o turno` : 'todos os painéis pararam'
      this.host.systemNotify(`${event.workspaceName} terminou`, who, event.paneID, `team-done-${event.workspaceID}`)
    }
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
          if (pane.role) who += ` (${this.roles.role(pane.role).short})`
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
