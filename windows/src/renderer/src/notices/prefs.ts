// Preferências dos avisos: ficam no main (prefs.json), lidas em AppState.noticePrefs e gravadas
// por window.duo.setNoticePrefs. Versões anteriores do Settings gravavam o som em localStorage;
// migrateLocalSoundPrefs leva esses valores para o main uma vez e apaga as chaves.
import { TEAM_SOUNDS } from './sounds'

/** Chaves antigas do localStorage (as mesmas do app Mac). */
const SOUND_KEY = 'teamDoneSound'
const VOLUME_KEY = 'teamDoneVolume'

export async function migrateLocalSoundPrefs(): Promise<void> {
  let sound: string | null = null
  let volumeRaw: string | null = null
  try {
    sound = localStorage.getItem(SOUND_KEY)
    volumeRaw = localStorage.getItem(VOLUME_KEY)
  } catch {
    return
  }
  if (sound === null && volumeRaw === null) return
  const patch: { soundChoice?: string; volume?: number } = {}
  if (sound && TEAM_SOUNDS.some((s) => s.id === sound)) patch.soundChoice = sound
  const volume = Number.parseFloat(volumeRaw ?? '')
  if (Number.isFinite(volume)) patch.volume = Math.min(1, Math.max(0, volume))
  if (Object.keys(patch).length) await window.duo.setNoticePrefs(patch)
  try {
    localStorage.removeItem(SOUND_KEY)
    localStorage.removeItem(VOLUME_KEY)
  } catch {
    // sem localStorage: nada a limpar
  }
}
