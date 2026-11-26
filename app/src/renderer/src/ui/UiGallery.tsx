// Galeria de teste dos componentes. Abre só com DUO_UI_GALLERY=1.
import { type ReactNode, useState } from 'react'
import {
  CountStepper, DuoButton, type DuoButtonKind, DuoIcon, DuoMenuList, type DuoMenuOption, DuoMenuPicker,
  DuoToggle, SYMBOL_ICONS, SectionHeader, SegmentedChoice, colors, Chip, DuoField, SectionLabel, StatusDot,
} from '.'
import { statusLabel, type PaneStatus } from '@shared/types'
import {
  DEFAULT_SOUND_ID, DEFAULT_VOLUME, TEAM_SOUNDS, VOLUME_LABELS, VOLUME_LEVELS, type VolumeLevel, previewSound,
} from '../notices/sounds'
import { NoticeStack, Toast, useNotices } from '../notices/Toast'
import './gallery.css'

declare global {
  interface Window {
    /** Definido no preload quando DUO_UI_GALLERY=1. */
    duoUiGallery?: boolean
  }
}

const accounts: DuoMenuOption<string>[] = [
  { value: 'a', label: 'Conta 1', color: '#F59E0B' },
  { value: 'b', label: 'Conta 2', color: '#0EA5E9', detail: 'reserva' },
  { value: 'c', label: 'Conta com um nome bem comprido', color: '#A78BFA' },
]

const kinds: [DuoButtonKind, string][] = [
  ['primary', 'primário'],
  ['secondary', 'secundário'],
  ['ghost', 'fantasma'],
]

const states = ['normal', 'hover', 'pressed', 'focus', 'disabled'] as const
const stateNames = { normal: 'normal', hover: 'hover', pressed: 'pressionado', focus: 'foco', disabled: 'desabilitado' }

const tokens = Object.entries(colors)

const sample = { id: 'exemplo', paneID: 'p3', paneName: 'p3', detail: 'dev júnior', colorHex: '#86EFAC' }

