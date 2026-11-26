import { app } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Pasta de dados do app. No Windows: %APPDATA%\Duo. Fora do Windows (só desenvolvimento)
 * usa "Duo Windows Dev" para não misturar com os workspaces do app Mac, que ficam em
 * ~/Library/Application Support/Duo. DUO_DATA_DIR sobrepõe os dois.
 */
function appSupport(): string {
  if (process.env.DUO_DATA_DIR) return process.env.DUO_DATA_DIR
  const name = process.platform === 'win32' ? 'Duo' : 'Duo Windows Dev'
  return join(app.getPath('appData'), name)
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
