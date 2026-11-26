// Importação do Duo Swift para o Duo Next (Mac). SÓ LEITURA da pasta do Swift: aqui só há
// readFileSync/existsSync nela; tudo é gravado na pasta do Duo Next.
//
// Importa accounts.json, roles.json, teams.json, layouts.json e workspaces.json (mesmo formato
// JSON do app Swift). Ignora o resto da pasta, inclusive arquivos do Chromium que foram parar
// lá por engano (Cookies, Local Storage, Partitions, DevToolsActivePort…).
//
// Logins: a Conta 1 usa ~/.claude; as contas isoladas usam Accounts/<id>/claude dentro da pasta
// do Swift. A conta importada aponta para essa mesma pasta (claudeConfigPath), então o login
// e as conversas continuam valendo. O Duo Next não grava nela; o Claude Code daquela conta
// continua gravando a própria configuração e as sessões ali, como já fazia no Swift.
// Cookies do claude.ai (WebKit) não migram: o painel web pede login de novo.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { decodeZones } from '@shared/layout'
import type { SwiftImportSummary } from '@shared/swiftImport'
import type { Account, PaneSpec, Workspace } from '@shared/types'

export function swiftDir(): string {
  return process.env.DUO_SWIFT_DIR || join(homedir(), 'Library', 'Application Support', 'Duo')
}

function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(join(swiftDir(), file), 'utf8')) as T
  } catch {
    return undefined
  }
}

const isUUID = (v: unknown): v is string => typeof v === 'string' && /^[0-9A-F-]{36}$/i.test(v)

/** Dados do Swift já validados. */
export interface SwiftData {
  accounts: Account[]
  workspaces: Workspace[]
  roles?: { overrides?: unknown[]; custom?: unknown[] }
  teams: { id: string; name: string; slots: unknown[] }[]
  layouts: { id: string; name: string; layout: unknown }[]
}

/** Lê a pasta do Swift. undefined = não há Duo Swift (ou nada para importar). */
export function readSwift(): SwiftData | undefined {
  if (process.platform !== 'darwin' && !process.env.DUO_SWIFT_DIR) return undefined
  if (!existsSync(join(swiftDir(), 'accounts.json')) && !existsSync(join(swiftDir(), 'workspaces.json'))) return undefined
  const accounts = (read<Account[]>('accounts.json') ?? [])
    .filter((a) => a && isUUID(a.id) && typeof a.name === 'string')
    .map((a): Account => {
      const account: Account = {
        id: a.id.toUpperCase(),
        name: a.name,
        colorHex: typeof a.colorHex === 'string' ? a.colorHex : '#B6B7C0',
        usesDefaultClaudeConfig: a.usesDefaultClaudeConfig === true,
        webStoreID: isUUID(a.webStoreID) ? a.webStoreID.toUpperCase() : a.id.toUpperCase(),
      }
      if (!account.usesDefaultClaudeConfig) {
        account.claudeConfigPath = join(swiftDir(), 'Accounts', a.id, 'claude')
      }
      return account
    })
  const workspaces = (read<Workspace[]>('workspaces.json') ?? [])
    .filter((w) => w && isUUID(w.id) && typeof w.directory === 'string' && Array.isArray(w.panes))
    .map((w): Workspace => {
      const panes = w.panes
        // "Escolhendo papel" não tem processo nem conversa (o Swift também descarta ao abrir).
        .filter((p) => p && isUUID(p.id) && (p.kind === 'claude' || p.kind === 'web') && !p.awaitingRole)
        .map((p): PaneSpec => {
          const pane: PaneSpec = {
            id: p.id.toUpperCase(),
            kind: p.kind,
            name: String(p.name),
            accountID: String(p.accountID).toUpperCase(),
            directory: typeof p.directory === 'string' ? p.directory : w.directory,
          }
          for (const key of ['claudeSessionID', 'claudeTranscriptPath', 'role', 'model', 'effort', 'systemPrompt', 'branch', 'zone'] as const) {
            const v = p[key]
            if (typeof v === 'string') pane[key] = key === 'zone' ? v.toUpperCase() : v
          }
          return pane
        })
      const ws: Workspace = { id: w.id.toUpperCase(), name: String(w.name), directory: w.directory, panes }
      const zones = decodeZones(w.zones)
      if (zones) ws.zones = zones
      return ws
    })
  const teams = (read<SwiftData['teams']>('teams.json') ?? []).filter((t) => t && typeof t.id === 'string' && Array.isArray(t.slots))
  const layouts = (read<SwiftData['layouts']>('layouts.json') ?? []).filter(
    (l) => l && typeof l.id === 'string' && typeof l.name === 'string' && decodeZones(l.layout),
  )
  const roles = read<SwiftData['roles']>('roles.json')
  if (!accounts.length && !workspaces.length) return undefined
  return { accounts, workspaces, roles, teams, layouts }
}

const shortPath = (p: string) => p.replace(homedir(), '~')

export function summarize(
  data: SwiftData,
  existing: { accountIDs: Set<string>; workspaceIDs: Set<string>; directories: Set<string>; teamIDs: Set<string>; layoutIDs: Set<string> },
): SwiftImportSummary {
  return {
    source: shortPath(swiftDir()),
    accounts: data.accounts.map((a) => ({
      name: a.name,
      login: a.usesDefaultClaudeConfig ? '~/.claude' : shortPath(a.claudeConfigPath ?? ''),
      isNew: !existing.accountIDs.has(a.id),
    })),
    workspaces: data.workspaces.map((w) => ({
      name: w.name,
      directory: shortPath(w.directory),
      panes: w.panes.length,
      resumable: w.panes.filter((p) => p.claudeSessionID && p.claudeTranscriptPath && existsSync(p.claudeTranscriptPath)).length,
      isNew: !existing.workspaceIDs.has(w.id) && !existing.directories.has(w.directory),
      missingDir: !existsSync(w.directory),
    })),
    roles: {
      custom: Array.isArray(data.roles?.custom) ? data.roles!.custom!.length : 0,
      edited: Array.isArray(data.roles?.overrides) ? data.roles!.overrides!.length : 0,
    },
    teams: data.teams.filter((t) => !existing.teamIDs.has(t.id)).map((t) => t.name),
    layouts: data.layouts.filter((l) => !existing.layoutIDs.has(l.id)).map((l) => l.name),
    notes: [
      'O Duo Swift não é alterado: a pasta dele só é lida.',
      'Os logins do Claude Code continuam valendo (a Conta 1 usa ~/.claude; as outras continuam usando a pasta de login delas no Duo Swift).',
      'As conversas são retomadas onde havia sessão gravada. Não deixe o mesmo workspace aberto nos dois apps ao mesmo tempo: os dois retomariam a mesma conversa.',
      'O login do claude.ai (painéis web) não migra: entre de novo em cada conta.',
    ],
  }
}
