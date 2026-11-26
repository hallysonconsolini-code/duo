import { alpha, colors } from './theme'
import { DuoIcon } from './icons'
import './components.css'

/** Ícone do papel na cor dele, com o selo (SR/JR...) no canto quando houver. */
export function RoleIcon(props: {
  role: { symbol: string; colorHex: string; badge?: string }
  size?: number
  lit?: boolean
}) {
  const size = props.size ?? 20
  const color = props.lit === false ? alpha(props.role.colorHex, 0.35) : props.role.colorHex
  return (
    <span className="duo-role-icon" style={{ width: size * 1.5, height: size * 1.2 }}>
      <DuoIcon symbol={props.role.symbol} size={size} color={color} />
      {props.role.badge && size >= 16 && (
        <span
          className="duo-role-badge"
          style={{ background: color, color: colors.bg, fontSize: size * 0.38, right: -size * 0.25, bottom: -size * 0.25 }}
        >
          {props.role.badge}
        </span>
      )}
    </span>
  )
}
