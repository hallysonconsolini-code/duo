import { Check, ChevronDown } from 'lucide-react'
import { type CSSProperties, type KeyboardEvent, type Ref, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './theme'
import './components.css'

export interface DuoMenuOption<V> {
  value: V
  label: string
  color?: string
  /** Texto curto à direita, apagado (ex.: "2×1"). */
  detail?: string
}

export interface DuoMenuListProps<V> {
  options: readonly DuoMenuOption<V>[]
  selection: V
  minWidth?: number
  onPick(value: V): void
  id?: string
  className?: string
  style?: CSSProperties
  onKeyDown?(event: KeyboardEvent<HTMLDivElement>): void
  ref?: Ref<HTMLDivElement>
}

/** Lista de opções no visual do Duo, com a atual marcada. */
export function DuoMenuList<V>(props: DuoMenuListProps<V>) {
  return (
    <div
      ref={props.ref}
      id={props.id}
      role="listbox"
      className={`duo-menu${props.className ? ` ${props.className}` : ''}`}
      style={{ minWidth: props.minWidth ?? 140, ...props.style }}
      onKeyDown={props.onKeyDown}
    >
      {props.options.map((option, i) => {
        const active = option.value === props.selection
        return (
          <button
            key={i}
            type="button"
            role="option"
            aria-selected={active}
            tabIndex={-1}
            className="duo-menu-row"
            onClick={() => props.onPick(option.value)}
            // Mouse e teclado dividem o mesmo destaque.
            onMouseMove={(e) => e.currentTarget.focus({ preventScroll: true })}
          >
            <span className="duo-menu-check">{active && <Check size={10} strokeWidth={1.5} absoluteStrokeWidth />}</span>
            {option.color && <span className="duo-swatch" style={{ background: option.color }} />}
            <span className="duo-menu-label">{option.label}</span>
            {option.detail && <span className="duo-menu-detail">{option.detail}</span>}
          </button>
        )
      })}
    </div>
  )
}

export interface DuoMenuPickerProps<V> {
  options: readonly DuoMenuOption<V>[]
  selection: V
  onChange(value: V): void
  width?: number
  placeholder?: string
  disabled?: boolean
  /** Nome para leitores de tela (ex.: "Conta"). */
  label?: string
  'data-force'?: 'hover' | 'focus'
}

/** Seletor próprio de uma opção numa lista. Esc, Tab ou clicar fora fecha a lista. */
export function DuoMenuPicker<V>(props: DuoMenuPickerProps<V>) {
  const { options, selection, width = 120, placeholder = '—' } = props
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<CSSProperties>()
  const field = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listID = useId()
  const current = options.find((o) => o.value === selection)

  const close = (restoreFocus: boolean) => {
    setOpen(false)
    setPosition(undefined)
    if (restoreFocus) field.current?.focus()
  }

  // Posição fixa num portal, para a lista não ser cortada por áreas com overflow.
  useLayoutEffect(() => {
    if (!open || !field.current || !list.current) return
    const anchor = field.current.getBoundingClientRect()
    const height = list.current.scrollHeight + 2
    const listWidth = list.current.offsetWidth
    const below = window.innerHeight - anchor.bottom - 8
    const above = anchor.top - 8
    const up = height > below && above > below
    const maxHeight = Math.max(0, up ? above - 4 : below - 4)
    setPosition({
      left: Math.max(8, Math.min(anchor.left, window.innerWidth - listWidth - 8)),
      top: up ? anchor.top - Math.min(height, maxHeight) - 4 : anchor.bottom + 4,
      maxHeight,
    })
  }, [open, options.length])

  // Só dá para focar depois que a lista fica visível.
  useEffect(() => {
    if (!position || !list.current || list.current.contains(document.activeElement)) return
    const rows = list.current.querySelectorAll<HTMLButtonElement>('[role="option"]')
    const index = Math.max(0, options.findIndex((o) => o.value === selection))
    rows[index]?.focus()
  }, [position, options, selection])

  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!list.current?.contains(target) && !field.current?.contains(target)) close(false)
    }
    const dismiss = () => close(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', outside, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', outside, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [open])

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = {
      ArrowDown: (at + 1) % rows.length,
      ArrowUp: (at - 1 + rows.length) % rows.length,
      Home: 0,
      End: rows.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    rows[next]?.focus()
  }

  return (
    <>
      <button
        ref={field}
        type="button"
        className="duo-field"
        style={{ width }}
        disabled={props.disabled}
        data-force={props['data-force']}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listID : undefined}
        aria-label={props.label ? `${props.label}: ${current?.label ?? placeholder}` : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {current?.color && <span className="duo-swatch" style={{ background: current.color }} />}
        <span className="duo-field-label">{current?.label ?? placeholder}</span>
        <span className="duo-field-chevron">
          <ChevronDown size={12} strokeWidth={1.5} absoluteStrokeWidth />
        </span>
      </button>
      {open &&
        createPortal(
          <DuoMenuList
            ref={list}
            id={listID}
            className="duo-menu-floating"
            style={position ?? { left: 0, top: 0, visibility: 'hidden' }}
            options={options}
            selection={selection}
            minWidth={Math.max(width, 140)}
            onKeyDown={onListKey}
            onPick={(value) => {
              props.onChange(value)
              close(true)
            }}
          />,
          document.body,
        )}
    </>
  )
}
