// Papéis da equipe e prompt de equipe/comunicação.
// Porte de Sources/Duo/Roles.swift e do enum TeamPrompt (Sources/Duo/Teams.swift).
// Ao mudar um texto aqui, mude também no Swift (e vice-versa).
import * as fs from 'node:fs'
import * as path from 'node:path'

// ---- Modelos e esforço ----

/** Valor passado em `claude --model` (alias, sempre aponta para a versão mais nova). */
export const AI_MODELS = ['opus', 'sonnet', 'haiku'] as const
export type AIModel = (typeof AI_MODELS)[number]
export const AI_MODEL_LABELS: Record<AIModel, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }

/** Valor passado em `claude --effort`. */
export const EFFORTS = ['low', 'medium', 'high'] as const
export type Effort = (typeof EFFORTS)[number]
export const EFFORT_LABELS: Record<Effort, string> = { low: 'baixo', medium: 'médio', high: 'alto' }

export const isAIModel = (v: unknown): v is AIModel => (AI_MODELS as readonly unknown[]).includes(v)
export const isEffort = (v: unknown): v is Effort => (EFFORTS as readonly unknown[]).includes(v)

// ---- Papel ----

/** Id estável de um papel ("manager", "seniorDev"... ou "custom-<uuid>"). */
export type RoleID = string

export const ROLE_IDS = {
  manager: 'manager',
  seniorDev: 'seniorDev',
  juniorDev: 'juniorDev',
  designer: 'designer',
  qa: 'qa',
} as const

/** Um papel da equipe: os 5 do Duo (editáveis, com "restaurar padrão") ou um criado pelo usuário. */
export interface Role {
  id: RoleID
  /** Nome curto, em minúsculas: chips, list_panes, lista da equipe ("dev sênior"). */
  short: string
  /** Nome de exibição: cards e títulos ("Dev sênior"). */
  title: string
  /** Nome do ícone. Mantém o nome do SF Symbol, para o roles.json ser igual ao do Mac. */
  symbol: string
  /** Selo opcional no canto do ícone (ex.: "SR", "JR"). */
  badge?: string
  colorHex: string
  defaultModel: AIModel
  defaultEffort: Effort
  /** Edita código: conta como dev para o worktree e recebe as linhas de branch/commit no prompt. */
  editsCode: boolean
  /** O que o papel faz, numa linha. O gerente vê isso para saber o que delegar. */
  blurb: string
  /** Texto do papel no system prompt; as partes automáticas são acrescentadas por cima. */
  instructions: string
  /** Papel customizado apagado: some das listas, mas continua resolvendo. */
  archived: boolean
}

// ---- Papéis do Duo ----

const manager: Role = {
  id: ROLE_IDS.manager,
  short: 'gerente',
  title: 'Gerente',
  symbol: 'list.bullet.clipboard',
  colorHex: '#FECACA',
  defaultModel: 'opus',
  defaultEffort: 'high',
  editsCode: false,
  blurb: 'planeja e revisa',
  instructions: [
    'Você é o GERENTE. O usuário conversa com você.',
    '- Não escreva nem edite código. Leia, planeje, distribua e revise.',
    '- Quebre o pedido em tarefas pequenas, cada uma com critério de pronto claro.',
    '- Tarefas independentes podem ir para colegas diferentes ao mesmo tempo: mande todas com send_to_pane e depois espere cada um com wait_for_pane.',
    '- Se um colega ficar esperando permissão do usuário, avise o usuário.',
    '- No fim, entregue ao usuário um resumo: o que foi feito, por quem, o que ficou pendente.',
  ].join('\n'),
  archived: false,
}

const seniorDev: Role = {
  id: ROLE_IDS.seniorDev,
  short: 'dev sênior',
  title: 'Dev sênior',
  symbol: 'chevron.left.forwardslash.chevron.right',
  badge: 'SR',
  colorHex: '#34D399',
  defaultModel: 'opus',
  defaultEffort: 'high',
  editsCode: true,
  blurb: 'código complexo',
  instructions: [
    'Você é DEV SÊNIOR: arquitetura, bugs difíceis e partes críticas.',
    '- Faça só o que foi pedido.',
    '- Rode build e testes do que mudou, quando existirem.',
    '- Termine com: arquivos alterados, o que foi feito, se build/testes passaram, dúvidas ou riscos.',
  ].join('\n'),
  archived: false,
}

