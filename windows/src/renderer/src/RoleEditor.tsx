// Editor de papel, no lugar da lista de equipes dentro da tela de nova equipe. Porte do RoleEditor.swift.
// Papel do Duo: salva como edição (com "Restaurar padrão"). Papel novo: cria um customizado.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Role, RoleID } from '@shared/roles'
import type { RoleInfo } from '@shared/types'
import { EFFORTS, EFFORT_LABELS, MODELS, screenKeys } from './options'
import { DuoButton, DuoField, DuoIcon, RoleIcon, SegmentedChoice, colors } from './ui'
import './screens.css'

/** Ícones para papéis: os do Duo primeiro, depois os de uso geral. */
const SYMBOLS = [
  'person.fill', 'list.bullet.clipboard', 'chevron.left.forwardslash.chevron.right', 'paintpalette',
  'checkmark.seal', 'briefcase', 'chart.bar', 'doc.text', 'megaphone', 'magnifyingglass', 'hammer',
  'wrench', 'gearshape', 'server.rack', 'cloud', 'lock.shield', 'ladybug', 'testtube.2', 'lightbulb',
  'book', 'bubble.left',
]

/** Cores que combinam com o tema (as dos papéis do Duo + sky, laranja e violeta). */
const ROLE_COLORS = ['#FECACA', '#F472B6', '#FB923C', '#FACC15', '#86EFAC', '#34D399', '#38BDF8', '#A78BFA']

const STARTER_INSTRUCTIONS = [
  'Você é um membro da equipe com este papel: descreva aqui o que ele faz.',
  '- Faça só o que foi pedido.',
  '- Se algo estiver ambíguo, pergunte a quem passou a tarefa.',
  '- Termine com um resumo curto: o que foi feito e o que ficou pendente.',
].join('\n')

