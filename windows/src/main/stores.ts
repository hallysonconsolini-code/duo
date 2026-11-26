import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Paths } from './paths'
import { type Account, type PaneSpec, type Workspace, accountPalette, zoneIDs } from '@shared/types'

export const newID = (): string => randomUUID().toUpperCase()

function readJSON<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

/** Grava por arquivo temporário + rename, para não deixar JSON pela metade. */
function writeJSON(file: string, value: unknown): void {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify(value, null, 2))
    renameSync(tmp, file)
  } catch (error) {
    console.error(`Duo: falha ao gravar ${file}:`, error)
  }
}

export function claudeConfigDir(account: Account): string | undefined {
  return account.usesDefaultClaudeConfig ? undefined : join(Paths.accounts, account.id, 'claude')
}

export class AccountStore {
  accounts: Account[]

  constructor() {
    const saved = readJSON<Account[]>(Paths.accountsFile)
    if (saved && saved.length > 0) {
      this.accounts = saved
    } else {
      this.accounts = [
        { id: newID(), name: 'Conta 1', colorHex: accountPalette[0], usesDefaultClaudeConfig: true, webStoreID: newID() },
        { id: newID(), name: 'Conta 2', colorHex: accountPalette[1], usesDefaultClaudeConfig: false, webStoreID: newID() },
      ]
      this.save()
    }
  }

  account(id: string): Account | undefined {
    return this.accounts.find((a) => a.id === id)
  }

  save(): void {
    writeJSON(Paths.accountsFile, this.accounts)
  }
}

/** Garante zonas e uma zona válida para cada painel (Workspace.syncZones do Mac). */
export function syncZones(ws: Workspace): void {
  if (!ws.zones) ws.zones = { zone: ws.id }
  const ids = zoneIDs(ws.zones)
  const valid = new Set(ids)
  for (const pane of ws.panes) {
    if (!pane.zone || !valid.has(pane.zone)) pane.zone = zoneForNewPane(ws)
  }
}

/** Zona com menos painéis (vazias primeiro); no empate, a última. */
export function zoneForNewPane(ws: Workspace): string {
  const ids = zoneIDs(ws.zones ?? { zone: ws.id })
  const counts = new Map<string, number>()
  for (const p of ws.panes) if (p.zone) counts.set(p.zone, (counts.get(p.zone) ?? 0) + 1)
  let best = ids[0]
  for (const id of ids) if ((counts.get(id) ?? 0) <= (counts.get(best) ?? 0)) best = id
  return best
}

export class WorkspaceStore {
  workspaces: Workspace[]
  selectedID?: string
  private saveTimer?: NodeJS.Timeout

  constructor() {
    const saved = readJSON<Workspace[]>(Paths.workspacesFile) ?? []
    // Painéis que ficaram em "escolher papel" não têm processo nem conversa: descarta.
    this.workspaces = saved.map((ws) => {
      ws.panes = (ws.panes ?? []).filter((p) => !p.awaitingRole)
      syncZones(ws)
      return ws
    })
    const prefs = readJSON<{ selectedWorkspace?: string }>(Paths.prefsFile)
    this.selectedID = this.workspaces.find((w) => w.id === prefs?.selectedWorkspace)?.id ?? this.workspaces[0]?.id
  }

  get selected(): Workspace | undefined {
    return this.workspaces.find((w) => w.id === this.selectedID)
  }

  workspaceContaining(paneID: string): Workspace | undefined {
    return this.workspaces.find((w) => w.panes.some((p) => p.id === paneID))
  }

  pane(id: string): PaneSpec | undefined {
    for (const ws of this.workspaces) {
      const p = ws.panes.find((p) => p.id === id)
      if (p) return p
    }
    return undefined
  }

  /** Agrupa as gravações: os hooks mexem nos painéis várias vezes por segundo. */
  save(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => this.flush(), 250)
  }

  flush(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    writeJSON(Paths.workspacesFile, this.workspaces)
    writeJSON(Paths.prefsFile, { selectedWorkspace: this.selectedID })
  }
}

export function transcriptExists(pane: PaneSpec): boolean {
  return !!pane.claudeTranscriptPath && existsSync(pane.claudeTranscriptPath)
}
