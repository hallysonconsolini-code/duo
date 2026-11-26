import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Menu, app, dialog, ipcMain } from 'electron'
import { Cockpit } from './cockpit'
import { IPC } from '@shared/ipc'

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

function registerIPC(): void {
  ipcMain.handle(IPC.getState, () => cockpit.state())
  ipcMain.on(IPC.ptyInput, (_e, paneID: string, data: string) => cockpit.terminals.get(paneID)?.input(data))
  ipcMain.on(IPC.ptyResize, (_e, paneID: string, cols: number, rows: number) =>
    cockpit.terminals.get(paneID)?.resize(cols, rows),
  )
  ipcMain.handle(IPC.ptySnapshot, (_e, paneID: string) => cockpit.terminals.get(paneID)?.snapshot() ?? '')
  ipcMain.handle(IPC.openWorkspace, async () => {
    const options = { title: 'Pasta do projeto', buttonLabel: 'Escolher', properties: ['openDirectory' as const, 'createDirectory' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (!result.canceled && result.filePaths[0]) cockpit.openWorkspace(result.filePaths[0])
  })
  ipcMain.handle(IPC.closeWorkspace, (_e, id: string) => cockpit.closeWorkspace(id))
  ipcMain.handle(IPC.selectWorkspace, (_e, id: string) => cockpit.selectWorkspace(id))
  ipcMain.handle(IPC.addPane, (_e, workspaceID: string, accountID?: string) => {
    cockpit.addPane('claude', accountID, workspaceID)
  })
  ipcMain.handle(IPC.closePane, (_e, paneID: string) => cockpit.closePane(paneID))
  ipcMain.handle(IPC.restartPane, (_e, paneID: string, resume: boolean) => cockpit.restartPane(paneID, resume))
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
