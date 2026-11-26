// Modo anfitrião do Duo remoto: servidor WebSocket com TLS que publica os painéis deste Duo
// para clientes pareados. Desligado por padrão. Ver docs/remoto.md.
//
// Segurança: aceitar um cliente equivale a deixá-lo executar código nesta máquina.
// - Só escuta no endereço escolhido nos Ajustes (nunca 0.0.0.0 sem o usuário escolher).
// - Pareamento com código de 6 dígitos, de uso único, válido por 5 minutos, com limite de
//   tentativas (o código cai depois de 5 erros) e espera crescente por IP.
// - Token de dispositivo de 256 bits; aqui fica só o SHA-256 dele. Verificado em toda conexão.
// - Nenhum token ou código vai para log.
// - Só a lista fechada de REMOTE_METHODS é aceita; /mcp, /hook e /dev ficam na ponte local
//   (127.0.0.1), que não tem relação com este servidor.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { type Server, createServer } from 'node:https'
import { hostname, networkInterfaces } from 'node:os'
import { WebSocket, WebSocketServer } from 'ws'
import { writeJSON } from '@shared/roles'
import {
  type ClientMessage,
  DEFAULT_REMOTE_PORT,
  type HostConfigPatch,
  type HostInterface,
  type HostMessage,
  type HostStatus,
  REMOTE_METHODS,
  REMOTE_PATH,
  REMOTE_PROTOCOL,
  type RemoteMethod,
  type RemoteSnapshot,
} from '@shared/remote'
import type { NoticeEvent, OpenTeamRequest, TeamDoneEvent } from '@shared/types'
import type { Cockpit } from '../cockpit'
import { Paths } from '../paths'
import { type HostCert, loadOrCreateCert } from './cert'
import { listDir } from './fsList'

interface DeviceRecord {
  id: string
  name: string
  /** SHA-256 (hex) do token. */
  tokenHash: string
  createdAt: string
  lastSeen?: string
}

interface HostConfig {
  hostID: string
  enabled: boolean
  address?: string
  port: number
  name: string
  devices: DeviceRecord[]
}

interface Conn {
  ws: WebSocket
  ip: string
  /** Uma conexão autenticada. `source` identifica esta tela na regra de tamanho. */
  deviceID?: string
  source: string
  alive: boolean
}

const PAIRING_MS = 5 * 60_000
const MAX_PAIR_FAILURES = 5
const HELLO_TIMEOUT_MS = 10_000
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Interfaces onde dá para escutar: loopback, LAN, Tailscale (100.64.0.0/10) e "todas". */
export function hostInterfaces(): HostInterface[] {
  const out: HostInterface[] = [{ address: '127.0.0.1', kind: 'loopback', label: 'só esta máquina' }]
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const info of list ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue
      const [a, b] = info.address.split('.').map(Number)
      const tailscale = a === 100 && b >= 64 && b <= 127
      out.push({ address: info.address, kind: tailscale ? 'tailscale' : 'lan', label: name })
    }
  }
  out.push({ address: '0.0.0.0', kind: 'all', label: 'todas as interfaces' })
  return out
}

export class RemoteHost {
  private config: HostConfig
  private cert?: HostCert
  private server?: Server
  private wss?: WebSocketServer
  private conns = new Set<Conn>()
  private pairing?: { code: string; expiresAt: number; failures: number }
  /** Espera por IP depois de erros de pareamento. */
  private blocked = new Map<string, { failures: number; until: number }>()
  private listening = false
  private error?: string
  private stateTimer?: NodeJS.Timeout
  private heartbeat?: NodeJS.Timeout

  constructor(
    private readonly cockpit: Cockpit,
    private readonly onChange: () => void,
  ) {
    let saved: Partial<HostConfig> = {}
    try {
      saved = JSON.parse(readFileSync(Paths.hostFile, 'utf8'))
    } catch {
      // primeira vez
    }
    this.config = {
      hostID: typeof saved.hostID === 'string' ? saved.hostID : randomUUID().toUpperCase(),
      enabled: saved.enabled === true,
      address: typeof saved.address === 'string' ? saved.address : undefined,
      port: Number.isInteger(saved.port) ? saved.port! : DEFAULT_REMOTE_PORT,
      name: typeof saved.name === 'string' && saved.name.trim() ? saved.name : hostname().replace(/\.local$/, ''),
      devices: Array.isArray(saved.devices) ? saved.devices.filter((d) => d && typeof d.tokenHash === 'string') : [],
    }
  }

  get hostID(): string {
    return this.config.hostID
  }

