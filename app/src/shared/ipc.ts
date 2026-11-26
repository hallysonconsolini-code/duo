import type { Role, RoleID } from './roles'
import type { TeamSlot, TeamTemplate } from './teams'
import type { Edge } from './layout'
import type { SwiftImportResult, SwiftImportSummary } from './swiftImport'
import type { HostConfigPatch, HostInterface, RemoteDirListing, RemoteProbe } from './remote'
import type { Account, AppState, NoticeEvent, NoticePrefs, SplitNode, Catalog, NewMemberRequest, OpenTeamRequest } from './types'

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
  notice: 'duo:notice',
  playSound: 'duo:play-sound',
  reveal: 'duo:reveal',
  setNoticePrefs: 'duo:set-notice-prefs',
  addWebPane: 'duo:add-web-pane',
  clearWebData: 'duo:clear-web-data',
  checkForUpdates: 'duo:check-for-updates',
  installUpdate: 'duo:install-update',
  getNoticePrefs: 'duo:get-notice-prefs',
  swiftImportSummary: 'duo:swift-import-summary',
  swiftImportApply: 'duo:swift-import-apply',
  swiftImportDismiss: 'duo:swift-import-dismiss',
  hostInterfaces: 'duo:host-interfaces',
  hostSetConfig: 'duo:host-set-config',
  hostStartPairing: 'duo:host-start-pairing',
  hostCancelPairing: 'duo:host-cancel-pairing',
  hostRevoke: 'duo:host-revoke',
  remoteProbe: 'duo:remote-probe',
  remotePair: 'duo:remote-pair',
  remoteRemove: 'duo:remote-remove',
  remoteReconnect: 'duo:remote-reconnect',
  remoteListDir: 'duo:remote-list-dir',
  remoteOpenTeam: 'duo:remote-open-team',
  remoteCatalog: 'duo:remote-catalog',
  remoteCatalogChanged: 'duo:remote-catalog-changed',
  openConfigDir: 'duo:open-config-dir',
  clipboardRead: 'duo:clipboard-read',
  clipboardWrite: 'duo:clipboard-write',
  clipboardOnlyImage: 'duo:clipboard-only-image',
} as const

/** Pedidos do menu do app para a interface. */
export type UICommand = 'saveLayout' | 'openLayoutPicker' | 'toggleZoom' | 'swiftImport'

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

  // Avisos
  /** Aviso de "painel terminou" (não mostrar o do painel em foco com a janela ativa). */
  onNotice(cb: (event: NoticeEvent) => void): () => void
  /** O main pede para tocar o som de "equipe terminou" (regra e intervalo já aplicados). */
  onPlaySound(cb: (id: string, volume: number) => void): () => void
  /** Ir até um painel (clique na notificação do sistema). */
  onReveal(cb: (paneID: string) => void): () => void
  /** Preferências dos avisos (também vêm em AppState.noticePrefs). */
  getNoticePrefs(): Promise<NoticePrefs>
  /** Muda preferências dos avisos; o estado novo chega por onState. */
  setNoticePrefs(patch: Partial<NoticePrefs>): Promise<void>

  // Contas
  /** Abre a pasta de login da conta (CLAUDE_CONFIG_DIR, ou ~/.claude) no Explorer/Finder. */
  openConfigDir(accountID: string): Promise<void>
  /** Pasta do usuário, para abreviar caminhos com ~. */
  homeDir: string

  // claude.ai
  /** Abre (ou vai até) o claude.ai da conta. Devolve o id do painel. */
  addWebPane(workspaceID: string, accountID: string): Promise<string | undefined>
  /** Apaga cookies e dados do claude.ai da conta (logout do web). */
  clearWebData(accountID: string): Promise<void>

  // Entrada
  /** Caminho no disco de um arquivo solto no painel. */
  pathForFile(file: File): string
  clipboardReadText(): Promise<string>
  clipboardWriteText(text: string): Promise<void>
  /** A área de transferência tem imagem e nenhum texto (o Claude Code lê a imagem sozinho). */
  clipboardHasOnlyImage(): Promise<boolean>

  // Importação do Duo Swift (Mac). AppState.offerSwiftImport diz quando oferecer.
  /** O que seria importado; undefined = não há Duo Swift. Também pelo menu Arquivo. */
  swiftImportSummary(): Promise<SwiftImportSummary | undefined>
  /** Importa (sem duplicar) e sobe os painéis com a retomada das conversas. */
  swiftImportApply(): Promise<SwiftImportResult>
  /** Não importar agora (não oferece de novo ao abrir; continua no menu). */
  swiftImportDismiss(): Promise<void>

  // Duo remoto: anfitrião (o estado vem em AppState.host)
  /** Interfaces onde o anfitrião pode escutar (loopback, LAN, Tailscale, todas). */
  hostInterfaces(): Promise<HostInterface[]>
  /** Liga/desliga e escolhe endereço, porta e nome. Ligar sem endereço dá erro no estado. */
  hostSetConfig(patch: HostConfigPatch): Promise<void>
  /** Código de 6 dígitos por 5 minutos (também em AppState.host.pairing). */
  hostStartPairing(): Promise<{ code: string; expiresAt: string } | undefined>
  hostCancelPairing(): Promise<void>
  /** Remove um dispositivo pareado e derruba a conexão dele. */
  hostRevoke(deviceID: string): Promise<void>

  // Duo remoto: cliente (anfitriões em AppState.remotes; workspaces deles em AppState.workspaces com `remote`)
  /** Lê a impressão digital do anfitrião para o usuário conferir antes de parear. */
  remoteProbe(address: string): Promise<RemoteProbe>
  /** Pareia com o código; só segue se o certificado for o `fingerprint` conferido. Devolve o hostID. */
  remotePair(address: string, code: string, fingerprint: string): Promise<string>
  remoteRemove(hostID: string): Promise<void>
  remoteReconnect(hostID: string): Promise<void>
  /** Navegador de pastas do anfitrião. Sem `path`, começa na pasta do usuário de lá. */
  remoteListDir(hostID: string, path?: string): Promise<RemoteDirListing>
  /** Abre equipe numa pasta do anfitrião (contas e papéis são os de lá: ver remoteCatalog). */
  remoteOpenTeam(hostID: string, request: OpenTeamRequest): Promise<string | undefined>
  /** Papéis, equipes e layouts do anfitrião (o último recebido). */
  remoteCatalog(hostID: string): Promise<Catalog | undefined>
  /** O catálogo de um anfitrião mudou (chega logo depois de conectar e a cada mudança lá). */
  onRemoteCatalog(cb: (hostID: string, catalog: Catalog) => void): () => void

  // Atualização
  /** Procura versão nova; `interactive` mostra o resultado em diálogo. */
  checkForUpdates(interactive: boolean): Promise<void>
  /** Pergunta e instala a versão encontrada (AppState.update). */
  installUpdate(): Promise<void>
}
