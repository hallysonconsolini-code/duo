import { homedir } from 'node:os'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { type DuoAPI, IPC, type UICommand } from '@shared/ipc'
import type { AppState, Catalog, NoticeEvent } from '@shared/types'

function listen<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: unknown, ...args: unknown[]) => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: DuoAPI = {
  platform: process.platform,
  getState: () => ipcRenderer.invoke(IPC.getState),
  onState(cb) {
    const listener = (_e: unknown, state: AppState) => cb(state)
    ipcRenderer.on(IPC.state, listener)
    return () => ipcRenderer.removeListener(IPC.state, listener)
  },
  getCatalog: () => ipcRenderer.invoke(IPC.getCatalog),
  onCatalog(cb) {
    const listener = (_e: unknown, catalog: Catalog) => cb(catalog)
    ipcRenderer.on(IPC.catalog, listener)
    return () => ipcRenderer.removeListener(IPC.catalog, listener)
  },
  onPtyData(cb) {
    const listener = (_e: unknown, paneID: string, data: string) => cb(paneID, data)
    ipcRenderer.on(IPC.ptyData, listener)
    return () => ipcRenderer.removeListener(IPC.ptyData, listener)
  },
  ptyInput: (paneID, data) => ipcRenderer.send(IPC.ptyInput, paneID, data),
  ptyResize: (paneID, cols, rows) => ipcRenderer.send(IPC.ptyResize, paneID, cols, rows),
  ptySnapshot: (paneID) => ipcRenderer.invoke(IPC.ptySnapshot, paneID),
  chooseFolder: () => ipcRenderer.invoke(IPC.chooseFolder),
  openTeam: (request) => ipcRenderer.invoke(IPC.openTeam, request),
  newMember: (request) => ipcRenderer.invoke(IPC.newMember, request),
  chooseRole: (paneID, roleID) => ipcRenderer.invoke(IPC.chooseRole, paneID, roleID),
  accountCreate: () => ipcRenderer.invoke(IPC.accountCreate),
  accountUpdate: (id, patch) => ipcRenderer.invoke(IPC.accountUpdate, id, patch),
  accountRemove: (id) => ipcRenderer.invoke(IPC.accountRemove, id),
  roleDraft: () => ipcRenderer.invoke(IPC.roleDraft),
  roleCreate: (role) => ipcRenderer.invoke(IPC.roleCreate, role),
  roleUpdate: (role) => ipcRenderer.invoke(IPC.roleUpdate, role),
  roleRestore: (id) => ipcRenderer.invoke(IPC.roleRestore, id),
  roleArchive: (id) => ipcRenderer.invoke(IPC.roleArchive, id),
  teamSave: (name, slots) => ipcRenderer.invoke(IPC.teamSave, name, slots),
  teamRemove: (id) => ipcRenderer.invoke(IPC.teamRemove, id),
  layoutApply: (ws, id) => ipcRenderer.invoke(IPC.layoutApply, ws, id),
  layoutBalance: (ws) => ipcRenderer.invoke(IPC.layoutBalance, ws),
  layoutRemoveEmpty: (ws) => ipcRenderer.invoke(IPC.layoutRemoveEmpty, ws),
  layoutSetZones: (ws, zones) => ipcRenderer.invoke(IPC.layoutSetZones, ws, zones),
  layoutSave: (ws, name) => ipcRenderer.invoke(IPC.layoutSave, ws, name),
  layoutRemove: (id) => ipcRenderer.invoke(IPC.layoutRemove, id),
  paneMoveToZone: (pane, zone) => ipcRenderer.invoke(IPC.paneMoveToZone, pane, zone),
  paneMoveToNewZone: (pane, edge, target) => ipcRenderer.invoke(IPC.paneMoveToNewZone, pane, edge, target),
  paneSwap: (a, b) => ipcRenderer.invoke(IPC.paneSwap, a, b),
  setSidebarVisible: (visible) => ipcRenderer.invoke(IPC.setSidebarVisible, visible),
  onUICommand(cb) {
    const listener = (_e: unknown, command: UICommand) => cb(command)
    ipcRenderer.on(IPC.uiCommand, listener)
    return () => ipcRenderer.removeListener(IPC.uiCommand, listener)
  },
  onNotice: (cb) => listen<[NoticeEvent]>(IPC.notice, cb),
  onPlaySound: (cb) => listen<[string, number]>(IPC.playSound, cb),
  onReveal: (cb) => listen<[string]>(IPC.reveal, cb),
  hostInterfaces: () => ipcRenderer.invoke(IPC.hostInterfaces),
  hostSetConfig: (patch) => ipcRenderer.invoke(IPC.hostSetConfig, patch),
  hostStartPairing: () => ipcRenderer.invoke(IPC.hostStartPairing),
  hostCancelPairing: () => ipcRenderer.invoke(IPC.hostCancelPairing),
  hostRevoke: (id) => ipcRenderer.invoke(IPC.hostRevoke, id),
  remoteProbe: (address) => ipcRenderer.invoke(IPC.remoteProbe, address),
  remotePair: (address, code, fingerprint) => ipcRenderer.invoke(IPC.remotePair, address, code, fingerprint),
  remoteRemove: (hostID) => ipcRenderer.invoke(IPC.remoteRemove, hostID),
  remoteReconnect: (hostID) => ipcRenderer.invoke(IPC.remoteReconnect, hostID),
  remoteListDir: (hostID, path) => ipcRenderer.invoke(IPC.remoteListDir, hostID, path),
  remoteOpenTeam: (hostID, request) => ipcRenderer.invoke(IPC.remoteOpenTeam, hostID, request),
  remoteCatalog: (hostID) => ipcRenderer.invoke(IPC.remoteCatalog, hostID),
  onRemoteCatalog: (cb) => listen<[string, Catalog]>(IPC.remoteCatalogChanged, cb),
  swiftImportSummary: () => ipcRenderer.invoke(IPC.swiftImportSummary),
  swiftImportApply: () => ipcRenderer.invoke(IPC.swiftImportApply),
  swiftImportDismiss: () => ipcRenderer.invoke(IPC.swiftImportDismiss),
  getNoticePrefs: () => ipcRenderer.invoke(IPC.getNoticePrefs),
  openConfigDir: (account) => ipcRenderer.invoke(IPC.openConfigDir, account),
  homeDir: homedir(),
  setNoticePrefs: (patch) => ipcRenderer.invoke(IPC.setNoticePrefs, patch),
  addWebPane: (ws, account) => ipcRenderer.invoke(IPC.addWebPane, ws, account),
  clearWebData: (account) => ipcRenderer.invoke(IPC.clearWebData, account),
  pathForFile: (file) => webUtils.getPathForFile(file),
  clipboardReadText: () => ipcRenderer.invoke(IPC.clipboardRead),
  clipboardWriteText: (text) => ipcRenderer.invoke(IPC.clipboardWrite, text),
  clipboardHasOnlyImage: () => ipcRenderer.invoke(IPC.clipboardOnlyImage),
  checkForUpdates: (interactive) => ipcRenderer.invoke(IPC.checkForUpdates, interactive),
  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate),
  openWorkspace: () => ipcRenderer.invoke(IPC.openWorkspace),
  closeWorkspace: (id) => ipcRenderer.invoke(IPC.closeWorkspace, id),
  selectWorkspace: (id) => ipcRenderer.invoke(IPC.selectWorkspace, id),
  addPane: (workspaceID, accountID) => ipcRenderer.invoke(IPC.addPane, workspaceID, accountID),
  closePane: (paneID) => ipcRenderer.invoke(IPC.closePane, paneID),
  restartPane: (paneID, resume) => ipcRenderer.invoke(IPC.restartPane, paneID, resume),
}

contextBridge.exposeInMainWorld('duo', api)
// O main apaga DUO_UI_GALLERY no app empacotado (ver index.ts).
contextBridge.exposeInMainWorld('duoUiGallery', process.env.DUO_UI_GALLERY === '1')
