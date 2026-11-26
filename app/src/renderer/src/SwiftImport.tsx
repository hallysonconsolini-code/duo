// Importar do Duo Swift (Mac): tela mínima com o que vai ser importado e confirmação.
// Provisória: o p3 refina depois. IPCs em shared/ipc.ts (swiftImport*).
import { useEffect, useState } from 'react'
import type { SwiftImportResult, SwiftImportSummary } from '@shared/swiftImport'
import { DuoButton } from './ui'

export function SwiftImport(props: { onClose(): void }) {
  const [summary, setSummary] = useState<SwiftImportSummary | null>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SwiftImportResult>()

  useEffect(() => {
    void window.duo.swiftImportSummary().then((s) => setSummary(s ?? null))
  }, [])

  if (summary === undefined) return <div className="setup">Lendo o Duo Swift…</div>
  if (summary === null) {
    return (
      <div className="setup">
        <h2>Importar do Duo (Swift)</h2>
        <p className="soft">Não achei dados do Duo Swift nesta máquina.</p>
        <DuoButton onClick={props.onClose}>Fechar</DuoButton>
      </div>
    )
  }
  const newWs = summary.workspaces.filter((w) => w.isNew)
  const newAccounts = summary.accounts.filter((a) => a.isNew)
  return (
    <div className="setup swift-import">
      <h2>Importar do Duo (Swift)</h2>
      <p className="soft">De {summary.source}</p>
      {result ? (
        <>
          <p>
            Importado: {result.accounts} conta(s), {result.workspaces} workspace(s) com {result.panes} painel(is), {result.roles} papel(is),{' '}
            {result.teams} equipe(s) e {result.layouts} layout(s).
          </p>
          <DuoButton kind="primary" onClick={props.onClose}>
            Ir para os painéis
          </DuoButton>
        </>
      ) : (
        <>
          <h3>Contas</h3>
          {summary.accounts.map((a) => (
            <div className="row" key={a.name + a.login}>
              <b>{a.name}</b>
              <span className="mono soft">{a.login}</span>
              {!a.isNew && <span className="soft">(já existe)</span>}
            </div>
          ))}
          <h3>Workspaces</h3>
          {summary.workspaces.map((w) => (
            <div className="row" key={w.directory}>
              <b>{w.name}</b>
              <span className="soft">
                {w.panes} painel(is), {w.resumable} com conversa para retomar
              </span>
              <span className="mono soft">{w.directory}</span>
              {!w.isNew && <span className="soft">(já aberto, fica de fora)</span>}
              {w.missingDir && <span className="warn">pasta não existe mais</span>}
            </div>
          ))}
          {(summary.roles.custom > 0 || summary.roles.edited > 0) && (
            <p>
              Papéis: {summary.roles.custom} customizado(s), {summary.roles.edited} do Duo editado(s).
            </p>
          )}
          {summary.teams.length > 0 && <p>Equipes salvas: {summary.teams.join(', ')}</p>}
          {summary.layouts.length > 0 && <p>Layouts salvos: {summary.layouts.join(', ')}</p>}
          <ul className="swift-notes">
            {summary.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <div className="row">
            <DuoButton
              kind="primary"
              disabled={busy || (!newWs.length && !newAccounts.length && !summary.teams.length && !summary.layouts.length)}
              onClick={async () => {
                setBusy(true)
                setResult(await window.duo.swiftImportApply())
                setBusy(false)
              }}
            >
              {busy ? 'Importando…' : 'Importar'}
            </DuoButton>
            <DuoButton
              kind="ghost"
              onClick={() => {
                void window.duo.swiftImportDismiss()
                props.onClose()
              }}
            >
              Agora não
            </DuoButton>
          </div>
        </>
      )}
    </div>
  )
}
