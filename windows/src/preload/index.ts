import { contextBridge, ipcRenderer } from 'electron'
import { type DuoAPI, IPC } from '@shared/ipc'
import type { AppState } from '@shared/types'

const api: DuoAPI = {
  platform: process.platform,
  getState: () => ipcRenderer.invoke(IPC.getState),
  onState(cb) {
    const listener = (_e: unknown, state: AppState) => cb(state)
    ipcRenderer.on(IPC.state, listener)
    return () => ipcRenderer.removeListener(IPC.state, listener)
  },
  onPtyData(cb) {
    const listener = (_e: unknown, paneID: string, data: string) => cb(paneID, data)
    ipcRenderer.on(IPC.ptyData, listener)
    return () => ipcRenderer.removeListener(IPC.ptyData, listener)
  },
  ptyInput: (paneID, data) => ipcRenderer.send(IPC.ptyInput, paneID, data),
  ptyResize: (paneID, cols, rows) => ipcRenderer.send(IPC.ptyResize, paneID, cols, rows),
  ptySnapshot: (paneID) => ipcRenderer.invoke(IPC.ptySnapshot, paneID),
  openWorkspace: () => ipcRenderer.invoke(IPC.openWorkspace),
  closeWorkspace: (id) => ipcRenderer.invoke(IPC.closeWorkspace, id),
  selectWorkspace: (id) => ipcRenderer.invoke(IPC.selectWorkspace, id),
  addPane: (workspaceID, accountID) => ipcRenderer.invoke(IPC.addPane, workspaceID, accountID),
  closePane: (paneID) => ipcRenderer.invoke(IPC.closePane, paneID),
  restartPane: (paneID, resume) => ipcRenderer.invoke(IPC.restartPane, paneID, resume),
}

contextBridge.exposeInMainWorld('duo', api)
contextBridge.exposeInMainWorld('duoUiGallery', process.env.DUO_UI_GALLERY === '1')
