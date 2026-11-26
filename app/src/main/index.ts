import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Menu, clipboard, shell, type MenuItemConstructorOptions, Notification, app, dialog, ipcMain } from 'electron'
import { effectiveConfigDir } from './stores'
import { Updater } from './updater'
import { clearWebData, cleanUserAgent, setUpWebPanes } from './web'
import { Cockpit } from './cockpit'
import { RemoteClients } from './remote/client'
import { RemoteHost, hostInterfaces } from './remote/host'
import type { HostConfigPatch } from '@shared/remote'
import { type AccountPatch, IPC, type UICommand } from '@shared/ipc'
import type { Edge } from '@shared/layout'
import type { Role } from '@shared/roles'
import type { TeamSlot } from '@shared/teams'
import type { AppState, NewMemberRequest, NoticePrefs, OpenTeamRequest, SplitNode } from '@shared/types'

let win: BrowserWindow | undefined
let stateTimer: NodeJS.Timeout | undefined
let menuTimer: NodeJS.Timeout | undefined
/** Notificações vivas por chave (referência forte: sem ela o clique se perde). */
const notifications = new Map<string, Notification>()

const cockpit = new Cockpit({
  version: app.getVersion(),
  devInput: !app.isPackaged && process.env.DUO_DEV_INPUT === '1',
  stateChanged() {
    if (stateTimer) return
    stateTimer = setTimeout(() => {
      stateTimer = undefined
      win?.webContents.send(IPC.state, fullState())
    }, 30)
    remoteHost?.scheduleState()
  },
  layoutChanged() {
    if (menuTimer) return
    menuTimer = setTimeout(() => {
      menuTimer = undefined
      buildMenu()
    }, 50)
  },
  catalogChanged() {
    win?.webContents.send(IPC.catalog, cockpit.catalog())
    remoteHost?.catalogChanged()
  },
  notice(event) {
    win?.webContents.send(IPC.notice, event)
  },
  remoteNotice(event) {
    remoteHost?.notice(event)
  },
  remoteTeamDone(event) {
    remoteHost?.teamDone(event)
  },
  playSound(id, volume) {
    win?.webContents.send(IPC.playSound, id, volume)
  },
  systemNotify(title, body, paneID, key) {
    if (!Notification.isSupported()) return
    // Uma nova com a mesma chave substitui a anterior.
    notifications.get(key)?.close()
    const n = new Notification({ title, body, silent: true })
    n.on('click', () => {
      if (win?.isMinimized()) win.restore()
      win?.show()
      win?.focus()
      win?.webContents.send(IPC.reveal, paneID)
    })
    n.on('close', () => {
      if (notifications.get(key) === n) notifications.delete(key)
    })
    notifications.set(key, n)
    n.show()
  },
  isAppActive() {
    return !!win && win.isFocused()
  },
  ptyData(paneID, data) {
    win?.webContents.send(IPC.ptyData, paneID, data)
    remoteHost?.ptyOut(paneID, data)
  },
  async confirm(message, detail) {
    const options = { type: 'question' as const, message, detail, buttons: ['Fechar', 'Cancelar'], defaultId: 0, cancelId: 1 }
    const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    return result.response === 0
  },
})

const updater = new Updater(
  () => cockpit.host.stateChanged(),
  () => cockpit.terminateAll(),
)

/** Modo anfitrião: publica os painéis deste Duo para clientes pareados (desligado por padrão). */
const remoteHost: RemoteHost = new RemoteHost(cockpit, () => cockpit.host.stateChanged())

/** Modo cliente: anfitriões pareados; os workspaces deles entram no estado marcados com `remote`. */
const remotes = new RemoteClients({
  changed: () => cockpit.host.stateChanged(),
  ptyData: (paneID, data) => win?.webContents.send(IPC.ptyData, paneID, data),
  // Avisos de um anfitrião: mesma regra, com as preferências deste Duo.
  notice: (event) => {
    if (cockpit.workspaces.noticePrefs.enabled) win?.webContents.send(IPC.notice, event)
  },
  teamDone: (event) => cockpit.alertTeamDone(event),
  catalog: (hostID, catalog) => win?.webContents.send(IPC.remoteCatalogChanged, hostID, catalog),
})

function fullState(): AppState {
  const local = cockpit.state()
  const merged = remotes.merged()
  return {
    ...local,
    workspaces: [...local.workspaces, ...merged.workspaces],
    runtime: { ...local.runtime, ...merged.runtime },
    remoteAccounts: merged.accounts,
    host: remoteHost.status(),
    remotes: remotes.status(),
    update: updater.info,
  }
}

