import './theme'
import './components.css'

/** Rótulo de seção: caixa alta, pequeno, espaçado. */
export function SectionLabel(props: { text: string }) {
  return <span className="duo-label">{props.text}</span>
}
