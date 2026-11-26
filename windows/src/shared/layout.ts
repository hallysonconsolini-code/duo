// Zonas de encaixe e grid dentro da zona. Porte de SplitLayout.swift e GridLayout.swift.
// Funções puras, usadas no main (editar o workspace) e no renderer (geometria).
import type { SplitNode } from './types'

export type Axis = 'horizontal' | 'vertical'
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export type SplitBranch = Extract<SplitNode, { axis: Axis }>

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface Size {
  width: number
  height: number
}

/** Margem em volta das zonas e vão entre elas (e entre os painéis de uma zona), em px. */
export const PADDING = 6
export const SPACING = 6
/** Menor tamanho de um painel; uma zona não fica menor que o grid dos painéis dela pede. */
export const MIN_PANE: Size = { width: 200, height: 120 }

const edgeAxis = (e: Edge): Axis => (e === 'left' || e === 'right' ? 'horizontal' : 'vertical')
const isLeading = (e: Edge) => e === 'left' || e === 'top'
const isZone = (n: SplitNode): n is { zone: string } => 'zone' in n

export const newZoneID = (): string => globalThis.crypto.randomUUID().toUpperCase()

export const contains = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height

// MARK: Consultas

/** Zonas na ordem da árvore (esquerda para direita, cima para baixo). */
export function zoneIDs(node: SplitNode): string[] {
  return isZone(node) ? [node.zone] : node.children.flatMap(zoneIDs)
}

export const hasZone = (node: SplitNode, id: string) => zoneIDs(node).includes(id)

/** Retângulo de cada filho. Bordas arredondadas para px inteiros; o último vai até o fim. */
export function childRects(s: SplitBranch, rect: Rect, spacing = SPACING): Rect[] {
  const n = s.children.length
  const horizontal = s.axis === 'horizontal'
  const length = horizontal ? rect.width : rect.height
  const available = Math.max(0, length - spacing * (n - 1))
  const total = Math.max(s.fractions.reduce((a, b) => a + b, 0), Number.EPSILON)
  const out: Rect[] = []
  let acc = 0
  for (let i = 0; i < n; i++) {
    const start = Math.round((acc / total) * available) + spacing * i
    acc += s.fractions[i] ?? 0
    const end = i === n - 1 ? length : Math.round((acc / total) * available) + spacing * i
    const size = Math.max(0, end - start)
    out.push(
      horizontal
        ? { x: rect.x + start, y: rect.y, width: size, height: rect.height }
        : { x: rect.x, y: rect.y + start, width: rect.width, height: size },
    )
  }
  return out
}

/** Retângulo de cada zona dentro de `rect`. */
export function zoneFrames(node: SplitNode, rect: Rect, spacing = SPACING): Map<string, Rect> {
  const out = new Map<string, Rect>()
  const walk = (n: SplitNode, r: Rect) => {
    if (isZone(n)) out.set(n.zone, r)
    else childRects(n, r, spacing).forEach((cr, i) => walk(n.children[i], cr))
  }
  walk(node, rect)
  return out
}

/** Divisória entre os filhos `index` e `index + 1` da divisão em `path`. */
export interface Divider {
  id: string
  path: number[]
  index: number
  axis: Axis
  /** O vão entre os dois filhos (onde a divisória é desenhada e recebe o mouse). */
  rect: Rect
  /** Retângulo da divisão inteira, para converter arrasto em fração. */
  splitRect: Rect
}

export function dividers(node: SplitNode, rect: Rect, spacing = SPACING): Divider[] {
  const out: Divider[] = []
  const walk = (n: SplitNode, path: number[], r: Rect) => {
    if (isZone(n)) return
    const rects = childRects(n, r, spacing)
    for (let i = 0; i < rects.length - 1; i++) {
      const a = rects[i]
      const b = rects[i + 1]
      const gap =
        n.axis === 'horizontal'
          ? { x: a.x + a.width, y: r.y, width: b.x - (a.x + a.width), height: r.height }
          : { x: r.x, y: a.y + a.height, width: r.width, height: b.y - (a.y + a.height) }
      out.push({ id: `${path.join('.')}/${i}`, path, index: i, axis: n.axis, rect: gap, splitRect: r })
    }
    n.children.forEach((c, i) => walk(c, [...path, i], rects[i]))
  }
  walk(node, [], rect)
  return out
}

