// Operações de zona num workspace (Workspace.swift). Mudam o workspace no lugar.
import {
  type Edge,
  decodeZones,
  hasZone,
  inserting,
  newZoneID,
  pruned,
  withFreshIDs,
  zoneIDs,
} from '@shared/layout'
import type { SplitNode, Workspace } from '@shared/types'

export const zoneLayout = (ws: Workspace): SplitNode => ws.zones ?? { zone: ws.id }

/** Zona com menos painéis (vazias primeiro); no empate, a última na ordem da árvore. */
export function zoneForNewPane(ws: Workspace): string {
  const ids = zoneIDs(zoneLayout(ws))
  const counts = new Map<string, number>()
  for (const p of ws.panes) if (p.zone) counts.set(p.zone, (counts.get(p.zone) ?? 0) + 1)
  let best = ids[0]
  for (const id of ids) if ((counts.get(id) ?? 0) <= (counts.get(best) ?? 0)) best = id
  return best
}

/**
 * Garante zonas válidas e uma zona existente para cada painel. Nunca tira zonas: fechar um
 * painel deixa a zona dele como estava (vazia, se era o único).
 */
export function syncZones(ws: Workspace): void {
  ws.zones = (ws.zones && decodeZones(ws.zones)) ?? { zone: ws.id }
  const valid = new Set(zoneIDs(ws.zones))
  for (const pane of ws.panes) if (pane.zone && !valid.has(pane.zone)) delete pane.zone
  for (const pane of ws.panes) if (!pane.zone) pane.zone = zoneForNewPane(ws)
}

/** Troca as zonas pelas de um modelo (ids novos). Painel 1 na zona 1…; o excesso pela regra do painel novo. */
export function applyTemplate(ws: Workspace, template: SplitNode): void {
  const layout = withFreshIDs(template)
  const ids = zoneIDs(layout)
  ws.zones = layout
  ws.panes.forEach((p, i) => {
    if (i < ids.length) p.zone = ids[i]
    else delete p.zone
  })
  syncZones(ws)
}

/** Põe o painel na zona, depois dos que já estão lá. */
export function movePane(ws: Workspace, paneID: string, zone: string): void {
  if (!hasZone(zoneLayout(ws), zone)) return
  const i = ws.panes.findIndex((p) => p.id === paneID)
  if (i < 0 || ws.panes[i].zone === zone) return
  const [pane] = ws.panes.splice(i, 1)
  pane.zone = zone
  let after = -1
  ws.panes.forEach((p, j) => {
    if (p.zone === zone) after = j
  })
  ws.panes.splice(after < 0 ? ws.panes.length : after + 1, 0, pane)
}

/** Cria uma zona no lado `edge` da zona `target` (dividindo-a) e põe o painel nela. */
export function splitZone(ws: Workspace, target: string, edge: Edge, paneID: string): void {
  if (!hasZone(zoneLayout(ws), target)) return
  const id = newZoneID()
  ws.zones = inserting(zoneLayout(ws), id, edge, target)
  movePane(ws, paneID, id)
}

/** Tira as zonas sem painel (o espaço vai para a vizinha). Sobra pelo menos uma. */
export function removeEmptyZones(ws: Workspace): void {
  const used = new Set(ws.panes.flatMap((p) => (p.zone ? [p.zone] : [])))
  ws.zones = pruned(zoneLayout(ws), used) ?? { zone: zoneIDs(zoneLayout(ws))[0] }
  syncZones(ws)
}

/** Troca dois painéis de lugar na ordem do grid. Em zonas diferentes, trocam de zona também. */
export function swapPanes(ws: Workspace, a: string, b: string): void {
  const i = ws.panes.findIndex((p) => p.id === a)
  const j = ws.panes.findIndex((p) => p.id === b)
  if (i < 0 || j < 0 || i === j) return
  const za = ws.panes[i].zone
  ws.panes[i].zone = ws.panes[j].zone
  ws.panes[j].zone = za
  ;[ws.panes[i], ws.panes[j]] = [ws.panes[j], ws.panes[i]]
}

/** Grava zonas vindas da interface (arrasto de divisória), só se forem as mesmas zonas. */
export function setZones(ws: Workspace, zones: unknown): boolean {
  const decoded = decodeZones(zones)
  if (!decoded) return false
  const now = new Set(zoneIDs(zoneLayout(ws)))
  const next = zoneIDs(decoded)
  if (next.length !== now.size || next.some((z) => !now.has(z))) return false
  ws.zones = decoded
  return true
}

export function hasEmptyZone(ws: Workspace): boolean {
  return zoneIDs(zoneLayout(ws)).some((z) => !ws.panes.some((p) => p.zone === z))
}
