import { randomUUID } from 'node:crypto'
import {
  type Role,
  type RoleID,
  type RolesFile,
  allRoles,
  defaultRole,
  isBuiltInRole,
  loadRoles,
  resolveRole,
  saveRoles,
} from '@shared/roles'

const ROLE_KEYS = [
  'id', 'short', 'title', 'symbol', 'badge', 'colorHex', 'defaultModel', 'defaultEffort',
  'editsCode', 'blurb', 'instructions', 'archived',
] as const satisfies readonly (keyof Role)[]

/** Só os campos de Role: a interface manda RoleInfo (com builtIn/edited) ou objetos com sobras. */
function clean(role: Role): Role {
  const out: Record<string, unknown> = {}
  for (const key of ROLE_KEYS) if (role[key] !== undefined) out[key] = role[key]
  return out as unknown as Role
}

/** Mesmos campos, na mesma ordem lógica: compara papéis sem depender da ordem das chaves. */
function sameRole(a: Role, b: Role): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Role>
  for (const key of keys) if ((a[key] ?? undefined) !== (b[key] ?? undefined)) return false
  return true
}

/**
 * Papéis da equipe (RoleStore do Roles.swift), gravados em roles.json:
 * edições dos papéis do Duo (overrides) e papéis customizados.
 * Apagar um papel customizado o arquiva: painéis que já o usam continuam resolvendo.
 */
export class RoleStore {
  private store: RolesFile

  constructor(private readonly file: string) {
    this.store = loadRoles(file)
  }

  /** Conteúdo atual do roles.json (para o prompt de equipe). */
  get data(): RolesFile {
    return this.store
  }

  /**
   * Junta papéis de outro roles.json (importação do Duo Swift): customizados novos entram,
   * edições de papéis do Duo só onde este Duo não tem edição. Devolve quantos entraram.
   */
  merge(other: RolesFile): number {
    const custom = other.custom.filter((r) => !this.store.custom.some((c) => c.id === r.id))
    const overrides = other.overrides.filter((r) => !this.isEdited(r.id))
    if (!custom.length && !overrides.length) return 0
    this.store = { overrides: [...this.store.overrides, ...overrides], custom: [...this.store.custom, ...custom] }
    this.save()
    return custom.length + overrides.length
  }

  /** Papéis para escolher: os 5 do Duo (com edições) e os customizados não arquivados. */
  get all(): Role[] {
    return allRoles(this.store)
  }

  /** Sempre devolve um papel: arquivado ou desconhecido vira um papel válido. */
  role(id: RoleID): Role {
    return resolveRole(this.store, id)
  }

  /** Disponível para escolha (existe e não está arquivado). */
  isAvailable(id: RoleID): boolean {
    return this.all.some((r) => r.id === id)
  }

  /** Papel do Duo com alguma edição salva. */
  isEdited(id: RoleID): boolean {
    return this.store.overrides.some((r) => r.id === id)
  }

  /** Posição em `all`; fora da lista vai para o fim. */
  order(id: RoleID): number {
    const i = this.all.findIndex((r) => r.id === id)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }

  /** Rascunho de papel novo, ainda fora do store. Salve com `create`. */
  draft(): Role {
    return {
      id: `custom-${randomUUID().toLowerCase()}`,
      short: 'novo papel',
      title: 'Novo papel',
      symbol: 'person.fill',
      colorHex: '#38BDF8',
      defaultModel: 'sonnet',
      defaultEffort: 'medium',
      editsCode: false,
      blurb: '',
      instructions: '',
      archived: false,
    }
  }

  /** Cria um papel customizado. Id de papel do Duo ou repetido ganha um id novo. */
  create(role: Role): Role {
    const saved: Role = { ...clean(role), archived: false }
    if (isBuiltInRole(saved.id) || this.store.custom.some((r) => r.id === saved.id)) saved.id = this.draft().id
    this.store = { ...this.store, custom: [...this.store.custom, saved] }
    this.save()
    return saved
  }

  /** Salva um papel editado. Papel do Duo vira edição; igual ao padrão, a edição sai. */
  update(role: Role): void {
    if (isBuiltInRole(role.id)) {
      const edited: Role = { ...clean(role), archived: false }
      const original = defaultRole(role.id)!
      const others = this.store.overrides.filter((r) => r.id !== role.id)
      this.store = { ...this.store, overrides: sameRole(edited, original) ? others : [...others, edited] }
    } else {
      const i = this.store.custom.findIndex((r) => r.id === role.id)
      if (i < 0) return
      const custom = [...this.store.custom]
      custom[i] = clean(role)
      this.store = { ...this.store, custom }
    }
    this.save()
  }

  /** Volta um papel do Duo ao padrão. */
  restore(id: RoleID): void {
    if (!this.isEdited(id)) return
    this.store = { ...this.store, overrides: this.store.overrides.filter((r) => r.id !== id) }
    this.save()
  }

  /** Arquiva um papel customizado. Papéis do Duo não são apagados. */
  archive(id: RoleID): void {
    if (isBuiltInRole(id)) return
    const i = this.store.custom.findIndex((r) => r.id === id)
    if (i < 0) return
    const custom = [...this.store.custom]
    custom[i] = { ...custom[i], archived: true }
    this.store = { ...this.store, custom }
    this.save()
  }

  private save(): void {
    try {
      saveRoles(this.file, this.store)
    } catch (error) {
      console.error('Duo: falha ao salvar papéis:', error)
    }
  }
}
