import './theme'
import './components.css'

export interface CountStepperProps {
  value: number
  /** Cor do número quando maior que zero. */
  tint?: string
  /** Completa o texto de ajuda: "Remover <help>" / "Adicionar <help>". */
  help: string
  onDecrement(): void
  onIncrement(): void
}

/** − n + compacto, com contorno (ex.: quantos de cada papel). */
export function CountStepper(props: CountStepperProps) {
  const { value } = props
  return (
    <div className="duo-stepper">
      <button
        type="button"
        className="duo-glyph"
        title={`Remover ${props.help}`}
        aria-label={`Remover ${props.help}`}
        disabled={value === 0}
        onClick={props.onDecrement}
      >
        −
      </button>
      <span
        className="duo-stepper-value"
        aria-live="polite"
        style={{ color: value === 0 ? 'var(--duo-faint)' : props.tint ?? 'var(--duo-soft)' }}
      >
        {value}
      </span>
      <button
        type="button"
        className="duo-glyph"
        title={`Adicionar ${props.help}`}
        aria-label={`Adicionar ${props.help}`}
        onClick={props.onIncrement}
      >
        +
      </button>
    </div>
  )
}
