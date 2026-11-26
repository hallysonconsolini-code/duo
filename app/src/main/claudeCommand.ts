import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path'

/** Como iniciar um processo no PTY: executável e argumentos (sem shell no meio, quando dá). */
export interface Launch {
  file: string
  args: string[]
  /** true quando os argumentos passam pelo cmd.exe (não aceitam quebras de linha). */
  viaCmd: boolean
}

/** Lê uma variável do ambiente sem diferenciar maiúsculas (no Windows é "Path", não "PATH"). */
export function envGet(env: NodeJS.ProcessEnv | Record<string, string>, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase())
  return key ? env[key] : undefined
}

/** Procura um comando no PATH respeitando o PATHEXT do Windows. */
export function which(command: string, env: Record<string, string>): string | undefined {
  const isWin = process.platform === 'win32'
  const dirs = (envGet(env, 'PATH') ?? '').split(delimiter).filter(Boolean)
  const exts = isWin
    ? (envGet(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())
    : ['']
  if (isWin && extname(command)) exts.unshift('')
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = join(dir.replace(/^"|"$/g, ''), command + ext)
      if (existsSync(full)) return full
    }
  }
  return undefined
}

/** Locais em que o instalador nativo do Claude Code costuma pôr o binário no Windows. */
function windowsFallbacks(env: Record<string, string>): string[] {
  const home = envGet(env, 'USERPROFILE') ?? ''
  const appData = envGet(env, 'APPDATA') ?? ''
  return [
    join(home, '.local', 'bin', 'claude.exe'),
    join(appData, 'npm', 'claude.cmd'),
  ]
}

/**
 * O shim do npm (claude.cmd) só chama `node cli.js %*`. Rodar o node direto evita o cmd.exe,
 * que quebra argumentos com aspas e quebras de linha.
 */
function unwrapNpmShim(shim: string, env: Record<string, string>): Launch | undefined {
  let text: string
  try {
    text = readFileSync(shim, 'utf8')
  } catch {
    return undefined
  }
  const match = text.match(/"%(?:~)?dp0%\\?([^"]+\.(?:c|m)?js)"/i)
  if (!match) return undefined
  const script = resolve(dirname(shim), match[1].replace(/\\/g, '/'))
  if (!existsSync(script)) return undefined
  const localNode = join(dirname(shim), 'node.exe')
  const node = existsSync(localNode) ? localNode : which('node', env)
  if (!node) return undefined
  return { file: node, args: [script], viaCmd: false }
}

/** Aspas para uma linha do cmd.exe /s /c. */
function cmdQuote(arg: string): string {
  if (arg && !/[\s"&|<>^%!()]/.test(arg)) return arg
  return `"${arg.replace(/"/g, '""')}"`
}

/**
 * Comando para rodar o Claude Code com `args`.
 * - Windows: claude.exe direto; claude.cmd do npm vira `node cli.js`; senão cmd.exe /c.
 * - macOS/Linux (só desenvolvimento): shell de login interativo, para carregar o PATH do
 *   usuário (nvm, brew), e `exec claude "$@"` para não precisar escapar nada.
 */
export function claudeLaunch(args: string[], env: Record<string, string>): Launch {
  const override = envGet(env, 'DUO_CLAUDE')
  if (process.platform !== 'win32') {
    // DUO_CLAUDE (caminho absoluto) roda direto, sem shell: usado em testes com um claude falso.
    if (override && isAbsolute(override) && existsSync(override)) return { file: override, args, viaCmd: false }
    const shell = envGet(env, 'SHELL') || '/bin/zsh'
    return { file: shell, args: ['-l', '-i', '-c', 'exec claude "$@"', 'claude', ...args], viaCmd: false }
  }
  const found =
    (override && isAbsolute(override) && existsSync(override) ? override : undefined) ??
    which('claude', env) ??
    windowsFallbacks(env).find((p) => existsSync(p))
  if (found && extname(found).toLowerCase() === '.exe') return { file: found, args, viaCmd: false }
  if (found) {
    const unwrapped = unwrapNpmShim(found, env)
    if (unwrapped) return { ...unwrapped, args: [...unwrapped.args, ...args] }
  }
  const comspec = envGet(env, 'COMSPEC') || 'cmd.exe'
  const line = [cmdQuote(found ?? 'claude'), ...args.map(cmdQuote)].join(' ')
  return { file: comspec, args: ['/d', '/s', '/c', `"${line}"`], viaCmd: true }
}
