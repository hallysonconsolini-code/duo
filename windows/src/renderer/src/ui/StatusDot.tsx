import { type PaneStatus, statusLabel } from '@shared/types'
import './theme'
import './components.css'

/** Ponto de estado do painel; pulsa enquanto o painel trabalha. */
export function StatusDot(props: { status: PaneStatus; size?: number }) {
  const size = props.size ?? 6
  return (
    <span
      role="img"
      aria-label={statusLabel[props.status]}
      title={statusLabel[props.status]}
      className={`duo-status duo-status-${props.status}`}
      style={{ width: size, height: size }}
    />
  )
}
