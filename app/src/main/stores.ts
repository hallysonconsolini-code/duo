import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Paths } from './paths'
import { syncZones } from './zones'
import type { AccountPatch } from '@shared/ipc'
import { type Account, type AccountInfo, DEFAULT_NOTICE_PREFS, type NoticePrefs, type PaneSpec, type Workspace, accountPalette } from '@shared/types'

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
  if (account.usesDefaultClaudeConfig) return undefined
  return account.claudeConfigPath ?? join(Paths.accounts, account.id, 'claude')
}

/** Pasta de login efetiva da conta (a Conta 1 usa ~/.claude, ou %USERPROFILE%\\.claude). */
export function effectiveConfigDir(account: Account): string {
  return claudeConfigDir(account) ?? Paths.defaultClaudeConfig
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

  get infos(): AccountInfo[] {
    return this.accounts.map((a) => ({ ...a, configDir: effectiveConfigDir(a) }))
  }

  /** Conta nova com login próprio (diretório isolado). */
  create(): Account {
    const n = this.accounts.length
    const account: Account = {
      id: newID(),
      name: `Conta ${n + 1}`,
      colorHex: accountPalette[n % accountPalette.length],
      usesDefaultClaudeConfig: false,
      webStoreID: newID(),
    }
    this.accounts = [...this.accounts, account]
    this.save()
    return account
  }

  update(id: string, patch: AccountPatch): void {
    const i = this.accounts.findIndex((a) => a.id === id)
    if (i < 0) return
    const next = { ...this.accounts[i] }
    if (typeof patch.name === 'string' && patch.name.trim()) next.name = patch.name.trim()
    if (typeof patch.colorHex === 'string' && /^#[0-9a-f]{6}$/i.test(patch.colorHex)) next.colorHex = patch.colorHex
    if (typeof patch.usesDefaultClaudeConfig === 'boolean') next.usesDefaultClaudeConfig = patch.usesDefaultClaudeConfig
    const list = [...this.accounts]
    list[i] = next
    this.accounts = list
    this.save()
  }

  /** Tira a conta da lista. O login continua em disco até alguém apagar a pasta. */
  remove(id: string): void {
    this.accounts = this.accounts.filter((a) => a.id !== id)
    this.save()
  }

  save(): void {
    writeJSON(Paths.accountsFile, this.accounts)
  }
}

export class WorkspaceStore {
  workspaces: Workspace[]
  selectedID?: string
  /** Barra lateral visível; lembrada entre aberturas. */
  sidebarVisible = true
  /** Importação do Duo Swift já feita ou recusada (não oferecer de novo). */
  swiftImport?: 'done' | 'declined'
  /** Preferências dos avisos (Ajustes > Avisos). */
  noticePrefs: NoticePrefs = { ...DEFAULT_NOTICE_PREFS }
  private saveTimer?: NodeJS.Timeout

  constructor() {
    const saved = readJSON<Workspace[]>(Paths.workspacesFile) ?? []
    // Painéis que ficaram em "escolher papel" não têm processo nem conversa: descarta.
    this.workspaces = saved.map((ws) => {
      ws.panes = (ws.panes ?? []).filter((p) => !p.awaitingRole)
      syncZones(ws)
      return ws
    })
    const prefs = readJSON<{
      selectedWorkspace?: string
      sidebarVisible?: boolean
      notices?: Partial<NoticePrefs>
      swiftImport?: 'done' | 'declined'
    }>(Paths.prefsFile)
    this.swiftImport = prefs?.swiftImport
    this.sidebarVisible = prefs?.sidebarVisible ?? true
    this.noticePrefs = sanitizeNoticePrefs({ ...DEFAULT_NOTICE_PREFS, ...prefs?.notices })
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
    writeJSON(Paths.prefsFile, {
      selectedWorkspace: this.selectedID,
      sidebarVisible: this.sidebarVisible,
      notices: this.noticePrefs,
      swiftImport: this.swiftImport,
    })
  }
}

export function transcriptExists(pane: PaneSpec): boolean {
  return !!pane.claudeTranscriptPath && existsSync(pane.claudeTranscriptPath)
}

/** Tipos certos e volume entre 0 e 1; o que vier errado volta ao padrão. */
export function sanitizeNoticePrefs(raw: Partial<NoticePrefs>): NoticePrefs {
  const d = DEFAULT_NOTICE_PREFS
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : d.volume
  return {
    enabled: flag(raw.enabled, d.enabled),
    background: flag(raw.background, d.background),
    sound: flag(raw.sound, d.sound),
    soundChoice: typeof raw.soundChoice === 'string' && raw.soundChoice ? raw.soundChoice : d.soundChoice,
    volume,
    soundOnlyInBackground: flag(raw.soundOnlyInBackground, d.soundOnlyInBackground),
  }
}
