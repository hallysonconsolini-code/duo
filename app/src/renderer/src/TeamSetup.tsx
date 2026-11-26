// Tela de nova equipe, na área central. Porte do TeamSetupView.swift.
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { TeamSlot, TeamTemplate } from '@shared/teams'
import { type AccountInfo, type AppState, type Catalog, type RoleInfo, nextPaneName } from '@shared/types'
import { EFFORTS, EFFORT_LABELS, MODELS, screenKeys } from './options'
import { remoteErrorText } from './remote/errors'
import { FolderBrowser } from './remote/FolderBrowser'
import { RoleEditor } from './RoleEditor'
import {
  CountStepper, DuoButton, DuoField, DuoIcon, DuoMenuPicker, GlyphButton, RoleIcon, SectionHeader, SectionLabel,
  SegmentedChoice,
} from './ui'
import './screens.css'

// Ids fixos dos templates do Duo (teams.ts, que o renderer só importa como tipo).
const STANDARD_ID = '00000000-0000-0000-0000-00000000D001'
const BUILT_IN_IDS = [STANDARD_ID, '00000000-0000-0000-0000-00000000D002']

type Choice = { kind: 'single' } | { kind: 'template'; id: string } | { kind: 'custom' }

const EMPTY_CATALOG: Catalog = { roles: [], archivedInUse: [], teams: [], lastAccounts: {}, layouts: [] }
const LOCAL = 'local'

const newID = () => crypto.randomUUID().toUpperCase()

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

/** Compara pastas como o main: sem barra no fim e, no Windows, sem diferenciar maiúsculas. */
const samePath = (a: string, b: string) => {
  const clean = (p: string) => {
    const trimmed = p.replace(/(?<=.)[\\/]+$/, '')
    return window.duo.platform === 'win32' ? trimmed.toLowerCase() : trimmed
  }
  return clean(a) === clean(b)
}

