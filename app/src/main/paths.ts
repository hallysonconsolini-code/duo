import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Pasta de dados do app. No Windows: %APPDATA%\Duo. No Mac: ~/Library/Application Support/Duo Next,
 * nunca a pasta "Duo", que é do app Swift enquanto os dois convivem. DUO_DATA_DIR sobrepõe os dois.
 */
function appSupport(): string {
  if (process.env.DUO_DATA_DIR) return process.env.DUO_DATA_DIR
  const name = process.platform === 'win32' ? 'Duo' : 'Duo Next'
  return join(app.getPath('appData'), name)
}

// Fora do Windows, o perfil do Chromium (cookies, localStorage, partições do claude.ai, trava de
// instância única) usaria por padrão a pasta com o nome do app, "Duo", que é a do app Swift.
// Precisa rodar na carga do módulo, antes do app ficar pronto. --user-data-dir tem prioridade.
if (process.platform !== 'win32' && !app.commandLine.hasSwitch('user-data-dir')) {
  const dir = resolve(appSupport())
  mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
}

export const Paths = {
  get appSupport() {
    return appSupport()
  },
  get accounts() {
    return join(appSupport(), 'Accounts')
  },
  get accountsFile() {
    return join(appSupport(), 'accounts.json')
  },
  get workspacesFile() {
    return join(appSupport(), 'workspaces.json')
  },
  get rolesFile() {
    return join(appSupport(), 'roles.json')
  },
  get layoutsFile() {
    return join(appSupport(), 'layouts.json')
  },
  get teamsFile() {
    return join(appSupport(), 'teams.json')
  },
  /** Última conta escolhida por papel (no Mac fica no UserDefaults). */
  get teamAccountsFile() {
    return join(appSupport(), 'team-accounts.json')
  },
  /** Modo anfitrião: configuração e dispositivos pareados (só o hash dos tokens). */
  get hostFile() {
    return join(appSupport(), 'host.json')
  },
  get hostKeyFile() {
    return join(appSupport(), 'host-key.pem')
  },
  get hostCertFile() {
    return join(appSupport(), 'host-cert.pem')
  },
  /** Modo cliente: anfitriões pareados (token e impressão digital fixada). */
  get remotesFile() {
    return join(appSupport(), 'remotes.json')
  },
  get prefsFile() {
    return join(appSupport(), 'prefs.json')
  },
  /** Arquivos gerados por painel (config MCP, hooks, prompt do papel), recriados a cada início. */
  get run() {
    return join(appSupport(), 'run')
  },
  defaultClaudeConfig: join(homedir(), '.claude'),
}
