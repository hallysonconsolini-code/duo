import type { ReactNode } from 'react'
import './theme'
import './components.css'

/** Título de seção: nome, uma linha de ajuda opcional e algo à direita (children). */
export function SectionHeader(props: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="duo-section">
      <div className="duo-section-text">
        <h2 className="duo-section-title">{props.title}</h2>
        {props.subtitle && <span className="duo-section-subtitle">{props.subtitle}</span>}
      </div>
      {props.children}
    </div>
  )
}
