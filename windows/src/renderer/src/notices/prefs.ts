// Preferências do som de "equipe terminou". Provisório em localStorage: ainda não há IPC para isso,
// então o main não enxerga a escolha.
import { DEFAULT_SOUND_ID, DEFAULT_VOLUME, TEAM_SOUNDS, type VolumeLevel, nearestVolume } from './sounds'

/** Mesmas chaves do app Mac (NoticePrefs). */
const SOUND_KEY = 'teamDoneSound'
const VOLUME_KEY = 'teamDoneVolume'

export interface SoundPrefs {
  sound: string
  volume: VolumeLevel
}

export function loadSoundPrefs(): SoundPrefs {
  const prefs: SoundPrefs = { sound: DEFAULT_SOUND_ID, volume: DEFAULT_VOLUME }
  try {
    const sound = localStorage.getItem(SOUND_KEY)
    if (TEAM_SOUNDS.some((s) => s.id === sound)) prefs.sound = sound!
    const volume = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? '')
    if (Number.isFinite(volume)) prefs.volume = nearestVolume(volume)
  } catch (error) {
    console.warn('Duo: não foi possível ler as preferências de som:', error)
  }
  return prefs
}

/** false = não deu para salvar. */
export function saveSoundPrefs(prefs: SoundPrefs): boolean {
  try {
    localStorage.setItem(SOUND_KEY, prefs.sound)
    localStorage.setItem(VOLUME_KEY, String(prefs.volume))
    return true
  } catch (error) {
    console.warn('Duo: não foi possível salvar as preferências de som:', error)
    return false
  }
}
