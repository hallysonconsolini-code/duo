// Atualização automática no Windows (electron-updater + GitHub Releases do mesmo repositório
// do Mac). O Mac só olha o .dmg da release (Updater.swift), então o .exe e o latest.yml
// anexados pelo workflow não o confundem; release só do Mac (sem latest.yml) aqui vira
// "sem atualização", sem erro na tela.
import { createWriteStream, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app, dialog, net, shell } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateInfo } from '@shared/types'

const { autoUpdater } = electronUpdater

const REPO = 'hallysonconsolini-code/duo'

/** "0.4.10" > "0.4.9" (como o Updater.swift). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  }
  return false
}

export class Updater {
  info?: UpdateInfo

  constructor(
    private readonly onChange: () => void,
    /** Antes de fechar para instalar: encerra os painéis (eles retomam a conversa ao reabrir). */
    private readonly beforeInstall: () => void,
  ) {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.logger = null
  }

  /**
   * Windows: electron-updater. Mac: o Squirrel.Mac do electron-updater exige assinatura válida
   * (confere a da versão nova com a do app instalado), e o Duo Next é assinado ad-hoc; então,
   * como o Updater.swift, o Mac baixa o dmg da release e abre para o usuário arrastar.
   */
  get supported(): boolean {
    return app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin')
  }

  /** Mac: dmg desta arquitetura na última release (só o nome do Duo Next, nunca o do Swift). */
  private macAsset?: { url: string; name: string }

  /** `interactive` mostra diálogo também quando não há novidade ou dá erro. */
  async check(interactive: boolean): Promise<void> {
    if (!this.supported) {
      if (interactive) await dialog.showMessageBox({ message: 'Atualização automática só no app instalado.' })
      return
    }
    if (process.platform === 'darwin') return this.checkMac(interactive)
    try {
      const result = await autoUpdater.checkForUpdates()
      const version = result?.updateInfo.version
      if (result?.isUpdateAvailable && version) {
        this.info = { version, busy: false }
        this.onChange()
        if (interactive) await this.prompt()
      } else if (interactive) {
        await dialog.showMessageBox({ message: `Você já está na versão mais recente (${app.getVersion()}).` })
      }
    } catch (error) {
      if (interactive) {
        await dialog.showMessageBox({ type: 'warning', message: 'Não consegui procurar atualizações.', detail: String(error) })
      }
    }
  }

  async prompt(): Promise<void> {
    if (!this.info || this.info.busy) return
    const { response } = await dialog.showMessageBox({
      message: `Duo ${this.info.version} disponível`,
      detail:
        process.platform === 'darwin'
          ? `Você está na ${app.getVersion()}.\n\nO dmg vai para a pasta Downloads e abre; depois é só arrastar o app para Aplicativos.`
          : `Você está na ${app.getVersion()}.\n\nO Duo vai fechar e reabrir. Os painéis retomam as conversas.`,
      buttons: [process.platform === 'darwin' ? 'Baixar' : 'Atualizar', 'Depois'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) await this.install()
  }

  private async checkMac(interactive: boolean): Promise<void> {
    try {
      const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Duo' },
      })
      if (!res.ok) throw new Error(`GitHub respondeu ${res.status}`)
      const release = (await res.json()) as { tag_name?: string; assets?: { name: string; browser_download_url: string }[] }
      const version = (release.tag_name ?? '').replace(/^v/, '')
      const pattern = new RegExp(`^Duo-Next-${version.replace(/\./g, '\\.')}-${process.arch}\\.dmg$`)
      const asset = release.assets?.find((a) => pattern.test(a.name))
      if (asset && isNewer(version, app.getVersion())) {
        this.macAsset = { url: asset.browser_download_url, name: asset.name }
        this.info = { version, busy: false }
        this.onChange()
        if (interactive) await this.prompt()
      } else if (interactive) {
        await dialog.showMessageBox({ message: `Você já está na versão mais recente (${app.getVersion()}).` })
      }
    } catch (error) {
      if (interactive) await dialog.showMessageBox({ type: 'warning', message: 'Não consegui procurar atualizações.', detail: String(error) })
    }
  }

  /** Mac: baixa o dmg para Downloads, abre e explica o passo de arrastar. */
  private async installMac(): Promise<void> {
    const asset = this.macAsset
    if (!asset || !this.info) return
    this.info = { ...this.info, busy: true }
    this.onChange()
    try {
      const downloads = app.getPath('downloads')
      let dest = join(downloads, asset.name)
      for (let n = 1; existsSync(dest); n++) dest = join(downloads, asset.name.replace(/\.dmg$/, ` (${n}).dmg`))
      const res = await net.fetch(asset.url)
      if (!res.ok || !res.body) throw new Error(`download respondeu ${res.status}`)
      await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(dest))
      await shell.openPath(dest)
      await dialog.showMessageBox({
        message: `Duo Next ${this.info.version} baixado`,
        detail:
          'Feche o Duo Next e arraste o app da janela do disco para Aplicativos, substituindo o atual. ' +
          'Os painéis retomam as conversas quando ele abrir de novo.',
      })
    } catch (error) {
      await dialog.showMessageBox({ type: 'warning', message: 'Não consegui baixar a atualização.', detail: String(error) })
    }
    this.info = { ...this.info, busy: false }
    this.onChange()
  }

  private async install(): Promise<void> {
    if (process.platform === 'darwin') return this.installMac()
    if (!this.info) return
    this.info = { ...this.info, busy: true }
    this.onChange()
    try {
      await autoUpdater.downloadUpdate()
      this.beforeInstall()
      autoUpdater.quitAndInstall(false, true)
    } catch (error) {
      this.info = { ...this.info, busy: false }
      this.onChange()
      await dialog.showMessageBox({ type: 'warning', message: 'Não consegui atualizar.', detail: String(error) })
    }
  }
}
