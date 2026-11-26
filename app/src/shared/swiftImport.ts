// Importação do Duo Swift (~/Library/Application Support/Duo) para o Duo Next, no Mac.

/** O que existe no Duo Swift e o que a importação faria. Vai para a tela de confirmação. */
export interface SwiftImportSummary {
  /** Pasta lida (só leitura). */
  source: string
  accounts: { name: string; login: string; isNew: boolean }[]
  workspaces: { name: string; directory: string; panes: number; resumable: number; isNew: boolean; missingDir: boolean }[]
  /** Papéis customizados e papéis do Duo editados. */
  roles: { custom: number; edited: number }
  teams: string[]
  layouts: string[]
  /** Avisos para mostrar ao usuário (cookies do claude.ai não migram, etc.). */
  notes: string[]
}

export interface SwiftImportResult {
  accounts: number
  workspaces: number
  panes: number
  roles: number
  teams: number
  layouts: number
}
