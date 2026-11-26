// Modelos e esforços para as telas. Só `import type` de roles.ts no renderer (ele importa node:fs).
import type { AIModel, Effort } from '@shared/roles'
import type { KeyboardEvent } from 'react'

export const MODELS: readonly AIModel[] = ['opus', 'sonnet', 'haiku']
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high']
export const EFFORT_LABELS: Record<Effort, string> = { low: 'baixo', medium: 'médio', high: 'alto' }

/** Teclas de uma tela: Esc cancela; Enter confirma quando o foco não está num botão ou texto longo. */
export function screenKeys(onCancel: () => void, onConfirm: () => void) {
  return (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter' && !(event.target as Element).closest('button, textarea')) {
      event.preventDefault()
      onConfirm()
    }
  }
}
