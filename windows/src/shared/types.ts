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
  title: string
  actualModel?: string
  requestedModel?: string
}

export interface AppState {
  accounts: Account[]
  workspaces: Workspace[]
  selectedID?: string
  runtime: Record<string, PaneRuntime>
  ready: boolean
}

export function nextPaneName(ws: Workspace): string {
  const used = new Set(ws.panes.map((p) => p.name))
  let n = 1
  while (used.has(`p${n}`)) n++
  return `p${n}`
}

export function zoneIDs(node: SplitNode): string[] {
  return 'zone' in node ? [node.zone] : node.children.flatMap(zoneIDs)
}
