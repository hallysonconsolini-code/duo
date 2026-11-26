import { type PaneStatus, statusLabel } from '@shared/types'
import './theme'
import './components.css'

/** Ponto de estado do painel; pulsa enquanto o painel trabalha. */
export function StatusDot(props: {
  status: PaneStatus
  size?: number
  /** Troca o texto do estado quando o ponto indica outra coisa (ex.: conexão). */
  label?: string
  /** false = parado; true = pulsando. Sem valor, pulsa enquanto trabalha. */
  pulse?: boolean
}) {
  const size = props.size ?? 6
  const label = props.label ?? statusLabel[props.status]
  const motion = props.pulse === undefined ? '' : props.pulse ? ' duo-status-pulse' : ' duo-status-still'
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`duo-status duo-status-${props.status}${motion}`}
      style={{ width: size, height: size }}
    />
  )
}
