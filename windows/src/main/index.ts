import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Menu, app, dialog, ipcMain } from 'electron'
import { Cockpit } from './cockpit'
import { type AccountPatch, IPC } from '@shared/ipc'
import type { Role } from '@shared/roles'
import type { TeamSlot } from '@shared/teams'
import type { NewMemberRequest, OpenTeamRequest } from '@shared/types'

let win: BrowserWindow | undefined
let stateTimer: NodeJS.Timeout | undefined

const cockpit = new Cockpit({
  version: app.getVersion(),
  devInput: !app.isPackaged && process.env.DUO_DEV_INPUT === '1',
  stateChanged() {
    if (stateTimer) return
    stateTimer = setTimeout(() => {
      stateTimer = undefined
      win?.webContents.send(IPC.state, cockpit.state())
    }, 30)
  },
  catalogChanged() {
    win?.webContents.send(IPC.catalog, cockpit.catalog())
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
    },
  })
  win.on('closed', () => (win = undefined))
  scheduleSnapshot(win)
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

/** Depuração: com DUO_SNAPSHOT=/caminho.png, salva um PNG da janela após DUO_SNAPSHOT_DELAY s (padrão 6). */
function scheduleSnapshot(target: BrowserWindow): void {
  const path = process.env.DUO_SNAPSHOT
  if (!path) return
  const delay = Number(process.env.DUO_SNAPSHOT_DELAY ?? '') || 6
  setTimeout(async () => {
    if (target.isDestroyed()) return
    const image = await target.webContents.capturePage()
    writeFileSync(path, image.toPNG())
  }, delay * 1000)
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
  ipcMain.handle(IPC.getState, () => cockpit.state())
  ipcMain.on(IPC.ptyInput, (_e, paneID: string, data: string) => cockpit.terminals.get(paneID)?.input(data))
  ipcMain.on(IPC.ptyResize, (_e, paneID: string, cols: number, rows: number) =>
    cockpit.terminals.get(paneID)?.resize(cols, rows),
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
  ipcMain.handle(IPC.teamRemove, (_e, id: string) => roleChanged(cockpit.teams.remove(id)))
  ipcMain.handle(IPC.closeWorkspace, (_e, id: string) => cockpit.closeWorkspace(id))
  ipcMain.handle(IPC.selectWorkspace, (_e, id: string) => cockpit.selectWorkspace(id))
  ipcMain.handle(IPC.addPane, (_e, workspaceID: string, accountID?: string) => {
    cockpit.addPane('claude', accountID, workspaceID)
  })
  ipcMain.handle(IPC.closePane, (_e, paneID: string) => cockpit.closePane(paneID))
  ipcMain.handle(IPC.restartPane, (_e, paneID: string, resume: boolean) => cockpit.restartPane(paneID, resume))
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
    if (app.isPackaged) Menu.setApplicationMenu(null)
    registerIPC()
    createWindow()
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
