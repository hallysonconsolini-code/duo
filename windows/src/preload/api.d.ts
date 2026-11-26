import type { DuoAPI } from '../shared/ipc'

declare global {
  interface Window {
    duo: DuoAPI
  }
}

export {}
