// Centro de um painel aberto como novo membro: escolher o papel antes de iniciar o claude.
// Porte do RolePicker (Views.swift): setas ou números escolhem, Enter abre, Esc fecha o painel.
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { RoleID } from '@shared/roles'
import type { AppState, Catalog, RoleInfo } from '@shared/types'
import { EFFORT_LABELS } from './options'
import { focusTerminal } from './terminals'
import { DuoIcon, RoleIcon, SectionLabel } from './ui'
import './screens.css'

/** Tempo para o painel receber o estado novo e pendurar o terminal antes de focá-lo. */
const TERMINAL_FOCUS_DELAY_MS = 150

export function RolePicker(props: {
  paneID: string
  catalog: Catalog
  /** Escolher o papel também põe o painel em foco (como no Mac). */
  onFocus?(): void
}) {
  const { paneID, catalog } = props
  /** null = sem papel. */
  const options: (RoleInfo | null)[] = [null, ...catalog.roles]
  const [index, setIndex] = useState(0)
  const [state, setState] = useState<AppState>()
  const [error, setError] = useState<string>()
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  /** A lista pode encolher (papel arquivado) com a seleção no fim. */
  const active = Math.min(index, options.length - 1)

  useEffect(() => {
    const off = window.duo.onState(setState)
    void window.duo.getState().then((initial) => setState((current) => current ?? initial))
    root.current?.focus()
    return off
  }, [])

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const workspace = state?.workspaces.find((w) => w.panes.some((p) => p.id === paneID))
  const paneName = workspace?.panes.find((p) => p.id === paneID)?.name ?? ''

  /** Quem já edita código no workspace (decide se o novo ganha worktree). */
  const coders = (workspace?.panes ?? []).filter(
    (p) =>
      p.id !== paneID &&
      [...catalog.roles, ...catalog.archivedInUse].find((r) => r.id === p.role)?.editsCode === true,
  ).length

  const subtitle = (role: RoleInfo | null) => {
    if (!role) return 'claude code comum'
    const text = `${role.defaultModel} · ${EFFORT_LABELS[role.defaultEffort]}`
    return role.editsCode && coders >= 1 ? `${text} · worktree` : text
  }

  const open = async (i: number) => {
    const role = options[i]
    if (role === undefined || busy.current) return
    // Criar o worktree pode demorar: um segundo Enter não repete o pedido.
    busy.current = true
    setError(undefined)
    try {
      const roleID: RoleID | null = role?.id ?? null
      props.onFocus?.()
      await window.duo.chooseRole(paneID, roleID)
      setTimeout(() => focusTerminal(paneID), TERMINAL_FOCUS_DELAY_MS)
    } catch (e) {
      busy.current = false
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // Atalhos com Ctrl, Alt ou Cmd seguem para o app.
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const number = /^[1-9]$/.test(event.key) ? Number(event.key) : undefined
    if (event.key === 'ArrowUp') setIndex((active - 1 + options.length) % options.length)
    else if (event.key === 'ArrowDown') setIndex((active + 1) % options.length)
    else if (event.key === 'Enter') void open(active)
    // Painel esperando papel não tem processo: fecha sem confirmação.
    else if (event.key === 'Escape') void window.duo.closePane(paneID)
    else if (number !== undefined && number <= options.length) void open(number - 1)
    else return
    event.preventDefault()
  }

  return (
    <div
      className="rp"
      ref={root}
      tabIndex={0}
      role="listbox"
      aria-label={`Papel de ${paneName}`}
      aria-activedescendant={`rp-${paneID}-${active}`}
      onKeyDown={onKeyDown}
    >
      <div className="rp-title">
        <SectionLabel text={`Papel de ${paneName}`} />
      </div>
      <div className="rp-list" ref={list}>
        {options.map((role, i) => (
          <div
            key={role?.id ?? 'none'}
            id={`rp-${paneID}-${i}`}
            role="option"
            aria-selected={i === active}
            className="rp-row"
            // O mouse move a seleção, como num menu; clique abre.
            onMouseMove={() => setIndex(i)}
            onClick={() => void open(i)}
          >
            <span className="rp-number">{i < 9 ? i + 1 : ''}</span>
            {role ? (
              <RoleIcon role={role} size={12} />
            ) : (
              <span className="rp-plain-icon">
                <DuoIcon symbol="terminal" size={12} />
              </span>
            )}
            <strong style={role ? { color: role.colorHex } : undefined}>{role?.title ?? 'Sem papel'}</strong>
            <span className="rp-subtitle">{subtitle(role)}</span>
          </div>
        ))}
      </div>
      {error && <p className="screen-error" role="alert">{error}</p>}
      <div className="rp-hint">↑↓ ou 1–{Math.min(options.length, 9)} · Enter abre · Esc fecha</div>
    </div>
  )
}
