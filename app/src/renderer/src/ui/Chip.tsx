import type { CSSProperties } from 'react'
import './theme'
import './components.css'

/** Etiqueta com fundo e borda na mesma cor, levemente transparentes. */
export function Chip(props: { text: string; color: string; bold?: boolean; size?: number }) {
  return (
    <span
      className="duo-chip"
      style={{ '--duo-chip': props.color, fontSize: props.size ?? 10.5, fontWeight: props.bold === false ? 400 : 700 } as CSSProperties}
    >
      {props.text}
    </span>
  )
}
