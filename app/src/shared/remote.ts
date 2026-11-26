// Protocolo do Duo remoto: uma máquina anfitriã (roda os claude) e clientes que mostram e
// controlam os mesmos painéis. WebSocket sobre TLS, mensagens JSON. Ver docs/remoto.md.
import type { Edge } from './layout'
import type { Catalog, NoticeEvent, TeamDoneEvent, OpenTeamRequest, PaneRuntime, SplitNode, Workspace } from './types'

export const REMOTE_PROTOCOL = 1
export const DEFAULT_REMOTE_PORT = 47800
/** Caminho do WebSocket no anfitrião. */
export const REMOTE_PATH = '/duo/v1'

// MARK: Estado que o anfitrião publica

/** Conta do anfitrião como o cliente vê (sem a pasta de login). */
export interface RemoteAccount {
  id: string
  name: string
  colorHex: string
}

/**
 * Tudo que o cliente precisa para desenhar os painéis do anfitrião. Vai inteiro a cada mudança
 * (é pequeno); o que é volumoso e frequente (saída do terminal) vai em mensagens próprias.
 * Painéis do claude.ai não vão: cada máquina abre o seu.
 */
export interface RemoteSnapshot {
  hostID: string
  hostName: string
  version: string
  workspaces: Workspace[]
  runtime: Record<string, PaneRuntime>
  accounts: RemoteAccount[]
}

/** Entrada de pasta no navegador remoto. */
export interface RemoteDirEntry {
  name: string
  path: string
  /** Tem .git (repositório). */
  git: boolean
}

export interface RemoteDirListing {
  path: string
  /** undefined na raiz. */
  parent?: string
  /** Só pastas, em ordem alfabética, sem as ocultas. */
  entries: RemoteDirEntry[]
  /** Pastas para começar (pasta do usuário, Developer, unidades no Windows). */
  shortcuts: RemoteDirEntry[]
}

// MARK: Pedidos do cliente (lista fechada: o anfitrião recusa qualquer outro)

export interface RemoteMethods {
  openTeam(request: OpenTeamRequest): string | undefined
  newMember(workspaceID: string, otherAccount: boolean, focusedPaneID?: string): string | undefined
  chooseRole(paneID: string, roleID: string | null): void
  addPane(workspaceID: string, accountID?: string): void
  closePane(paneID: string): void
  restartPane(paneID: string, resume: boolean): void
  closeWorkspace(workspaceID: string): void
  layoutApply(workspaceID: string, templateID: string): void
  layoutBalance(workspaceID: string): void
  layoutRemoveEmpty(workspaceID: string): void
  layoutSetZones(workspaceID: string, zones: SplitNode): void
  paneMoveToZone(paneID: string, zone: string): void
  paneMoveToNewZone(paneID: string, edge: Edge, target: string): void
  paneSwap(a: string, b: string): void
  /** Salva a forma das zonas do workspace como modelo, no anfitrião. */
  layoutSave(workspaceID: string, name: string): void
  /** Apaga um modelo salvo no anfitrião. */
  layoutRemove(templateID: string): void
  listDir(path?: string): RemoteDirListing
  /** Tela atual do terminal (xterm headless do anfitrião), para começar a view. */
  ptyScreen(paneID: string): string
}

export type RemoteMethod = keyof RemoteMethods
export const REMOTE_METHODS: readonly RemoteMethod[] = [
  'openTeam', 'newMember', 'chooseRole', 'addPane', 'closePane', 'restartPane', 'closeWorkspace',
  'layoutApply', 'layoutBalance', 'layoutRemoveEmpty', 'layoutSetZones', 'paneMoveToZone',
  'paneMoveToNewZone', 'paneSwap', 'layoutSave', 'layoutRemove', 'listDir', 'ptyScreen',
]

// MARK: Mensagens

