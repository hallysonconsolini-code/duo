import { useEffect, useRef, useState } from 'react'
import type { AppState, Catalog, NoticePrefs, PaneRuntime, PaneSpec, Workspace } from '@shared/types'
import { DEFAULT_NOTICE_PREFS } from '@shared/types'
import { NoticeStack, useNotices } from './notices/Toast'
import { playSound } from './notices/sounds'
import { migrateLocalSoundPrefs } from './notices/prefs'
import { type WebControls, WebPane } from './panes/WebPane'
import { dropLine, hasFiles } from './panes/fileDrop'
import { statusLabel } from '@shared/types'
import { type PaneDragHandlers, PaneGrid } from './layout/PaneGrid'
import { LayoutPicker } from './layout/LayoutPicker'
import { Settings } from './Settings'
import { RolePicker, TeamSetup } from './TeamSetup'
import { applyPtySize, fitTerminal, focusTerminal, pruneTerminals, resyncTerminal, terminalFor } from './terminals'
import { DuoIcon } from './ui'
import { SwiftImport } from './SwiftImport'
import { RemoteBadge } from './remote/status'
import { useRemoteCatalogs } from './remote/useRemoteCatalogs'
import { UiGallery } from './ui/UiGallery'

const empty: AppState = {
  accounts: [],
  workspaces: [],
  runtime: {},
  ready: false,
  sidebarVisible: true,
  version: '',
  offerSwiftImport: false,
  noticePrefs: DEFAULT_NOTICE_PREFS as NoticePrefs,
  remoteAccounts: [],
  host: { enabled: false, port: 0, name: '', listening: false, devices: [] },
  remotes: [],
}

