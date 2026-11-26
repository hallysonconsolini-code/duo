// Estado da conexão com um anfitrião e a marca de remoto de abas e painéis.
import type { RemoteHostStatus, RemoteTag } from '@shared/remote'
import { Chip, StatusDot, colors } from '../ui'
import './remote.css'

export type ConnectionState = 'connected' | 'reconnecting' | 'revoked' | 'certificate'

/**
 * O IPC não diz por que a conexão parou. Os casos em que o cliente desiste são reconhecidos pelo
 * texto do erro (ver client.ts e host.ts); o resto é reconexão.
 */
export function connectionState(connected: boolean, error?: string): ConnectionState {
  if (connected) return 'connected'
  if (/removido no anfitrião|não reconhecido/i.test(error ?? '')) return 'revoked'
  if (/certificado do anfitrião mudou/i.test(error ?? '')) return 'certificate'
  return 'reconnecting'
}

export const CONNECTION = {
  connected: { label: 'conectado', color: colors.sky, dot: 'working', pulse: false },
  reconnecting: { label: 'reconectando', color: colors.yellow, dot: 'attention', pulse: true },
  revoked: { label: 'revogado', color: colors.accent, dot: 'exited', pulse: false },
  certificate: { label: 'certificado mudou', color: colors.accent, dot: 'exited', pulse: false },
} as const

export function ConnectionDot({ state }: { state: ConnectionState }) {
  const info = CONNECTION[state]
  return <StatusDot status={info.dot} label={info.label} pulse={info.pulse} />
}

/** Nome da máquina com o indicador de conexão. Fora de "conectado", o estado aparece escrito. */
export function RemoteBadge({ tag, hosts }: { tag: RemoteTag; hosts: readonly RemoteHostStatus[] }) {
  const state = connectionState(tag.connected, hosts.find((h) => h.hostID === tag.hostID)?.error)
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
