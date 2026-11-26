// Navegador de pastas do anfitrião, dentro da própria tela (no lugar do seletor de pasta local).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteDirListing } from '@shared/remote'
import { Chip, DuoButton, DuoIcon, colors } from '../ui'
import { remoteErrorText } from './errors'
import './remote.css'

export function FolderBrowser(props: {
  hostID: string
  hostName: string
  initialPath?: string
  onPick(path: string): void
  onCancel?(): void
}) {
  const [listing, setListing] = useState<RemoteDirListing>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  /** Só a resposta do último pedido vale. */
  const request = useRef(0)

  const load = useCallback(
    async (path?: string) => {
      const mine = ++request.current
      setLoading(true)
      setError(undefined)
      try {
        const next = await window.duo.remoteListDir(props.hostID, path)
        if (mine === request.current) setListing(next)
      } catch (e) {
        if (mine === request.current) setError(remoteErrorText(e))
      } finally {
        if (mine === request.current) setLoading(false)
      }
    },
    [props.hostID],
  )

  useEffect(() => {
    void load(props.initialPath)
  }, [load, props.initialPath])

  return (
    <div className="remote-browser" aria-busy={loading}>
      <div className="remote-browser-bar">
        {listing?.shortcuts.map((s) => (
          <DuoButton key={s.path} kind="ghost" height={22} onClick={() => void load(s.path)}>
            {s.name}
          </DuoButton>
        ))}
      </div>
      <div className="remote-browser-bar">
        <DuoButton height={22} disabled={!listing?.parent || loading} onClick={() => void load(listing?.parent)}>
          ↑ Acima
        </DuoButton>
        <span className="remote-browser-path" title={listing?.path}>
          {listing?.path ?? `Lendo as pastas de ${props.hostName}…`}
        </span>
      </div>
      {error && <p className="screen-error" role="alert">{error}</p>}
      <div className="remote-dirs">
        {listing?.entries.map((entry) => (
          <button key={entry.path} type="button" onClick={() => void load(entry.path)}>
            <DuoIcon symbol="folder.fill" size={13} />
            <span>{entry.name}</span>
            {entry.git && <Chip text="git" color={colors.green} bold={false} size={9.5} />}
          </button>
        ))}
        {listing && listing.entries.length === 0 && <p className="ts-note">Nenhuma subpasta.</p>}
      </div>
      <div className="remote-browser-bar">
        <span className="screen-spacer" />
        {props.onCancel && <DuoButton onClick={props.onCancel}>Manter a anterior</DuoButton>}
        <DuoButton kind="primary" disabled={!listing || loading} onClick={() => listing && props.onPick(listing.path)}>
          Usar esta pasta
        </DuoButton>
      </div>
    </div>
  )
}
