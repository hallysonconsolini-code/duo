import { useEffect, useRef, useState } from 'react'
import type { AppState, Catalog, PaneRuntime, PaneSpec, Workspace } from '@shared/types'
import { statusLabel } from '@shared/types'
import { type PaneDragHandlers, PaneGrid } from './layout/PaneGrid'
import { LayoutPicker } from './layout/LayoutPicker'
import { Settings } from './Settings'
import { RolePicker, TeamSetup } from './TeamSetup'
import { fitTerminal, focusTerminal, pruneTerminals, terminalFor } from './terminals'
import { DuoIcon } from './ui'
import { UiGallery } from './ui/UiGallery'

const empty: AppState = { accounts: [], workspaces: [], runtime: {}, ready: false, sidebarVisible: true }
const emptyCatalog: Catalog = { roles: [], archivedInUse: [], teams: [], lastAccounts: {}, layouts: [] }

/** Tela de equipe aberta: `workspaceID` = adicionar ao workspace; sem ele = nova equipe. */
type Setup = { workspaceID?: string } | undefined

const isMac = () => window.duo.platform === 'darwin'

export function App() {
  const [state, setState] = useState<AppState>(empty)
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog)
  const [focused, setFocused] = useState<string>()
  const [setup, setSetup] = useState<Setup>()
  const [settings, setSettings] = useState(false)
  // Abrir a tela de equipe fecha os Ajustes.
  useEffect(() => { if (setup) setSettings(false) }, [setup])
  /** Contadores de pedidos do menu do app para o botão de layout. */
  const [layoutOpen, setLayoutOpen] = useState(0)
  const [layoutNaming, setLayoutNaming] = useState(0)

  useEffect(() => {
    const offState = window.duo.onState(setState)
    const offCatalog = window.duo.onCatalog(setCatalog)
    const offUI = window.duo.onUICommand((command) => {
      if (command === 'saveLayout') setLayoutNaming((n) => n + 1)
      else setLayoutOpen((n) => n + 1)
    })
    void window.duo.getState().then(setState)
    void window.duo.getCatalog().then(setCatalog)
    return () => {
      offState()
      offCatalog()
      offUI()
    }
  }, [])

  // Novo membro: Ctrl+Shift+T (conta do painel em foco) e Ctrl+Shift+Alt+T (outra conta).
  // Ctrl+T sozinho é atalho do próprio Claude Code (lista de tarefas).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac() ? e.metaKey : e.ctrlKey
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
  /** Nova equipe ou Ajustes ocupando a área central no lugar dos painéis. */
  const screenOpen = !!setup || settings

  return (
    <div className="app">
      <header className="titlebar">
        <button
          className="titlebar-icon"
          title={`Mostrar/Esconder barra lateral (${isMac() ? '⌃⌘S' : 'Ctrl+Alt+S'})`}
          onClick={() => void window.duo.setSidebarVisible(!state.sidebarVisible)}
        >
          <DuoIcon symbol="sidebar.left" size={14} />
        </button>
        <span className="titlebar-name">Duo</span>
        <div className="spacer" />
        <LayoutPicker
          ws={screenOpen ? undefined : selected}
          layouts={catalog.layouts}
          openRequest={layoutOpen}
          namingRequest={layoutNaming}
        />
        <span className="hint">
          <b>{isMac() ? '⇧⌘T' : 'Ctrl+Shift+T'}</b> novo membro
        </span>
        <span className="hint">
          <b>{isMac() ? '⌥⇧⌘T' : 'Ctrl+Shift+Alt+T'}</b> outra conta
        </span>
      </header>
      <nav className="tabs">
        {state.workspaces.map((ws) => (
          <div
            key={ws.id}
            className={`tab ${ws.id === state.selectedID && !screenOpen ? 'tab-on' : ''}`}
            onClick={() => {
              setSetup(undefined)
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
        {selected && !screenOpen && (
          <>
            <button className="ghost" onClick={() => setSetup({ workspaceID: selected.id })}>
              + Equipe aqui
            </button>
            <button className="ghost" onClick={() => void window.duo.newMember({ workspaceID: selected.id, focusedPaneID: focused })}>
              + Membro
            </button>
          </>
        )}
      </nav>
      <div className="body">
        {state.sidebarVisible && (
          <Sidebar state={state} catalog={catalog} ws={screenOpen ? undefined : selected} focused={focused} onFocus={setFocused} />
        )}
        <main className="content">
          {!state.ready && <div className="empty">Iniciando…</div>}
          {state.ready && setup && (
            <TeamSetup state={state} catalog={catalog} workspaceID={setup.workspaceID} onClose={() => setSetup(undefined)} />
          )}
          {state.ready && settings && !setup && <Settings state={state} onClose={() => setSettings(false)} />}
          {state.ready && !screenOpen && !selected && (
            <div className="empty">
              <p>Nenhum workspace aberto.</p>
              <button className="primary" onClick={() => setSetup({})}>
                Nova equipe
              </button>
            </div>
          )}
          {state.ready && !screenOpen && selected && (
            <WorkspaceView ws={selected} state={state} catalog={catalog} focused={focused} onFocus={setFocused} />
          )}
        </main>
      </div>
    </div>
  )
}

/** Barra lateral: painéis do workspace e contas (Sidebar do Views.swift). */
function Sidebar(props: { state: AppState; catalog: Catalog; ws?: Workspace; focused?: string; onFocus(id: string): void }) {
  const roles = [...props.catalog.roles, ...props.catalog.archivedInUse]
  return (
    <aside className="sidebar">
      <div className="side-label">PAINÉIS</div>
      <div className="side-list">
        {!props.ws && <div className="side-empty">A equipe aparece aqui ao abrir.</div>}
        {props.ws?.panes.map((pane, i) => {
          const status = props.state.runtime[pane.id]?.status ?? 'starting'
          const role = pane.role ? roles.find((r) => r.id === pane.role) : undefined
          const account = props.state.accounts.find((a) => a.id === pane.accountID)
          return (
            <div
              key={pane.id}
              className={`side-row ${props.focused === pane.id ? 'side-row-on' : ''}`}
              onClick={() => props.onFocus(pane.id)}
              title={pane.directory}
            >
              <span className={`dot dot-${status}`} />
              <b>{pane.name}</b>
              {role ? (
                <span style={{ color: role.colorHex }}>{role.short}</span>
              ) : (
                <span style={{ color: account?.colorHex }}>{account?.name.toLowerCase()}</span>
              )}
              <span className="spacer" />
              <span className="side-index">{i + 1}</span>
            </div>
          )
        })}
      </div>
      <div className="side-label side-label-top">CONTAS</div>
      {props.state.accounts.map((a) => (
        <div key={a.id} className="side-row" title={a.configDir}>
          <span className="dot" style={{ background: a.colorHex }} />
          <span>{a.name}</span>
        </div>
      ))}
    </aside>
  )
}

function WorkspaceView(props: { ws: Workspace; state: AppState; catalog: Catalog; focused?: string; onFocus(id: string): void }) {
  const { state } = props
  return (
    <PaneGrid
      ws={props.ws}
      renderPane={(pane, drag) => (
        <PaneView
          pane={pane}
          drag={drag}
          runtime={state.runtime[pane.id]}
          catalog={props.catalog}
          accountName={state.accounts.find((a) => a.id === pane.accountID)?.name ?? '?'}
          accountColor={state.accounts.find((a) => a.id === pane.accountID)?.colorHex ?? '#B6B7C0'}
          focused={props.focused === pane.id}
          onFocus={() => props.onFocus(pane.id)}
        />
      )}
    />
  )
}

function PaneView(props: {
  pane: PaneSpec
  drag: PaneDragHandlers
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
    <section
      className={`pane ${props.focused ? 'pane-on' : ''} ${props.drag.moving ? 'pane-moving' : ''}`}
      onMouseDown={props.onFocus}
    >
      <div className="pane-bar" onPointerDown={props.drag.onBarPointerDown}>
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
