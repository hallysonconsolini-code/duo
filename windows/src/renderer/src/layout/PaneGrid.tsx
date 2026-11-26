// Zonas de encaixe e, dentro de cada uma, os painéis em grid automático (PaneGrid do Views.swift).
// Tudo em posição absoluta e na mesma ordem de DOM (por id): mover, trocar de lugar, trocar de
// modelo ou arrastar uma divisória só muda o retângulo de cada painel, sem recriar o terminal.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type Divider,
  type Edge,
  PADDING,
  type Rect,
  balancedAt,
  contains,
  dividers as dividersOf,
  gridFor,
  gridFrame,
  resizing,
  zoneFrames as zoneFramesOf,
  zoneIDs,
  zoneMinSize,
} from '@shared/layout'
import type { PaneSpec, SplitNode, Workspace } from '@shared/types'

/** Altura da barra do painel (de onde se arrasta). */
export const PANE_BAR_HEIGHT = 28

interface Move {
  pane: string
  /** Zona de destino (outra zona que não a do painel). */
  zone?: string
  /** Painel da mesma zona com que ele trocaria de lugar. */
  swap?: string
  /** Shift: criar uma zona nova nessa borda da zona sob o cursor. */
  newZone?: { zone: string; edge: Edge }
  shift: boolean
}

const sameMove = (a?: Move, b?: Move) =>
  a?.pane === b?.pane && a?.zone === b?.zone && a?.swap === b?.swap && a?.shift === b?.shift &&
  a?.newZone?.zone === b?.newZone?.zone && a?.newZone?.edge === b?.newZone?.edge

/** Metade da zona do lado onde a zona nova entra. */
function half(r: Rect, edge: Edge): Rect {
  switch (edge) {
    case 'left':
      return { ...r, width: r.width / 2 }
    case 'right':
      return { ...r, x: r.x + r.width / 2, width: r.width / 2 }
    case 'top':
      return { ...r, height: r.height / 2 }
    case 'bottom':
      return { ...r, y: r.y + r.height / 2, height: r.height / 2 }
  }
}

const style = (r: Rect) => ({ left: r.x, top: r.y, width: Math.max(0, r.width), height: Math.max(0, r.height) })

/** Props que cada painel recebe para o arrasto pela barra. */
export interface PaneDragHandlers {
  onBarPointerDown(e: React.PointerEvent): void
  moving: boolean
}

