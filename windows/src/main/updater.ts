// Atualização automática no Windows (electron-updater + GitHub Releases do mesmo repositório
// do Mac). O Mac só olha o .dmg da release (Updater.swift), então o .exe e o latest.yml
// anexados pelo workflow não o confundem; release só do Mac (sem latest.yml) aqui vira
// "sem atualização", sem erro na tela.
import { app, dialog } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateInfo } from '@shared/types'

const { autoUpdater } = electronUpdater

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

  /** Só no app instalado do Windows (no dev e no Mac não há o que atualizar por aqui). */
  get supported(): boolean {
    return app.isPackaged && process.platform === 'win32'
  }

  /** `interactive` mostra diálogo também quando não há novidade ou dá erro. */
  async check(interactive: boolean): Promise<void> {
    if (!this.supported) {
      if (interactive) await dialog.showMessageBox({ message: 'Atualização automática só no app instalado do Windows.' })
      return
    }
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
      detail: `Você está na ${app.getVersion()}.\n\nO Duo vai fechar e reabrir. Os painéis retomam as conversas.`,
      buttons: ['Atualizar', 'Depois'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) await this.install()
  }

  private async install(): Promise<void> {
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
