// Aviso de "painel terminou" no canto da área de conteúdo. Porte da vista do Notices.swift.
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import '../ui/theme'
import './toast.css'

export interface Notice {
  /** Único por aviso. */
  id: string
  paneID: string
  paneName: string
  /** Nome curto do papel; vazio quando o painel não tem papel. */
  detail: string
  colorHex: string
  /** Nome do workspace quando o painel é de outro workspace. */
  workspaceName?: string
}

export const NOTICE_LIFETIME_MS = 4000
export const MAX_VISIBLE_NOTICES = 3
/** Duração da entrada e da saída (a mesma do toast.css). */
const TRANSITION_MS = 200

export type VisibleNotice = Notice & { leaving?: boolean }

/** Fila de avisos: cada um some em 4s, no máximo 3, e o mesmo painel substitui o anterior. */
export function useNotices() {
  const [items, setItems] = useState<VisibleNotice[]>([])
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  const later = useCallback((run: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, ms)
    timers.current.add(timer)
  }, [])

  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(clearTimeout)
  }, [])

  const dismiss = useCallback(
    (id: string) => {
      setItems((list) => list.map((n) => (n.id === id ? { ...n, leaving: true } : n)))
      later(() => setItems((list) => list.filter((n) => n.id !== id)), TRANSITION_MS)
    },
    [later],
  )

  const show = useCallback(
    (notice: Omit<Notice, 'id'>) => {
      const id = globalThis.crypto.randomUUID()
      setItems((list) =>
        [...list.filter((n) => n.paneID !== notice.paneID), { ...notice, id }].slice(-MAX_VISIBLE_NOTICES),
      )
      later(() => dismiss(id), NOTICE_LIFETIME_MS)
    },
    [dismiss, later],
  )

  return { items, show, dismiss }
}

/** Um aviso. Não pega o foco: clicar leva ao painel sem tirar o teclado de onde está. */
export function Toast(props: { notice: VisibleNotice; onClick(): void; 'data-force'?: 'hover' }) {
  const { notice } = props
  return (
    <button
      type="button"
      tabIndex={-1}
      className={`duo-toast${notice.leaving ? ' duo-toast-leaving' : ''}`}
      style={{ '--duo-toast': notice.colorHex } as CSSProperties}
      title={`Ir para ${notice.paneName}`}
      data-force={props['data-force']}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      <span className="duo-toast-dot" />
      <span className="duo-toast-name">{notice.paneName}</span>
      {notice.detail && <span className="duo-toast-detail">{notice.detail}</span>}
      <span>terminou</span>
      {notice.workspaceName !== undefined && <span className="duo-toast-workspace">· {notice.workspaceName}</span>}
    </button>
  )
}

/**
 * Pilha no canto inferior direito. O pai é a área de conteúdo e precisa de `position: relative`.
 * Clicar num aviso o fecha e chama `onOpen` com o painel.
 */
export function NoticeStack(props: {
  items: readonly VisibleNotice[]
  onDismiss(id: string): void
  onOpen(paneID: string): void
}) {
  return (
    <div className="duo-toast-stack" aria-live="polite">
      {props.items.map((notice) => (
        <Toast
          key={notice.id}
          notice={notice}
          onClick={() => {
            props.onDismiss(notice.id)
            props.onOpen(notice.paneID)
          }}
        />
      ))}
    </div>
  )
}
