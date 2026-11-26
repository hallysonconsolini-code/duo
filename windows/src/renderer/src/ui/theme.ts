// Porte do Theme.swift. O Swift só tem tema escuro, então não há tema claro.
// Os valores moram no theme.css; aqui ficam as referências para usar em TS (style, tint).
import './theme.css'

export const colors = {
  bg: 'var(--duo-bg)',
  paneBorder: 'var(--duo-pane-border)',
  bar: 'var(--duo-bar)',
  sep: 'var(--duo-sep)',
  text: 'var(--duo-text)',
  soft: 'var(--duo-soft)',
  dim: 'var(--duo-dim)',
  faint: 'var(--duo-faint)',
  accent: 'var(--duo-accent)',
  accentSoft: 'var(--duo-accent-soft)',
  green: 'var(--duo-green)',
  yellow: 'var(--duo-yellow)',
  sky: 'var(--duo-sky)',
  /** Texto do terminal (Theme.nsText). */
  terminalText: 'var(--duo-terminal-text)',
} as const

/** Cor com opacidade (o `.opacity()` do SwiftUI). Aceita hex ou var(). */
export const alpha = (color: string, opacity: number): string =>
  `color-mix(in srgb, ${color} ${Math.round(opacity * 100)}%, transparent)`
