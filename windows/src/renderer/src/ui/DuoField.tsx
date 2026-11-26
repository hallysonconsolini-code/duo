import type { InputHTMLAttributes, Ref } from 'react'
import './theme'
import './components.css'

export interface DuoFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'width'> {
  /** Sem largura, ocupa o espaço disponível. */
  width?: number
  ref?: Ref<HTMLInputElement>
}

/** Campo de texto no visual do Duo (o `duoField` do Swift). */
export function DuoField({ width, className, style, type = 'text', spellCheck = false, ...rest }: DuoFieldProps) {
  return (
    <input
      {...rest}
      type={type}
      spellCheck={spellCheck}
      className={`duo-input${className ? ` ${className}` : ''}`}
      style={{ width: width ?? '100%', ...style }}
    />
  )
}
