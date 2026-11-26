// Interface PROVISÓRIA da Fase 2, só para testar o fluxo de equipe.
// A tela final vem com os componentes do p3.
import { useEffect, useMemo, useState } from 'react'
import type { AIModel, Effort } from '@shared/roles'
import type { TeamSlot } from '@shared/teams'
import type { AppState, Catalog, RoleInfo } from '@shared/types'

// Só `import type` de roles.ts no renderer (ele importa node:fs).
const AI_MODELS: AIModel[] = ['opus', 'sonnet', 'haiku']
const EFFORTS: Effort[] = ['low', 'medium', 'high']

const newID = () => crypto.randomUUID().toUpperCase()

export function TeamSetup(props: { state: AppState; catalog: Catalog; workspaceID?: string; onClose(): void }) {
  const { state, catalog } = props
  const target = state.workspaces.find((w) => w.id === props.workspaceID)
  const [directory, setDirectory] = useState<string | undefined>(target?.directory)
  const [choice, setChoice] = useState<string>(catalog.teams[0]?.id ?? 'single')
  const [slots, setSlots] = useState<TeamSlot[]>([])
  const [singleAccount, setSingleAccount] = useState(state.accounts[0]?.id)
  const [busy, setBusy] = useState(false)

  const accountFor = (role: string) =>
    state.accounts.some((a) => a.id === catalog.lastAccounts[role]) ? catalog.lastAccounts[role] : state.accounts[0]?.id

  // Trocar a escolha remonta a composição (com a última conta de cada papel).
  useEffect(() => {
    if (choice === 'single' || choice === 'custom') {
      setSlots([])
      return
    }
    const team = catalog.teams.find((t) => t.id === choice)
    setSlots((team?.slots ?? []).map((s) => ({ ...s, id: newID(), accountID: accountFor(s.role) })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice])

  const roleOf = useMemo(() => {
    const map = new Map<string, RoleInfo>()
    for (const r of [...catalog.roles, ...catalog.archivedInUse]) map.set(r.id, r)
    return (id: string) => map.get(id)
  }, [catalog])

  const addRole = (role: RoleInfo) =>
    setSlots([...slots, { id: newID(), role: role.id, model: role.defaultModel, effort: role.defaultEffort, accountID: accountFor(role.id) }])
  const patch = (id: string, change: Partial<TeamSlot>) => setSlots(slots.map((s) => (s.id === id ? { ...s, ...change } : s)))

  const open = async () => {
    if (!directory) return
    setBusy(true)
    await window.duo.openTeam({
      directory,
      workspaceID: target?.id,
      slots: choice === 'single' ? [] : slots,
      singleAccountID: singleAccount,
    })
    setBusy(false)
    props.onClose()
  }

  return (
    <div className="setup">
      <h2>{target ? `Adicionar equipe a ${target.name}` : 'Nova equipe'}</h2>
      <div className="row">
        <span className="label">Pasta</span>
        <span className="mono">{directory ?? 'nenhuma'}</span>
        {!target && (
          <button className="ghost" onClick={async () => setDirectory((await window.duo.chooseFolder()) ?? directory)}>
            Escolher…
          </button>
        )}
      </div>
      <div className="row">
        <span className="label">Equipe</span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="single">Um painel, sem papel</option>
          {catalog.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          <option value="custom">Personalizada</option>
        </select>
      </div>
      {choice === 'single' ? (
        <div className="row">
          <span className="label">Conta</span>
          <AccountSelect state={state} value={singleAccount} onChange={setSingleAccount} />
        </div>
      ) : (
        <>
          {slots.map((slot) => {
            const role = roleOf(slot.role)
            return (
              <div className="row" key={slot.id}>
                <span className="label" style={{ color: role?.colorHex }}>
                  {role?.title ?? slot.role}
                </span>
                <AccountSelect state={state} value={slot.accountID} onChange={(accountID) => patch(slot.id, { accountID })} />
                <select value={slot.model} onChange={(e) => patch(slot.id, { model: e.target.value as AIModel })}>
                  {AI_MODELS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <select value={slot.effort} onChange={(e) => patch(slot.id, { effort: e.target.value as Effort })}>
                  {EFFORTS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <button className="icon" onClick={() => setSlots(slots.filter((s) => s.id !== slot.id))}>
                  ×
                </button>
              </div>
            )
          })}
          <div className="row wrap">
            <span className="label">Adicionar</span>
            {catalog.roles.map((r) => (
              <button key={r.id} className="ghost" style={{ color: r.colorHex }} onClick={() => addRole(r)}>
                + {r.short}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="row">
        <button className="primary" disabled={!directory || busy || (choice !== 'single' && slots.length === 0)} onClick={open}>
          {busy ? 'Abrindo…' : 'Abrir'}
        </button>
        <button className="ghost" onClick={props.onClose}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

function AccountSelect(props: { state: AppState; value?: string; onChange(id: string): void }) {
  return (
    <select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
      {props.state.accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  )
}

/** Painel aberto como novo membro: escolhe o papel antes de o claude iniciar. */
export function RolePicker(props: { paneID: string; catalog: Catalog }) {
  return (
    <div className="picker">
      <p>Papel deste membro</p>
      <div className="row wrap">
        {props.catalog.roles.map((r) => (
          <button key={r.id} className="ghost" style={{ color: r.colorHex }} onClick={() => void window.duo.chooseRole(props.paneID, r.id)}>
            {r.title}
          </button>
        ))}
        <button className="ghost" onClick={() => void window.duo.chooseRole(props.paneID, null)}>
          Sem papel
        </button>
      </div>
    </div>
  )
}
