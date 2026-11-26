import type { Role, RoleID } from './roles'
import type { TeamSlot, TeamTemplate } from './teams'
import type { Edge } from './layout'
import type { Account, AppState, SplitNode, Catalog, NewMemberRequest, OpenTeamRequest } from './types'

/** Canais de IPC entre main e renderer. */
export const IPC = {
  getState: 'duo:get-state',
  state: 'duo:state',
  getCatalog: 'duo:get-catalog',
  catalog: 'duo:catalog',
  ptyData: 'duo:pty-data',
  ptyInput: 'duo:pty-input',
  ptyResize: 'duo:pty-resize',
  ptySnapshot: 'duo:pty-snapshot',
  chooseFolder: 'duo:choose-folder',
  openWorkspace: 'duo:open-workspace',
  closeWorkspace: 'duo:close-workspace',
  selectWorkspace: 'duo:select-workspace',
  addPane: 'duo:add-pane',
  closePane: 'duo:close-pane',
  restartPane: 'duo:restart-pane',
  openTeam: 'duo:open-team',
  newMember: 'duo:new-member',
  chooseRole: 'duo:choose-role',
  accountCreate: 'duo:account-create',
  accountUpdate: 'duo:account-update',
  accountRemove: 'duo:account-remove',
  roleDraft: 'duo:role-draft',
  roleCreate: 'duo:role-create',
  roleUpdate: 'duo:role-update',
  roleRestore: 'duo:role-restore',
  roleArchive: 'duo:role-archive',
  teamSave: 'duo:team-save',
  teamRemove: 'duo:team-remove',
  layoutApply: 'duo:layout-apply',
  layoutBalance: 'duo:layout-balance',
  layoutRemoveEmpty: 'duo:layout-remove-empty',
  layoutSetZones: 'duo:layout-set-zones',
  layoutSave: 'duo:layout-save',
  layoutRemove: 'duo:layout-remove',
  paneMoveToZone: 'duo:pane-move-to-zone',
  paneMoveToNewZone: 'duo:pane-move-to-new-zone',
  paneSwap: 'duo:pane-swap',
  setSidebarVisible: 'duo:set-sidebar-visible',
  uiCommand: 'duo:ui-command',
} as const

/** Pedidos do menu do app para a interface. */
export type UICommand = 'saveLayout' | 'openLayoutPicker'

/** Campos editáveis de uma conta. */
export type AccountPatch = Partial<Pick<Account, 'name' | 'colorHex' | 'usesDefaultClaudeConfig'>>

/** API exposta pelo preload em window.duo. */
export interface DuoAPI {
  platform: string
  getState(): Promise<AppState>
  onState(cb: (state: AppState) => void): () => void
  getCatalog(): Promise<Catalog>
  onCatalog(cb: (catalog: Catalog) => void): () => void

  onPtyData(cb: (paneID: string, data: string) => void): () => void
  ptyInput(paneID: string, data: string): void
  ptyResize(paneID: string, cols: number, rows: number): void
  /** Conteúdo atual do terminal (para recriar a view sem perder o histórico). */
  ptySnapshot(paneID: string): Promise<string>

  /** Seletor de pasta do projeto. undefined = cancelado. */
  chooseFolder(): Promise<string | undefined>
  /** Atalho antigo: escolhe a pasta e abre um painel sem papel. */
  openWorkspace(): Promise<void>
  closeWorkspace(id: string): Promise<void>
  selectWorkspace(id: string): Promise<void>
  addPane(workspaceID: string, accountID?: string): Promise<void>
  closePane(paneID: string): Promise<void>
  restartPane(paneID: string, resume: boolean): Promise<void>

  /** Abre uma equipe numa pasta. Devolve o id do workspace. */
  openTeam(request: OpenTeamRequest): Promise<string | undefined>
  /** Painel novo em "escolher papel". Devolve o id do painel. */
  newMember(request: NewMemberRequest): Promise<string | undefined>
  /** Conclui o "escolher papel"; null = Claude Code comum, sem papel. */
  chooseRole(paneID: string, roleID: RoleID | null): Promise<void>

  accountCreate(): Promise<Account>
  accountUpdate(id: string, patch: AccountPatch): Promise<void>
  /** Pede confirmação, fecha os painéis da conta e a remove. false = cancelado ou última conta. */
  accountRemove(id: string): Promise<boolean>

  /** Rascunho de papel novo (ainda não salvo). */
  roleDraft(): Promise<Role>
  roleCreate(role: Role): Promise<Role>
  roleUpdate(role: Role): Promise<void>
  roleRestore(id: RoleID): Promise<void>
  roleArchive(id: RoleID): Promise<void>
  teamSave(name: string, slots: TeamSlot[]): Promise<TeamTemplate>
  teamRemove(id: string): Promise<void>

  /** Aplica um modelo de zonas (pronto ou salvo) ao workspace. */
  layoutApply(workspaceID: string, templateID: string): Promise<void>
  /** Partes iguais em todas as divisões. */
  layoutBalance(workspaceID: string): Promise<void>
  layoutRemoveEmpty(workspaceID: string): Promise<void>
  /** Grava as zonas depois de arrastar uma divisória (só se forem as mesmas zonas). */
  layoutSetZones(workspaceID: string, zones: SplitNode): Promise<void>
  /** Salva a forma das zonas atuais como modelo (layouts.json). */
  layoutSave(workspaceID: string, name: string): Promise<void>
  layoutRemove(templateID: string): Promise<void>
  /** Leva o painel para outra zona (fica depois dos que já estão lá). */
  paneMoveToZone(paneID: string, zone: string): Promise<void>
  /** Cria uma zona no lado `edge` da zona `target` e põe o painel nela. */
  paneMoveToNewZone(paneID: string, edge: Edge, target: string): Promise<void>
  /** Troca dois painéis de lugar. */
  paneSwap(a: string, b: string): Promise<void>
  setSidebarVisible(visible: boolean): Promise<void>
  /** Pedidos do menu do app (ex.: salvar layout). */
  onUICommand(cb: (command: UICommand) => void): () => void
}
