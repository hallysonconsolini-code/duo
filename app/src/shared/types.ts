import type { Role, RoleID } from './roles'
import type { TeamSlot, TeamTemplate } from './teams'
import type { ZoneTemplate } from './layout'

// Modelo de dados do Duo, compatível com o JSON do app Mac (Models.swift / Workspace.swift).
// Os ids são UUIDs em texto, em maiúsculas como no Swift.

export type PaneKind = 'claude' | 'web'

export type PaneStatus = 'starting' | 'idle' | 'working' | 'attention' | 'exited'

export const statusLabel: Record<PaneStatus, string> = {
  starting: 'iniciando',
  idle: 'pronto',
  working: 'trabalhando',
  attention: 'aguardando você',
  exited: 'encerrado',
}

/** Uma conta do Claude, com o próprio CLAUDE_CONFIG_DIR. */
export interface Account {
  id: string
  name: string
  colorHex: string
  /** true = usa o ~/.claude padrão; false = diretório isolado com login próprio. */
  usesDefaultClaudeConfig: boolean
  webStoreID: string
  /**
   * Pasta de login fora da pasta de dados do Duo Next (conta importada do Duo Swift: o login
   * continua em ~/Library/Application Support/Duo/Accounts/<id>/claude). Sem ela, vale a padrão.
   */
  claudeConfigPath?: string
}

export const accountPalette = ['#F59E0B', '#0EA5E9', '#A78BFA', '#34D399', '#F472B6', '#FB923C']

/** Árvore de zonas (SplitLayout.swift). A Fase 1 só usa uma zona; o formato fica reservado. */
export type SplitNode =
  | { zone: string }
  | { axis: 'horizontal' | 'vertical'; children: SplitNode[]; fractions: number[] }

export interface PaneSpec {
  id: string
  kind: PaneKind
  /** Nome curto e estável dentro do workspace ("p1", "p2"...), usado pelas ferramentas MCP. */
  name: string
  accountID: string
  directory: string
  claudeSessionID?: string
  claudeTranscriptPath?: string
  /** Papel na equipe (id do papel). */
  role?: string
  /** Alias passado em --model. */
  model?: string
  /** Valor passado em --effort. */
  effort?: string
  /** Instruções do papel, passadas por --append-system-prompt(-file). */
  systemPrompt?: string
  branch?: string
  awaitingRole?: boolean
  /** Zona do workspace onde o painel fica. */
  zone?: string
}

export interface Workspace {
  /** Só no cliente: workspace de outra máquina (Duo remoto). */
  remote?: import('./remote').RemoteTag
  id: string
  name: string
  directory: string
  panes: PaneSpec[]
  /** Zonas de encaixe. Ausente = uma zona só, com o id do próprio workspace. */
  zones?: SplitNode
}

/** Estado vivo de um painel Claude Code, mandado ao renderer. */
export interface PaneRuntime {
  status: PaneStatus
  /** Tamanho real do PTY (regra de tamanho com várias telas: ver docs/remoto.md). */
  cols: number
  rows: number
  title: string
  /** Modelo pedido (alias em --model). */
  requestedModel?: string
  /** Id do modelo da última resposta, lido do transcript (ex.: claude-sonnet-5-5). */
  actualModel?: string
  /** true quando a conta está rodando outro modelo que não o pedido. */
  modelMismatch: boolean
  /** "pediu opus · rodando sonnet 5.5", só quando modelMismatch. */
  modelWarning?: string
}

/** Conta com a pasta de login resolvida (CLAUDE_CONFIG_DIR, ou ~/.claude). */
export interface AccountInfo extends Account {
  configDir: string
}

/** Preferências dos avisos (NoticePrefs do Mac), salvas no prefs.json. */
export interface NoticePrefs {
  /** Aviso no app a cada painel que termina. */
  enabled: boolean
  /** Notificação do sistema, com o Duo em segundo plano, quando a equipe de um workspace termina. */
  background: boolean
  /** Som quando a equipe de um workspace termina. */
  sound: boolean
  /** Id do som (TEAM_SOUNDS do notices/sounds.ts). */
  soundChoice: string
  /** Volume de 0 a 1. */
  volume: number
  /** Só toca o som com o Duo em segundo plano. */
  soundOnlyInBackground: boolean
}