/** Menor tamanho que o nó aceita, com `zoneMin` dando o mínimo de cada zona. */
export function minSize(node: SplitNode, zoneMin: (id: string) => Size, spacing = SPACING): Size {
  if (isZone(node)) return zoneMin(node.zone)
  const sizes = node.children.map((c) => minSize(c, zoneMin, spacing))
  const gaps = spacing * (sizes.length - 1)
  if (node.axis === 'horizontal') {
    return { width: sizes.reduce((a, s) => a + s.width, 0) + gaps, height: Math.max(0, ...sizes.map((s) => s.height)) }
  }
  return { width: Math.max(0, ...sizes.map((s) => s.width)), height: sizes.reduce((a, s) => a + s.height, 0) + gaps }
}

/** Mesma forma (eixos e frações), sem olhar os ids das zonas. */
export function sameShape(a: SplitNode, b: SplitNode, tolerance = 0.01): boolean {
  if (isZone(a) || isZone(b)) return isZone(a) && isZone(b)
  return (
    a.axis === b.axis &&
    a.children.length === b.children.length &&
    a.fractions.every((f, i) => Math.abs(f - b.fractions[i]) <= tolerance) &&
    a.children.every((c, i) => sameShape(c, b.children[i], tolerance))
  )
}

// MARK: Edição (sempre devolve uma árvore nova)

export function withFreshIDs(node: SplitNode): SplitNode {
  if (isZone(node)) return { zone: newZoneID() }
  return { ...node, children: node.children.map(withFreshIDs), fractions: [...node.fractions] }
}

/**
 * Põe a zona `id` no lado `edge` de `target`, dividindo o espaço dela ao meio. Se a divisão
 * onde o alvo está já é no mesmo eixo, a nova vira irmã (sem aninhar).
 */
export function inserting(node: SplitNode, id: string, edge: Edge, target: string): SplitNode {
  if (isZone(node)) {
    if (node.zone !== target) return node
    const pair: SplitNode[] = isLeading(edge) ? [{ zone: id }, node] : [node, { zone: id }]
    return { axis: edgeAxis(edge), children: pair, fractions: [0.5, 0.5] }
  }
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i]
    if (isZone(child) && child.zone === target && node.axis === edgeAxis(edge)) {
      const children = [...node.children]
      const fractions = [...node.fractions]
      const half = fractions[i] / 2
      fractions[i] = half
      const at = isLeading(edge) ? i : i + 1
      children.splice(at, 0, { zone: id })
      fractions.splice(at, 0, half)
      return { ...node, children, fractions }
    }
    if (hasZone(child, target)) {
      const children = [...node.children]
      children[i] = inserting(child, id, edge, target)
      return normalized({ ...node, children })
    }
  }
  return node
}

/**
 * Tira zonas que não estão em `keep` (e repetidas). O espaço de quem sai vai para a irmã
 * anterior, ou para a seguinte se era a primeira. undefined = não sobrou nenhuma.
 */
export function pruned(node: SplitNode, keep: Set<string>): SplitNode | undefined {
  const seen = new Set<string>()
  const walk = (n: SplitNode): SplitNode | undefined => {
    if (isZone(n)) {
      if (!keep.has(n.zone) || seen.has(n.zone)) return undefined
      seen.add(n.zone)
      return n
    }
    const children: SplitNode[] = []
    const fractions: number[] = []
    let carry = 0
    n.children.forEach((c, i) => {
      const f = n.fractions[i] ?? 0
      const kept = walk(c)
      if (kept) {
        children.push(kept)
        fractions.push(f + carry)
        carry = 0
      } else if (fractions.length === 0) carry += f
      else fractions[fractions.length - 1] += f
    })
    return children.length ? { axis: n.axis, children, fractions } : undefined
  }
  const out = walk(node)
  return out && normalized(out)
}

/** Todas as divisões com partes iguais. */
export function balanced(node: SplitNode): SplitNode {
  if (isZone(node)) return node
  const n = node.children.length
  return { axis: node.axis, children: node.children.map(balanced), fractions: Array(n).fill(1 / n) }
}