  status(): HostStatus {
    const connected = new Set([...this.conns].map((c) => c.deviceID).filter(Boolean))
    return {
      enabled: this.config.enabled,
      address: this.config.address,
      port: this.config.port,
      name: this.config.name,
      listening: this.listening,
      error: this.error,
      fingerprint: this.cert?.fingerprint,
      pairing:
        this.pairing && this.pairing.expiresAt > Date.now()
          ? { code: this.pairing.code, expiresAt: new Date(this.pairing.expiresAt).toISOString() }
          : undefined,
      devices: this.config.devices.map((d) => ({
        id: d.id,
        name: d.name,
        createdAt: d.createdAt,
        lastSeen: d.lastSeen,
        connected: connected.has(d.id),
      })),
    }
  }

  private save(): void {
    try {
      writeJSON(Paths.hostFile, this.config)
    } catch (error) {
      console.error('Duo: falha ao salvar host.json:', error)
    }
  }

  /** Liga se estiver habilitado nos Ajustes (chamado ao abrir o app). */
  async start(): Promise<void> {
    if (this.config.enabled && this.config.address) await this.listen()
  }

  async setConfig(patch: HostConfigPatch): Promise<void> {
    const before = { ...this.config }
    if (typeof patch.name === 'string' && patch.name.trim()) this.config.name = patch.name.trim().slice(0, 60)
    if (typeof patch.address === 'string' && hostInterfaces().some((i) => i.address === patch.address)) {
      this.config.address = patch.address
    }
    if (Number.isInteger(patch.port) && patch.port! >= 1024 && patch.port! <= 65535) this.config.port = patch.port!
    if (typeof patch.enabled === 'boolean') this.config.enabled = patch.enabled
    this.save()
    const needsRestart =
      before.enabled !== this.config.enabled || before.address !== this.config.address || before.port !== this.config.port
    if (needsRestart) {
      await this.stop()
      if (this.config.enabled) {
        if (!this.config.address) this.error = 'Escolha a interface onde o Duo vai escutar.'
        else await this.listen()
      }
    } else if (before.name !== this.config.name) {
      this.scheduleState()
    }
    this.onChange()
  }

