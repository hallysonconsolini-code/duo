import type { ButtonHTMLAttributes } from 'react'
import './theme'
import './components.css'

/** Botão de glifo discreto que acende no hover (GlyphButton do Theme.swift). */
export function GlyphButton({ help, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { help: string }) {
  return (
    <button {...rest} type="button" title={help} aria-label={help} className={`duo-glyph${className ? ` ${className}` : ''}`} />
  )
}
