// claude.ai dentro do app (WebPane.swift): um <webview> por conta, com partição persistente
// própria ("persist:duo-web-<webStoreID>"), então cada conta mantém cookies e login separados.
import { existsSync } from 'node:fs'
import { join, parse } from 'node:path'
import { type Session, type WebContents, app, session, shell } from 'electron'

export const WEB_PARTITION_PREFIX = 'persist:duo-web-'
export const WEB_HOME = 'https://claude.ai/'

/** Hosts que abrem dentro do app (login e o próprio Claude). O resto vai para o navegador padrão. */
export function isInternal(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return true
  }
  if (['about:', 'blob:', 'data:'].includes(url.protocol)) return true
  const host = url.hostname.toLowerCase()
  const allowed = ['claude.ai', 'claude.com', 'anthropic.com', 'google.com', 'gstatic.com', 'apple.com',
    'microsoft.com', 'microsoftonline.com', 'live.com', 'cloudflare.com', 'stripe.com', 'stripe.network']
  return allowed.some((a) => host === a || host.endsWith(`.${a}`))
}

/**
 * UA sem "Electron/…" nem o nome do app: o Google recusa login em navegador embutido
 * (no Mac o Duo usa o UA do Safari pelo mesmo motivo).
 */
export function cleanUserAgent(ua: string): string {
  return ua.replace(/\s(Electron|duo-windows|Duo)\/\S+/gi, '')
}

const prepared = new WeakSet<Session>()

/** Downloads e permissões da partição de uma conta (uma vez por sessão). */
function prepareSession(ses: Session): void {
  if (prepared.has(ses)) return
  prepared.add(ses)
  ses.setUserAgent(cleanUserAgent(ses.getUserAgent()))
  ses.setPermissionRequestHandler((wc, permission, done) => {
    const host = (() => {
      try {
        return new URL(wc.getURL()).hostname
      } catch {
        return ''
      }
    })()
    const claude = host === 'claude.ai' || host.endsWith('.claude.ai')
    done(claude && ['media', 'clipboard-sanitized-write', 'notifications', 'fullscreen'].includes(permission))
  })
  ses.on('will-download', (_e, item) => {
    const downloads = app.getPath('downloads')
    const { name, ext } = parse(item.getFilename())
    let dest = join(downloads, `${name}${ext}`)
    for (let n = 1; existsSync(dest); n++) dest = join(downloads, `${name} (${n})${ext}`)
    item.setSavePath(dest)
    item.once('done', (_ev, state) => {
      if (state === 'completed') shell.showItemInFolder(dest)
    })
  })
}

/** Links externos no navegador padrão; popups internos (login) numa janela pequena, na mesma partição. */
function guard(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (!isInternal(url)) {
      void shell.openExternal(url)
      return { action: 'deny' }
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, title: 'Login' },
    }
  })
  contents.on('will-navigate', (event, url) => {
    if (!isInternal(url)) {
      event.preventDefault()
      void shell.openExternal(url)
    }
  })
  contents.on('did-create-window', (child) => guard(child.webContents))
}

/** Só aceita <webview> do claude.ai com a partição de uma conta, sem Node nem preload. */
export function setUpWebPanes(host: WebContents): void {
  host.on('will-attach-webview', (event, prefs, params) => {
    const partition = params.partition ?? ''
    if (!partition.startsWith(WEB_PARTITION_PREFIX) || !params.src.startsWith(WEB_HOME)) {
      event.preventDefault()
      return
    }
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    prepareSession(session.fromPartition(partition))
  })
  host.on('did-attach-webview', (_e, contents) => guard(contents))
}

/** Apaga cookies e dados do claude.ai de uma conta (logout do web). */
export async function clearWebData(webStoreID: string): Promise<void> {
  await session.fromPartition(WEB_PARTITION_PREFIX + webStoreID).clearStorageData()
}