  private async listen(): Promise<void> {
    this.error = undefined
    try {
      this.cert = await loadOrCreateCert(Paths.hostKeyFile, Paths.hostCertFile, this.config.name)
      const server = createServer({ key: this.cert.key, cert: this.cert.cert, minVersion: 'TLSv1.2' }, (_req, res) => {
        res.writeHead(404).end()
      })
      const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20 })
      server.on('upgrade', (req, socket, head) => {
        if (req.url !== REMOTE_PATH) {
          socket.destroy()
          return
        }
        wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, req.socket.remoteAddress ?? '?'))
      })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(this.config.port, this.config.address, () => resolve())
      })
      server.on('error', (error) => {
        this.error = String(error)
        this.onChange()
      })
      this.server = server
      this.wss = wss
      this.listening = true
      this.heartbeat = setInterval(() => this.beat(), 20_000)
    } catch (error) {
      this.error = `Não consegui escutar em ${this.config.address}:${this.config.port}: ${(error as Error).message}`
      this.listening = false
    }
    this.onChange()
  }

  async stop(): Promise<void> {
    clearInterval(this.heartbeat)
    for (const c of this.conns) c.ws.terminate()
    this.conns.clear()
    this.wss?.close()
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()))
    this.server = undefined
    this.wss = undefined
    this.listening = false
    this.pairing = undefined
  }

  private beat(): void {
    for (const c of this.conns) {
      if (!c.alive) {
        c.ws.terminate()
        continue
      }
      c.alive = false
      c.ws.ping()
    }
  }

  // MARK: Pareamento e dispositivos

  /** Abre o pareamento: código novo de 6 dígitos, de uso único, por 5 minutos. */
  startPairing(): { code: string; expiresAt: string } | undefined {
    if (!this.listening) return undefined
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    this.pairing = { code, expiresAt: Date.now() + PAIRING_MS, failures: 0 }
    setTimeout(() => this.onChange(), PAIRING_MS + 100)
    this.onChange()
    return { code, expiresAt: new Date(this.pairing.expiresAt).toISOString() }
  }

  cancelPairing(): void {
    this.pairing = undefined
    this.onChange()
  }

  /** Tira o dispositivo da lista e derruba as conexões dele. */
  revoke(deviceID: string): void {
    this.config.devices = this.config.devices.filter((d) => d.id !== deviceID)
    this.save()
    for (const c of this.conns) {
      if (c.deviceID === deviceID) {
        this.send(c, { t: 'bye', reason: 'Este dispositivo foi removido no anfitrião.' })
        c.ws.close()
      }
    }
    this.onChange()
  }

  private tooManyFailures(ip: string): boolean {
    const b = this.blocked.get(ip)
    return !!b && b.until > Date.now()
  }

  private failPairing(c: Conn, reason: string): void {
    const b = this.blocked.get(c.ip) ?? { failures: 0, until: 0 }
    b.failures++
    // Espera crescente: 2s, 4s, 8s… até 5 min.
    b.until = Date.now() + Math.min(2 ** b.failures * 1000, 300_000)
    this.blocked.set(c.ip, b)
    if (this.pairing && ++this.pairing.failures >= MAX_PAIR_FAILURES) {
      this.pairing = undefined
      reason = 'Muitas tentativas: gere um código novo no anfitrião.'
      this.onChange()
    }
    this.send(c, { t: 'bye', reason })
    c.ws.close()
  }

  // MARK: Conexões

  private accept(ws: WebSocket, ip: string): void {
    const conn: Conn = { ws, ip, source: `remote:${randomUUID()}`, alive: true }
    this.conns.add(conn)
    const timer = setTimeout(() => {
      if (!conn.deviceID) ws.close()
    }, HELLO_TIMEOUT_MS)
    ws.on('pong', () => (conn.alive = true))
    ws.on('message', (raw, isBinary) => {
      if (isBinary) return
      let msg: ClientMessage
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (!conn.deviceID) this.authenticate(conn, msg)
      else void this.handle(conn, msg)
    })
    ws.on('close', () => {
      clearTimeout(timer)
      this.conns.delete(conn)
      for (const term of this.cockpit.terminals.values()) term.dropSource(conn.source)
      if (conn.deviceID) this.onChange()
    })
    ws.on('error', () => ws.terminate())
  }

  private authenticate(c: Conn, msg: ClientMessage): void {
    if (msg.t === 'hello' && typeof msg.token === 'string') {
      const hash = sha256(msg.token)
      const device = this.config.devices.find((d) => sameSecret(d.tokenHash, hash))
      if (!device) {
        this.send(c, { t: 'bye', reason: 'Dispositivo não reconhecido: pareie de novo.' })
        c.ws.close()
        return
      }
      this.admit(c, device, String(msg.deviceName ?? ''))
      return
    }
    if (msg.t === 'pair' && typeof msg.code === 'string') {
      if (this.tooManyFailures(c.ip)) {
        this.send(c, { t: 'bye', reason: 'Espere alguns segundos e tente de novo.' })
        c.ws.close()
        return
      }
      const p = this.pairing
      if (!p || p.expiresAt < Date.now()) {
        this.failPairing(c, 'Nenhum código ativo: gere um código no anfitrião.')
        return
      }
      if (!sameSecret(p.code, msg.code.trim())) {
        this.failPairing(c, 'Código errado.')
        return
      }
      this.pairing = undefined
      this.blocked.delete(c.ip)
      const token = randomBytes(32).toString('base64url')
      const device: DeviceRecord = {
        id: randomUUID().toUpperCase(),
        name: String(msg.deviceName ?? '').trim().slice(0, 60) || 'Dispositivo',
        tokenHash: sha256(token),
        createdAt: new Date().toISOString(),
      }
      this.config.devices.push(device)
      this.save()
      this.send(c, { t: 'paired', token, deviceID: device.id, hostID: this.config.hostID, hostName: this.config.name })
      this.admit(c, device, device.name)
      return
    }
    c.ws.close()
  }

  private admit(c: Conn, device: DeviceRecord, name: string): void {
    c.deviceID = device.id
    if (name.trim()) device.name = name.trim().slice(0, 60)
    device.lastSeen = new Date().toISOString()
    this.save()
    this.send(c, { t: 'welcome', deviceID: device.id, protocol: REMOTE_PROTOCOL })
    this.send(c, { t: 'state', s: this.snapshot() })
    this.send(c, { t: 'catalog', c: this.cockpit.catalog() })
    this.onChange()
  }

  private send(c: Conn, msg: HostMessage): void {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg))
  }

  private broadcast(msg: HostMessage): void {
    const data = JSON.stringify(msg)
    for (const c of this.conns) if (c.deviceID && c.ws.readyState === WebSocket.OPEN) c.ws.send(data)
  }

  // MARK: Estado e eventos

  /** Estado deste Duo para os clientes, sem painéis do claude.ai e sem o prompt dos papéis. */
  snapshot(): RemoteSnapshot {
    const state = this.cockpit.state()
    const workspaces = state.workspaces.map((ws) => ({
      ...ws,
      panes: ws.panes
        .filter((p) => p.kind === 'claude')
        .map(({ systemPrompt: _s, claudeTranscriptPath: _t, ...p }) => p),
    }))
    return {
      hostID: this.config.hostID,
      hostName: this.config.name,
      version: state.version,
      workspaces,
      runtime: state.runtime,
      accounts: state.accounts.map((a) => ({ id: a.id, name: a.name, colorHex: a.colorHex })),
    }
  }

  /** O estado mudou: manda para os clientes (agrupado). */
  scheduleState(): void {
    if (!this.hasClients() || this.stateTimer) return
    this.stateTimer = setTimeout(() => {
      this.stateTimer = undefined
      this.broadcast({ t: 'state', s: this.snapshot() })
    }, 50)
  }

  hasClients(): boolean {
    for (const c of this.conns) if (c.deviceID) return true
    return false
  }

  /** Papéis, equipes ou layouts mudaram (evento próprio: não vai em todo `state`). */
  catalogChanged(): void {
    if (this.hasClients()) this.broadcast({ t: 'catalog', c: this.cockpit.catalog() })
  }

  ptyOut(paneID: string, data: string): void {
    if (this.hasClients()) this.broadcast({ t: 'out', p: paneID, d: data })
  }

  notice(event: NoticeEvent): void {
    if (this.hasClients()) this.broadcast({ t: 'notice', n: event })
  }

  teamDone(event: TeamDoneEvent): void {
    if (this.hasClients()) this.broadcast({ t: 'teamDone', e: event })
  }

  // MARK: Pedidos

  private async handle(c: Conn, msg: ClientMessage): Promise<void> {
    switch (msg.t) {
      case 'in':
        if (typeof msg.p === 'string' && typeof msg.d === 'string') this.cockpit.terminals.get(msg.p)?.input(msg.d, c.source)
        return
      case 'size':
        if (typeof msg.p === 'string') this.cockpit.terminals.get(msg.p)?.setSize(c.source, msg.cols, msg.rows)
        return
      case 'ping':
        this.send(c, { t: 'pong' })
        return
      case 'req': {
        const id = Number(msg.id)
        if (!REMOTE_METHODS.includes(msg.m) || !Array.isArray(msg.a)) {
          this.send(c, { t: 'res', id, ok: false, e: 'Pedido desconhecido.' })
          return
        }
        try {
          const r = await this.call(msg.m, msg.a)
          this.send(c, { t: 'res', id, ok: true, r })
        } catch (error) {
          this.send(c, { t: 'res', id, ok: false, e: (error as Error).message })
        }
        return
      }
    }
  }

  private async call(m: RemoteMethod, a: unknown[]): Promise<unknown> {
    const cp = this.cockpit
    const str = (i: number) => {
      if (typeof a[i] !== 'string') throw new Error('Argumento inválido.')
      return a[i] as string
    }
    switch (m) {
      case 'openTeam': {
        const req = a[0] as OpenTeamRequest
        if (!req || typeof req.directory !== 'string' || !Array.isArray(req.slots)) throw new Error('Pedido inválido.')
        if (!statSync(req.directory, { throwIfNoEntry: false })?.isDirectory()) throw new Error('A pasta não existe no anfitrião.')
        return cp.openTeam({ ...req, workspaceID: req.workspaceID, slots: req.slots.slice(0, 12) }, false)
      }
      case 'newMember':
        return cp.newMember({ workspaceID: str(0), otherAccount: a[1] === true, focusedPaneID: a[2] as string | undefined })
      case 'chooseRole':
        return cp.chooseRole(str(0), a[1] === null ? null : str(1))
      case 'addPane':
        cp.addPane('claude', a[1] as string | undefined, str(0))
        return
      case 'closePane':
        return cp.closePane(str(0), false)
      case 'restartPane':
        return cp.restartPane(str(0), a[1] === true)
      case 'closeWorkspace':
        return cp.closeWorkspace(str(0), false)
      case 'layoutApply':
        return cp.applyTemplate(str(0), str(1))
      case 'layoutBalance':
        return cp.balanceZones(str(0))
      case 'layoutRemoveEmpty':
        return cp.removeEmptyZones(str(0))
      case 'layoutSetZones':
        return cp.setZones(str(0), a[1])
      case 'paneMoveToZone':
        return cp.movePaneToZone(str(0), str(1))
      case 'paneMoveToNewZone': {
        const edge = str(1)
        if (!['left', 'right', 'top', 'bottom'].includes(edge)) throw new Error('Borda inválida.')
        return cp.movePaneToNewZone(str(0), edge as 'left', str(2))
      }
      case 'paneSwap':
        return cp.swapPanes(str(0), str(1))
      case 'layoutSave':
        return cp.saveLayout(str(0), str(1))
      case 'layoutRemove':
        return cp.removeLayout(str(0))
      case 'listDir':
        return listDir(typeof a[0] === 'string' ? a[0] : undefined)
      case 'ptyScreen':
        return cp.terminals.get(str(0))?.snapshot() ?? ''
    }
  }
}
