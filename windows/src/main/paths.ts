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
  get prefsFile() {
    return join(appSupport(), 'prefs.json')
  },
  /** Arquivos gerados por painel (config MCP, hooks, prompt do papel), recriados a cada início. */
  get run() {
    return join(appSupport(), 'run')
  },
  defaultClaudeConfig: join(homedir(), '.claude'),
}