const juniorDev: Role = {
  id: ROLE_IDS.juniorDev,
  short: 'dev júnior',
  title: 'Dev júnior',
  symbol: 'chevron.left.forwardslash.chevron.right',
  badge: 'JR',
  colorHex: '#86EFAC',
  defaultModel: 'sonnet',
  defaultEffort: 'medium',
  editsCode: true,
  blurb: 'tarefas simples',
  instructions: [
    'Você é DEV JÚNIOR: tarefas simples e mecânicas.',
    '- Faça só o que foi pedido.',
    '- Rode build e testes do que mudou, quando existirem.',
    '- Termine com: arquivos alterados, o que foi feito, se build/testes passaram, dúvidas ou riscos.',
  ].join('\n'),
  archived: false,
}

const designer: Role = {
  id: ROLE_IDS.designer,
  short: 'designer',
  title: 'Designer',
  symbol: 'paintpalette',
  colorHex: '#F472B6',
  defaultModel: 'opus',
  defaultEffort: 'medium',
  editsCode: false,
  blurb: 'Figma e UI',
  instructions: [
    'Você é o DESIGNER.',
    '- Use as ferramentas do Figma (servidor MCP do Figma) para criar e ler telas. Se não estiverem disponíveis, avise.',
    '- Não edite código do projeto.',
    '- Entregue specs que um dev consiga implementar: layout, componentes, espaçamentos, cores/tokens, estados (vazio, carregando, erro) e o link do frame.',
  ].join('\n'),
  archived: false,
}

const qa: Role = {
  id: ROLE_IDS.qa,
  short: 'qa',
  title: 'QA',
  symbol: 'checkmark.seal',
  colorHex: '#FACC15',
  defaultModel: 'sonnet',
  defaultEffort: 'low',
  editsCode: false,
  blurb: 'testa entregas',
  instructions: [
    'Você é o QA.',
    '- Não edite código de produção.',
    '- Teste o que for pedido na pasta/branch indicada: build, testes automatizados, lint e o comportamento descrito.',
    '- Responda: passou ou falhou; para cada bug, passos para reproduzir, resultado esperado x obtido e arquivo:linha provável.',
  ].join('\n'),
  archived: false,
}

export const BUILT_IN_ROLES: readonly Readonly<Role>[] = [manager, seniorDev, juniorDev, designer, qa]

export const isBuiltInRole = (id: RoleID): boolean => BUILT_IN_ROLES.some((r) => r.id === id)

/** Versão original (cópia) de um papel do Duo. */
export function defaultRole(id: RoleID): Role | undefined {
  const found = BUILT_IN_ROLES.find((r) => r.id === id)
  return found ? { ...found } : undefined
}

/** Papel que não existe mais (id desconhecido): mostra o id em cinza. */
export function placeholderRole(id: RoleID): Role {
  return {
    id, short: id, title: id, symbol: 'questionmark.circle', colorHex: '#6B7280',
    defaultModel: 'sonnet', defaultEffort: 'medium', editsCode: false, blurb: '', instructions: '',
    archived: false,
  }
}

// ---- Store (roles.json) ----

/** Conteúdo do roles.json: edições dos papéis do Duo + papéis customizados (inclusive arquivados). */
export interface RolesFile {
  overrides: Role[]
  custom: Role[]
}

/** Campo ausente (ou null) vira undefined; tipo errado invalida o arquivo, como no Swift. */
function optional<T extends 'string' | 'boolean'>(
  raw: Record<string, unknown>, key: string, type: T,
): (T extends 'string' ? string : boolean) | undefined {
  const value = raw[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== type) throw new Error(`roles.json: campo "${key}" inválido`)
  return value as T extends 'string' ? string : boolean
}

/** Tolerante a campos faltando, para o roles.json sobreviver a versões futuras/antigas. */
function decodeRole(value: unknown): Role {
  if (typeof value !== 'object' || value === null) throw new Error('roles.json: papel inválido')
  const raw = value as Record<string, unknown>
  const id = raw['id']
  if (typeof id !== 'string') throw new Error('roles.json: papel sem id')
  const fallback = defaultRole(id)
  const title = optional(raw, 'title', 'string') ?? fallback?.title ?? id
  const model = raw['defaultModel']
  const effort = raw['defaultEffort']
  const role: Role = {
    id,
    title,
    short: optional(raw, 'short', 'string') ?? fallback?.short ?? title.toLowerCase(),
    symbol: optional(raw, 'symbol', 'string') ?? fallback?.symbol ?? 'person.fill',
    colorHex: optional(raw, 'colorHex', 'string') ?? fallback?.colorHex ?? '#B6B7C0',
    defaultModel: isAIModel(model) ? model : fallback?.defaultModel ?? 'sonnet',
    defaultEffort: isEffort(effort) ? effort : fallback?.defaultEffort ?? 'medium',
    editsCode: optional(raw, 'editsCode', 'boolean') ?? fallback?.editsCode ?? false,
    blurb: optional(raw, 'blurb', 'string') ?? fallback?.blurb ?? '',
    instructions: optional(raw, 'instructions', 'string') ?? fallback?.instructions ?? '',
    archived: optional(raw, 'archived', 'boolean') ?? false,
  }
  const badge = optional(raw, 'badge', 'string') ?? fallback?.badge
  if (badge !== undefined) role.badge = badge
  return role
}

