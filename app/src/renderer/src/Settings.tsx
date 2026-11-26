// Ajustes, na área central: contas e avisos. Porte do SettingsView.swift.
import { useEffect, useRef, useState } from 'react'
import { type AccountInfo, type AppState, accountPalette } from '@shared/types'
import type { NoticePrefs } from '@shared/types'
import { TEAM_SOUNDS, VOLUME_LABELS, VOLUME_LEVELS, nearestVolume, previewSound } from './notices/sounds'
import { screenKeys } from './options'
import { RemoteSettings } from './remote/RemoteSettings'
import {
  DuoButton, DuoField, DuoIcon, DuoMenuPicker, DuoToggle, SectionHeader, SectionLabel, SegmentedChoice,
} from './ui'
import './screens.css'

type Tab = 'contas' | 'avisos' | 'remoto'
const TAB_LABELS: Record<Tab, string> = { contas: 'Contas', avisos: 'Avisos', remoto: 'Remoto' }

/** Caminho com a pasta do usuário trocada por ~. */
function tilde(path: string): string {
  const home = window.duo.homeDir
  return home && path.startsWith(home) ? `~${path.slice(home.length)}` : path
}

export function Settings(props: { state: AppState; onClose(): void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'contas')
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => root.current?.focus(), [])

  return (
    <div className="screen" ref={root} tabIndex={-1} onKeyDown={screenKeys(props.onClose, () => {})}>
      <div className="screen-column">
        <header className="ts-header">
          <h1>Ajustes</h1>
          <SegmentedChoice
            ariaLabel="Seção dos ajustes"
            options={['contas', 'avisos', 'remoto'] as const}
            selection={tab}
            onChange={setTab}
            label={(t) => TAB_LABELS[t]}
          />
          <span className="screen-spacer" />
          <DuoButton onClick={props.onClose}>Fechar</DuoButton>
        </header>
        {tab === 'contas' && <Accounts accounts={props.state.accounts} />}
        {tab === 'avisos' && <NoticeSettings prefs={props.state.noticePrefs} />}
        {tab === 'remoto' && <RemoteSettings state={props.state} />}
      </div>
    </div>
  )
}

function Accounts({ accounts }: { accounts: AccountInfo[] }) {
  const [selection, setSelection] = useState<string>()
  const [error, setError] = useState<string>()
  const account = accounts.find((a) => a.id === selection) ?? accounts[0]

  const run = async (action: () => Promise<void>) => {
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="ts-body">
      <nav className="ts-list" aria-label="Contas">
        <div className="ts-list-label">
          <SectionLabel text="Contas" />
        </div>
        {accounts.map((a) => (
          <div key={a.id} className={`ts-row${a.id === account?.id ? ' ts-row-on' : ''}`}>
            <button
              type="button"
              className="ts-row-main st-account"
              aria-current={a.id === account?.id}
              onClick={() => setSelection(a.id)}
            >
              <i style={{ background: a.colorHex }} />
              <strong>{a.name}</strong>
            </button>
          </div>
        ))}
        <div className="st-list-actions">
          <DuoButton
            kind="ghost"
            height={22}
            title="Adicionar conta"
            aria-label="Adicionar conta"
            onClick={() => void run(async () => setSelection((await window.duo.accountCreate()).id))}
          >
            +
          </DuoButton>
          <DuoButton
            kind="ghost"
            height={22}
            title="Remover conta"
            aria-label="Remover conta"
            disabled={!account || accounts.length <= 1}
            // O main pede a confirmação e fecha os painéis da conta.
            onClick={() => void run(async () => {
              if (account && (await window.duo.accountRemove(account.id))) setSelection(undefined)
            })}
          >
            −
          </DuoButton>
        </div>
      </nav>
      <div className="ts-detail">
        {error && <p className="screen-error" role="alert">{error}</p>}
        {account ? (
          <AccountEditor
            key={account.id}
            account={account}
            othersUseDefault={accounts.some((a) => a.id !== account.id && a.usesDefaultClaudeConfig)}
          />
        ) : (
          <p className="ts-note st-padded">Selecione uma conta</p>
        )}
      </div>
    </div>
  )
}

const HEX = /^#[0-9a-f]{6}$/i

