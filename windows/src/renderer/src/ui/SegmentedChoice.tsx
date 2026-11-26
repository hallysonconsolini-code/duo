import type { CSSProperties, KeyboardEvent } from 'react'
import './theme'
import './components.css'

export interface SegmentedChoiceProps<V> {
  options: readonly V[]
  selection: V
  onChange(value: NoInfer<V>): void
  label(value: NoInfer<V>): string
  /** Cor da opção ativa (padrão: destaque). */
  tint?: string
  disabled?: boolean
  ariaLabel?: string
}

/** Poucas opções lado a lado (ex.: modelo, esforço), sem dropdown. Setas trocam a opção. */
export function SegmentedChoice<V>(props: SegmentedChoiceProps<V>) {
  const { options, selection } = props
  const selected = options.indexOf(selection)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined || options.length === 0) return
    event.preventDefault()
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    const at = [...buttons].indexOf(document.activeElement as HTMLButtonElement)
    const next = (at + step + options.length) % options.length
    props.onChange(options[next]!)
    buttons[next]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={props.ariaLabel}
      className="duo-segmented"
      style={props.tint ? ({ '--duo-tint': props.tint } as CSSProperties) : undefined}
      onKeyDown={onKeyDown}
    >
      {options.map((value, i) => (
        <button
          key={String(value)}
          type="button"
          role="radio"
          aria-checked={value === selection}
          // Um Tab entra no grupo; as setas andam dentro dele.
          tabIndex={i === Math.max(0, selected) ? 0 : -1}
          className="duo-segment"
          disabled={props.disabled}
          onClick={() => props.onChange(value)}
        >
          {props.label(value)}
        </button>
      ))}
    </div>
  )
}