function decodeList(value: unknown): Role[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('roles.json: lista inválida')
  return value.map(decodeRole)
}

/** Lê o roles.json. Arquivo ausente ou inválido: sem edições nem papéis customizados. */
export function loadRoles(file: string): RolesFile {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { overrides?: unknown; custom?: unknown }
    // Id repetido em overrides: vale o último.
    const overrides = new Map(
      decodeList(data.overrides).filter((r) => isBuiltInRole(r.id)).map((r) => [r.id, r] as const),
    )
    return {
      overrides: [...overrides.values()],
      custom: decodeList(data.custom).filter((r) => !isBuiltInRole(r.id)),
    }
  } catch {
    return { overrides: [], custom: [] }
  }
}

/** JSON indentado e com chaves ordenadas, gravado de forma atômica (temporário + rename). */
export function writeJSON(file: string, value: unknown): void {
  const sorted = (_key: string, v: unknown): unknown =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, sorted, 2), 'utf8')
  fs.renameSync(temp, file)
}

/** Grava o roles.json (overrides na ordem dos papéis do Duo). Lança erro se falhar. */
export function saveRoles(file: string, store: RolesFile): void {
  const overrides = BUILT_IN_ROLES.flatMap((b) => store.overrides.filter((r) => r.id === b.id))
  writeJSON(file, { overrides, custom: store.custom })
}

/** Volta um papel do Duo ao padrão, grava e devolve o novo conteúdo. */
export function restoreDefaultRole(file: string, id: RoleID): RolesFile {
  const store = loadRoles(file)
  if (!store.overrides.some((r) => r.id === id)) return store
  const next = { ...store, overrides: store.overrides.filter((r) => r.id !== id) }
  saveRoles(file, next)
  return next
}

/** Papéis para escolher: os 5 do Duo (com edições) e os customizados não apagados, nesta ordem. */
export function allRoles(store: RolesFile): Role[] {
  return [
    ...BUILT_IN_ROLES.map((b) => store.overrides.find((r) => r.id === b.id) ?? { ...b }),
    ...store.custom.filter((r) => !r.archived),
  ]
}

/** Sempre devolve um papel: arquivado continua resolvendo; desconhecido vira placeholder. */
export function resolveRole(store: RolesFile, id: RoleID): Role {
  return (
    store.overrides.find((r) => r.id === id) ??
    defaultRole(id) ??
    store.custom.find((r) => r.id === id) ??
    placeholderRole(id)
  )
}

// ---- Prompt de equipe ----

/** O que o prompt precisa saber de cada painel. */
export interface PromptPane {
  id: string
  /** Nome curto ("p1", "p2"...). */
  name: string
  role?: RoleID
  model?: string
  directory: string
  /** Branch do worktree do dev, quando tem cópia isolada. */
  branch?: string
}

/**
 * Texto passado em `--append-system-prompt`: fica fixo mesmo depois de /clear ou compactação.
 * `homeDir` é trocado por "~" nos caminhos. Devolve undefined para painel sem papel.
 */
