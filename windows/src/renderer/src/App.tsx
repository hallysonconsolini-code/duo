import { useEffect, useMemo, useRef, useState } from 'react'
import { type AppState, type Catalog, type PaneRuntime, type PaneSpec, type Workspace, statusLabel, zoneIDs } from '@shared/types'
import { Settings } from './Settings'
import { RolePicker, TeamSetup } from './TeamSetup'
import { fitTerminal, focusTerminal, pruneTerminals, terminalFor } from './terminals'
import { UiGallery } from './ui/UiGallery'

const empty: AppState = { accounts: [], workspaces: [], runtime: {}, ready: false }
const emptyCatalog: Catalog = { roles: [], archivedInUse: [], teams: [], lastAccounts: {} }

/** Tela de equipe aberta: `workspaceID` = adicionar ao workspace; sem ele = nova equipe. */
type Setup = { workspaceID?: string } | undefined

export function App() {
  const [state, setState] = useState<AppState>(empty)
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog)
  const [focused, setFocused] = useState<string>()
  const [setup, setSetup] = useState<Setup>()
  const [settings, setSettings] = useState(false)
  // Abrir a tela de equipe fecha os Ajustes.
  useEffect(() => { if (setup) setSettings(false) }, [setup])

  useEffect(() => {
    const offState = window.duo.onState(setState)
    const offCatalog = window.duo.onCatalog(setCatalog)
    void window.duo.getState().then(setState)
    void window.duo.getCatalog().then(setCatalog)
    return () => {
      offState()
      offCatalog()
    }
  }, [])

  // Novo membro: Ctrl+Shift+T (conta do painel em foco) e Ctrl+Shift+Alt+T (outra conta).
  // Provisório: Ctrl+T sozinho é atalho do próprio Claude Code (lista de tarefas).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = window.duo.platform === 'darwin' ? e.metaKey : e.ctrlKey
      if (!mod || !e.shiftKey || e.code !== 'KeyT' || !state.selectedID) return
      e.preventDefault()
      e.stopPropagation()
      void window.duo.newMember({ workspaceID: state.selectedID, focusedPaneID: focused, otherAccount: e.altKey })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [state.selectedID, focused])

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
            onClick={() => {
              setSettings(false)
              void window.duo.selectWorkspace(ws.id)
            }}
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
        <button className="tab-add" title="Nova equipe" onClick={() => setSetup({})}>
          +
        </button>
        <div className="spacer" />
        <button
          className="ghost"
          onClick={() => {
            setSetup(undefined)
            setSettings(true)
          }}
        >
          Ajustes
        </button>
        {selected && (
          <>
            <button className="ghost" onClick={() => setSetup({ workspaceID: selected.id })}>
              + Equipe aqui
            </button>
            <button
              className="ghost"
              onClick={() => void window.duo.newMember({ workspaceID: selected.id, focusedPaneID: focused })}
            >
              + Membro
            </button>
            <button
              className="ghost"
              onClick={() => void window.duo.newMember({ workspaceID: selected.id, focusedPaneID: focused, otherAccount: true })}
            >
              + Membro (outra conta)
            </button>
          </>
        )}
      </header>
      <main className="content">
        {!state.ready && <div className="empty">Iniciando…</div>}
        {state.ready && setup && (
          <TeamSetup state={state} catalog={catalog} workspaceID={setup.workspaceID} onClose={() => setSetup(undefined)} />
        )}
        {state.ready && settings && !setup && <Settings state={state} onClose={() => setSettings(false)} />}
        {state.ready && !setup && !settings && !selected && (
          <div className="empty">
            <p>Nenhum workspace aberto.</p>
            <button className="primary" onClick={() => setSetup({})}>
              Nova equipe
            </button>
          </div>
        )}
        {state.ready && !setup && !settings && selected && (
          <WorkspaceView ws={selected} state={state} catalog={catalog} focused={focused} onFocus={setFocused} />
        )}
      </main>
    </div>
  )
}

/**
 * Painéis do workspace. A Fase 1 tem uma zona só (grid automático); cada zona do modelo
 * já é renderizada como uma área própria para as zonas de encaixe entrarem depois.
 */
function WorkspaceView(props: { ws: Workspace; state: AppState; catalog: Catalog; focused?: string; onFocus(id: string): void }) {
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

function ZoneGrid(props: { panes: PaneSpec[]; state: AppState; catalog: Catalog; focused?: string; onFocus(id: string): void }) {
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
          catalog={props.catalog}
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
  catalog: Catalog
  accountName: string
  accountColor: string
  focused: boolean
  onFocus(): void
}) {
  const { pane, runtime } = props
  const slot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = slot.current
    if (!el || pane.kind !== 'claude' || pane.awaitingRole) return
    const entry = terminalFor(pane.id)
    el.appendChild(entry.host)
    const observer = new ResizeObserver(() => fitTerminal(pane.id))
    observer.observe(el)
    requestAnimationFrame(() => fitTerminal(pane.id))
    return () => {
      observer.disconnect()
      if (entry.host.parentElement === el) el.removeChild(entry.host)
    }
  }, [pane.id, pane.kind, pane.awaitingRole])

  useEffect(() => {
    if (props.focused) focusTerminal(pane.id)
  }, [props.focused, pane.id])

  const status = runtime?.status ?? 'starting'
  const role = pane.role
    ? [...props.catalog.roles, ...props.catalog.archivedInUse].find((r) => r.id === pane.role)
    : undefined

  return (
    <section className={`pane ${props.focused ? 'pane-on' : ''}`} onMouseDown={props.onFocus}>
      <div className="pane-bar">
        <span className={`dot dot-${status}`} title={statusLabel[status]} />
        <strong>{pane.name}</strong>
        {role && (
          <span className="role" style={{ color: role.colorHex }}>
            {role.short}
          </span>
        )}
        <span className="soft">{pane.awaitingRole ? 'escolhendo papel' : statusLabel[status]}</span>
        <span className="account" style={{ color: props.accountColor }}>
          {props.accountName}
        </span>
        {runtime?.modelWarning ? (
          <span className="warn" title="A conta não está usando o modelo pedido (sem acesso ou limite esgotado).">
            {runtime.modelWarning}
          </span>
        ) : (
          pane.model && <span className="soft">{pane.model}</span>
        )}
        {pane.branch && <span className="soft">{pane.branch}</span>}
        <span className="title">{runtime?.title}</span>
        <button className="icon" title="Reiniciar (continua a conversa)" onClick={() => void window.duo.restartPane(pane.id, true)}>
          ↻
        </button>
        <button className="icon" title="Fechar painel" onClick={() => void window.duo.closePane(pane.id)}>
          ×
        </button>
      </div>
      {pane.awaitingRole ? (
        <RolePicker paneID={pane.id} catalog={props.catalog} />
      ) : pane.kind === 'claude' ? (
        <div className="pane-body" ref={slot} />
      ) : (
        <div className="pane-body empty">claude.ai ainda não existe no Windows.</div>
      )}
    </section>
  )
}