/** O anfitrião abre e publica o workspace; espera ele chegar no estado para selecionar a aba. */
async function selectWhenPublished(workspaceID: string) {
  for (let i = 0; i < 30; i++) {
    const state = await window.duo.getState()
    if (state.workspaces.some((w) => w.id === workspaceID)) return window.duo.selectWorkspace(workspaceID)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

export function TeamSetup(props: {
  state: AppState
  catalog: Catalog
  remoteCatalogs: Record<string, Catalog>
  workspaceID?: string
  onClose(): void
}) {
  const { state } = props
  const isNew = props.workspaceID === undefined
  const target = state.workspaces.find((w) => w.id === props.workspaceID)

  /** "Onde": undefined = este computador. Num workspace existente, é o dele. */
  const [chosenHost, setChosenHost] = useState<string>()
  const hostID = target ? target.remote?.hostID : chosenHost
  const host = state.remotes.find((r) => r.hostID === hostID)
  const hostName = host?.hostName ?? target?.remote?.hostName ?? 'anfitrião'
  const offline = !!hostID && !host?.connected
  const connectedHosts = state.remotes.filter((r) => r.connected)
  // Num anfitrião, papéis, equipes e contas são os de lá.
  const catalog = hostID ? (props.remoteCatalogs[hostID] ?? EMPTY_CATALOG) : props.catalog
  const accounts: Pick<AccountInfo, 'id' | 'name' | 'colorHex'>[] = hostID
    ? state.remoteAccounts.filter((a) => a.hostID === hostID)
    : state.accounts

  const [picked, setPicked] = useState<string>()
  const [browsing, setBrowsing] = useState(false)
  const directory = target?.directory ?? picked
  const openWorkspace =
    target ??
    (directory
      ? state.workspaces.find(
          (w) => w.remote?.hostID === hostID && (hostID ? w.directory === directory : samePath(w.directory, directory)),
        )
      : undefined)

  const [choice, setChoice] = useState<Choice>({ kind: 'template', id: STANDARD_ID })
  const [slots, setSlots] = useState<TeamSlot[]>([])
  const [singleAccount, setSingleAccount] = useState<string>()
  const [savingName, setSavingName] = useState<string>()
  /** Papel aberto no editor, no lugar da lista de equipes. */
  const [editing, setEditing] = useState<{ role: RoleInfo; isNew: boolean }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const root = useRef<HTMLDivElement>(null)

  const defaultAccount = (roleID: string) => {
    const last = catalog.lastAccounts[roleID]
    return accounts.some((a) => a.id === last) ? last : accounts[0]?.id
  }
  const roleInfo = (id: string) => [...catalog.roles, ...catalog.archivedInUse].find((r) => r.id === id)
  const orderOf = (id: string) => {
    const i = catalog.roles.findIndex((r) => r.id === id)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }

  /** Monta a composição de um template. Papéis arquivados ficam de fora. */
  const templateSlots = (team: TeamTemplate | undefined): TeamSlot[] =>
    (team?.slots ?? [])
      .filter((s) => catalog.roles.some((r) => r.id === s.role))
      .map((s) => ({ ...s, id: newID(), accountID: defaultAccount(s.role) }))

  const select = (next: Choice) => {
    setChoice(next)
    setSavingName(undefined)
    setSlots(next.kind === 'template' ? templateSlots(catalog.teams.find((t) => t.id === next.id)) : [])
  }

  // A equipe padrão entra assim que o catálogo do lugar escolhido chega.
  const started = useRef<string>(undefined)
  useEffect(() => {
    const place = hostID ?? LOCAL
    if (started.current === place || catalog.teams.length === 0) return
    started.current = place
    select({ kind: 'template', id: STANDARD_ID })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, hostID])

  /** Trocar de lugar descarta pasta, contas e composição, que são de cada máquina. */
  const changePlace = (place: string) => {
    const next = place === LOCAL ? undefined : place
    if (next === hostID) return
    started.current = undefined
    setChosenHost(next)
    setPicked(undefined)
    setBrowsing(false)
    setSingleAccount(undefined)
    setSlots([])
    setChoice({ kind: 'template', id: STANDARD_ID })
    setSavingName(undefined)
    setError(undefined)
  }

  // Foco na tela, para o Esc e o Enter funcionarem (também ao voltar do editor).
  useEffect(() => {
    if (!editing) root.current?.focus()
  }, [editing])

  /** Mexer na composição de um template vira equipe personalizada. */
  const edited = () => setChoice((c) => (c.kind === 'template' ? { kind: 'custom' } : c))

  const add = (role: RoleInfo) => {
    const slot: TeamSlot = {
      id: newID(), role: role.id, model: role.defaultModel, effort: role.defaultEffort, accountID: defaultAccount(role.id),
    }
    // Mantém os papéis agrupados na ordem do catálogo.
    setSlots((list) => {
      let at = 0
      list.forEach((s, i) => {
        if (orderOf(s.role) <= orderOf(role.id)) at = i + 1
      })
      return [...list.slice(0, at), slot, ...list.slice(at)]
    })
    edited()
  }
  const removeAt = (index: number) => {
    if (index < 0) return
    setSlots((list) => list.filter((_, i) => i !== index))
    edited()
  }
  const patch = (id: string, change: Partial<TeamSlot>) =>
    setSlots((list) => list.map((s) => (s.id === id ? { ...s, ...change } : s)))

  const run = async (action: () => Promise<void>) => {
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError(remoteErrorText(e))
    }
  }

  const saveTemplate = () => {
    const name = savingName?.trim()
    if (!name) return
    void run(async () => {
      const template = await window.duo.teamSave(name, slots)
      setSavingName(undefined)
      setChoice({ kind: 'template', id: template.id })
    })
  }

  const single = choice.kind === 'single'
  const canConfirm = !!directory && !busy && !offline && (single || slots.length > 0)
  const verb = openWorkspace ? 'Adicionar' : 'Abrir'
  const confirmTitle = busy ? 'Abrindo…' : single ? verb : `${verb} equipe (${slots.length})`

  const confirm = () => {
    if (!canConfirm) return
    setBusy(true)
    void run(async () => {
      const request = {
        directory,
        workspaceID: target?.id,
        slots: single ? [] : slots,
        singleAccountID: singleAccount ?? accounts[0]?.id,
      }
      if (hostID) {
        const id = await window.duo.remoteOpenTeam(hostID, request)
        if (id) await selectWhenPublished(id)
      } else {
        await window.duo.openTeam(request)
      }
      props.onClose()
    }).finally(() => setBusy(false))
  }

  /** Nomes que os painéis novos vão receber. */
  const paneNames = () => {
    const panes = [...(openWorkspace?.panes ?? [])]
    return slots.map(() => {
      const name = nextPaneName({ id: '', name: '', directory: '', panes })
      panes.push({ id: name, kind: 'claude', name, accountID: '', directory: '' })
      return name
    })
  }
  const names = paneNames()
  const coders = slots.filter((s) => roleInfo(s.role)?.editsCode).length

  const header = (
    <header className="ts-header">
      <h1>{isNew ? 'Nova equipe' : 'Adicionar equipe'}</h1>
      {directory && <span>{folderName(directory)}</span>}
      {hostID && <span>em {hostName}</span>}
    </header>
  )

  if (editing) {
    return (
      <div className="screen" key="editor">
        <div className="screen-column">
          {header}
          <RoleEditor
            key={editing.role.id}
            role={editing.role}
            isNew={editing.isNew}
            onClose={() => setEditing(undefined)}
            // O papel apagado sai também da composição que está sendo montada.
            onArchived={(id) => setSlots((list) => list.filter((s) => s.role !== id))}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="screen" ref={root} tabIndex={-1} onKeyDown={screenKeys(props.onClose, confirm)}>
      <div className="screen-column">
        {header}

        {isNew && (connectedHosts.length > 0 || hostID) && (
          <div className="ts-where">
            <SectionLabel text="Onde" />
            <DuoMenuPicker
              label="Onde"
              width={240}
              options={[
                { value: LOCAL, label: 'Este computador' },
                ...state.remotes
                  .filter((r) => r.connected || r.hostID === hostID)
                  .map((r) => ({ value: r.hostID, label: r.hostName, color: 'var(--duo-sky)', detail: r.connected ? 'remoto' : 'sem conexão' })),
              ]}
              selection={hostID ?? LOCAL}
              onChange={changePlace}
            />
          </div>
        )}
        {offline && (
          <p className="screen-error" role="alert">
            Sem conexão com {hostName}. Veja Ajustes › Remoto ou espere a reconexão.
          </p>
        )}

        {isNew && (
          <section className="ts-folder-section">
            <SectionHeader
              title="Pasta do projeto"
              subtitle={hostID ? `uma pasta de ${hostName}` : 'onde a equipe vai trabalhar'}
            />
            <div className="ts-folder">
              <DuoIcon
                symbol={directory ? 'folder.fill' : 'folder.badge.plus'}
                size={20}
                color={directory ? 'var(--duo-soft)' : 'var(--duo-faint)'}
              />
              <div className="ts-folder-text">
                {directory ? (
                  <>
                    <strong>{folderName(directory)}</strong>
                    <span className="ts-path" title={directory}>{directory}</span>
                    {openWorkspace && (
                      <span className="ts-warning">Já aberta como workspace. A equipe será adicionada a ele.</span>
                    )}
                  </>
                ) : (
                  <span>Nenhuma pasta escolhida.</span>
                )}
              </div>
              {(!hostID || (directory && !browsing)) && (
                <DuoButton
                  kind={directory ? 'secondary' : 'primary'}
                  onClick={() => {
                    if (hostID) setBrowsing(true)
                    else
                      void run(async () => {
                        const folder = await window.duo.chooseFolder()
                        if (folder) setPicked(folder)
                      })
                  }}
                >
                  {directory ? 'Trocar' : 'Selecionar pasta…'}
                </DuoButton>
              )}
            </div>
            {hostID && !offline && (!directory || browsing) && (
              <FolderBrowser
                key={hostID}
                hostID={hostID}
                hostName={hostName}
                initialPath={directory}
                onPick={(path) => {
                  setPicked(path)
                  setBrowsing(false)
                }}
                onCancel={directory ? () => setBrowsing(false) : undefined}
              />
            )}
          </section>
        )}

        <div className="ts-body">
          <nav className="ts-list" aria-label="Equipes">
            <div className="ts-list-label">
              <SectionLabel text="Equipes" />
            </div>
            <TeamRow title="Um painel só" subtitle="sem papéis" active={single} onSelect={() => select({ kind: 'single' })} />
            {catalog.teams.map((team) => {
              const active = choice.kind === 'template' && choice.id === team.id
              return (
                <TeamRow
                  key={team.id}
                  title={team.name}
                  subtitle={`${team.slots.length} ${team.slots.length === 1 ? 'painel' : 'painéis'}`}
                  active={active}
                  onSelect={() => select({ kind: 'template', id: team.id })}
                  onRemove={
                    hostID || BUILT_IN_IDS.includes(team.id)
                      ? undefined
                      : () => void run(async () => {
                          await window.duo.teamRemove(team.id)
                          if (active) select({ kind: 'template', id: STANDARD_ID })
                        })
                  }
                />
              )
            })}
            <TeamRow
              title="Personalizada"
              subtitle="monte do zero"
              active={choice.kind === 'custom'}
              onSelect={() => select({ kind: 'custom' })}
            />
          </nav>

          <div className="ts-detail">
            {single ? (
              <section className="ts-section">
                <SectionHeader title="Conta" subtitle="abre um Claude Code comum, sem papel" />
                <div>
                  <AccountPicker accounts={accounts} value={singleAccount ?? accounts[0]?.id} onChange={setSingleAccount} />
                </div>
              </section>
            ) : (
              <>
                <section className="ts-section">
                  <SectionHeader
                    title="Composição"
                    subtitle={hostID ? `papéis de ${hostName}; para editar, use o Duo de lá` : 'quantos membros de cada papel'}
                  />
                  {hostID && catalog.roles.length === 0 && <p className="ts-note">Carregando os papéis do anfitrião…</p>}
                  <div className="ts-cards">
                    {catalog.roles.map((role) => (
                      <RoleCard
                        key={role.id}
                        role={role}
                        count={slots.filter((s) => s.role === role.id).length}
                        onDecrement={() => removeAt(slots.map((s) => s.role).lastIndexOf(role.id))}
                        onIncrement={() => add(role)}
                        onEdit={hostID ? undefined : () => setEditing({ role, isNew: false })}
                      />
                    ))}
                    {!hostID && <button
                      type="button"
                      className="ts-new-card"
                      title="Criar um papel novo"
                      onClick={() => void run(async () => {
                        const draft = await window.duo.roleDraft()
                        setEditing({ role: { ...draft, builtIn: false, edited: false }, isNew: true })
                      })}
                    >
                      <span>+</span>
                      <strong>Novo papel</strong>
                    </button>}
                  </div>
                </section>

                <section className="ts-section">
                  <SectionHeader title="Membros" subtitle="conta, modelo e esforço de cada painel">
                    <span className="ts-count">{slots.length} {slots.length === 1 ? 'painel' : 'painéis'}</span>
                  </SectionHeader>
                  {slots.length === 0 ? (
                    <p className="ts-empty">Nenhum membro. Adicione papéis com o + nos cards acima.</p>
                  ) : (
                    <div className="ts-members">
                      <div className="ts-member ts-columns">
                        <span />
                        <span>papel</span>
                        <span>conta</span>
                        <span>modelo</span>
                        <span>esforço</span>
                      </div>
                      {slots.map((slot, index) => {
                        const role = roleInfo(slot.role)
                        const color = role?.colorHex ?? '#6B7280'
                        return (
                          <div className="ts-member" key={slot.id}>
                            <span className="ts-pane">{names[index]}</span>
                            <span className="ts-member-role" style={{ color }} title={role?.title}>
                              <RoleIcon role={role ?? { symbol: 'questionmark.circle', colorHex: color }} size={12} />
                              <span>{role?.title ?? slot.role}</span>
                            </span>
                            <AccountPicker
                              accounts={accounts}
                              value={slot.accountID}
                              onChange={(accountID) => patch(slot.id, { accountID })}
                            />
                            <span>
                              <SegmentedChoice
                                ariaLabel={`Modelo de ${names[index]}`}
                                options={MODELS}
                                selection={slot.model}
                                onChange={(model) => {
                                  patch(slot.id, { model })
                                  edited()
                                }}
                                label={(m) => m}
                                tint={color}
                              />
                            </span>
                            <span>
                              <SegmentedChoice
                                ariaLabel={`Esforço de ${names[index]}`}
                                options={EFFORTS}
                                selection={slot.effort}
                                onChange={(effort) => {
                                  patch(slot.id, { effort })
                                  edited()
                                }}
                                label={(e) => EFFORT_LABELS[e]}
                                tint={color}
                              />
                            </span>
                            <GlyphButton help={`Remover ${names[index]}`} onClick={() => removeAt(index)}>
                              ×
                            </GlyphButton>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {coders >= 2 && (
                    <p className="ts-note">
                      Cada dev trabalha numa cópia isolada do repositório (git worktree) em .claude/worktrees/. O gerente
                      junta as branches.
                    </p>
                  )}
                </section>
              </>
            )}
          </div>
        </div>

        {error && <p className="screen-error" role="alert">{error}</p>}

        <footer className="ts-footer">
          {!single && !hostID &&
            (savingName === undefined ? (
              <DuoButton kind="ghost" disabled={slots.length === 0} onClick={() => setSavingName('')}>
                Salvar como template
              </DuoButton>
            ) : (
              <>
                <DuoField
                  autoFocus
                  width={180}
                  aria-label="Nome do template"
                  placeholder="Nome do template"
                  value={savingName}
                  onChange={(e) => setSavingName(e.target.value)}
                  // Enter e Esc valem só para o nome, não para a tela.
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
                    e.preventDefault()
                    if (e.key === 'Enter') saveTemplate()
                    else setSavingName(undefined)
                  }}
                />
                <DuoButton disabled={!savingName.trim()} onClick={saveTemplate}>Salvar</DuoButton>
                <DuoButton kind="ghost" onClick={() => setSavingName(undefined)}>Cancelar</DuoButton>
              </>
            ))}
          <span className="screen-spacer" />
          <DuoButton onClick={props.onClose}>Cancelar</DuoButton>
          <DuoButton kind="primary" disabled={!canConfirm} onClick={confirm}>{confirmTitle}</DuoButton>
        </footer>
      </div>
    </div>
  )
}

function TeamRow(props: { title: string; subtitle: string; active: boolean; onSelect(): void; onRemove?: () => void }) {
  return (
    <div className={`ts-row${props.active ? ' ts-row-on' : ''}`}>
      <button type="button" className="ts-row-main" aria-current={props.active} onClick={props.onSelect}>
        <strong>{props.title}</strong>
        <span>{props.subtitle}</span>
      </button>
      {props.onRemove && (
        <GlyphButton help="Apagar template" onClick={props.onRemove}>
          ×
        </GlyphButton>
      )}
    </div>
  )
}

/** Card de um papel na composição: apagado com 0 membros, aceso na cor do papel com 1 ou mais. */
function RoleCard(props: {
  role: RoleInfo
  count: number
  onDecrement(): void
  onIncrement(): void
  /** Sem valor, o card não tem lápis. */
  onEdit?: () => void
}) {
  const { role, count } = props
  return (
    <div
      className={`ts-card${count > 0 ? ' ts-card-lit' : ''}`}
      style={{ '--role': role.colorHex } as CSSProperties}
    >
      <RoleIcon role={role} size={22} lit={count > 0} />
      <strong title={role.title}>{role.title}</strong>
      <span className="ts-card-blurb" title={role.blurb}>{role.blurb || ' '}</span>
      <span className="ts-card-default">{role.defaultModel} · {EFFORT_LABELS[role.defaultEffort]}</span>
      <span className="screen-spacer" />
      <CountStepper
        value={count}
        tint={role.colorHex}
        help={role.short}
        onDecrement={props.onDecrement}
        onIncrement={props.onIncrement}
      />
      {props.onEdit && (
        <GlyphButton className="ts-card-edit" help={`Editar papel ${role.short}`} onClick={props.onEdit}>
          ✎
        </GlyphButton>
      )}
    </div>
  )
}

function AccountPicker(props: {
  accounts: Pick<AccountInfo, 'id' | 'name' | 'colorHex'>[]
  value?: string
  onChange(id: string): void
}) {
  return (
    <DuoMenuPicker
      label="Conta"
      width={104}
      options={props.accounts.map((a) => ({ value: a.id, label: a.name, color: a.colorHex }))}
      selection={props.value ?? ''}
      onChange={props.onChange}
    />
  )
}

// O App.tsx importa o RolePicker daqui.
export { RolePicker } from './RolePicker'
