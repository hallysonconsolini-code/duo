import { useEffect, useMemo, useRef, useState } from 'react'
import { type AppState, type PaneRuntime, type PaneSpec, type Workspace, statusLabel, zoneIDs } from '@shared/types'
import { fitTerminal, focusTerminal, pruneTerminals, terminalFor } from './terminals'
import { UiGallery } from './ui/UiGallery'

const empty: AppState = { accounts: [], workspaces: [], runtime: {}, ready: false }

export function App() {
  const [state, setState] = useState<AppState>(empty)
  const [focused, setFocused] = useState<string>()

  useEffect(() => {
    const off = window.duo.onState(setState)
    void window.duo.getState().then(setState)
    return off
  }, [])

  useEffect(() => {
    const alive = new Set(state.workspaces.flatMap((w) => w.panes.map((p) => p.id)))
    pruneTerminals(alive)
  }, [state.workspaces])

  if (window.duoUiGallery) return <UiGallery />

  const selected = state.workspaces.find((w) => w.id === state.selectedID)

  return (
    <div className="app">
      <header className="tabs">
        {state.workspaces.map((ws) => (
          <div
            key={ws.id}
            className={`tab ${ws.id === state.selectedID ? 'tab-on' : ''}`}
            onClick={() => void window.duo.selectWorkspace(ws.id)}
            title={ws.directory}
          >
            <span>{ws.name}</span>
            <button
              className="tab-close"
              title="Fechar workspace"
              onClick={(e) => {
                e.stopPropagation()
                void window.duo.closeWorkspace(ws.id)
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button className="tab-add" title="Abrir pasta de projeto" onClick={() => void window.duo.openWorkspace()}>
          +
        </button>
        <div className="spacer" />
        {selected && (
          <button className="ghost" onClick={() => void window.duo.addPane(selected.id)}>
            + Painel
          </button>
        )}
      </header>
      <main className="content">
        {!state.ready && <div className="empty">Iniciando…</div>}
        {state.ready && !selected && (
          <div className="empty">
            <p>Nenhum workspace aberto.</p>
            <button className="primary" onClick={() => void window.duo.openWorkspace()}>
              Abrir pasta de projeto
            </button>
          </div>
        )}
        {state.ready && selected && (
          <WorkspaceView ws={selected} state={state} focused={focused} onFocus={setFocused} />
        )}
      </main>
    </div>
  )
}

/**
 * Painéis do workspace. A Fase 1 tem uma zona só (grid automático); cada zona do modelo
 * já é renderizada como uma área própria para as zonas de encaixe entrarem depois.
 */
function WorkspaceView(props: { ws: Workspace; state: AppState; focused?: string; onFocus(id: string): void }) {
  const { ws } = props
  const zones = useMemo(() => zoneIDs(ws.zones ?? { zone: ws.id }), [ws.zones, ws.id])
  return (
    <div className="zones">
      {zones.map((zone) => (
        <ZoneGrid key={zone} panes={ws.panes.filter((p) => (p.zone ?? ws.id) === zone)} {...props} />
      ))}
    </div>
  )
}

function ZoneGrid(props: { panes: PaneSpec[]; state: AppState; focused?: string; onFocus(id: string): void }) {
  const n = props.panes.length
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)))
  const rows = Math.max(1, Math.ceil(n / cols))
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
      {props.panes.map((pane) => (
        <PaneView
          key={pane.id}
          pane={pane}
          runtime={props.state.runtime[pane.id]}
          accountName={props.state.accounts.find((a) => a.id === pane.accountID)?.name ?? '?'}
          accountColor={props.state.accounts.find((a) => a.id === pane.accountID)?.colorHex ?? '#B6B7C0'}
          focused={props.focused === pane.id}
          onFocus={() => props.onFocus(pane.id)}
        />
      ))}
    </div>
  )
}

function PaneView(props: {
  pane: PaneSpec
  runtime?: PaneRuntime
  accountName: string
  accountColor: string
  focused: boolean
  onFocus(): void
}) {
  const { pane, runtime } = props
  const slot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = slot.current
    if (!el || pane.kind !== 'claude') return
    const entry = terminalFor(pane.id)
    el.appendChild(entry.host)
    const observer = new ResizeObserver(() => fitTerminal(pane.id))
    observer.observe(el)
    requestAnimationFrame(() => fitTerminal(pane.id))
    return () => {
      observer.disconnect()
      if (entry.host.parentElement === el) el.removeChild(entry.host)
    }
  }, [pane.id, pane.kind])

  useEffect(() => {
    if (props.focused) focusTerminal(pane.id)
  }, [props.focused, pane.id])

  const status = runtime?.status ?? 'starting'
  const mismatch =
    runtime?.requestedModel &&
    runtime.actualModel &&
    ['opus', 'sonnet', 'haiku', 'fable'].includes(runtime.requestedModel.toLowerCase()) &&
    !runtime.actualModel.toLowerCase().includes(runtime.requestedModel.toLowerCase())

  return (
    <section className={`pane ${props.focused ? 'pane-on' : ''}`} onMouseDown={props.onFocus}>
      <div className="pane-bar">
        <span className={`dot dot-${status}`} title={statusLabel[status]} />
        <strong>{pane.name}</strong>
        <span className="soft">{statusLabel[status]}</span>
        <span className="account" style={{ color: props.accountColor }}>
          {props.accountName}
        </span>
        {pane.model && <span className="soft">{pane.model}</span>}
        {mismatch && (
          <span className="warn">
            pediu {runtime!.requestedModel} · rodando {runtime!.actualModel}
          </span>
        )}
        <span className="title">{runtime?.title}</span>
        <button className="icon" title="Reiniciar (continua a conversa)" onClick={() => void window.duo.restartPane(pane.id, true)}>
          ↻
        </button>
        <button className="icon" title="Fechar painel" onClick={() => void window.duo.closePane(pane.id)}>
          ×
        </button>
      </div>
      {pane.kind === 'claude' ? (
        <div className="pane-body" ref={slot} />
      ) : (
        <div className="pane-body empty">claude.ai ainda não existe no Windows.</div>
      )}
    </section>
  )
}
