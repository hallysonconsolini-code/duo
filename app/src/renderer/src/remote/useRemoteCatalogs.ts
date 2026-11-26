import { useEffect, useState } from 'react'
import type { AppState, Catalog } from '@shared/types'

/**
 * Catálogos (papéis, equipes e layouts) dos anfitriões, por hostID. O IPC é só de leitura sob
 * demanda, então relê a cada estado novo e só atualiza quando o conteúdo muda.
 */
export function useRemoteCatalogs(state: AppState): Record<string, Catalog> {
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({})
  useEffect(() => {
    let stale = false
    void Promise.all(
      state.remotes.map(async (r) => [r.hostID, await window.duo.remoteCatalog(r.hostID)] as const),
    ).then((entries) => {
      if (stale) return
      const next = Object.fromEntries(entries.filter((e): e is readonly [string, Catalog] => !!e[1]))
      setCatalogs((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    })
    return () => {
      stale = true
    }
  }, [state])
  return catalogs
}