export function RoleEditor(props: {
  role: RoleInfo
  isNew: boolean
  onClose(): void
  onArchived?(id: RoleID): void
}) {
  const { isNew, onClose } = props
  const [draft, setDraft] = useState<RoleInfo>(() =>
    isNew ? { ...props.role, title: '', short: '', instructions: STARTER_INSTRUCTIONS } : props.role,
  )
  /** O nome curto acompanha o nome até ser editado à mão. */
  const [shortAuto, setShortAuto] = useState(() => draft.short === draft.title.toLowerCase())
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const nameField = useRef<HTMLInputElement>(null)

  useEffect(() => nameField.current?.focus(), [])

  const set = (change: Partial<RoleInfo>) => setDraft((d) => ({ ...d, ...change }))
  const canSave = draft.title.trim() !== '' && !busy
  const symbols = SYMBOLS.includes(draft.symbol) ? SYMBOLS : [draft.symbol, ...SYMBOLS]
  const swatches = ROLE_COLORS.includes(draft.colorHex) ? ROLE_COLORS : [draft.colorHex, ...ROLE_COLORS]

  /** Roda uma ação no main e fecha o editor se der certo. */
  const commit = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  const save = () => {
    if (!canSave) return
    const { builtIn: _builtIn, edited: _edited, ...fields } = draft
    const title = fields.title.trim()
    const role: Role = {
      ...fields,
      title,
      short: fields.short.trim() || title.toLowerCase(),
      blurb: fields.blurb.trim(),
      instructions: fields.instructions.trim(),
    }
    void commit(() => (isNew ? window.duo.roleCreate(role) : window.duo.roleUpdate(role)))
  }

  const archive = () =>
    void commit(async () => {
      await window.duo.roleArchive(draft.id)
      props.onArchived?.(draft.id)
    })

  const title = draft.title.trim()

  return (
    <div className="re" tabIndex={-1} onKeyDown={screenKeys(onClose, save)} style={{ '--role': draft.colorHex } as CSSProperties}>
      <div className="re-top">
        <DuoButton kind="ghost" onClick={onClose}>← Voltar</DuoButton>
        <h2>{isNew ? 'Novo papel' : 'Editar papel'}</h2>
      </div>

      <div className="re-identity">
        <div className="re-fields">
          <Field title="nome">
            <DuoField
              ref={nameField}
              aria-label="Nome"
              placeholder="Ex.: Redator"
              value={draft.title}
              onChange={(e) => set({ title: e.target.value, ...(shortAuto ? { short: e.target.value.toLowerCase() } : {}) })}
            />
          </Field>
          <Field title="nome curto" hint="aparece em list_panes e nos chips">
            <DuoField
              aria-label="Nome curto"
              placeholder="minúsculas"
              value={draft.short}
              onChange={(e) => {
                setShortAuto(false)
                set({ short: e.target.value })
              }}
            />
          </Field>
          <Field title="o que faz" hint="uma linha; o gerente usa isso para saber o que delegar">
            <DuoField
              aria-label="O que faz"
              placeholder="Ex.: escreve e revisa textos"
              value={draft.blurb}
              onChange={(e) => set({ blurb: e.target.value })}
            />
          </Field>
        </div>
        {/* O card como aparece na Composição, ao vivo. */}
        <div className="ts-card ts-card-lit re-preview" aria-hidden>
          <RoleIcon role={draft} size={22} />
          <strong>{title || 'Sem nome'}</strong>
          <span className="ts-card-blurb">{draft.blurb || ' '}</span>
          <span className="ts-card-default">{draft.defaultModel} · {EFFORT_LABELS[draft.defaultEffort]}</span>
        </div>
      </div>

      <Field title="ícone">
        <div className="re-symbols" role="radiogroup" aria-label="Ícone">
          {symbols.map((symbol) => (
            <button
              key={symbol}
              type="button"
              role="radio"
              aria-checked={symbol === draft.symbol}
              aria-label={symbol}
              className="re-symbol"
              onClick={() => set({ symbol })}
            >
              <DuoIcon symbol={symbol} size={16} />
            </button>
          ))}
        </div>
      </Field>

      <div className="re-line">
        <Field title="selo" hint="até 3 letras, opcional">
          <DuoField
            width={64}
            aria-label="Selo"
            placeholder="SR"
            value={draft.badge ?? ''}
            onChange={(e) => set({ badge: e.target.value.toUpperCase().slice(0, 3) || undefined })}
          />
        </Field>
        <Field title="cor">
          <div className="re-colors" role="radiogroup" aria-label="Cor">
            {swatches.map((hex) => (
              <button
                key={hex}
                type="button"
                role="radio"
                aria-checked={hex === draft.colorHex}
                aria-label={hex}
                className="swatch"
                onClick={() => set({ colorHex: hex })}
              >
                <i style={{ background: hex }} />
              </button>
            ))}
          </div>
        </Field>
      </div>

      <div className="re-line">
        <Field title="modelo padrão">
          <SegmentedChoice
            ariaLabel="Modelo padrão"
            options={MODELS}
            selection={draft.defaultModel}
            onChange={(defaultModel) => set({ defaultModel })}
            label={(m) => m}
            tint={draft.colorHex}
          />
        </Field>
        <Field title="esforço padrão">
          <SegmentedChoice
            ariaLabel="Esforço padrão"
            options={EFFORTS}
            selection={draft.defaultEffort}
            onChange={(defaultEffort) => set({ defaultEffort })}
            label={(e) => EFFORT_LABELS[e]}
            tint={draft.colorHex}
          />
        </Field>
        <Field title="escreve código" hint="ganha cópia própria do repositório (worktree) e faz commit">
          <SegmentedChoice
            ariaLabel="Escreve código"
            options={['no', 'yes'] as const}
            selection={draft.editsCode ? 'yes' : 'no'}
            onChange={(v) => set({ editsCode: v === 'yes' })}
            label={(v) => (v === 'yes' ? 'sim' : 'não')}
            tint={draft.colorHex}
          />
        </Field>
      </div>

      <Field title="instruções" hint="A parte de equipe e comunicação é adicionada automaticamente.">
        <textarea
          className="re-instructions"
          aria-label="Instruções"
          spellCheck={false}
          value={draft.instructions}
          onChange={(e) => set({ instructions: e.target.value })}
        />
      </Field>

      {error && <p className="screen-error" role="alert">{error}</p>}

      <div className="re-actions">
        {!isNew &&
          (draft.builtIn ? (
            draft.edited && (
              <DuoButton kind="ghost" disabled={busy} onClick={() => void commit(() => window.duo.roleRestore(draft.id))}>
                Restaurar padrão
              </DuoButton>
            )
          ) : confirmingDelete ? (
            <>
              <span className="re-question">Apagar este papel?</span>
              <DuoButton kind="ghost" disabled={busy} onClick={archive}>
                <span style={{ color: colors.accent }}>Apagar</span>
              </DuoButton>
              <DuoButton kind="ghost" onClick={() => setConfirmingDelete(false)}>Manter</DuoButton>
            </>
          ) : (
            <DuoButton kind="ghost" onClick={() => setConfirmingDelete(true)}>
              <span style={{ color: colors.accent }}>Apagar papel</span>
            </DuoButton>
          ))}
        <span className="screen-spacer" />
        <DuoButton onClick={onClose}>Cancelar</DuoButton>
        <DuoButton kind="primary" disabled={!canSave} onClick={save}>Salvar</DuoButton>
      </div>
    </div>
  )
}

function Field(props: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-title">{props.title}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </div>
  )
}
