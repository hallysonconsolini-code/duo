// Sons de "equipe terminou". Porte do TeamSound e das preferências de som do Notices.swift.
/// <reference types="vite/client" />

// O renderer toca a cópia empacotada pelo Vite (a CSP só aceita arquivos do próprio app).
// Os mesmos arquivos vão para process.resourcesPath/sounds (extraResources), para o main.
const files = import.meta.glob<string>('../../../../resources/sounds/*.mp3', {
  eager: true,
  query: '?no-inline',
  import: 'default',
})

export interface TeamSound {
  /** Também é o nome do arquivo em resources/sounds, sem a extensão. */
  id: string
  label: string
}

export const POP_SOUND_ID = 'pop'
export const DEFAULT_SOUND_ID = 'soft-electronic'

export const TEAM_SOUNDS: readonly TeamSound[] = [
  { id: 'soft-electronic', label: 'Eletrônico suave' },
  { id: 'minimal-ai', label: 'Minimal' },
  { id: 'subtle-ai-1', label: 'Sutil 1' },
  { id: 'subtle-ai-2', label: 'Sutil 2' },
  { id: 'gentle-machine', label: 'Máquina suave' },
  { id: 'gentle-robot', label: 'Robô gentil' },
  { id: 'cute-robot', label: 'Robô fofo' },
  { id: 'tiny-robot', label: 'Robô pequeno' },
  { id: 'tiny-friendly', label: 'Pequeno amigável' },
  { id: 'futuristic', label: 'Futurista' },
  { id: 'ai-assistant-1', label: 'Assistente 1' },
  { id: 'ai-assistant-2', label: 'Assistente 2' },
  // No Mac é o Pop do sistema; aqui é um som próprio parecido (pop.mp3).
  { id: POP_SOUND_ID, label: 'Pop (sistema)' },
]

export const VOLUME_LEVELS = [0.3, 0.6, 1] as const
export type VolumeLevel = (typeof VOLUME_LEVELS)[number]
export const VOLUME_LABELS: Record<VolumeLevel, string> = { 0.3: 'baixo', 0.6: 'médio', 1: 'alto' }
export const DEFAULT_VOLUME: VolumeLevel = 0.3

/** O nível mais próximo de um volume salvo, para o seletor marcar um deles. */
export const nearestVolume = (value: number): VolumeLevel =>
  VOLUME_LEVELS.reduce((best, level) => (Math.abs(level - value) < Math.abs(best - value) ? level : best))

const urlFor = (id: string): string | undefined =>
  files[`../../../../resources/sounds/${id}.mp3`]

/** O som tocando agora: um novo interrompe o anterior. */
let current: HTMLAudioElement | undefined

async function start(url: string, volume: number): Promise<void> {
  current?.pause()
  const audio = new Audio(url)
  audio.volume = Math.min(1, Math.max(0, volume))
  current = audio
  await audio.play()
}

/** Toca um som já. Id desconhecido ou arquivo que não abre cai no Pop. Nunca rejeita. */
export async function playSound(id: string = DEFAULT_SOUND_ID, volume: number = DEFAULT_VOLUME): Promise<void> {
  const pop = urlFor(POP_SOUND_ID)!
  const url = urlFor(id) ?? pop
  try {
    await start(url, volume)
  } catch (error) {
    // AbortError: outro som interrompeu este antes de começar.
    if ((error as DOMException).name === 'AbortError') return
    if (url !== pop) await start(pop, volume).catch(() => {})
    console.warn(`Duo: som "${id}" não tocou:`, error)
  }
}

/** Prévia dos Ajustes: toca na hora, sem intervalo mínimo entre um som e outro. */
export const previewSound = (id: string, volume: number = DEFAULT_VOLUME): Promise<void> => playSound(id, volume)
