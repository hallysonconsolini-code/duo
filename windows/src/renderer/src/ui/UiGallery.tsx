// Galeria de teste dos componentes. Abre só com DUO_UI_GALLERY=1.
import { type ReactNode, useState } from 'react'
import {
  CountStepper, DuoButton, type DuoButtonKind, DuoIcon, DuoMenuList, type DuoMenuOption, DuoMenuPicker,
  DuoToggle, SYMBOL_ICONS, SectionHeader, SegmentedChoice, colors,
} from '.'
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

export function UiGallery() {
  const [account, setAccount] = useState('a')
  const [model, setModel] = useState('opus')
  const [effort, setEffort] = useState('medium')
  const [count, setCount] = useState(2)
  const [worktrees, setWorktrees] = useState(true)
  const [sounds, setSounds] = useState(false)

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
