// Soltar arquivos no painel digita os caminhos no prompt, sem Enter (FileDrop.swift).
// O Claude Code lê o arquivo pelo caminho. Vai por colagem (bracketed paste) para ele
// reconhecer o caminho como anexo.

/** Windows: aspas duplas quando o caminho tem espaço ou caractere especial do cmd/PowerShell. */
export function quoteWindows(path: string): string {
  return /[\s&()[\]{}^=;!'+,`~%$@#]/.test(path) ? `"${path}"` : path
}

/** macOS/Linux: barra invertida antes de cada caractere especial do shell (como o Terminal.app). */
export function quotePosix(path: string): string {
  if (/[\r\n]/.test(path)) return `'${path.replace(/'/g, `'\\''`)}'`
  return path.replace(/[ \t!"#$&'()*;<>?[\\\]^`{|}~]/g, '\\$&')
}

/** Caminhos separados por espaço, com um espaço no fim para o próximo texto não grudar. */
export function dropLine(paths: string[], platform: string): string {
  const quote = platform === 'win32' ? quoteWindows : quotePosix
  return paths.map(quote).join(' ') + ' '
}

export const hasFiles = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files')