/** Cliente → anfitrião. */
export type ClientMessage =
  /** Primeira mensagem de um dispositivo já pareado. */
  | { t: 'hello'; token: string; protocol: number; deviceName: string }
  /** Primeira mensagem de um dispositivo novo: o código de 6 dígitos mostrado no anfitrião. */
  | { t: 'pair'; code: string; protocol: number; deviceName: string }
  | { t: 'req'; id: number; m: RemoteMethod; a: unknown[] }
  /** Teclas num painel. */
  | { t: 'in'; p: string; d: string }
  /** Tamanho que este cliente tem para o painel (ver a regra de tamanho). */
  | { t: 'size'; p: string; cols: number; rows: number }
  | { t: 'ping' }

/** Anfitrião → cliente. */
export type HostMessage =
  /** Pareamento aceito: guarde o token (só aparece aqui, uma vez). */
  | { t: 'paired'; token: string; deviceID: string; hostID: string; hostName: string }
  | { t: 'welcome'; deviceID: string; protocol: number }
  | { t: 'state'; s: RemoteSnapshot }
  /** Papéis, equipes e layouts do anfitrião: logo depois do welcome e a cada mudança. */
  | { t: 'catalog'; c: Catalog }
  /** Saída do terminal de um painel. */
  | { t: 'out'; p: string; d: string }
  | { t: 'res'; id: number; ok: true; r?: unknown }
  | { t: 'res'; id: number; ok: false; e: string }
  /** "Painel terminou" (o cliente aplica as preferências dele). */
  | { t: 'notice'; n: NoticeEvent }
  /** "Equipe terminou": o cliente toca o som e notifica pela regra e preferências dele. */
  | { t: 'teamDone'; e: TeamDoneEvent }
  | { t: 'pong' }
  /** Motivo antes de fechar (token revogado, código errado, limite de tentativas). */
  | { t: 'bye'; reason: string }

// MARK: Ajustes e estado local (IPC do renderer)

export type HostInterfaceKind = 'loopback' | 'lan' | 'tailscale' | 'all'

export interface HostInterface {
  address: string
  kind: HostInterfaceKind
  /** Nome da interface do sistema (en0, Ethernet, tailscale0…). */
  label: string
}

export interface PairedDevice {
  id: string
  name: string
  createdAt: string
  lastSeen?: string
  connected: boolean
}

/** Modo anfitrião: desligado por padrão. */
export interface HostStatus {
  enabled: boolean
  /** Endereço escolhido; nunca 0.0.0.0 sem o usuário escolher "todas as interfaces". */
  address?: string
  port: number
  name: string
  listening: boolean
  error?: string
  /** SHA-256 do certificado (AB:CD:…), para conferir no cliente. */
  fingerprint?: string
  /** Pareamento aberto: código de 6 dígitos válido até `expiresAt` (ISO). */
  pairing?: { code: string; expiresAt: string }
  devices: PairedDevice[]
}

export type HostConfigPatch = Partial<Pick<HostStatus, 'enabled' | 'address' | 'port' | 'name'>>

/**
 * Estado da conexão com um anfitrião:
 * - connected: conectado e autenticado;
 * - reconnecting: sem conexão, tentando de novo sozinho (rede, anfitrião desligado);
 * - revoked: o anfitrião recusou o token (dispositivo removido); não tenta de novo;
 * - certChanged: o certificado não é o fixado no pareamento; não tenta de novo (pareie de novo);
 * - error: parado por outro motivo (ver `error`).
 */
export type RemoteConnectionState = 'connected' | 'reconnecting' | 'revoked' | 'certChanged' | 'error'

/** Um anfitrião salvo neste cliente. */
export interface RemoteHostStatus {
  state: RemoteConnectionState
  hostID: string
  hostName: string
  /** host:porta */
  address: string
  fingerprint: string
  connected: boolean
  /** Última falha (rede, certificado diferente, token revogado). */
  error?: string
}

/** Resultado de sondar um endereço antes de parear. */
export interface RemoteProbe {
  address: string
  fingerprint: string
}

/** Marca dos workspaces que vêm de outra máquina (no AppState do cliente). */
export interface RemoteTag {
  hostID: string
  hostName: string
  connected: boolean
}
