// Ajustes > Remoto: este computador como anfitrião e a conexão com outros Duos. Ver docs/remoto.md.
import { type KeyboardEvent, useEffect, useState } from 'react'
import { DEFAULT_REMOTE_PORT, type HostInterface, type HostStatus, type RemoteHostStatus, type RemoteProbe } from '@shared/remote'
import type { AppState } from '@shared/types'
import { DuoButton, DuoField, DuoMenuPicker, DuoToggle, SectionHeader, SegmentedChoice, StatusDot } from '../ui'
import { remoteErrorText } from './errors'
import { Fingerprint } from './Fingerprint'
import { CONNECTION, ConnectionDot, connectionState } from './status'
import './remote.css'

export type RemoteSide = 'host' | 'client'

export function RemoteSettings({ state }: { state: AppState }) {
  const [side, setSide] = useState<RemoteSide>('host')
  return (
    <div className="remote-settings">
      <div className="remote-side">
        <SegmentedChoice
          ariaLabel="Papel deste computador"
          options={['host', 'client'] as const}
          selection={side}
          onChange={setSide}
          label={(s) => (s === 'host' ? 'Ser anfitrião' : 'Conectar a outro Duo')}
        />
      </div>
      {side === 'host' ? <HostPanel host={state.host} /> : <ClientPanel remotes={state.remotes} />}
    </div>
  )
}

