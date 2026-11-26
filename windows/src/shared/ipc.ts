import type { AppState } from './types'

/** Canais de IPC entre main e renderer. */
export const IPC = {
  getState: 'duo:get-state',
  state: 'duo:state',
  ptyData: 'duo:pty-data',
  ptyInput: 'duo:pty-input',
  ptyResize: 'duo:pty-resize',
  ptySnapshot: 'duo:pty-snapshot',
  openWorkspace: 'duo:open-workspace',
  closeWorkspace: 'duo:close-workspace',
  selectWorkspace: 'duo:select-workspace',
  addPane: 'duo:add-pane',
  closePane: 'duo:close-pane',
  restartPane: 'duo:restart-pane',
} as const

/** API exposta pelo preload em window.duo. */
export interface DuoAPI {
  platform: string
  getState(): Promise<AppState>
  onState(cb: (state: AppState) => void): () => void
  onPtyData(cb: (paneID: string, data: string) => void): () => void
  ptyInput(paneID: string, data: string): void
  ptyResize(paneID: string, cols: number, rows: number): void
  /** Conteúdo atual do terminal (para recriar a view sem perder o histórico). */
  ptySnapshot(paneID: string): Promise<string>
  openWorkspace(): Promise<void>
  closeWorkspace(id: string): Promise<void>
  selectWorkspace(id: string): Promise<void>
  addPane(workspaceID: string, accountID?: string): Promise<void>
  closePane(paneID: string): Promise<void>
  restartPane(paneID: string, resume: boolean): Promise<void>
}