export function buildTeamPrompt(
  me: PromptPane, team: readonly PromptPane[], projectDir: string, store: RolesFile, homeDir: string,
): string | undefined {
  const myRoleID = me.role
  if (myRoleID === undefined) return undefined
  const myRole = resolveRole(store, myRoleID)
  const short = (p: string): string => (homeDir ? p.split(homeDir).join('~') : p)
  const roleOf = (pane: PromptPane): Role | undefined =>
    pane.role === undefined ? undefined : resolveRole(store, pane.role)

  const roster = team
    .map((pane) => {
      const r = roleOf(pane)
      let line = `- ${pane.name}: ${r?.short ?? 'claude'}`
      if (r && !isBuiltInRole(r.id) && r.blurb) line += ` — ${r.blurb}`
      if (pane.model !== undefined) line += ` (${pane.model})`
      if (pane.branch !== undefined) line += ` · pasta ${short(pane.directory)} · branch ${pane.branch}`
      if (pane.id === me.id) line += '  ← você'
      return line
    })
    .join('\n')

  const lead = team.find((p) => p.role === ROLE_IDS.manager)
  const boss = lead ? `o gerente (${lead.name})` : 'o usuário'
  const has = (id: RoleID): boolean => team.some((p) => p.role === id)
  const names = (id: RoleID): string => team.filter((p) => p.role === id).map((p) => p.name).join(', ')
  const usesWorktrees = team.some((p) => p.branch !== undefined)
  const coders = team.filter((p) => roleOf(p)?.editsCode === true)

  const header = [
    '# Equipe Duo',
    `Você faz parte de uma equipe de Claude Code no app Duo, trabalhando no projeto ${short(projectDir)}.`,
    'Equipe quando você entrou:',
    roster,
    'Membros podem entrar depois: use list_panes para ver a equipe atual antes de distribuir ou pedir algo.',
    '',
    'Comunicação: use as ferramentas do servidor MCP "duo". send_to_pane manda uma mensagem para um colega, ' +
      'read_pane lê a última resposta, list_panes mostra o estado de todos, wait_for_pane espera um colega ' +
      'terminar. Mensagens de colegas chegam começando com [mensagem de pN].',
    'Depois do send_to_pane, termine seu turno: quando o colega terminar, a resposta chega sozinha como ' +
      '[resposta de pN], iniciando um novo turno. Use wait_for_pane só quando precisar do resultado dentro do ' +
      'mesmo turno.',
    'Quando um colega te passa uma tarefa, a sua resposta final volta para ele automaticamente: não precisa ' +
      'mandar mensagem de volta, apenas termine com um resumo objetivo.',
    '',
    `## Seu papel: ${myRole.title}${myRole.blurb ? ` — ${myRole.blurb}` : ''}`,
    '',
  ].join('\n')

  const lines: string[] = []
  if (myRoleID !== ROLE_IDS.manager) {
    lines.push(`Tarefas chegam de ${boss}. Se algo estiver ambíguo, pergunte a ${boss} e pare${lead ? ' (send_to_pane)' : ''}.`)
  }
  const base = myRole.instructions.trim()
  if (base) lines.push(base)

  if (myRoleID === ROLE_IDS.manager) {
    if (lead && me.id !== lead.id) lines.push(`- Gerente principal: ${lead.name}.`)
    if (has(ROLE_IDS.seniorDev) && has(ROLE_IDS.juniorDev)) {
      lines.push(`- Distribua por dificuldade: tarefas complexas (arquitetura, bugs difíceis, partes críticas) para o dev sênior (${names(ROLE_IDS.seniorDev)}); tarefas simples e mecânicas para o dev júnior (${names(ROLE_IDS.juniorDev)}). Isso economiza uso.`)
    } else if (has(ROLE_IDS.seniorDev) || has(ROLE_IDS.juniorDev)) {
      lines.push(`- Devs: ${[names(ROLE_IDS.seniorDev), names(ROLE_IDS.juniorDev)].filter(Boolean).join(', ')}.`)
    }
    if (has(ROLE_IDS.designer)) {
      lines.push(`- Quando a tarefa tiver interface, peça antes ao designer (${names(ROLE_IDS.designer)}) as telas e specs no Figma, e repasse aos devs.`)
    }
    if (has(ROLE_IDS.qa)) {
      lines.push(`- Depois de cada entrega, peça ao QA (${names(ROLE_IDS.qa)}) para testar, indicando a pasta/branch. Bugs voltam para o dev responsável.`)
    }
    const others = team.flatMap((pane) => {
      const r = roleOf(pane)
      if (!r || isBuiltInRole(r.id)) return []
      let item = `${pane.name} (${r.title}`
      if (r.blurb) item += `: ${r.blurb}`
      if (r.editsCode) item += '; edita código'
      return [`${item})`]
    })
    if (others.length > 0) {
      lines.push(`- Outros papéis na equipe, delegue o que for da área deles: ${others.join(', ')}.`)
    }
    if (usesWorktrees) {
      lines.push('- Cada dev trabalha na própria cópia do repositório (git worktree) e faz commit na própria branch. Revise com git -C <pasta do dev> diff/log. Quando aprovado, junte com git merge da branch do dev na pasta do projeto (você pode rodar git, só não escreve código). Em conflito, peça ao dev para atualizar a branch dele (git merge do branch principal) e resolver.')
    }
  }

  if (myRole.editsCode) {
    if (me.branch !== undefined) {
      lines.push(`- Você trabalha na sua cópia isolada do repositório (git worktree) em ${short(me.directory)}, branch ${me.branch}. Edite só arquivos dentro dela.`)
      lines.push('- Ao terminar cada tarefa, faça commit na sua branch com uma mensagem clara.')
    } else if (coders.length > 1) {
      lines.push('- Outros devs editam a mesma pasta: mexa só nos arquivos da sua tarefa.')
    }
  }

  return header + lines.join('\n')
}