/** Confirma na tela deste Duo uma ação que encerra Claude Code em outra máquina. */
async function confirmRemote(message: string, detail: string): Promise<boolean> {
  return cockpit.host.confirm(message, detail)
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 700,
    minHeight: 450,
    backgroundColor: '#0E0F13',
    title: 'Duo',
    autoHideMenuBar: true,
    // No app instalado o ícone vem do executável; em dev (Windows/Linux), do build/icon.png.
    ...(process.platform !== 'darwin' && !app.isPackaged ? { icon: join(__dirname, '../../build/icon.png') } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // claude.ai por conta (painel web), com partição própria; ver web.ts.
      webviewTag: true,
    },
  })
  setUpWebPanes(win.webContents)
  win.on('closed', () => (win = undefined))
  scheduleSnapshot(win)
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

/** Depuração: com DUO_SNAPSHOT=/caminho.png, salva um PNG da janela após DUO_SNAPSHOT_DELAY s (padrão 6). */
function scheduleSnapshot(target: BrowserWindow): void {
  const path = process.env.DUO_SNAPSHOT
  if (!path || app.isPackaged) return
  const delay = Number(process.env.DUO_SNAPSHOT_DELAY ?? '') || 6
  setTimeout(async () => {
    if (target.isDestroyed()) return
    const image = await target.webContents.capturePage()
    writeFileSync(path, image.toPNG())
  }, delay * 1000)
}

const sendUI = (command: UICommand) => win?.webContents.send(IPC.uiCommand, command)

/**
 * Menu do app. No Windows fica escondido (Alt mostra), mas os atalhos funcionam.
 * Painel > Layout tem os modelos (o atual marcado), equilibrar e remover zonas vazias.
 */
