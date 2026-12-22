import { useSyncExternalStore } from 'react'

// Instalación de la PWA. Chrome/Edge/Samsung Internet ofrecen un diálogo que se
// puede guardar (`beforeinstallprompt`); iOS no tiene ninguno, solo el menú
// Compartir, así que allí se explican los pasos.
export type InstallMode = 'prompt' | 'ios' | null

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

// iPadOS se presenta como un Mac: se distingue por la pantalla táctil.
export function isIOS(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  return /iphone|ipad|ipod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
}

export function installMode(state: { installed: boolean; hasPrompt: boolean; ios: boolean }): InstallMode {
  if (state.installed) return null
  if (state.hasPrompt) return 'prompt'
  return state.ios ? 'ios' : null
}

let deferred: BeforeInstallPromptEvent | null = null
let justInstalled = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())

// El navegador lanza la oferta una sola vez, a menudo antes de que React monte:
// hay que escucharla desde el arranque (main.tsx).
export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    justInstalled = true
    notify()
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getMode(): InstallMode {
  return installMode({
    installed: justInstalled
      || window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    hasPrompt: deferred !== null,
    ios: isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
  })
}

export const useInstallMode = () => useSyncExternalStore(subscribe, getMode)

// La oferta guardada solo sirve una vez, se acepte o no.
export async function promptInstall() {
  const event = deferred
  if (!event) return
  deferred = null
  notify()
  await event.prompt()
}