function updating(node: SplitNode, path: number[], change: (s: SplitBranch) => SplitBranch): SplitNode {
  if (isZone(node)) return node
  if (path.length === 0) return change({ ...node, children: [...node.children], fractions: [...node.fractions] })
  const [first, ...rest] = path
  if (first < 0 || first >= node.children.length) return node
  const children = [...node.children]
  children[first] = updating(children[first], rest, change)
  return { ...node, children }
}

/** Só a divisão em `path` com partes iguais (duplo clique na divisória). */
export function balancedAt(node: SplitNode, path: number[]): SplitNode {
  return updating(node, path, (s) => ({ ...s, fractions: Array(s.children.length).fill(1 / s.children.length) }))
}

/**
 * Move a divisória `index` da divisão em `path` em `delta` px, sem deixar nenhum dos dois
 * lados abaixo do mínimo. `rect` é o retângulo da divisão. Só os dois vizinhos mudam.
 */
export function resizing(
  node: SplitNode,
  path: number[],
  index: number,
  delta: number,
  rect: Rect,
  zoneMin: (id: string) => Size,
  spacing = SPACING,
): SplitNode {
  return updating(node, path, (s) => {
    if (index < 0 || index + 1 >= s.children.length) return s
    const horizontal = s.axis === 'horizontal'
    const length = horizontal ? rect.width : rect.height
    const available = length - spacing * (s.children.length - 1)
    if (available <= 0) return s
    const total = s.fractions.reduce((a, b) => a + b, 0)
    const a = (s.fractions[index] / total) * available
    const b = (s.fractions[index + 1] / total) * available
    const minLength = (n: SplitNode) => {
      const size = minSize(n, zoneMin, spacing)
      return horizontal ? size.width : size.height
    }
    // Com pouco espaço, os mínimos encolhem na mesma proporção, para a divisória ainda andar.
    let lower = minLength(s.children[index])
    let other = minLength(s.children[index + 1])
    if (lower + other > a + b) {
      const scale = ((a + b) / (lower + other)) * 0.9
      lower *= scale
      other *= scale
    }
    const upper = a + b - other
    const newA = Math.min(Math.max(a + delta, lower), upper)
    const fractions = s.fractions.map((f) => f / total)
    fractions[index] = newA / available
    fractions[index + 1] = (a + b - newA) / available
    return { ...s, fractions }
  })
}

/**
 * Conserta frações inválidas, desfaz divisões de um filho só e junta divisões aninhadas no
 * mesmo eixo (as frações são multiplicadas, então nada muda de tamanho).
 */
export function normalized(node: SplitNode): SplitNode {
  if (isZone(node)) return node
  let fractions = node.fractions
  if (fractions.length !== node.children.length || fractions.some((f) => !Number.isFinite(f) || f <= 0)) {
    fractions = node.children.map(() => 1)
  }
  const total = fractions.reduce((a, b) => a + b, 0)
  const children: SplitNode[] = []
  const flat: number[] = []
  node.children.map(normalized).forEach((child, i) => {
    const f = fractions[i] / total
    if (!isZone(child) && child.axis === node.axis) {
      children.push(...child.children)
      flat.push(...child.fractions.map((g) => g * f))
    } else {
      children.push(child)
      flat.push(f)
    }
  })
  if (children.length === 1) return children[0]
  return { axis: node.axis, children, fractions: flat }
}

/** Árvore lida de arquivo: valida a forma; inválida vira undefined. */
export function decodeZones(value: unknown): SplitNode | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.zone === 'string') return { zone: raw.zone.toUpperCase() }
  if ((raw.axis !== 'horizontal' && raw.axis !== 'vertical') || !Array.isArray(raw.children) || !raw.children.length) {
    return undefined
  }
  const children = raw.children.map(decodeZones)
  if (children.some((c) => !c)) return undefined
  const fractions = Array.isArray(raw.fractions) && raw.fractions.every((f) => typeof f === 'number') ? raw.fractions : []
  return normalized({ axis: raw.axis, children: children as SplitNode[], fractions: fractions as number[] })
}

// MARK: Modelos

/** Um modelo de zonas: os prontos do Duo e os que o usuário salvou (layouts.json). */
export interface ZoneTemplate {
  id: string
  name: string
  layout: SplitNode
}

