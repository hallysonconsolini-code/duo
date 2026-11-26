// Estado da conexão com um anfitrião e a marca de remoto de abas e painéis.
import type { RemoteConnectionState, RemoteHostStatus, RemoteTag } from '@shared/remote'
import { Chip, StatusDot, colors } from '../ui'
import './remote.css'

export type ConnectionState = RemoteConnectionState

/** Estado da conexão com um anfitrião (vem tipado do main: RemoteHostStatus.state). */
export function connectionState(host?: RemoteHostStatus): ConnectionState {
  return host?.state ?? 'reconnecting'
}

export const CONNECTION = {
  connected: { label: 'conectado', color: colors.sky, dot: 'working', pulse: false },
  reconnecting: { label: 'reconectando', color: colors.yellow, dot: 'attention', pulse: true },
  revoked: { label: 'revogado', color: colors.accent, dot: 'exited', pulse: false },
  certChanged: { label: 'certificado mudou', color: colors.accent, dot: 'exited', pulse: false },
  error: { label: 'erro', color: colors.accent, dot: 'exited', pulse: false },
} as const

export function ConnectionDot({ state }: { state: ConnectionState }) {
  const info = CONNECTION[state]
  return <StatusDot status={info.dot} label={info.label} pulse={info.pulse} />
}

/** Nome da máquina com o indicador de conexão. Fora de "conectado", o estado aparece escrito. */
export function RemoteBadge({ tag, hosts }: { tag: RemoteTag; hosts: readonly RemoteHostStatus[] }) {
  const state = tag.connected ? 'connected' : connectionState(hosts.find((h) => h.hostID === tag.hostID))
  const info = CONNECTION[state]
  return (
    <span className="remote-badge" title={`${tag.hostName}: ${info.label}`}>
      <ConnectionDot state={state} />
      <Chip
        text={state === 'connected' ? tag.hostName : `${tag.hostName} · ${info.label}`}
        color={info.color}
        size={10}
      />
    </span>
  )
}
