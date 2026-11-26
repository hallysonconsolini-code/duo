import type { ButtonHTMLAttributes, Ref } from 'react'
import './theme'
import './components.css'

export type DuoButtonKind = 'primary' | 'secondary' | 'ghost'

export interface DuoButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: ação principal. secondary: ação comum. ghost: ação discreta. */
  kind?: DuoButtonKind
  height?: number
  ref?: Ref<HTMLButtonElement>
}

export function DuoButton({ kind = 'secondary', height, className, style, type = 'button', ...rest }: DuoButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={`duo-btn duo-btn-${kind}${className ? ` ${className}` : ''}`}
      style={height === undefined ? style : { height, ...style }}
    />
  )
}