function buildMenu(): void {
  const isMac = process.platform === 'darwin'
  const hasWorkspace = !!cockpit.workspaces.selected || !!remotes.hostOf(cockpit.workspaces.selectedID)
  const current = cockpit.currentTemplateID()
  const layoutItems: MenuItemConstructorOptions[] = [
    ...cockpit.layouts.all.map(
      (t): MenuItemConstructorOptions => ({
        label: t.name,
        type: 'checkbox',
        checked: t.id === current,
        enabled: hasWorkspace,
        click: () => void applyLayout(undefined, t.id),
      }),
    ),
    { type: 'separator' },
    { label: 'Equilibrar zonas', enabled: hasWorkspace, click: () => void balanceLayout() },
    { label: 'Remover zonas vazias', enabled: cockpit.hasEmptyZone() || !!remotes.hostOf(cockpit.workspaces.selectedID), click: () => void removeEmptyLayout() },
    { type: 'separator' },
    { label: 'Salvar layout atual como modelo…', enabled: hasWorkspace, click: () => sendUI('saveLayout') },
  ]
  const template: MenuItemConstructorOptions[] = [
    // No Windows o Editar fica de fora: Ctrl+C/Ctrl+V dos painéis são tratados no terminal
    // (Ctrl+C sem seleção é a interrupção do Claude Code), e o atalho do menu colaria duas vezes.
    ...(isMac ? [{ role: 'appMenu' as const }, { role: 'editMenu' as const }] : []),
    {
      label: 'Painel',
      submenu: [
        {
          label: cockpit.workspaces.sidebarVisible ? 'Esconder barra lateral' : 'Mostrar barra lateral',
          accelerator: isMac ? 'Ctrl+Cmd+S' : 'Ctrl+Alt+S',
          click: () => cockpit.setSidebarVisible(!cockpit.workspaces.sidebarVisible),
        },
        {
          label: 'Zoom no painel',
          accelerator: isMac ? 'Cmd+Enter' : 'Ctrl+Enter',
          enabled: hasWorkspace,
          click: () => sendUI('toggleZoom'),
        },
        { type: 'separator' },
        { label: 'Layout', submenu: layoutItems },
      ],
    },
    ...(app.isPackaged ? [] : [{ role: 'viewMenu' as const }]),
    ...(isMac || process.env.DUO_SWIFT_DIR
      ? [{ label: 'Arquivo', submenu: [{ label: 'Importar do Duo (Swift)…', click: () => sendUI('swiftImport') }] }]
      : []),
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Procurar atualizações…', click: () => void updater.check(true) }],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// Operações de layout que valem para workspace local ou remoto (IPC e menu).
function applyLayout(ws: string | undefined, templateID: string) {
  const id = ws ?? cockpit.workspaces.selectedID
  const host = remotes.hostOf(id)
  if (host && id) return remotes.request(host, 'layoutApply', id, templateID)
  return cockpit.applyTemplate(ws, templateID)
}
function balanceLayout(ws?: string) {
  const id = ws ?? cockpit.workspaces.selectedID
  const host = remotes.hostOf(id)
  if (host && id) return remotes.request(host, 'layoutBalance', id)
  return cockpit.balanceZones(ws)
}
function removeEmptyLayout(ws?: string) {
  const id = ws ?? cockpit.workspaces.selectedID
  const host = remotes.hostOf(id)
  if (host && id) return remotes.request(host, 'layoutRemoveEmpty', id)
  return cockpit.removeEmptyZones(ws)
}

async function chooseFolder(): Promise<string | undefined> {
  const options = {
    title: 'Pasta do projeto',
    buttonLabel: 'Escolher',
    properties: ['openDirectory' as const, 'createDirectory' as const],
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled ? undefined : result.filePaths[0]
}

function registerIPC(): void {
  ipcMain.handle(IPC.getState, () => fullState())
  ipcMain.handle(IPC.swiftImportSummary, () => cockpit.swiftSummary())
  ipcMain.handle(IPC.swiftImportApply, () => cockpit.importSwift())
  ipcMain.handle(IPC.swiftImportDismiss, () => cockpit.dismissSwiftImport())
  ipcMain.handle(IPC.getNoticePrefs, () => cockpit.workspaces.noticePrefs)
  ipcMain.handle(IPC.openConfigDir, async (_e, accountID: string) => {
    const account = cockpit.accounts.account(accountID)
    if (!account) return
    const dir = effectiveConfigDir(account)
    mkdirSync(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) console.error('Duo: não abriu a pasta da conta:', error)
  })
  ipcMain.handle(IPC.setNoticePrefs, (_e, patch: Partial<NoticePrefs>) => cockpit.setNoticePrefs(patch ?? {}))
  ipcMain.handle(IPC.addWebPane, (_e, ws: string, account: string) => cockpit.addPane('web', account, ws)?.id)
  ipcMain.handle(IPC.clearWebData, (_e, accountID: string) => {
    const account = cockpit.accounts.account(accountID)
    return account ? clearWebData(account.webStoreID) : undefined
  })
  ipcMain.handle(IPC.clipboardRead, () => clipboard.readText())
  ipcMain.handle(IPC.clipboardWrite, (_e, text: string) => clipboard.writeText(String(text ?? '')))
  ipcMain.handle(IPC.clipboardOnlyImage, async () => !(await clipboard.readText()) && (await clipboard.has('image/png')))
  ipcMain.handle(IPC.checkForUpdates, (_e, interactive: boolean) => updater.check(!!interactive))
  ipcMain.handle(IPC.installUpdate, () => updater.prompt())
  // Painéis de outra máquina vão pela conexão remota; os locais, direto.
  ipcMain.on(IPC.ptyInput, (_e, paneID: string, data: string) => {
    const term = cockpit.terminals.get(paneID)
    if (term) term.input(data)
    else remotes.input(paneID, data)
  })
  ipcMain.on(IPC.ptyResize, (_e, paneID: string, cols: number, rows: number) => {
    const term = cockpit.terminals.get(paneID)
    if (term) term.setSize('local', cols, rows)
    else remotes.size(paneID, cols, rows)
  })
  ipcMain.handle(IPC.ptySnapshot, async (_e, paneID: string) => {
    const term = cockpit.terminals.get(paneID)
    if (term) return term.snapshot()
    const host = remotes.hostOf(paneID)
    return host ? remotes.request(host, 'ptyScreen', paneID).catch(() => '') : ''
  })
  ipcMain.handle(IPC.getCatalog, () => cockpit.catalog())
  ipcMain.handle(IPC.chooseFolder, () => chooseFolder())
  ipcMain.handle(IPC.openWorkspace, async () => {
    const folder = await chooseFolder()
    if (folder) cockpit.openWorkspace(folder)
  })
  ipcMain.handle(IPC.openTeam, (_e, request: OpenTeamRequest) => cockpit.openTeam(request))
  ipcMain.handle(IPC.newMember, (_e, request: NewMemberRequest) => {
    const host = remotes.hostOf(request.workspaceID)
    if (host) return remotes.request(host, 'newMember', request.workspaceID, !!request.otherAccount, request.focusedPaneID)
    return cockpit.newMember(request)
  })
  ipcMain.handle(IPC.chooseRole, (_e, paneID: string, roleID: string | null) => {
    const host = remotes.hostOf(paneID)
    return host ? remotes.request(host, 'chooseRole', paneID, roleID) : cockpit.chooseRole(paneID, roleID)
  })

  ipcMain.handle(IPC.accountCreate, () => {
    const account = cockpit.accounts.create()
    cockpit.host.stateChanged()
    return account
  })
  ipcMain.handle(IPC.accountUpdate, (_e, id: string, patch: AccountPatch) => {
    cockpit.accounts.update(id, patch)
    cockpit.host.stateChanged()
  })
  ipcMain.handle(IPC.accountRemove, (_e, id: string) => cockpit.removeAccount(id))

  const roleChanged = <T>(result: T): T => {
    cockpit.host.catalogChanged()
    return result
  }
  ipcMain.handle(IPC.roleDraft, () => cockpit.roles.draft())
  ipcMain.handle(IPC.roleCreate, (_e, role: Role) => roleChanged(cockpit.roles.create(role)))
  ipcMain.handle(IPC.roleUpdate, (_e, role: Role) => roleChanged(cockpit.roles.update(role)))
  ipcMain.handle(IPC.roleRestore, (_e, id: string) => roleChanged(cockpit.roles.restore(id)))
  ipcMain.handle(IPC.roleArchive, (_e, id: string) => roleChanged(cockpit.roles.archive(id)))
  ipcMain.handle(IPC.teamSave, (_e, name: string, slots: TeamSlot[]) => roleChanged(cockpit.teams.saveTemplate(name, slots)))
  ipcMain.handle(IPC.layoutApply, (_e, ws: string, id: string) => applyLayout(ws, id))
  ipcMain.handle(IPC.layoutBalance, (_e, ws: string) => balanceLayout(ws))
  ipcMain.handle(IPC.layoutRemoveEmpty, (_e, ws: string) => removeEmptyLayout(ws))
  ipcMain.handle(IPC.layoutSetZones, (_e, ws: string, zones: SplitNode) => {
    const host = remotes.hostOf(ws)
    return host ? remotes.request(host, 'layoutSetZones', ws, zones) : cockpit.setZones(ws, zones)
  })
  // Modelos de layout de workspace remoto ficam no anfitrião.
  ipcMain.handle(IPC.layoutSave, (_e, ws: string, name: string) => {
    const host = remotes.hostOf(ws)
    return host ? remotes.request(host, 'layoutSave', ws, String(name ?? '')) : cockpit.saveLayout(ws, String(name ?? ''))
  })
  ipcMain.handle(IPC.layoutRemove, (_e, id: string) => {
    if (cockpit.layouts.custom.some((l) => l.id === id)) return cockpit.removeLayout(id)
    const host = remotes.hostOfLayout(id)
    return host ? remotes.request(host, 'layoutRemove', id) : undefined
  })
  ipcMain.handle(IPC.paneMoveToZone, (_e, pane: string, zone: string) => {
    const host = remotes.hostOf(pane)
    return host ? remotes.request(host, 'paneMoveToZone', pane, zone) : cockpit.movePaneToZone(pane, zone)
  })
  ipcMain.handle(IPC.paneMoveToNewZone, (_e, pane: string, edge: Edge, target: string) => {
    if (!['left', 'right', 'top', 'bottom'].includes(edge)) return
    const host = remotes.hostOf(pane)
    return host ? remotes.request(host, 'paneMoveToNewZone', pane, edge, target) : cockpit.movePaneToNewZone(pane, edge, target)
  })
  ipcMain.handle(IPC.paneSwap, (_e, a: string, b: string) => {
    const host = remotes.hostOf(a)
    return host ? remotes.request(host, 'paneSwap', a, b) : cockpit.swapPanes(a, b)
  })
  ipcMain.handle(IPC.setSidebarVisible, (_e, visible: boolean) => cockpit.setSidebarVisible(!!visible))
  ipcMain.handle(IPC.teamRemove, (_e, id: string) => roleChanged(cockpit.teams.remove(id)))
  ipcMain.handle(IPC.closeWorkspace, async (_e, id: string) => {
    const host = remotes.hostOf(id)
    if (!host) return cockpit.closeWorkspace(id)
    const ws = remotes.merged().workspaces.find((w) => w.id === id)
    const ok = await confirmRemote(
      `Fechar o workspace “${ws?.name ?? ''}” em ${ws?.remote?.hostName ?? 'outra máquina'}?`,
      'Os Claude Code dele serão encerrados na outra máquina.',
    )
    if (ok) await remotes.request(host, 'closeWorkspace', id)
  })
  ipcMain.handle(IPC.selectWorkspace, (_e, id: string) => {
    // A aba selecionada é deste Duo: escolher um workspace remoto não muda nada no anfitrião.
    if (!remotes.hostOf(id)) return cockpit.selectWorkspace(id)
    cockpit.workspaces.selectedID = id
    cockpit.workspaces.save()
    cockpit.host.stateChanged()
  })
  ipcMain.handle(IPC.addPane, (_e, workspaceID: string, accountID?: string) => {
    const host = remotes.hostOf(workspaceID)
    if (host) return remotes.request(host, 'addPane', workspaceID, accountID)
    cockpit.addPane('claude', accountID, workspaceID)
  })
  ipcMain.handle(IPC.closePane, async (_e, paneID: string) => {
    const host = remotes.hostOf(paneID)
    if (!host) return cockpit.closePane(paneID)
    const ok = await confirmRemote('Fechar este painel?', 'O Claude Code dele será encerrado na outra máquina.')
    if (ok) await remotes.request(host, 'closePane', paneID)
  })
  ipcMain.handle(IPC.restartPane, (_e, paneID: string, resume: boolean) => {
    const host = remotes.hostOf(paneID)
    return host ? remotes.request(host, 'restartPane', paneID, !!resume) : cockpit.restartPane(paneID, resume)
  })

  // Modo anfitrião (Ajustes)
  ipcMain.handle(IPC.hostInterfaces, () => hostInterfaces())
  ipcMain.handle(IPC.hostSetConfig, (_e, patch: HostConfigPatch) => remoteHost.setConfig(patch ?? {}))
  ipcMain.handle(IPC.hostStartPairing, () => remoteHost.startPairing())
  ipcMain.handle(IPC.hostCancelPairing, () => remoteHost.cancelPairing())
  ipcMain.handle(IPC.hostRevoke, (_e, deviceID: string) => remoteHost.revoke(String(deviceID)))

  // Modo cliente
  ipcMain.handle(IPC.remoteProbe, (_e, address: string) => remotes.probe(String(address)))
  ipcMain.handle(IPC.remotePair, (_e, address: string, code: string, fingerprint: string) =>
    remotes.pair(String(address), String(code), String(fingerprint)),
  )
  ipcMain.handle(IPC.remoteRemove, (_e, hostID: string) => remotes.remove(hostID))
  ipcMain.handle(IPC.remoteReconnect, (_e, hostID: string) => remotes.reconnect(hostID))
  ipcMain.handle(IPC.remoteListDir, (_e, hostID: string, path?: string) => remotes.request(hostID, 'listDir', path))
  ipcMain.handle(IPC.remoteOpenTeam, (_e, hostID: string, request: OpenTeamRequest) => remotes.request(hostID, 'openTeam', request))
  ipcMain.handle(IPC.remoteCatalog, (_e, hostID: string) => remotes.catalog(hostID))
}

// Variáveis de depuração não valem no app empacotado (DUO_DATA_DIR continua valendo).
// Apagar aqui também tira do preload, que herda o ambiente do main.
if (app.isPackaged) {
  for (const key of ['DUO_SNAPSHOT', 'DUO_SNAPSHOT_DELAY', 'DUO_UI_GALLERY', 'DUO_DEV_INPUT', 'DUO_DEV_CDP']) delete process.env[key]
}

// Só em desenvolvimento: DUO_DEV_CDP=<porta> abre o DevTools Protocol (testes automatizados).
if (!app.isPackaged && process.env.DUO_DEV_CDP) {
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1')
  app.commandLine.appendSwitch('remote-debugging-port', process.env.DUO_DEV_CDP)
}

// Um Duo por vez: duas instâncias brigariam pelos mesmos arquivos e sessões.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.whenReady().then(async () => {
    app.setAppUserModelId('com.hallysonconsolini.duo')
    if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(join(__dirname, '../../build/icon.png'))
    // UA sem "Electron/…": o claude.ai e o login do Google tratam como Chrome comum.
    app.userAgentFallback = cleanUserAgent(app.userAgentFallback)
    buildMenu()
    registerIPC()
    createWindow()
    // Como no Mac: procura atualização 3s depois de abrir (só no app instalado do Windows).
    setTimeout(() => void updater.check(false), 3000)
    try {
      await cockpit.start()
    } catch (error) {
      console.error('Duo: ponte não iniciou:', error)
    }
    // Duo remoto: anfitrião só se ligado nos Ajustes; clientes conectam aos anfitriões salvos.
    await remoteHost.start()
    remotes.start()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
  app.on('before-quit', () => {
    remotes.stopAll()
    void remoteHost.stop()
    cockpit.terminateAll()
  })
  app.on('window-all-closed', () => app.quit())
}
