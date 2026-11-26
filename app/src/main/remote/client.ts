// Modo cliente do Duo remoto: conexões com anfitriões pareados. Os workspaces deles entram no
// AppState deste Duo marcados com `remote`, e as operações sobre eles viram pedidos pela rede.
// Ver docs/remoto.md.
//
// Segurança: o certificado do anfitrião é fixado no pareamento (SHA-256). Em toda conexão a
// impressão digital é conferida antes de mandar o token; diferente = não manda e não reconecta.
// O token fica em remotes.json com permissão só do dono e nunca vai para log.
import { chmodSync, readFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { hostname } from 'node:os'
import { type TLSSocket, connect as tlsConnect } from 'node:tls'
import { WebSocket } from 'ws'
import { writeJSON } from '@shared/roles'
import {
  type ClientMessage,
  DEFAULT_REMOTE_PORT,
  type HostMessage,
  REMOTE_PATH,
  REMOTE_PROTOCOL,
  type RemoteConnectionState,
  type RemoteHostStatus,
  type RemoteMethod,
  type RemoteMethods,
  type RemoteProbe,
  type RemoteSnapshot,
} from '@shared/remote'
import type { Catalog, NoticeEvent, PaneRuntime, TeamDoneEvent, Workspace } from '@shared/types'
import { Paths } from '../paths'

interface RemoteRecord {
  hostID: string
  hostName: string
  address: string
  fingerprint: string
  token: string
}

interface Conn {
  record: RemoteRecord
  ws?: WebSocket
  connected: boolean
  state: RemoteConnectionState
  snapshot?: RemoteSnapshot
  catalog?: Catalog
  error?: string
  /** Fingerprint visto no handshake TLS desta conexão. */
  seen?: string
  pending: Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }>
  retry?: NodeJS.Timeout
  backoff: number
  /** Não reconectar (removido, token recusado ou certificado diferente). */
  stopped: boolean
}

export interface RemoteClientEvents {
  changed(): void
  ptyData(paneID: string, data: string): void
  notice(event: NoticeEvent): void
  teamDone(event: TeamDoneEvent): void
  /** O catálogo (papéis, equipes, layouts) de um anfitrião mudou. */
  catalog(hostID: string, catalog: Catalog): void
}