export const DEFAULT_NOTICE_PREFS: NoticePrefs = {
  enabled: true,
  background: true,
  sound: true,
  soundChoice: 'soft-electronic',
  volume: 0.3,
  soundOnlyInBackground: true,
}

/** Aviso de "painel terminou" mandado pelo main (o renderer decide se mostra). */
export interface NoticeEvent {
  paneID: string
  workspaceID: string
  paneName: string
  /** Nome curto do papel; vazio sem papel. */
  detail: string
  colorHex: string
  workspaceName: string
}

/** A equipe de um workspace terminou (gerente encerrou o turno, ou todos pararam). */
export interface TeamDoneEvent {
  workspaceID: string
  workspaceName: string
  paneID: string
  paneName: string
  manager: boolean
}

/** Atualização disponível (electron-updater). */
export interface UpdateInfo {
  version: string
  /** Baixando ou instalando. */
  busy: boolean
}

export interface AppState {
  /** Versão do app. */
  version: string
  /** Mac, primeira abertura: há dados do Duo Swift para importar (ver swiftImportSummary). */
  offerSwiftImport: boolean
  /** Versão nova encontrada, quando houver. */
  update?: UpdateInfo
  noticePrefs: NoticePrefs
  accounts: AccountInfo[]
  workspaces: Workspace[]
  selectedID?: string
  /** Barra lateral visível (lembrada entre aberturas). */
  sidebarVisible: boolean
  /** Contas dos anfitriões conectados (para nome e cor dos painéis remotos). */
  remoteAccounts: { id: string; name: string; colorHex: string; hostID: string }[]
  /** Modo anfitrião deste Duo. */
  host: import('./remote').HostStatus
  /** Anfitriões salvos neste Duo (modo cliente). */
  remotes: import('./remote').RemoteHostStatus[]
  runtime: Record<string, PaneRuntime>
  ready: boolean
}

export function nextPaneName(ws: Workspace): string {
  const used = new Set(ws.panes.map((p) => p.name))
  let n = 1
  while (used.has(`p${n}`)) n++
  return `p${n}`
}


/** claude-sonnet-5-5 → "sonnet 5.5" (TerminalModelChip.family do Mac). */
export function modelFamily(id: string): string {
  const parts = id.split('-').slice(1)
  const name = parts[0]
  if (!name) return id
  const version: string[] = []
  for (const p of parts.slice(1)) {
    if (!/^\d{1,2}$/.test(p)) break
    version.push(p)
  }
  return version.length ? `${name} ${version.join('.')}` : name
}

/** Papel como a interface precisa: com as marcas do store. */
export interface RoleInfo extends Role {
  builtIn: boolean
  /** Papel do Duo com edição salva (mostra "Restaurar padrão"). */
  edited: boolean
}

/** Papéis, equipes e última conta por papel. Muda pouco: vai num evento separado do estado. */
export interface Catalog {
  /** Papéis para escolher, na ordem (os 5 do Duo, depois os customizados não arquivados). */
  roles: RoleInfo[]
  /** Papéis arquivados ainda usados por algum painel (para mostrar nome e cor). */
  archivedInUse: RoleInfo[]
  /** Equipes prontas e salvas. */
  teams: TeamTemplate[]
  /** Última conta escolhida para cada papel. */
  lastAccounts: Record<RoleID, string>
  /** Modelos de zonas: os prontos e os salvos pelo usuário. */
  layouts: LayoutInfo[]
}

export interface LayoutInfo extends ZoneTemplate {
  builtIn: boolean
}

/**
 * Abrir uma equipe numa pasta. Se a pasta (ou `workspaceID`) já for um workspace aberto,
 * a equipe entra nele. `slots` vazio = um painel só, sem papel, na conta `singleAccountID`.
 */
export interface OpenTeamRequest {
  directory: string
  workspaceID?: string
  slots: TeamSlot[]
  singleAccountID?: string
}

/** Novo membro com a equipe rodando (⌘T / ⌘⇧T no Mac): o painel pede o papel antes de iniciar. */
export interface NewMemberRequest {
  workspaceID: string
  /** Painel em foco: a conta sai dele. */
  focusedPaneID?: string
  /** true = a conta seguinte à do painel em foco (⌘⇧T). */
  otherAccount?: boolean
}

/** O que o Cockpit sabe sozinho; o resto do AppState (remoto, atualização) entra no index. */
export type LocalState = Omit<AppState, 'host' | 'remotes' | 'remoteAccounts' | 'update'>