export const AUTOMATIC_ID = 'auto'

const z = (): SplitNode => ({ zone: newZoneID() })
const h = (children: SplitNode[], fractions?: number[]): SplitNode => ({
  axis: 'horizontal',
  children,
  fractions: fractions ?? children.map(() => 1 / children.length),
})
const v = (children: SplitNode[], fractions?: number[]): SplitNode => ({
  axis: 'vertical',
  children,
  fractions: fractions ?? children.map(() => 1 / children.length),
})

export const BUILT_IN_LAYOUTS: readonly ZoneTemplate[] = [
  { id: AUTOMATIC_ID, name: 'Automático', layout: z() },
  { id: 'cols2', name: '2 colunas', layout: h([z(), z()]) },
  { id: 'cols3', name: '3 colunas', layout: h([z(), z(), z()]) },
  { id: 'twoThirds', name: '2/3 + 1/3', layout: h([z(), z()], [2 / 3, 1 / 3]) },
  { id: 'main', name: 'Principal + 2', layout: h([z(), v([z(), z()])], [0.6, 0.4]) },
  { id: 'focus', name: 'Foco central', layout: h([z(), z(), z()], [0.25, 0.5, 0.25]) },
  { id: 'grid2x2', name: '2×2', layout: v([h([z(), z()]), h([z(), z()])]) },
]

export const isBuiltInLayout = (id: string) => BUILT_IN_LAYOUTS.some((t) => t.id === id)

// MARK: Grid dentro da zona (GridLayout.swift)

export interface GridItem {
  col: number
  row: number
  colSpan: number
  rowSpan: number
}

export interface Grid {
  columns: number
  rows: number
  items: GridItem[]
}

/** 1 → 1, 2 → 2, 3 → 3, 4 → 2x2, 5–9 → 3, depois 4 colunas. */
export function gridColumns(count: number): number {
  if (count <= 3) return Math.max(count, 1)
  if (count === 4) return 2
  if (count <= 9) return 3
  return 4
}

/**
 * `count` painéis 1×1: empacotados linha a linha; a última linha incompleta é dividida em
 * partes iguais (o `display` do Swift).
 */
export function gridFor(count: number): Grid {
  if (count <= 0) return { columns: 1, rows: 1, items: [] }
  const columns = gridColumns(count)
  const rows = Math.ceil(count / columns)
  const lastCount = count - (rows - 1) * columns
  if (lastCount === columns || rows === 1) {
    const items = Array.from({ length: count }, (_, i) => ({ col: i % columns, row: Math.floor(i / columns), colSpan: 1, rowSpan: 1 }))
    return { columns, rows, items }
  }
  // Cada coluna vira `lastCount` subcolunas, para a última linha ficar com partes iguais.
  const m = lastCount
  const items: GridItem[] = []
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / columns)
    if (row < rows - 1) items.push({ col: (i % columns) * m, row, colSpan: m, rowSpan: 1 })
    else items.push({ col: (i - (rows - 1) * columns) * columns, row, colSpan: columns, rowSpan: 1 })
  }
  return { columns: columns * m, rows, items }
}

/** Retângulo de um item do grid dentro de `rect`. */
export function gridFrame(grid: Grid, item: GridItem, rect: Rect, spacing = SPACING): Rect {
  const cw = Math.max(0, (rect.width - (grid.columns - 1) * spacing) / grid.columns)
  const ch = Math.max(0, (rect.height - (grid.rows - 1) * spacing) / grid.rows)
  return {
    x: rect.x + item.col * (cw + spacing),
    y: rect.y + item.row * (ch + spacing),
    width: item.colSpan * cw + (item.colSpan - 1) * spacing,
    height: item.rowSpan * ch + (item.rowSpan - 1) * spacing,
  }
}

/** Menor tamanho de uma zona com `count` painéis: o grid deles com o mínimo de cada um. */
export function zoneMinSize(count: number, spacing = SPACING): Size {
  if (count <= 0) return MIN_PANE
  const columns = gridColumns(count)
  const rows = Math.ceil(count / columns)
  return {
    width: columns * (MIN_PANE.width + spacing) - spacing,
    height: rows * (MIN_PANE.height + spacing) - spacing,
  }
}