/** "host", "host:porta" ou "[ipv6]:porta" → host e porta. */
export function parseAddress(raw: string): { host: string; port: number } {
  const text = raw.trim().replace(/^wss?:\/\//, '').replace(/\/.*$/, '')
  const v6 = text.match(/^\[(.+)\](?::(\d+))?$/)
  if (v6) return { host: v6[1], port: Number(v6[2] ?? DEFAULT_REMOTE_PORT) }
  const [host, port] = text.split(':')
  if (!host) throw new Error('Endereço vazio.')
  const n = Number(port ?? DEFAULT_REMOTE_PORT)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('Porta inválida.')
  return { host, port: n }
}

const fmt = ({ host, port }: { host: string; port: number }) => (host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`)

export class RemoteClients {
  private conns = new Map<string, Conn>()
  private seq = 0
  readonly deviceName = hostname().replace(/\.local$/, '')

  constructor(private readonly events: RemoteClientEvents) {
    let saved: RemoteRecord[] = []
    try {
      const raw = JSON.parse(readFileSync(Paths.remotesFile, 'utf8'))
      if (Array.isArray(raw)) saved = raw.filter((r) => r && typeof r.token === 'string' && typeof r.fingerprint === 'string')
    } catch {
      // nenhum anfitrião salvo
    }
    for (const record of saved) this.conns.set(record.hostID, this.newConn(record))
  }

  private newConn(record: RemoteRecord): Conn {
    return { record, connected: false, state: 'reconnecting', pending: new Map(), backoff: 1000, stopped: false }
  }

  private save(): void {
    try {
      writeJSON(Paths.remotesFile, [...this.conns.values()].map((c) => c.record))
      chmodSync(Paths.remotesFile, 0o600)
    } catch (error) {
      console.error('Duo: falha ao salvar remotes.json:', (error as Error).message)
    }
  }

  /** Conecta a todos os anfitriões salvos (ao abrir o app). */
  start(): void {
    for (const c of this.conns.values()) this.connect(c)
  }

  stopAll(): void {
    for (const c of this.conns.values()) {
      c.stopped = true
      clearTimeout(c.retry)
      c.ws?.terminate()
    }
  }

  status(): RemoteHostStatus[] {
    return [...this.conns.values()].map((c) => ({
      hostID: c.record.hostID,
      hostName: c.snapshot?.hostName ?? c.record.hostName,
      address: c.record.address,
      fingerprint: c.record.fingerprint,
      connected: c.connected,
      state: c.state,
      error: c.error,
    }))
  }

  // MARK: Pareamento

  /** Abre só o TLS para ler a impressão digital do anfitrião (conferir com a tela dele). */
  probe(address: string): Promise<RemoteProbe> {
    const target = parseAddress(address)
    return new Promise((resolve, reject) => {
      const socket = tlsConnect({ host: target.host, port: target.port, rejectUnauthorized: false, servername: undefined })
      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error('O anfitrião não respondeu.'))
      }, 8000)
      socket.once('secureConnect', () => {
        clearTimeout(timer)
        const fingerprint = socket.getPeerCertificate().fingerprint256
        socket.end()
        if (!fingerprint) reject(new Error('O anfitrião não mandou certificado.'))
        else resolve({ address: fmt(target), fingerprint })
      })
      socket.once('error', (error) => {
        clearTimeout(timer)
        reject(new Error(`Não consegui conectar: ${error.message}`))
      })
    })
  }

  /**
   * Pareia com o código de 6 dígitos. `fingerprint` é o que o usuário conferiu no probe: a
   * conexão só segue se o certificado for esse. Devolve o id do anfitrião.
   */
  pair(address: string, code: string, fingerprint: string): Promise<string> {
    const target = fmt(parseAddress(address))
    return new Promise((resolve, reject) => {
      const ws = this.open(target)
      let seen: string | undefined
      let done = false
      const fail = (message: string) => {
        if (done) return
        done = true
        ws.terminate()
        reject(new Error(message))
      }
      ws.on('upgrade', (res: IncomingMessage) => (seen = (res.socket as TLSSocket).getPeerCertificate().fingerprint256))
      ws.on('open', () => {
        if (seen !== fingerprint) return fail('O certificado do anfitrião não é o que você conferiu.')
        this.sendRaw(ws, { t: 'pair', code: code.trim(), protocol: REMOTE_PROTOCOL, deviceName: this.deviceName })
      })
      ws.on('message', (raw) => {
        let msg: HostMessage
        try {
          msg = JSON.parse(raw.toString())
        } catch {
          return
        }
        if (msg.t === 'bye') return fail(msg.reason)
        if (msg.t !== 'paired' || done) return
        done = true
        const record: RemoteRecord = { hostID: msg.hostID, hostName: msg.hostName, address: target, fingerprint, token: msg.token }
        const old = this.conns.get(record.hostID)
        if (old) this.drop(old)
        const conn = this.newConn(record)
        this.conns.set(record.hostID, conn)
        this.save()
        // Esta mesma conexão segue como a conexão do anfitrião (welcome e state vêm em seguida).
        this.adopt(conn, ws, seen)
        resolve(record.hostID)
      })
      ws.on('error', (error) => fail(`Não consegui conectar: ${error.message}`))
      ws.on('close', () => fail('O anfitrião fechou a conexão.'))
    })
  }

  /** Esquece um anfitrião (o anfitrião continua listando o dispositivo até ser revogado lá). */
  remove(hostID: string): void {
    const c = this.conns.get(hostID)
    if (!c) return
    this.drop(c)
    this.conns.delete(hostID)
    this.save()
    this.events.changed()
  }

  /** Tenta de novo já (botão "reconectar"). */
  reconnect(hostID: string): void {
    const c = this.conns.get(hostID)
    if (!c) return
    c.stopped = false
    c.backoff = 1000
    clearTimeout(c.retry)
    c.ws?.terminate()
    this.connect(c)
  }

  private drop(c: Conn): void {
    c.stopped = true
    clearTimeout(c.retry)
    c.ws?.terminate()
    for (const p of c.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error('Desconectado.'))
    }
    c.pending.clear()
  }

  // MARK: Conexão

  private open(address: string): WebSocket {
    return new WebSocket(`wss://${address}${REMOTE_PATH}`, {
      // O certificado é autoassinado: a confiança vem da impressão digital fixada, conferida
      // antes de qualquer segredo sair daqui.
      rejectUnauthorized: false,
      handshakeTimeout: 8000,
      maxPayload: 32 << 20,
    })
  }

  private connect(c: Conn): void {
    if (c.stopped) return
    const ws = this.open(c.record.address)
    let seen: string | undefined
    ws.on('upgrade', (res: IncomingMessage) => (seen = (res.socket as TLSSocket).getPeerCertificate().fingerprint256))
    ws.on('open', () => {
      if (seen !== c.record.fingerprint) {
        c.stopped = true
        c.state = 'certChanged'
        c.error = 'O certificado do anfitrião mudou. Por segurança, pareie de novo.'
        ws.terminate()
        this.events.changed()
        return
      }
      this.sendRaw(ws, { t: 'hello', token: c.record.token, protocol: REMOTE_PROTOCOL, deviceName: this.deviceName })
    })
    this.adopt(c, ws, undefined)
  }

  /** Liga os handlers de uma conexão (nova ou vinda do pareamento). */
  private adopt(c: Conn, ws: WebSocket, seen: string | undefined): void {
    c.ws = ws
    c.seen = seen
    ws.on('message', (raw) => {
      let msg: HostMessage
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return
      }
      this.onMessage(c, msg)
    })
    ws.on('close', () => {
      if (c.ws !== ws) return
      const was = c.connected
      c.connected = false
      for (const p of c.pending.values()) {
        clearTimeout(p.timer)
        p.reject(new Error('Desconectado do anfitrião.'))
      }
      c.pending.clear()
      if (!c.stopped) {
        c.state = 'reconnecting'
        if (!c.error) c.error = 'Sem conexão; tentando de novo.'
        c.retry = setTimeout(() => this.connect(c), c.backoff)
        c.backoff = Math.min(c.backoff * 2, 30_000)
      }
      if (was || c.error) this.events.changed()
    })
    ws.on('error', (error) => {
      c.error = `Sem conexão: ${error.message}`
    })
  }

  private onMessage(c: Conn, msg: HostMessage): void {
    switch (msg.t) {
      case 'welcome':
        c.connected = true
        c.state = 'connected'
        c.error = undefined
        c.backoff = 1000
        this.events.changed()
        return
      case 'state':
        c.snapshot = msg.s
        if (msg.s.hostName !== c.record.hostName) {
          c.record.hostName = msg.s.hostName
          this.save()
        }
        this.events.changed()
        return
      case 'out':
        this.events.ptyData(msg.p, msg.d)
        return
      case 'catalog':
        c.catalog = msg.c
        this.events.catalog(c.record.hostID, msg.c)
        return
      case 'notice':
        this.events.notice(msg.n)
        return
      case 'teamDone':
        this.events.teamDone(msg.e)
        return
      case 'res': {
        const p = c.pending.get(msg.id)
        if (!p) return
        c.pending.delete(msg.id)
        clearTimeout(p.timer)
        if (msg.ok) p.resolve(msg.r)
        else p.reject(new Error(msg.e))
        return
      }
      case 'bye':
        // Token recusado ou dispositivo revogado: não adianta reconectar.
        c.stopped = true
        c.state = 'revoked'
        c.error = msg.reason
        this.events.changed()
        return
    }
  }

  private sendRaw(ws: WebSocket, msg: ClientMessage): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }

  // MARK: Uso

  /** Anfitrião dono de um workspace ou painel (undefined = local). */
  hostOf(id: string | undefined): string | undefined {
    if (!id) return undefined
    for (const c of this.conns.values()) {
      const s = c.snapshot
      if (s?.workspaces.some((w) => w.id === id || w.panes.some((p) => p.id === id))) return c.record.hostID
    }
    return undefined
  }

  request<M extends RemoteMethod>(hostID: string, m: M, ...a: Parameters<RemoteMethods[M]>): Promise<ReturnType<RemoteMethods[M]>> {
    const c = this.conns.get(hostID)
    if (!c?.ws || !c.connected) return Promise.reject(new Error('Anfitrião desconectado.'))
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        c.pending.delete(id)
        reject(new Error('O anfitrião não respondeu.'))
      }, 60_000)
      c.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.sendRaw(c.ws!, { t: 'req', id, m, a })
    })
  }

  input(paneID: string, data: string): void {
    const c = this.conns.get(this.hostOf(paneID) ?? '')
    if (c?.ws && c.connected) this.sendRaw(c.ws, { t: 'in', p: paneID, d: data })
  }

  size(paneID: string, cols: number, rows: number): void {
    const c = this.conns.get(this.hostOf(paneID) ?? '')
    if (c?.ws && c.connected) this.sendRaw(c.ws, { t: 'size', p: paneID, cols, rows })
  }

  /** Workspaces, estado vivo e contas dos anfitriões, para juntar ao AppState local. */
  merged(): { workspaces: Workspace[]; runtime: Record<string, PaneRuntime>; accounts: { id: string; name: string; colorHex: string; hostID: string }[] } {
    const workspaces: Workspace[] = []
    const runtime: Record<string, PaneRuntime> = {}
    const accounts: { id: string; name: string; colorHex: string; hostID: string }[] = []
    for (const c of this.conns.values()) {
      const s = c.snapshot
      if (!s) continue
      const tag = { hostID: s.hostID, hostName: s.hostName, connected: c.connected }
      for (const ws of s.workspaces) workspaces.push({ ...ws, remote: tag })
      Object.assign(runtime, s.runtime)
      for (const a of s.accounts) accounts.push({ ...a, hostID: s.hostID })
    }
    return { workspaces, runtime, accounts }
  }

  /** Catálogo do anfitrião (papéis, equipes, layouts), para montar equipe lá. */
  catalog(hostID: string): Catalog | undefined {
    return this.conns.get(hostID)?.catalog
  }

  /** Anfitrião que tem um modelo de layout salvo com este id. */
  hostOfLayout(templateID: string): string | undefined {
    for (const c of this.conns.values()) {
      if (c.catalog?.layouts.some((l) => l.id === templateID && !l.builtIn)) return c.record.hostID
    }
    return undefined
  }
}