/** Roda uma ação e guarda o erro em português. */
function useAction() {
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<unknown>) => {
    setError(undefined)
    setBusy(true)
    try {
      await action()
      return true
    } catch (e) {
      setError(remoteErrorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { error, setError, busy, run }
}

/** Enter confirma o campo sem chegar às teclas da tela. */
const onEnter = (action: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
  event.preventDefault()
  action()
}

// MARK: Anfitrião

function HostPanel({ host }: { host: HostStatus }) {
  const [interfaces, setInterfaces] = useState<HostInterface[]>([])
  const [port, setPort] = useState(String(host.port || DEFAULT_REMOTE_PORT))
  const [name, setName] = useState(host.name)
  const { error, setError, busy, run } = useAction()

  useEffect(() => {
    void run(async () => setInterfaces(await window.duo.hostInterfaces()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => setPort(String(host.port || DEFAULT_REMOTE_PORT)), [host.port])
  useEffect(() => setName(host.name), [host.name])

  const savePort = () => {
    const value = Number(port)
    if (value === host.port) return
    if (!Number.isInteger(value) || value < 1024 || value > 65535) {
      setError('A porta precisa ser um número entre 1024 e 65535.')
      setPort(String(host.port))
      return
    }
    void run(() => window.duo.hostSetConfig({ port: value }))
  }
  const saveName = () => {
    const value = name.trim()
    if (!value) setName(host.name)
    else if (value !== host.name) void run(() => window.duo.hostSetConfig({ name: value }))
  }

  const options = interfaces.map((i) => ({
    value: i.address,
    label:
      i.kind === 'loopback' ? `${i.address} · só este computador`
      : i.kind === 'tailscale' ? `${i.address} · Tailscale`
      : i.kind === 'all' ? 'Todas as interfaces'
      : `${i.address} · rede local (${i.label})`,
  }))
  if (host.address && !options.some((o) => o.value === host.address)) {
    options.push({ value: host.address, label: `${host.address} · indisponível agora` })
  }

  return (
    <>
      <section className="ts-section">
        <DuoToggle
          isOn={host.enabled}
          disabled={busy || (!host.enabled && !host.address)}
          onChange={(enabled) => void run(() => window.duo.hostSetConfig({ enabled }))}
          title="Permitir que outro Duo controle este computador"
          detail={
            host.address || host.enabled
              ? 'Quem for pareado vê e controla os painéis daqui. É o mesmo que executar código neste computador.'
              : 'Escolha a interface abaixo para poder ligar.'
          }
        />
        <div className="remote-status" role="status">
          <StatusDot
            status={host.listening ? 'working' : host.error ? 'exited' : 'idle'}
            label={host.listening ? 'ligado' : 'desligado'}
            pulse={false}
          />
          <span>{host.listening ? `Escutando em ${host.address}:${host.port}` : 'Desligado'}</span>
        </div>
        {host.error && <p className="screen-error" role="alert">{remoteErrorText(host.error)}</p>}
        {error && <p className="screen-error" role="alert">{error}</p>}

        <div className="remote-fields">
          <div className="field">
            <span className="field-title">interface</span>
            <DuoMenuPicker
              label="Interface"
              width={300}
              placeholder="Escolha a interface"
              options={options}
              selection={host.address ?? ''}
              onChange={(address) => void run(() => window.duo.hostSetConfig({ address }))}
            />
          </div>
          <div className="field">
            <span className="field-title">porta</span>
            <DuoField
              width={80}
              aria-label="Porta"
              inputMode="numeric"
              maxLength={5}
              value={port}
              onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
              onBlur={savePort}
              onKeyDown={onEnter(savePort)}
            />
          </div>
          <div className="field">
            <span className="field-title">nome desta máquina</span>
            <DuoField
              width={200}
              aria-label="Nome desta máquina"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={onEnter(saveName)}
            />
          </div>
        </div>
        {host.address === '0.0.0.0' && (
          <p className="st-warning" role="alert">
            Em "todas as interfaces", qualquer rede em que este computador estiver alcança o Duo. Prefira o Tailscale
            ou um IP da rede local.
          </p>
        )}
      </section>

      {host.listening && (
        <section className="ts-section">
          <SectionHeader title="Parear um dispositivo" subtitle="o código vale 5 minutos e só pode ser usado uma vez" />
          <Pairing host={host} busy={busy} run={run} />
        </section>
      )}

      {host.fingerprint && (
        <section className="ts-section">
          <SectionHeader title="Impressão digital deste computador" subtitle="no outro Duo, confira se é igual a esta" />
          <Fingerprint value={host.fingerprint} />
        </section>
      )}

      <section className="ts-section">
        <SectionHeader title="Dispositivos pareados" subtitle="revogar desconecta na hora" />
        {host.devices.length === 0 ? (
          <p className="ts-empty">Nenhum dispositivo pareado.</p>
        ) : (
          <ul className="remote-list">
            {host.devices.map((d) => (
              <li key={d.id}>
                <StatusDot status={d.connected ? 'working' : 'idle'} label={d.connected ? 'conectado' : 'desconectado'} pulse={false} />
                <div className="remote-item">
                  <strong>{d.name}</strong>
                  <span>
                    {d.connected ? 'conectado agora' : d.lastSeen ? `visto em ${dateTime(d.lastSeen)}` : 'ainda não conectou'}
                    {' · '}pareado em {dateTime(d.createdAt)}
                  </span>
                </div>
                <ConfirmButton label="Revogar" question="Revogar?" onConfirm={() => void run(() => window.duo.hostRevoke(d.id))} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

const dateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

const PAIRING_SECONDS = 5 * 60

function Pairing({ host, busy, run }: { host: HostStatus; busy: boolean; run(action: () => Promise<unknown>): Promise<boolean> }) {
  const [now, setNow] = useState(Date.now)
  const pairing = host.pairing
  useEffect(() => {
    if (!pairing) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [pairing])

  const left = pairing ? Math.max(0, Math.ceil((Date.parse(pairing.expiresAt) - now) / 1000)) : 0
  const generate = () => void run(() => window.duo.hostStartPairing())

  if (!pairing || left === 0) {
    return (
      <div>
        <DuoButton kind="primary" disabled={busy} onClick={generate}>Gerar código</DuoButton>
      </div>
    )
  }
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  return (
    <div className="remote-pairing">
      <output className="remote-code" aria-label={`Código ${pairing.code.split('').join(' ')}`}>
        {pairing.code.slice(0, 3)} {pairing.code.slice(3)}
      </output>
      <div className="remote-countdown">
        <progress max={PAIRING_SECONDS} value={left} aria-label="Tempo restante do código" />
        <span>expira em {clock}</span>
      </div>
      <div className="remote-actions">
        <DuoButton disabled={busy} onClick={generate}>Gerar outro</DuoButton>
        <DuoButton kind="ghost" onClick={() => void run(() => window.duo.hostCancelPairing())}>Cancelar código</DuoButton>
      </div>
    </div>
  )
}

/** Ação destrutiva com confirmação no próprio lugar. */
function ConfirmButton(props: { label: string; question: string; onConfirm(): void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return <DuoButton kind="ghost" onClick={() => setAsking(true)}>{props.label}</DuoButton>
  }
  return (
    <span className="remote-actions">
      <span>{props.question}</span>
      <DuoButton
        kind="ghost"
        onClick={() => {
          setAsking(false)
          props.onConfirm()
        }}
      >
        <span className="remote-danger">{props.label}</span>
      </DuoButton>
      <DuoButton kind="ghost" onClick={() => setAsking(false)}>Manter</DuoButton>
    </span>
  )
}

// MARK: Cliente

type Step = { at: 'address' } | { at: 'fingerprint'; probe: RemoteProbe } | { at: 'code'; probe: RemoteProbe }

const STEPS = ['Endereço', 'Impressão digital', 'Código']

function ClientPanel({ remotes }: { remotes: RemoteHostStatus[] }) {
  const [step, setStep] = useState<Step>({ at: 'address' })
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  const [done, setDone] = useState<string>()
  const wizard = useAction()
  const list = useAction()
  const current = step.at === 'address' ? 0 : step.at === 'fingerprint' ? 1 : 2

  const restart = () => {
    setStep({ at: 'address' })
    setCode('')
    wizard.setError(undefined)
  }
  const verify = () => {
    if (!address.trim() || wizard.busy) return
    setDone(undefined)
    void wizard.run(async () => setStep({ at: 'fingerprint', probe: await window.duo.remoteProbe(address.trim()) }))
  }
  const pair = () => {
    if (step.at !== 'code' || code.length !== 6 || wizard.busy) return
    const { probe } = step
    void wizard.run(async () => {
      await window.duo.remotePair(probe.address, code, probe.fingerprint)
      restart()
      setAddress('')
      setDone(probe.address)
    })
  }

  return (
    <>
      <section className="ts-section">
        <SectionHeader title="Conectar a outro Duo" subtitle="no outro computador, ligue o modo anfitrião em Ajustes > Remoto" />
        <ol className="remote-steps">
          {STEPS.map((title, i) => (
            <li key={title} aria-current={i === current ? 'step' : undefined} className={i < current ? 'remote-step-done' : undefined}>
              <span>{i + 1}</span>
              {title}
            </li>
          ))}
        </ol>

        {step.at === 'address' && (
          <div className="field">
            <span className="field-title">endereço do anfitrião</span>
            <div className="remote-actions">
              <DuoField
                width={260}
                aria-label="Endereço do anfitrião"
                placeholder={`100.101.102.103:${DEFAULT_REMOTE_PORT}`}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                onKeyDown={onEnter(verify)}
              />
              <DuoButton kind="primary" disabled={!address.trim() || wizard.busy} onClick={verify}>
                {wizard.busy ? 'Verificando…' : 'Verificar'}
              </DuoButton>
            </div>
            <span className="field-hint">Sem porta, usa a {DEFAULT_REMOTE_PORT}. Nada é enviado além da verificação.</span>
          </div>
        )}

        {step.at === 'fingerprint' && (
          <>
            <p>
              Compare com a impressão digital mostrada na tela de <strong>{step.probe.address}</strong>. As quatro
              linhas precisam ser iguais.
            </p>
            <Fingerprint value={step.probe.fingerprint} />
            <div className="remote-actions">
              <DuoButton kind="primary" onClick={() => setStep({ at: 'code', probe: step.probe })}>É igual, continuar</DuoButton>
              <DuoButton
                onClick={() => {
                  restart()
                  wizard.setError(
                    'Conexão cancelada. Se a impressão digital for diferente, você pode estar falando com outra máquina: confira o endereço e a rede.',
                  )
                }}
              >
                É diferente
              </DuoButton>
              <DuoButton kind="ghost" onClick={restart}>← Voltar</DuoButton>
            </div>
          </>
        )}

        {step.at === 'code' && (
          <div className="field">
            <span className="field-title">código de 6 dígitos</span>
            <DuoField
              width={160}
              className="remote-code-field"
              aria-label="Código de 6 dígitos"
              inputMode="numeric"
              autoFocus
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={onEnter(pair)}
            />
            <span className="field-hint">No anfitrião, clique em "Gerar código".</span>
            <div className="remote-actions">
              <DuoButton kind="primary" disabled={code.length !== 6 || wizard.busy} onClick={pair}>
                {wizard.busy ? 'Conectando…' : 'Conectar'}
              </DuoButton>
              <DuoButton kind="ghost" onClick={restart}>Recomeçar</DuoButton>
            </div>
          </div>
        )}

        {wizard.error && <p className="screen-error" role="alert">{wizard.error}</p>}
        {done && <p className="remote-ok" role="status">Pareado com {done}. Os workspaces de lá aparecem nas abas.</p>}
      </section>

      <section className="ts-section">
        <SectionHeader title="Anfitriões salvos" />
        {list.error && <p className="screen-error" role="alert">{list.error}</p>}
        {remotes.length === 0 ? (
          <p className="ts-empty">Nenhum anfitrião salvo.</p>
        ) : (
          <ul className="remote-list">
            {remotes.map((r) => {
              const state = connectionState(r.connected, r.error)
              return (
                <li key={r.hostID}>
                  <ConnectionDot state={state} />
                  <div className="remote-item">
                    <strong>{r.hostName}</strong>
                    <span>{r.address} · {CONNECTION[state].label}</span>
                    {!r.connected && r.error && <span className="remote-danger">{remoteErrorText(r.error)}</span>}
                  </div>
                  <DuoButton onClick={() => void list.run(() => window.duo.remoteReconnect(r.hostID))}>Reconectar</DuoButton>
                  <ConfirmButton label="Esquecer" question="Esquecer?" onConfirm={() => void list.run(() => window.duo.remoteRemove(r.hostID))} />
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}
