import './theme'
import './components.css'

export interface DuoToggleProps {
  isOn: boolean
  onChange(isOn: boolean): void
  title: string
  detail?: string
  disabled?: boolean
  'data-force'?: 'hover' | 'focus'
}

/** Liga/desliga: título, explicação e um interruptor vermelho quando ligado. */
export function DuoToggle(props: DuoToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.isOn}
      className="duo-toggle"
      disabled={props.disabled}
      data-force={props['data-force']}
      onClick={() => props.onChange(!props.isOn)}
    >
      <span className="duo-switch">
        <span className="duo-knob" />
      </span>
      <span className="duo-toggle-text">
        <span className="duo-toggle-title">{props.title}</span>
        {props.detail && <span className="duo-toggle-detail">{props.detail}</span>}
      </span>
    </button>
  )
}
