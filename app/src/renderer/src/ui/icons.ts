// Nomes de SF Symbol usados no app Mac, mapeados para ícones do lucide-react.
// Os symbols dos papéis (roles.json) continuam com o nome do SF Symbol.
import { createElement } from 'react'
import {
  BadgeCheck, Bell, Book, Briefcase, Bug, ChartColumn, CircleQuestionMark, ClipboardList, Cloud, CodeXml,
  FileText, Folder, FolderPlus, Grid2x2, Hammer, Lightbulb, type LucideIcon, Megaphone, MessageCircle,
  Palette, PanelLeft, Search, Server, Settings, ShieldCheck, Terminal, TestTubes, TriangleAlert, User,
  Users, Wrench,
} from 'lucide-react'

export const SYMBOL_ICONS: Readonly<Record<string, LucideIcon>> = {
  // Papéis (roles.ts e a grade de ícones do RoleEditor.swift)
  'person.fill': User,
  'list.bullet.clipboard': ClipboardList,
  'chevron.left.forwardslash.chevron.right': CodeXml,
  paintpalette: Palette,
  'checkmark.seal': BadgeCheck,
  'questionmark.circle': CircleQuestionMark,
  briefcase: Briefcase,
  'chart.bar': ChartColumn,
  'doc.text': FileText,
  megaphone: Megaphone,
  magnifyingglass: Search,
  hammer: Hammer,
  wrench: Wrench,
  gearshape: Settings,
  'server.rack': Server,
  cloud: Cloud,
  'lock.shield': ShieldCheck,
  ladybug: Bug,
  'testtube.2': TestTubes,
  lightbulb: Lightbulb,
  book: Book,
  'bubble.left': MessageCircle,
  // Interface
  bell: Bell,
  'exclamationmark.triangle': TriangleAlert,
  'person.2': Users,
  'sidebar.left': PanelLeft,
  'square.split.2x2': Grid2x2,
  terminal: Terminal,
  'folder.badge.plus': FolderPlus,
  'folder.fill': Folder,
}

export const FALLBACK_ICON: LucideIcon = User

/** Como o `resolvedSymbol` do Swift: nome desconhecido cai em person.fill. */
export const iconFor = (symbol: string): LucideIcon =>
  Object.hasOwn(SYMBOL_ICONS, symbol) ? SYMBOL_ICONS[symbol]! : FALLBACK_ICON

/** Traço máximo dos ícones, em pixels de tela. */
export const MAX_STROKE = 1.5

export function DuoIcon(props: { symbol: string; size?: number; color?: string; strokeWidth?: number; label?: string }) {
  return createElement(iconFor(props.symbol), {
    size: props.size ?? 16,
    color: props.color ?? 'currentColor',
    // absoluteStrokeWidth: o traço não engrossa quando o ícone cresce.
    strokeWidth: Math.min(props.strokeWidth ?? MAX_STROKE, MAX_STROKE),
    absoluteStrokeWidth: true,
    ...(props.label ? { 'aria-label': props.label, role: 'img' } : { 'aria-hidden': true }),
  })
}
