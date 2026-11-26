import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Menu, clipboard, shell, type MenuItemConstructorOptions, Notification, app, dialog, ipcMain } from 'electron'
import { effectiveConfigDir } from './stores'
import { Updater } from './updater'
import { clearWebData, cleanUserAgent, setUpWebPanes } from './web'
import { Cockpit } from './cockpit'
import { type AccountPatch, IPC, type UICommand } from '@shared/ipc'
import type { Edge } from '@shared/layout'
import type { Role } from '@shared/roles'
import type { TeamSlot } from '@shared/teams'
import type { AppState, NewMemberRequest, NoticePrefs, OpenTeamRequest } from '@shared/types'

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
  },
  layoutChanged() {
    if (menuTimer) return
    menuTimer = setTimeout(() => {
      menuTimer = undefined
      // UA sem "Electron/…": o claude.ai e o login do Google tratam como Chrome comum.
    app.userAgentFallback = cleanUserAgent(app.userAgentFallback)
    buildMenu()
    }, 50)
  },
  catalogChanged() {
    win?.webContents.send(IPC.catalog, cockpit.catalog())
  },
  notice(event) {
    win?.webContents.send(IPC.notice, event)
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

function fullState(): AppState {
  return { ...cockpit.state(), update: updater.info }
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
  const hasWorkspace = !!cockpit.workspaces.selected
  const current = cockpit.currentTemplateID()
  const layoutItems: MenuItemConstructorOptions[] = [
    ...cockpit.layouts.all.map(
      (t): MenuItemConstructorOptions => ({
        label: t.name,
        type: 'checkbox',
        checked: t.id === current,
        enabled: hasWorkspace,
        click: () => cockpit.applyTemplate(undefined, t.id),
      }),
    ),
    { type: 'separator' },
    { label: 'Equilibrar zonas', enabled: hasWorkspace, click: () => cockpit.balanceZones() },
    { label: 'Remover zonas vazias', enabled: cockpit.hasEmptyZone(), click: () => cockpit.removeEmptyZones() },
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
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Procurar atualizações…', click: () => void updater.check(true) }],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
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
  ipcMain.on(IPC.ptyInput, (_e, paneID: string, data: string) => cockpit.terminals.get(paneID)?.input(data))
  ipcMain.on(IPC.ptyResize, (_e, paneID: string, cols: number, rows: number) =>
    cockpit.terminals.get(paneID)?.setSize('local', cols, rows),
  )
  ipcMain.handle(IPC.ptySnapshot, (_e, paneID: string) => cockpit.terminals.get(paneID)?.snapshot() ?? '')
  ipcMain.handle(IPC.getCatalog, () => cockpit.catalog())
  ipcMain.handle(IPC.chooseFolder, () => chooseFolder())
  ipcMain.handle(IPC.openWorkspace, async () => {
    const folder = await chooseFolder()
    if (folder) cockpit.openWorkspace(folder)
  })
  ipcMain.handle(IPC.openTeam, (_e, request: OpenTeamRequest) => cockpit.openTeam(request))
  ipcMain.handle(IPC.newMember, (_e, request: NewMemberRequest) => cockpit.newMember(request))
  ipcMain.handle(IPC.chooseRole, (_e, paneID: string, roleID: string | null) => cockpit.chooseRole(paneID, roleID))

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
  ipcMain.handle(IPC.layoutApply, (_e, ws: string, id: string) => cockpit.applyTemplate(ws, id))
  ipcMain.handle(IPC.layoutBalance, (_e, ws: string) => cockpit.balanceZones(ws))
  ipcMain.handle(IPC.layoutRemoveEmpty, (_e, ws: string) => cockpit.removeEmptyZones(ws))
  ipcMain.handle(IPC.layoutSetZones, (_e, ws: string, zones: unknown) => cockpit.setZones(ws, zones))
  ipcMain.handle(IPC.layoutSave, (_e, ws: string, name: string) => cockpit.saveLayout(ws, String(name ?? '')))
  ipcMain.handle(IPC.layoutRemove, (_e, id: string) => cockpit.removeLayout(id))
  ipcMain.handle(IPC.paneMoveToZone, (_e, pane: string, zone: string) => cockpit.movePaneToZone(pane, zone))
  ipcMain.handle(IPC.paneMoveToNewZone, (_e, pane: string, edge: Edge, target: string) => {
    if (['left', 'right', 'top', 'bottom'].includes(edge)) cockpit.movePaneToNewZone(pane, edge, target)
  })
  ipcMain.handle(IPC.paneSwap, (_e, a: string, b: string) => cockpit.swapPanes(a, b))
  ipcMain.handle(IPC.setSidebarVisible, (_e, visible: boolean) => cockpit.setSidebarVisible(!!visible))
  ipcMain.handle(IPC.teamRemove, (_e, id: string) => roleChanged(cockpit.teams.remove(id)))
  ipcMain.handle(IPC.closeWorkspace, (_e, id: string) => cockpit.closeWorkspace(id))
  ipcMain.handle(IPC.selectWorkspace, (_e, id: string) => cockpit.selectWorkspace(id))
  ipcMain.handle(IPC.addPane, (_e, workspaceID: string, accountID?: string) => {
    cockpit.addPane('claude', accountID, workspaceID)
  })
  ipcMain.handle(IPC.closePane, (_e, paneID: string) => cockpit.closePane(paneID))
  ipcMain.handle(IPC.restartPane, (_e, paneID: string, resume: boolean) => cockpit.restartPane(paneID, resume))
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
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
  app.on('before-quit', () => cockpit.terminateAll())
  app.on('window-all-closed', () => app.quit())
}
