import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export interface WorktreeResult {
  directory: string
  branch: string
}

/** Roda git e devolve a saída (sem espaços nas pontas), ou undefined se falhar. */
export function git(args: string[], cwd: string): Promise<string | undefined> {
  return new Promise((done) => {
    execFile('git', ['-C', cwd, ...args], { windowsHide: true, maxBuffer: 4 << 20 }, (error, stdout) => {
      done(error ? undefined : stdout.trim())
    })
  })
}

/** Ignora .claude/worktrees/ no repositório (info/exclude, não o .gitignore do projeto). */
async function excludeFromGit(top: string): Promise<void> {
  const common = await git(['rev-parse', '--git-common-dir'], top)
  if (!common) return
  const exclude = join(isAbsolute(common) ? common : join(top, common), 'info', 'exclude')
  const line = '.claude/worktrees/'
  let current = ''
  try {
    current = readFileSync(exclude, 'utf8')
  } catch {
    // ainda não existe
  }
  if (current.split(/\r?\n/).includes(line)) return
  try {
    mkdirSync(dirname(exclude), { recursive: true })
    const sep = current === '' || current.endsWith('\n') ? '' : '\n'
    writeFileSync(exclude, `${current}${sep}${line}\n`)
  } catch {
    // sem permissão: o worktree funciona mesmo assim
  }
}

/**
 * Cópia isolada do repositório para um dev, em `.claude/worktrees/duo-<painel>` do projeto,
 * na branch `duo/<painel>` (Worktrees.create do Mac). Dentro da pasta do projeto, o Claude
 * Code não pede para confiar na pasta de novo. undefined = não é repositório git com commits.
 */
export async function createWorktree(directory: string, paneName: string): Promise<WorktreeResult | undefined> {
  const topRaw = await git(['rev-parse', '--show-toplevel'], directory)
  if (!topRaw || !(await git(['rev-parse', '--verify', 'HEAD'], directory))) return undefined
  // No Windows o git devolve C:/x/y; normaliza para comparar com o caminho do workspace.
  const top = resolve(topRaw)
  const root = join(top, '.claude', 'worktrees')
  const path = join(root, `duo-${paneName}`)
  // Mantém o mesmo subdiretório quando o workspace é uma pasta dentro do repositório.
  const rel = relative(top, resolve(directory))
  const inside = (base: string) => (rel && !rel.startsWith('..') && !isAbsolute(rel) ? join(base, rel) : base)

  await excludeFromGit(top)

  // Já existe (equipe montada de novo na mesma pasta): reaproveita.
  if (existsSync(path)) {
    const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD'], path)
    if (branch) return { directory: inside(path), branch }
  }

  let branch = `duo/${paneName}`
  for (let n = 2; (await git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], top)) !== undefined; n++) {
    branch = `duo/${paneName}-${n}`
  }
  mkdirSync(root, { recursive: true })
  if ((await git(['worktree', 'add', '-b', branch, path, 'HEAD'], top)) === undefined) return undefined
  return { directory: inside(path), branch }
}
