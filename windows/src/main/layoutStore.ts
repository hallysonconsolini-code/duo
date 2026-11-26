import { readFileSync } from 'node:fs'
import { writeJSON } from '@shared/roles'
import { BUILT_IN_LAYOUTS, type ZoneTemplate, decodeZones, withFreshIDs } from '@shared/layout'
import type { SplitNode } from '@shared/types'
import { newID } from './stores'

/** Modelos de zonas salvos pelo usuário, em layouts.json (LayoutStore do Mac). */
export class LayoutStore {
  custom: ZoneTemplate[]

  constructor(private readonly file: string) {
    this.custom = []
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(raw)) {
        for (const item of raw) {
          const layout = decodeZones(item?.layout)
          if (typeof item?.id === 'string' && typeof item?.name === 'string' && layout) {
            this.custom.push({ id: item.id, name: item.name, layout })
          }
        }
      }
    } catch {
      // sem arquivo: sem modelos salvos
    }
  }

  get all(): ZoneTemplate[] {
    return [...BUILT_IN_LAYOUTS, ...this.custom]
  }

  template(id: string): ZoneTemplate | undefined {
    return this.all.find((t) => t.id === id)
  }

  /** Salva a forma das zonas (os ids são trocados por novos ao aplicar). */
  save(name: string, layout: SplitNode): ZoneTemplate {
    const trimmed = name.trim()
    const template: ZoneTemplate = {
      id: newID(),
      name: trimmed || `Layout ${this.custom.length + 1}`,
      layout: withFreshIDs(layout),
    }
    this.custom = [...this.custom, template]
    this.write()
    return template
  }

  remove(id: string): void {
    this.custom = this.custom.filter((t) => t.id !== id)
    this.write()
  }

  private write(): void {
    try {
      writeJSON(this.file, this.custom)
    } catch (error) {
      console.error('Duo: falha ao salvar layouts:', error)
    }
  }
}