/** Conta de um painel: deste Duo ou de um anfitrião remoto. */
function accountOf(state: AppState, id: string): { name: string; colorHex: string; webStoreID?: string } | undefined {
  return state.accounts.find((a) => a.id === id) ?? state.remoteAccounts.find((a) => a.id === id)
}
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
  /** Importar do Duo Swift: aberto pelo menu Arquivo ou oferecido na primeira abertura. */
  const [swiftOpen, setSwiftOpen] = useState(false)
  const [swiftOffered, setSwiftOffered] = useState(false)
  useEffect(() => {
    if (state.offerSwiftImport && !swiftOffered) {
      setSwiftOffered(true)
      setSwiftOpen(true)
    }
  }, [state.offerSwiftImport, swiftOffered])
  // Abrir a tela de equipe fecha os Ajustes.
  useEffect(() => { if (setup) setSettings(false) }, [setup])
  /** Contadores de pedidos do menu do app para o botão de layout. */
  const [layoutOpen, setLayoutOpen] = useState(0)
  const [layoutNaming, setLayoutNaming] = useState(0)
  /** Painel em zoom (Ctrl+Enter / ⌘↩). */
  const [zoomed, setZoomed] = useState<string>()
  const notices = useNotices()
  const remoteCatalogs = useRemoteCatalogs(state)

  // Os handlers de eventos do main leem o estado atual por aqui.
  const live = useRef({ state, focused, setup, settings, zoomed })
  live.current = { state, focused, setup, settings, zoomed }

  /** Vai até um painel: troca de workspace se precisar, sai da tela de equipe e foca. */
  const reveal = (paneID: string) => {
    const ws = live.current.state.workspaces.find((w) => w.panes.some((p) => p.id === paneID))
    if (!ws) return
    setSetup(undefined)
    setSettings(false)
    if (live.current.zoomed && live.current.zoomed !== paneID) setZoomed(undefined)
    if (live.current.state.selectedID !== ws.id) void window.duo.selectWorkspace(ws.id)
    setFocused(paneID)
  }

  useEffect(() => {
    const offState = window.duo.onState(setState)
    const offCatalog = window.duo.onCatalog(setCatalog)
    const offUI = window.duo.onUICommand((command) => {
      if (command === 'saveLayout') setLayoutNaming((n) => n + 1)
      else if (command === 'swiftImport') setSwiftOpen(true)
      else if (command === 'toggleZoom') {
        const { focused, zoomed } = live.current
        setZoomed(zoomed ? undefined : focused)
      } else setLayoutOpen((n) => n + 1)
    })
    // Aviso de "terminou": não aparece para o painel em foco com a janela ativa (já está à vista).
    const offNotice = window.duo.onNotice((event) => {
      const { state, focused, setup, settings } = live.current
      const visible = !setup && !settings && state.selectedID === event.workspaceID && focused === event.paneID
      if (document.hasFocus() && visible) return
      notices.show({
        paneID: event.paneID,
        paneName: event.paneName,
        detail: event.detail,
        colorHex: event.colorHex,
        workspaceName: state.selectedID === event.workspaceID ? undefined : event.workspaceName,
      })
    })
    const offSound = window.duo.onPlaySound((id, volume) => void playSound(id, volume))
    const offReveal = window.duo.onReveal(reveal)
    void window.duo.getState().then(setState)
    void window.duo.getCatalog().then(setCatalog)
    void migrateLocalSoundPrefs()
    return () => {
      offState()
      offCatalog()
      offUI()
      offNotice()
      offSound()
      offReveal()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Arquivo solto fora de um painel não pode abrir na janela (o Electron navegaria para ele).
  useEffect(() => {
    const block = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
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
  const mod = isMac() ? '⌘' : 'Ctrl+'
  /** Nova equipe ou Ajustes ocupando a área central no lugar dos painéis. */
  const screenOpen = !!setup || settings || swiftOpen
  /** Workspace de um anfitrião usa os papéis e layouts de lá. */
  const catalogFor = (ws?: Workspace): Catalog =>
    ws?.remote ? (remoteCatalogs[ws.remote.hostID] ?? emptyCatalog) : catalog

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
        <span className="titlebar-version">{state.version}</span>
        {state.update && (
          <button className="update-chip" disabled={state.update.busy} onClick={() => void window.duo.installUpdate()}>
            {state.update.busy ? 'atualizando…' : `↑ ${state.update.version} disponível`}
          </button>
        )}
        <div className="spacer" />
        <LayoutPicker
          ws={screenOpen ? undefined : selected}
          // Os modelos de um anfitrião são só de leitura aqui: sem o botão de apagar.
          layouts={selected?.remote ? catalogFor(selected).layouts.map((l) => ({ ...l, builtIn: true })) : catalog.layouts}
          openRequest={layoutOpen}
          namingRequest={layoutNaming}
        />
        <span className="hint">
          <b>{isMac() ? '⇧⌘T' : 'Ctrl+Shift+T'}</b> novo membro
        </span>
        <span className="hint">
          <b>{isMac() ? '⌥⇧⌘T' : 'Ctrl+Shift+Alt+T'}</b> outra conta
        </span>
        <span className="hint">
          <b>{mod}{isMac() ? '↩' : 'Enter'}</b> zoom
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
            {ws.remote && <RemoteBadge tag={ws.remote} hosts={state.remotes} />}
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
          <Sidebar state={state} catalog={catalogFor(selected)} ws={screenOpen ? undefined : selected} focused={focused} onFocus={reveal} />
        )}
        <main className="content">
          {/* Todos os workspaces ficam montados (escondidos): terminais e claude.ai não recarregam. */}
          {state.ready &&
            state.workspaces.map((ws) => (
              <div key={ws.id} className={`ws-layer${!screenOpen && ws.id === state.selectedID && ws.panes.length ? '' : ' ws-layer-hidden'}`}>
                <WorkspaceView
                  ws={ws}
                  state={state}
                  catalog={catalogFor(ws)}
                  focused={focused}
                  zoomed={zoomed}
                  onFocus={setFocused}
                  onZoom={(id) => setZoomed(zoomed === id ? undefined : id)}
                />
              </div>
            ))}
          <NoticeStack items={notices.items} onDismiss={notices.dismiss} onOpen={reveal} />
          {!state.ready && <div className="empty">Iniciando…</div>}
          {state.ready && setup && (
            <TeamSetup
              key={setup.workspaceID ?? 'nova'}
              state={state}
              catalog={catalog}
              remoteCatalogs={remoteCatalogs}
              workspaceID={setup.workspaceID}
              onClose={() => setSetup(undefined)}
            />
          )}
          {state.ready && swiftOpen && <SwiftImport onClose={() => setSwiftOpen(false)} />}
          {state.ready && settings && !setup && <Settings state={state} onClose={() => setSettings(false)} />}
          {state.ready && !screenOpen && !selected && (
            <div className="empty">
              <p>Nenhum workspace aberto.</p>
              <button className="primary" onClick={() => setSetup({})}>
                Nova equipe
              </button>
            </div>
          )}
          {state.ready && !screenOpen && selected && selected.panes.length === 0 && (
            <div className="empty">
              <p>Workspace sem painéis.</p>
              <button className="primary" onClick={() => setSetup({ workspaceID: selected.id })}>
                Montar equipe
              </button>
            </div>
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
      <div className="side-label">
        PAINÉIS
        <span className="spacer" />
        {props.ws && <AddPaneMenu ws={props.ws} state={props.state} />}
      </div>
      <div className="side-list">
        {!props.ws && <div className="side-empty">A equipe aparece aqui ao abrir.</div>}
        {props.ws?.panes.map((pane, i) => {
          const status = props.state.runtime[pane.id]?.status ?? 'starting'
          const role = pane.role ? roles.find((r) => r.id === pane.role) : undefined
          const account = accountOf(props.state, pane.accountID)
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

/** "+" da barra lateral: Claude Code ou claude.ai de cada conta. */
function AddPaneMenu(props: { ws: Workspace; state: AppState }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close, true)
    return () => window.removeEventListener('pointerdown', close, true)
  }, [open])
  const pick = (run: () => Promise<unknown>) => {
    setOpen(false)
    void run()
  }
  const hostID = props.ws.remote?.hostID
  const accounts = hostID ? props.state.remoteAccounts.filter((a) => a.hostID === hostID) : props.state.accounts
  return (
    <div className="add-pane" ref={root}>
      <button className="add-pane-btn" title="Novo painel" onClick={() => setOpen(!open)}>
        +
      </button>
      {open && (
        <div className="add-pane-menu">
          {accounts.map((a) => (
            <button key={`c-${a.id}`} onClick={() => pick(() => window.duo.addPane(props.ws.id, a.id))}>
              Claude Code — {a.name}
            </button>
          ))}
          {!hostID && <div className="add-pane-sep" />}
          {!hostID && accounts.map((a) => (
            <button key={`w-${a.id}`} onClick={() => pick(() => window.duo.addWebPane(props.ws.id, a.id))}>
              claude.ai — {a.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function WorkspaceView(props: {
  ws: Workspace
  state: AppState
  catalog: Catalog
  focused?: string
  zoomed?: string
  onFocus(id: string): void
  onZoom(id: string): void
}) {
  const { state } = props
  // Voltou a conexão com o anfitrião: os terminais precisam da tela atual e de reenviar o tamanho.
  const connected = props.ws.remote?.connected
  const wasConnected = useRef(connected)
  useEffect(() => {
    if (connected && wasConnected.current === false) {
      for (const pane of props.ws.panes) if (pane.kind === 'claude') resyncTerminal(pane.id)
    }
    wasConnected.current = connected
    // Só a mudança de conexão importa, não cada estado novo do workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])
  return (
    <PaneGrid
      ws={props.ws}
      zoomed={props.zoomed}
      renderPane={(pane, drag) => (
        <PaneView
          pane={pane}
          drag={drag}
          zoomed={props.zoomed === pane.id}
          onZoom={() => props.onZoom(pane.id)}
          webStoreID={accountOf(state, pane.accountID)?.webStoreID}
          runtime={state.runtime[pane.id]}
          catalog={props.catalog}
          remoteBadge={props.ws.remote && <RemoteBadge tag={props.ws.remote} hosts={state.remotes} />}
          accountName={accountOf(state, pane.accountID)?.name ?? '?'}
          accountColor={accountOf(state, pane.accountID)?.colorHex ?? '#B6B7C0'}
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
  zoomed: boolean
  onZoom(): void
  webStoreID?: string
  runtime?: PaneRuntime
  catalog: Catalog
  remoteBadge?: React.ReactNode
  accountName: string
  accountColor: string
  focused: boolean
  onFocus(): void
}) {
  const { pane, runtime } = props
  const slot = useRef<HTMLDivElement>(null)
  const web = useRef<WebControls | null>(null)
  const [dropping, setDropping] = useState(false)

  /** Soltar arquivos digita os caminhos no prompt (com aspas no Windows), sem Enter. */
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      if (!dropping) setDropping(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
    },
    onDrop: (e: React.DragEvent) => {
      setDropping(false)
      if (!hasFiles(e)) return
      e.preventDefault()
      const paths = [...e.dataTransfer.files].map((f) => window.duo.pathForFile(f)).filter(Boolean)
      if (!paths.length) return
      window.duo.ptyInput(pane.id, `\x1b[200~${dropLine(paths, window.duo.platform)}\x1b[201~`)
      props.onFocus()
      focusTerminal(pane.id)
    },
  }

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

  useEffect(() => applyPtySize(pane.id, runtime?.cols, runtime?.rows), [pane.id, runtime?.cols, runtime?.rows])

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
        <span className={`dot ${pane.kind === 'web' ? 'dot-web' : `dot-${status}`}`} title={statusLabel[status]} />
        <strong>{pane.name}</strong>
        {props.remoteBadge}
        {role && (
          <span className="role" style={{ color: role.colorHex }}>
            {role.short}
          </span>
        )}
        <span className="soft">{pane.kind === 'web' ? 'claude.ai' : pane.awaitingRole ? 'escolhendo papel' : statusLabel[status]}</span>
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
        {pane.kind === 'web' ? (
          <>
            <button className="icon" title="Voltar" onClick={() => web.current?.back()}>
              ‹
            </button>
            <button className="icon" title="Início do claude.ai" onClick={() => web.current?.home()}>
              ⌂
            </button>
            <button className="icon" title="Recarregar" onClick={() => web.current?.reload()}>
              ↻
            </button>
          </>
        ) : (
          <button className="icon" title="Reiniciar (continua a conversa)" onClick={() => void window.duo.restartPane(pane.id, true)}>
            ↻
          </button>
        )}
        <button className="icon" title={props.zoomed ? 'Sair do zoom' : 'Zoom'} onClick={props.onZoom}>
          {props.zoomed ? '⤡' : '⤢'}
        </button>
        <button className="icon" title="Fechar painel" onClick={() => void window.duo.closePane(pane.id)}>
          ×
        </button>
      </div>
      {pane.awaitingRole ? (
        <RolePicker paneID={pane.id} catalog={props.catalog} onFocus={props.onFocus} />
      ) : pane.kind === 'claude' ? (
        <div className={`pane-body${dropping ? ' pane-drop' : ''}`} ref={slot} {...drop} />
      ) : props.webStoreID ? (
        <WebPane webStoreID={props.webStoreID} onFocus={props.onFocus} controls={web} />
      ) : (
        <div className="pane-body empty">Conta removida.</div>
      )}
    </section>
  )
}