export function PaneGrid(props: {
  ws: Workspace
  /** Painel em zoom: ocupa a área toda; os outros ficam montados, escondidos. */
  zoomed?: string
  renderPane(pane: PaneSpec, drag: PaneDragHandlers): ReactNode
}) {
  const { ws } = props
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  /** Zonas durante o arrasto de uma divisória (ficam até o estado novo chegar do main). */
  const [live, setLive] = useState<SplitNode>()
  const [move, setMove] = useState<Move>()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const saved = ws.zones ?? { zone: ws.id }
  // Estado novo do main (ou outro workspace): a árvore local do arrasto sai.
  useEffect(() => setLive(undefined), [ws.zones, ws.id])
  const zones = useMemo(() => {
    if (!live) return saved
    const a = zoneIDs(live)
    const b = new Set(zoneIDs(saved))
    return a.length === b.size && a.every((z) => b.has(z)) ? live : saved
  }, [live, saved])

  const full: Rect = { x: PADDING, y: PADDING, width: size.width - 2 * PADDING, height: size.height - 2 * PADDING }
  const zoneFrames = zoneFramesOf(zones, full)
  const panesIn = (zone: string) => ws.panes.filter((p) => p.zone === zone)

  const frames = new Map<string, Rect>()
  for (const [zone, rect] of zoneFrames) {
    const inZone = panesIn(zone)
    const grid = gridFor(inZone.length)
    inZone.forEach((p, i) => frames.set(p.id, gridFrame(grid, grid.items[i], rect)))
  }
  const zoomed = props.zoomed && ws.panes.some((p) => p.id === props.zoomed) ? props.zoomed : undefined
  if (zoomed) frames.set(zoomed, full)
  const emptyZones = zoomed ? [] : zoneIDs(zones).filter((z) => panesIn(z).length === 0)
  const zoneMin = (zone: string) => zoneMinSize(panesIn(zone).length)

  // Refs para os handlers de janela lerem a geometria atual.
  const geo = useRef({ zoneFrames, frames, ws })
  geo.current = { zoneFrames, frames, ws }

  /** Onde o painel cairia com o mouse em (x, y). */
  const target = useCallback((paneID: string, x: number, y: number, shift: boolean): Move => {
    const { zoneFrames, frames, ws } = geo.current
    const pane = ws.panes.find((p) => p.id === paneID)
    const next: Move = { pane: paneID, shift }
    const zoneUnder = [...zoneFrames].find(([, r]) => contains(r, x, y))?.[0]
    if (shift && zoneUnder) {
      // Shift: a borda da zona mais próxima do mouse ganha uma zona nova.
      const r = zoneFrames.get(zoneUnder)!
      const dx = (x - r.x) / Math.max(r.width, 1)
      const dy = (y - r.y) / Math.max(r.height, 1)
      const d: [Edge, number][] = [['left', dx], ['right', 1 - dx], ['top', dy], ['bottom', 1 - dy]]
      next.newZone = { zone: zoneUnder, edge: d.reduce((a, b) => (b[1] < a[1] ? b : a))[0] }
      return next
    }
    const other = [...frames].find(([id, r]) => id !== paneID && contains(r, x, y))?.[0]
    if (other && ws.panes.find((p) => p.id === other)?.zone === pane?.zone) next.swap = other
    else if (zoneUnder && zoneUnder !== pane?.zone) next.zone = zoneUnder
    return next
  }, [])

  /** Arrasto pela barra: mostra as zonas; ao soltar, move, troca ou cria zona. */
  const startPaneDrag = (paneID: string, e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, select, input')) return
    const el = box.current
    if (!el) return
    const startX = e.clientX
    const startY = e.clientY
    let dragging = false
    let last = { x: 0, y: 0, shift: e.shiftKey }
    let current: Move | undefined

    const update = () => {
      const next = target(paneID, last.x, last.y, last.shift)
      if (!sameMove(current, next)) {
        current = next
        setMove(next)
      }
    }
    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return
      dragging = true
      const r = el.getBoundingClientRect()
      last = { x: ev.clientX - r.left, y: ev.clientY - r.top, shift: ev.shiftKey }
      update()
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Shift' || !dragging) return
      last = { ...last, shift: ev.type === 'keydown' }
      update()
    }
    const finish = (ev: PointerEvent | null) => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      setMove(undefined)
      if (!dragging || !ev) return
      const m = current
      if (m?.newZone) void window.duo.paneMoveToNewZone(paneID, m.newZone.edge, m.newZone.zone)
      else if (m?.swap) void window.duo.paneSwap(paneID, m.swap)
      else if (m?.zone) void window.duo.paneMoveToZone(paneID, m.zone)
    }
    const onUp = (ev: PointerEvent) => finish(ev)
    const onCancel = () => finish(null)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
  }

  /** Divisória: arrasto livre (com o mínimo dos painéis) e duplo clique equilibra. */
  const startDividerDrag = (d: Divider, e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    const start = zones
    const startPos = d.axis === 'horizontal' ? e.clientX : e.clientY
    let latest: SplitNode | undefined
    const onMove = (ev: PointerEvent) => {
      const delta = (d.axis === 'horizontal' ? ev.clientX : ev.clientY) - startPos
      latest = resizing(start, d.path, d.index, delta, d.splitRect, zoneMin)
      setLive(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      document.body.classList.remove('resizing-x', 'resizing-y')
      if (latest) void window.duo.layoutSetZones(ws.id, latest)
    }
    document.body.classList.add(d.axis === 'horizontal' ? 'resizing-x' : 'resizing-y')
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
  }

  // Ordem de DOM fixa (por id): o React nunca move o nó de um terminal.
  const ordered = useMemo(() => [...ws.panes].sort((a, b) => (a.id < b.id ? -1 : 1)), [ws.panes])

  return (
    <div className="pane-grid" ref={box}>
      {size.width > 0 &&
        emptyZones.map((z) => {
          const r = zoneFrames.get(z)
          return r ? (
            <div key={`empty-${z}`} className="zone-empty" style={style(r)}>
              solte um painel aqui
            </div>
          ) : null
        })}
      {ordered.map((pane) => {
        const r = frames.get(pane.id)
        const hidden = !r || (zoomed !== undefined && zoomed !== pane.id)
        return (
          <div key={pane.id} className={`pane-slot${hidden ? ' pane-slot-hidden' : ''}`} style={r ? style(r) : undefined}>
            {props.renderPane(pane, {
              onBarPointerDown: (e) => {
                if (!zoomed) startPaneDrag(pane.id, e)
              },
              moving: move?.pane === pane.id,
            })}
          </div>
        )
      })}
      {size.width > 0 &&
        !zoomed &&
        dividersOf(zones, full).map((d) => (
          <div
            key={d.id}
            className={`zone-divider zone-divider-${d.axis}`}
            style={style(d.rect)}
            onPointerDown={(e) => startDividerDrag(d, e)}
            onDoubleClick={() => void window.duo.layoutSetZones(ws.id, balancedAt(zones, d.path))}
            title="Arraste para redimensionar · duplo clique equilibra"
          />
        ))}
      {move && (
        <>
          {[...zoneFrames].map(([z, r]) => (
            <div
              key={`outline-${z}`}
              className={`zone-outline ${move.zone === z && !move.newZone ? 'zone-outline-target' : ''}`}
              style={style(r)}
            />
          ))}
          {move.newZone && zoneFrames.get(move.newZone.zone) && (
            <div className="zone-outline zone-outline-target" style={style(half(zoneFrames.get(move.newZone.zone)!, move.newZone.edge))} />
          )}
          {!move.newZone && move.swap && frames.get(move.swap) && (
            <div className="zone-outline zone-outline-target" style={style(frames.get(move.swap)!)} />
          )}
          <div className={`shift-hint ${move.shift ? 'shift-hint-on' : ''}`}>⇧ Shift: nova zona</div>
        </>
      )}
    </div>
  )
}