export function UiGallery() {
  const [account, setAccount] = useState('a')
  const [model, setModel] = useState('opus')
  const [effort, setEffort] = useState('medium')
  const [count, setCount] = useState(2)
  const [worktrees, setWorktrees] = useState(true)
  const [sounds, setSounds] = useState(false)
  const [name, setName] = useState('')
  const [sound, setSound] = useState(DEFAULT_SOUND_ID)
  const [volume, setVolume] = useState<VolumeLevel>(DEFAULT_VOLUME)
  const notices = useNotices()

  return (
    <div className="gallery">
      <div className="gallery-column">
        <Block title="DuoButton" subtitle="estados fixos; o último de cada linha é desabilitado">
          <div className="gallery-buttons">
            <span />
            {states.map((s) => (
              <span key={s} className="gallery-note">{stateNames[s]}</span>
            ))}
            {kinds.map(([kind, name]) => [
              <span key={kind} className="gallery-note">{name}</span>,
              ...states.map((s) => (
                <DuoButton
                  key={`${kind}-${s}`}
                  kind={kind}
                  disabled={s === 'disabled'}
                  data-force={s === 'normal' || s === 'disabled' ? undefined : s}
                >
                  Salvar
                </DuoButton>
              )),
            ])}
          </div>
        </Block>

        <Block title="DuoMenuPicker" subtitle="clique ou use as setas; Esc fecha">
          <Row>
            <DuoMenuPicker label="Conta" options={accounts} selection={account} onChange={setAccount} />
            <DuoMenuPicker options={accounts} selection="b" onChange={() => {}} data-force="hover" />
            <DuoMenuPicker options={accounts} selection="b" onChange={() => {}} data-force="focus" />
            <DuoMenuPicker options={accounts} selection="" onChange={() => {}} disabled />
          </Row>
          <Row>
            <DuoMenuList options={accounts} selection={account} onPick={setAccount} minWidth={260} />
          </Row>
        </Block>

        <Block title="SegmentedChoice">
          <Row>
            <SegmentedChoice ariaLabel="Modelo" options={['opus', 'sonnet', 'haiku']} selection={model} onChange={setModel} label={(v) => v} />
            <SegmentedChoice
              ariaLabel="Esforço"
              options={['low', 'medium', 'high']}
              selection={effort}
              onChange={setEffort}
              label={(v) => ({ low: 'baixo', medium: 'médio', high: 'alto' })[v] ?? v}
              tint={colors.green}
            />
            <SegmentedChoice options={['opus', 'sonnet']} selection="opus" onChange={() => {}} label={(v) => v} disabled />
          </Row>
        </Block>
      </div>

      <div className="gallery-column">
        <Block title="CountStepper">
          <Row>
            <CountStepper value={count} help="dev júnior" tint="#86EFAC" onDecrement={() => setCount(count - 1)} onIncrement={() => setCount(count + 1)} />
            <CountStepper value={0} help="designer" onDecrement={() => {}} onIncrement={() => {}} />
          </Row>
        </Block>

        <Block title="DuoToggle">
          <DuoToggle isOn={worktrees} onChange={setWorktrees} title="Cópia isolada por dev" detail="Cada dev trabalha no próprio git worktree." />
          <DuoToggle isOn={sounds} onChange={setSounds} title="Som de aviso" detail="Toca quando um painel pede atenção." />
          <DuoToggle isOn={false} onChange={() => {}} title="Com foco por teclado" data-force="focus" />
          <DuoToggle isOn onChange={() => {}} title="Ligado e desabilitado" disabled />
          <DuoToggle isOn={false} onChange={() => {}} title="Desligado e desabilitado" detail="Indisponível nesta conta." disabled />
        </Block>

        <Block title="SectionHeader">
          <SectionHeader title="Equipe" subtitle="escolha quem entra">
            <DuoButton kind="ghost">+ Papel</DuoButton>
          </SectionHeader>
        </Block>

        <Block title="Ícones" subtitle="SF Symbol no Mac, lucide no Windows; o último é a reserva">
          <div className="gallery-icons">
            {[...Object.keys(SYMBOL_ICONS), 'nome.desconhecido'].map((symbol) => (
              <span key={symbol} title={symbol}>
                <DuoIcon symbol={symbol} size={20} label={symbol} />
              </span>
            ))}
          </div>
        </Block>

        <Block title="Cores">
          <div className="gallery-colors">
            {tokens.map(([name, value]) => (
              <span key={name} className="gallery-note">
                <i style={{ background: value }} />
                {name}
              </span>
            ))}
          </div>
        </Block>
      </div>

      <div className="gallery-column">
        <Block title="DuoField">
          <DuoField aria-label="Nome" placeholder="Ex.: Redator" value={name} onChange={(e) => setName(e.target.value)} />
          <Row>
            <DuoField aria-label="Com foco" width={150} defaultValue="com foco" data-force="focus" />
            <DuoField aria-label="Desabilitado" width={150} defaultValue="desabilitado" disabled />
          </Row>
        </Block>

        <Block title="SectionLabel e Chip">
          <SectionLabel text="equipe" />
          <Row>
            <Chip text="dev sênior" color="#34D399" />
            <Chip text="Conta 1" color="#F59E0B" />
            <Chip text="sem negrito" color={colors.sky} bold={false} />
          </Row>
        </Block>

        <Block title="StatusDot" subtitle="pulsa enquanto trabalha">
          <Row>
            {(Object.keys(statusLabel) as PaneStatus[]).map((status) => (
              <span key={status} className="gallery-note">
                <StatusDot status={status} />
                {statusLabel[status]}
              </span>
            ))}
          </Row>
        </Block>

        <Block title="Sons" subtitle="clique para ouvir">
          <SegmentedChoice
            ariaLabel="Volume"
            options={VOLUME_LEVELS}
            selection={volume}
            onChange={(v) => {
              setVolume(v)
              void previewSound(sound, v)
            }}
            label={(v) => VOLUME_LABELS[v]}
          />
          <div className="gallery-sounds">
            {TEAM_SOUNDS.map((s) => (
              <DuoButton
                key={s.id}
                kind={s.id === sound ? 'primary' : 'secondary'}
                aria-pressed={s.id === sound}
                onClick={() => {
                  setSound(s.id)
                  void previewSound(s.id, volume)
                }}
              >
                ▶ {s.label}
              </DuoButton>
            ))}
          </div>
        </Block>

        <Block title="Toast" subtitle="some em 4s; no máximo 3, um por painel">
          <Toast notice={sample} onClick={() => {}} />
          <Toast notice={{ ...sample, paneID: 'p1', paneName: 'p1', detail: 'gerente', colorHex: '#FECACA', workspaceName: 'overclock' }} onClick={() => {}} data-force="hover" />
          <Row>
            <DuoButton
              onClick={() => {
                const pane = `p${1 + Math.floor(Math.random() * 5)}`
                notices.show({ ...sample, paneID: pane, paneName: pane })
              }}
            >
              Mostrar aviso no canto
            </DuoButton>
          </Row>
        </Block>
      </div>

      <NoticeStack items={notices.items} onDismiss={notices.dismiss} onOpen={() => {}} />
    </div>
  )
}

function Block(props: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="gallery-block">
      <SectionHeader title={props.title} subtitle={props.subtitle} />
      {props.children}
    </section>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="gallery-row">{children}</div>
