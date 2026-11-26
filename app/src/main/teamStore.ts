import { readFileSync } from 'node:fs'
import { writeJSON } from '@shared/roles'
import type { RoleID } from '@shared/roles'
import {
  BUILT_IN_TEAMS,
  type TeamSlot,
  type TeamTemplate,
  isBuiltInTeam,
  loadTeams,
  newTemplate,
  saveTeams,
} from '@shared/teams'

/**
 * Equipes salvas (teams.json) e a última conta escolhida para cada papel
 * (team-accounts.json; no Mac é o UserDefaults "teamRoleAccounts").
 */
export class TeamStore {
  custom: TeamTemplate[]
  private accounts: Record<RoleID, string>

  constructor(
    private readonly file: string,
    private readonly accountsFile: string,
  ) {
    this.custom = loadTeams(file)
    try {
      const raw = JSON.parse(readFileSync(accountsFile, 'utf8'))
      this.accounts = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
    } catch {
      this.accounts = {}
    }
  }

  get all(): TeamTemplate[] {
    return [...BUILT_IN_TEAMS, ...this.custom]
  }

  template(id: string): TeamTemplate | undefined {
    return this.all.find((t) => t.id === id)
  }

  saveTemplate(name: string, slots: readonly TeamSlot[]): TeamTemplate {
    const template = newTemplate(name, slots)
    this.custom = [...this.custom, template]
    this.save()
    return template
  }

  /** Junta equipes salvas de outro teams.json (importação). Devolve quantas entraram. */
  merge(templates: readonly TeamTemplate[]): number {
    const fresh = templates.filter((t) => !isBuiltInTeam(t.id) && !this.custom.some((c) => c.id === t.id))
    if (!fresh.length) return 0
    this.custom = [...this.custom, ...fresh]
    this.save()
    return fresh.length
  }

  remove(id: string): void {
    if (isBuiltInTeam(id)) return
    this.custom = this.custom.filter((t) => t.id !== id)
    this.save()
  }

  /** Última conta escolhida para cada papel. */
  get lastAccounts(): Record<RoleID, string> {
    return { ...this.accounts }
  }

  lastAccount(role: RoleID): string | undefined {
    return this.accounts[role]
  }

  remember(slots: readonly TeamSlot[]): void {
    for (const slot of slots) if (slot.accountID) this.accounts[slot.role] = slot.accountID
    try {
      writeJSON(this.accountsFile, this.accounts)
    } catch (error) {
      console.error('Duo: falha ao salvar contas por papel:', error)
    }
  }

  private save(): void {
    try {
      saveTeams(this.file, this.custom)
    } catch (error) {
      console.error('Duo: falha ao salvar equipes:', error)
    }
  }
}