function AccountEditor({ account, othersUseDefault }: { account: AccountInfo; othersUseDefault: boolean }) {
  // Rascunhos locais: o main apara o nome e ignora valores inválidos enquanto se digita.
  const [name, setName] = useState(account.name)
  const [hex, setHex] = useState(account.colorHex)

  const pickColor = (colorHex: string) => {
    setHex(colorHex)
    void window.duo.accountUpdate(account.id, { colorHex })
  }

  return (
    <>
      <section className="ts-section">
        <SectionHeader title="Conta" subtitle="nome e cor que aparecem nos painéis" />
        <div className="field">
          <span className="field-title">nome</span>
          <DuoField
            width={240}
            aria-label="Nome da conta"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (e.target.value.trim()) void window.duo.accountUpdate(account.id, { name: e.target.value })
            }}
            onBlur={() => setName((n) => n.trim() || account.name)}
          />
        </div>
        <div className="field">
          <span className="field-title">cor</span>
          <div className="re-colors">
            {accountPalette.map((color) => (
              <button
                key={color}
                type="button"
                className="swatch"
                aria-pressed={color.toLowerCase() === account.colorHex.toLowerCase()}
                aria-label={color}
                onClick={() => pickColor(color)}
              >
                <i style={{ background: color }} />
              </button>
            ))}
            <DuoField
              width={84}
              aria-label="Cor em hexadecimal"
              maxLength={7}
              value={hex}
              onChange={(e) => {
                setHex(e.target.value)
                if (HEX.test(e.target.value)) void window.duo.accountUpdate(account.id, { colorHex: e.target.value.toUpperCase() })
              }}
              onBlur={() => setHex((h) => (HEX.test(h) ? h.toUpperCase() : account.colorHex))}
            />
          </div>
        </div>
      </section>

      <section className="ts-section">
        <SectionHeader title="Claude Code" subtitle="mudanças valem para novos painéis" />
        <DuoToggle
          isOn={account.usesDefaultClaudeConfig}
          onChange={(usesDefaultClaudeConfig) => void window.duo.accountUpdate(account.id, { usesDefaultClaudeConfig })}
          title="Usar o login padrão (~/.claude)"
        />
        {account.usesDefaultClaudeConfig && othersUseDefault && (
          <p className="st-warning" role="alert">
            <DuoIcon symbol="exclamationmark.triangle" size={14} />
            Outra conta também usa ~/.claude — as duas teriam o mesmo login.
          </p>
        )}
        <div className="field">
          <span className="field-title">configuração</span>
          <span className="st-path">{tilde(account.configDir)}</span>
          <DuoButton kind="ghost" onClick={() => void window.duo.openConfigDir(account.id)}>
            Abrir pasta
          </DuoButton>
          <span className="field-hint">Para entrar ou trocar de conta, rode /login num painel desta conta.</span>
        </div>
      </section>
    </>
  )
}

const TEAM_RULE = 'quando o gerente encerra o turno ou, sem gerente, quando todos os painéis param'
const SYSTEM = window.duo.platform === 'darwin' ? 'macOS' : 'Windows'

/** Avisos (Ajustes > Avisos do Mac). As preferências ficam no main; o estado novo chega por onState. */
function NoticeSettings({ prefs }: { prefs: NoticePrefs }) {
  const [failed, setFailed] = useState(false)
  const volume = nearestVolume(prefs.volume)

  const set = (patch: Partial<NoticePrefs>) => {
    window.duo.setNoticePrefs(patch).then(
      () => setFailed(false),
      () => setFailed(true),
    )
  }
  /** Troca de som ou volume: salva e toca a prévia. */
  const change = (sound: string, vol: number) => {
    set({ soundChoice: sound, volume: vol })
    void previewSound(sound, vol)
  }

  return (
    <div className="st-notices">
      <section className="ts-section">
        <DuoToggle
          isOn={prefs.enabled}
          onChange={(enabled) => set({ enabled })}
          title="Avisar quando um painel terminar"
          detail="Um aviso discreto no canto da janela a cada painel que termina. Sem som."
        />
        <DuoToggle
          isOn={prefs.sound}
          onChange={(sound) => set({ sound })}
          title="Som quando a equipe terminar"
          detail={`Um som baixo ${TEAM_RULE}.`}
        />
        <SectionHeader title="Som quando a equipe terminar" subtitle="escolha o som e o volume; cada troca toca uma prévia" />
        <div className="st-sound">
          <SectionLabel text="Som" />
          <DuoMenuPicker
            label="Som"
            width={180}
            options={TEAM_SOUNDS.map((s) => ({ value: s.id, label: s.label }))}
            selection={prefs.soundChoice}
            onChange={(sound) => change(sound, volume)}
          />
          <DuoButton title="Ouvir" aria-label="Ouvir" onClick={() => void previewSound(prefs.soundChoice, volume)}>
            ▶
          </DuoButton>
          <SectionLabel text="Volume" />
          <SegmentedChoice
            ariaLabel="Volume"
            options={VOLUME_LEVELS}
            selection={volume}
            onChange={(v) => change(prefs.soundChoice, v)}
            label={(v) => VOLUME_LABELS[v]}
          />
        </div>
        <DuoToggle
          isOn={prefs.soundOnlyInBackground}
          disabled={!prefs.sound}
          onChange={(soundOnlyInBackground) => set({ soundOnlyInBackground })}
          title="Só tocar com o Duo em segundo plano"
          detail="Quando desligado, toca mesmo com o Duo na frente."
        />
        <DuoToggle
          isOn={prefs.background}
          onChange={(background) => set({ background })}
          title={`Notificação do ${SYSTEM} quando a equipe terminar`}
          detail={`Com o Duo em segundo plano, uma notificação sem som ${TEAM_RULE}. Clicar nela volta para o painel.`}
        />
        {failed && <p className="screen-error" role="alert">Não foi possível salvar os avisos.</p>}
      </section>
    </div>
  )
}
