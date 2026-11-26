// Botão de modelos de zonas na barra de título (LayoutPicker.swift): miniaturas dos modelos,
// salvar o layout atual como modelo e apagar os salvos.
import { useEffect, useRef, useState } from 'react'
import { type Rect, sameShape, zoneFrames } from '@shared/layout'
import type { LayoutInfo, Workspace } from '@shared/types'
import { DuoButton, DuoIcon } from '../ui'

export function LayoutThumbnail(props: { layout: LayoutInfo['layout']; active: boolean; width?: number; height?: number }) {
  const w = props.width ?? 96
  const h = props.height ?? 60
  const frames = [...zoneFrames(props.layout, { x: 1, y: 1, width: w - 2, height: h - 2 }, 3).values()]
  return (
    <svg width={w} height={h} className="layout-thumb" aria-hidden>
      {frames.map((r: Rect, i) => (
        <rect key={i} x={r.x + 0.5} y={r.y + 0.5} width={Math.max(0, r.width - 1)} height={Math.max(0, r.height - 1)} rx={3}
          className={props.active ? 'thumb-zone thumb-zone-on' : 'thumb-zone'} />
      ))}
    </svg>
  )
}

export function LayoutPicker(props: { ws?: Workspace; layouts: LayoutInfo[]; openRequest: number; namingRequest: number }) {
  const [open, setOpen] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const ws = props.ws
  const current = ws ? (ws.zones ?? { zone: ws.id }) : undefined

  // Pedidos do menu do app.
  useEffect(() => {
    if (props.openRequest) setOpen(true)
  }, [props.openRequest])
  useEffect(() => {
    if (!props.namingRequest) return
    setOpen(true)
    setNaming(true)
  }, [props.namingRequest])
  useEffect(() => {
    if (naming) input.current?.focus()
  }, [naming, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const close = () => {
    setOpen(false)
    setNaming(false)
    setName('')
  }

  const save = () => {
    if (!ws) return
    void window.duo.layoutSave(ws.id, name)
    close()
  }

  return (
    <div className="layout-picker" ref={root}>
      <button className="titlebar-icon" disabled={!ws} title="Layout das zonas" onClick={() => setOpen(!open)}>
        <DuoIcon symbol="square.split.2x2" size={14} />
      </button>
      {open && ws && current && (
        <div className="layout-panel">
          <div className="layout-label">LAYOUT</div>
          <div className="layout-tiles">
            {props.layouts.map((t) => {
              const active = sameShape(t.layout, current)
              return (
                <div key={t.id} className={`layout-tile ${active ? 'layout-tile-on' : ''}`}
                  onClick={() => {
                    void window.duo.layoutApply(ws.id, t.id)
                    close()
                  }}>
                  <LayoutThumbnail layout={t.layout} active={active} />
                  <span>{t.name}</span>
                  {!t.builtIn && (
                    <button className="layout-delete" title="Apagar modelo"
                      onClick={(e) => {
                        e.stopPropagation()
                        void window.duo.layoutRemove(t.id)
                      }}>
                      ×
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="layout-actions">
            {naming ? (
              <>
                <input ref={input} className="duo-field layout-name" placeholder="Nome do modelo" value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') save()
                  }} />
                <DuoButton kind="primary" onClick={save}>Salvar</DuoButton>
                <DuoButton kind="ghost" onClick={() => setNaming(false)}>Cancelar</DuoButton>
              </>
            ) : (
              <>
                <DuoButton kind="ghost" onClick={() => setNaming(true)}>Salvar layout atual…</DuoButton>
                <DuoButton kind="ghost" onClick={() => void window.duo.layoutBalance(ws.id)}>Equilibrar</DuoButton>
                <DuoButton kind="ghost" onClick={() => void window.duo.layoutRemoveEmpty(ws.id)}>Remover vazias</DuoButton>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
