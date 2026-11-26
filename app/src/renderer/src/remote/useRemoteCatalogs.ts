import { useEffect, useState } from 'react'
import type { AppState, Catalog } from '@shared/types'

/**
 * Catálogos (papéis, equipes e layouts) dos anfitriões, por hostID. Lê uma vez quando a lista de
 * anfitriões muda e depois só atualiza pelo evento onRemoteCatalog (o anfitrião manda o catálogo
 * logo depois de conectar e a cada mudança lá).
 */
export function useRemoteCatalogs(state: AppState): Record<string, Catalog> {
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({})
  const hostIDs = state.remotes.map((r) => r.hostID).join(',')

  useEffect(
    () => window.duo.onRemoteCatalog((hostID, catalog) => setCatalogs((current) => ({ ...current, [hostID]: catalog }))),
    [],
  )

  useEffect(() => {
    let stale = false
    const ids = hostIDs ? hostIDs.split(',') : []
    void Promise.all(ids.map(async (id) => [id, await window.duo.remoteCatalog(id)] as const)).then((entries) => {
      if (stale) return
      setCatalogs((current) => {
        const next: Record<string, Catalog> = {}
        for (const [id, catalog] of entries) {
          const c = current[id] ?? catalog
          if (c) next[id] = c
        }
        return next
      })
    })
    return () => {
      stale = true
    }
  }, [hostIDs])

  return catalogs
}
