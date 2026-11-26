// claude.ai de uma conta (WebPane.swift): <webview> com a partição persistente da conta.
// O main (web.ts) só deixa anexar webview do claude.ai com essa partição, sem Node.
import { useEffect, useRef } from 'react'

const HOME = 'https://claude.ai/'

/** Elemento <webview> do Electron (só os métodos usados aqui). */
interface WebviewElement extends HTMLElement {
  reload(): void
  goBack(): void
  canGoBack(): boolean
  loadURL(url: string): Promise<void>
}

export interface WebControls {
  reload(): void
  back(): void
  home(): void
}

export function WebPane(props: { webStoreID: string; onFocus(): void; controls?: React.RefObject<WebControls | null> }) {
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = holder.current
    if (!el) return
    // Criado à mão: o React não conhece <webview> e não deve recriá-lo.
    const view = document.createElement('webview') as WebviewElement
    view.setAttribute('partition', `persist:duo-web-${props.webStoreID}`)
    view.setAttribute('src', HOME)
    view.setAttribute('allowpopups', '')
    view.className = 'web-view'
    view.addEventListener('focus', props.onFocus)
    el.appendChild(view)
    if (props.controls) {
      props.controls.current = {
        reload: () => view.reload(),
        back: () => {
          if (view.canGoBack()) view.goBack()
        },
        home: () => void view.loadURL(HOME),
      }
    }
    return () => {
      view.removeEventListener('focus', props.onFocus)
      view.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.webStoreID])

  return <div className="pane-body web-body" ref={holder} />
}
