// Navegador de pastas do anfitrião (no lugar do seletor de pasta local).
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, parse, resolve } from 'node:path'
import type { RemoteDirEntry, RemoteDirListing } from '@shared/remote'

const entry = (path: string, name?: string): RemoteDirEntry => ({
  name: name ?? (parse(path).base || path),
  path,
  git: existsSync(join(path, '.git')),
})

function shortcuts(): RemoteDirEntry[] {
  const home = homedir()
  const list = [entry(home, '~')]
  for (const name of ['Developer', 'Projects', 'projetos', 'source', 'Documents']) {
    const p = join(home, name)
    if (existsSync(p)) list.push(entry(p, `~/${name}`))
  }
  if (process.platform === 'win32') {
    for (const letter of 'CDEFGH') {
      const root = `${letter}:\\`
      if (existsSync(root)) list.push(entry(root, `${letter}:`))
    }
  }
  return list
}

/** Só pastas, sem as ocultas, em ordem alfabética. Caminho vazio = pasta do usuário. */
export function listDir(raw?: string): RemoteDirListing {
  const path = resolve(raw && raw.trim() ? raw : homedir())
  if (!statSync(path).isDirectory()) throw new Error('Não é uma pasta.')
  const entries = readdirSync(path, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.') && (d.isDirectory() || (d.isSymbolicLink() && isDir(join(path, d.name)))))
    .map((d) => entry(join(path, d.name), d.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }))
  const parent = dirname(path)
  return { path, parent: parent === path ? undefined : parent, entries, shortcuts: shortcuts() }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}
