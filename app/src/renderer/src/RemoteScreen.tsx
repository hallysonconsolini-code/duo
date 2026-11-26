// Tela mínima do Duo remoto (provisória: a tela final é do p3, com os IPCs de shared/ipc.ts).
// Anfitrião: ligar, escolher interface, parear (código + impressão digital), revogar.
// Cliente: conectar a outro Duo (endereço, conferir impressão digital, código), anfitriões
// salvos e um navegador de pastas para abrir um painel numa pasta do anfitrião.
import { useEffect, useState } from 'react'
import type { HostInterface, RemoteDirListing, RemoteProbe } from '@shared/remote'
import type { AppState } from '@shared/types'
import { DuoButton } from './ui'

export function RemoteScreen(props: { state: AppState; onClose(): void }) {
  const { host, remotes } = props.state
  const [ifaces, setIfaces] = useState<HostInterface[]>([])
  const [address, setAddress] = useState('')
  const [probe, setProbe] = useState<RemoteProbe>()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [browse, setBrowse] = useState<{ hostID: string; listing: RemoteDirListing }>()

  useEffect(() => {
    void window.duo.hostInterfaces().then(setIfaces)
  }, [])

  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }
  const openDir = (hostID: string, path?: string) =>
    run(async () => setBrowse({ hostID, listing: await window.duo.remoteListDir(hostID, path) }))

  return (
    <div className="setup remote-screen">
      <div className="row">
        <h2>Duo remoto</h2>
        <span className="spacer" />
        <DuoButton onClick={props.onClose}>Fechar</DuoButton>
      </div>
      {error && <p className="warn">{error}</p>}

      <h3>Este Duo como anfitrião</h3>
      <p className="soft">Outro Duo pareado pode ver e controlar os painéis desta máquina (é como executar código aqui).</p>
      <div className="row">
        <span className="label">Interface</span>
        <select value={host.address ?? ''} onChange={(e) => void run(() => window.duo.hostSetConfig({ address: e.target.value }))}>
          <option value="" disabled>
            escolha…
          </option>
          {ifaces.map((i) => (
            <option key={i.address} value={i.address}>
              {i.address} · {i.kind === 'tailscale' ? 'Tailscale' : i.kind === 'lan' ? 'rede local' : i.label} {i.kind === 'lan' ? `(${i.label})` : ''}
            </option>
          ))}
        </select>
        <span className="label">Porta</span>
        <input className="duo-field" style={{ width: 80 }} defaultValue={host.port}
          onBlur={(e) => void run(() => window.duo.hostSetConfig({ port: Number(e.target.value) }))} />
      </div>
      <div className="row">
        <span className="label">Anfitrião</span>
        <DuoButton kind={host.enabled ? 'secondary' : 'primary'} disabled={!host.address && !host.enabled}
          onClick={() => void run(() => window.duo.hostSetConfig({ enabled: !host.enabled }))}>
          {host.enabled ? 'Desligar' : 'Ligar'}
        </DuoButton>
        <span className="soft">{host.listening ? `escutando em ${host.address}:${host.port}` : 'desligado'}</span>
        {host.error && <span className="warn">{host.error}</span>}
      </div>
      {host.listening && (
        <div className="row">
          <span className="label">Parear</span>
          {host.pairing ? (
            <>
              <b className="pair-code">{host.pairing.code}</b>
              <DuoButton kind="ghost" onClick={() => void window.duo.hostCancelPairing()}>Cancelar</DuoButton>
            </>
          ) : (
            <DuoButton onClick={() => void run(() => window.duo.hostStartPairing())}>Gerar código</DuoButton>
          )}
        </div>
      )}
      {host.fingerprint && (
        <div className="row">
          <span className="label">Impressão digital</span>
          <span className="mono fp">{host.fingerprint}</span>
        </div>
      )}
      {host.devices.map((d) => (
        <div className="row" key={d.id}>
          <span className="label">{d.connected ? '● conectado' : '○'}</span>
          <span>{d.name}</span>
          <span className="soft">desde {new Date(d.createdAt).toLocaleDateString('pt-BR')}</span>
          <DuoButton kind="ghost" onClick={() => void window.duo.hostRevoke(d.id)}>Revogar</DuoButton>
        </div>
      ))}

      <h3>Conectar a outro Duo</h3>
      <div className="row">
        <span className="label">Endereço</span>
        <input className="duo-field" placeholder="100.101.102.103:47800" value={address}
          onChange={(e) => {
            setAddress(e.target.value)
            setProbe(undefined)
          }} />
        <DuoButton onClick={() => void run(async () => setProbe(await window.duo.remoteProbe(address)))}>Verificar</DuoButton>
      </div>
      {probe && (
        <>
          <div className="row">
            <span className="label">Confira</span>
            <span className="mono fp">{probe.fingerprint}</span>
          </div>
          <p className="soft">A impressão digital tem que ser igual à mostrada no anfitrião.</p>
          <div className="row">
            <span className="label">Código</span>
            <input className="duo-field" style={{ width: 90 }} maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
            <DuoButton kind="primary" disabled={code.trim().length !== 6}
              onClick={() => void run(async () => {
                await window.duo.remotePair(probe.address, code, probe.fingerprint)
                setProbe(undefined)
                setCode('')
                setAddress('')
              })}>
              Conectar
            </DuoButton>
          </div>
        </>
      )}
      {remotes.map((r) => (
        <div className="row" key={r.hostID}>
          <span className="label">{r.connected ? '● conectado' : '○ desconectado'}</span>
          <b>{r.hostName}</b>
          <span className="soft">{r.address}</span>
          {r.error && <span className="warn">{r.error}</span>}
          <DuoButton kind="ghost" onClick={() => void window.duo.remoteReconnect(r.hostID)}>Reconectar</DuoButton>
          <DuoButton kind="ghost" disabled={!r.connected} onClick={() => void openDir(r.hostID)}>Abrir pasta…</DuoButton>
          <DuoButton kind="ghost" onClick={() => void window.duo.remoteRemove(r.hostID)}>Esquecer</DuoButton>
        </div>
      ))}
      {browse && (
        <div className="remote-browser">
          <div className="row">
            <span className="mono">{browse.listing.path}</span>
            <span className="spacer" />
            <DuoButton kind="primary"
              onClick={() => void run(async () => {
                await window.duo.remoteOpenTeam(browse.hostID, { directory: browse.listing.path, slots: [] })
                setBrowse(undefined)
                props.onClose()
              })}>
              Abrir um painel aqui
            </DuoButton>
          </div>
          <div className="row wrap">
            {browse.listing.shortcuts.map((e) => (
              <DuoButton key={e.path} kind="ghost" onClick={() => void openDir(browse.hostID, e.path)}>{e.name}</DuoButton>
            ))}
          </div>
          <div className="remote-dirs">
            {browse.listing.parent && <button onClick={() => void openDir(browse.hostID, browse.listing.parent)}>..</button>}
            {browse.listing.entries.map((e) => (
              <button key={e.path} onClick={() => void openDir(browse.hostID, e.path)}>
                {e.name}
                {e.git ? ' · git' : ''}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
