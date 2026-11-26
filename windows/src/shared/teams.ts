// Templates de equipe. Porte de Sources/Duo/Teams.swift (parte de templates).
import * as fs from 'node:fs'
import { ROLE_IDS, defaultRole, isAIModel, isEffort, writeJSON } from './roles'
import type { AIModel, Effort, Role, RoleID } from './roles'

/** Um membro da equipe antes de virar painel. */
export interface TeamSlot {
  id: string
  role: RoleID
  model: AIModel
  effort: Effort
  /** Não vai para o template salvo: a conta vem da última escolha para o papel. */
  accountID?: string
}

/** Equipe pronta (Padrão, Grande) ou salva pelo usuário. */
export interface TeamTemplate {
  id: string
  name: string
  slots: TeamSlot[]
}

/** Escolha na tela de montar equipe. "custom" é a Personalizada ("monte do zero"). */
export type TeamChoice =
  | { kind: 'single' }
  | { kind: 'template'; id: string }
  | { kind: 'custom' }

export const newID = (): string => globalThis.crypto.randomUUID().toUpperCase()

/** Membro com o modelo e o esforço padrão do papel. */
export function slotFor(role: Readonly<Role>, accountID?: string): TeamSlot {
  const slot: TeamSlot = { id: newID(), role: role.id, model: role.defaultModel, effort: role.defaultEffort }
  if (accountID !== undefined) slot.accountID = accountID
  return slot
}

// Como no Swift, os templates do Duo usam o padrão original do papel, não o editado.
const builtInSlot = (id: RoleID): TeamSlot => slotFor(defaultRole(id)!)

export const STANDARD_TEAM: TeamTemplate = {
  id: '00000000-0000-0000-0000-00000000D001',
  name: 'Equipe padrão',
  slots: [ROLE_IDS.manager, ROLE_IDS.seniorDev, ROLE_IDS.juniorDev].map(builtInSlot),
}

export const LARGE_TEAM: TeamTemplate = {
  id: '00000000-0000-0000-0000-00000000D002',
  name: 'Equipe grande',
  slots: [
    ROLE_IDS.manager, ROLE_IDS.seniorDev, ROLE_IDS.juniorDev,
    ROLE_IDS.juniorDev, ROLE_IDS.designer, ROLE_IDS.qa,
  ].map(builtInSlot),
}

export const BUILT_IN_TEAMS: readonly TeamTemplate[] = [STANDARD_TEAM, LARGE_TEAM]

export const isBuiltInTeam = (id: string): boolean => BUILT_IN_TEAMS.some((t) => t.id === id)

function decodeSlot(value: unknown): TeamSlot {
  const raw = (value ?? {}) as Record<string, unknown>
  const { id, role, model, effort, accountID } = raw
  if (typeof id !== 'string' || typeof role !== 'string' || !isAIModel(model) || !isEffort(effort)) {
    throw new Error('teams.json: membro inválido')
  }
  const slot: TeamSlot = { id, role, model, effort }
  if (typeof accountID === 'string') slot.accountID = accountID
  return slot
}

function decodeTemplate(value: unknown): TeamTemplate {
  const raw = (value ?? {}) as Record<string, unknown>
  const { id, name, slots } = raw
  if (typeof id !== 'string' || typeof name !== 'string' || !Array.isArray(slots)) {
    throw new Error('teams.json: template inválido')
  }
  return { id, name, slots: slots.map(decodeSlot) }
}

/** Lê as equipes salvas (teams.json). Arquivo ausente ou inválido: lista vazia. */
export function loadTeams(file: string): TeamTemplate[] {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(data) ? data.map(decodeTemplate) : []
  } catch {
    return []
  }
}

/** Grava só as equipes salvas pelo usuário. Lança erro se falhar. */
export function saveTeams(file: string, custom: readonly TeamTemplate[]): void {
  writeJSON(file, custom)
}

/** Nova equipe salva a partir da composição atual, sem as contas. */
export function newTemplate(name: string, slots: readonly TeamSlot[]): TeamTemplate {
  return {
    id: newID(),
    name,
    slots: slots.map(({ role, model, effort }) => ({ id: newID(), role, model, effort })),
  }
}
