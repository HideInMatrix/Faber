import { ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

export type AppearanceMode = 'system' | 'light' | 'dark'

const preferenceKey = 'faber-interface-appearance'
export const appearanceMode = ref<AppearanceMode>('system')
export const darkAppearance = ref(false)
let nativeAppearance = Promise.resolve()
let mediaQuery: MediaQueryList | undefined
let listenerBound = false

function syncNativeTitlebar(dark: boolean, mode: AppearanceMode) {
  // Only macOS uses a transparent native title bar. Other platforms keep
  // their window-manager decorations and the shared web toolbar.
  if (!isTauri() || !/Mac/i.test(navigator.platform)) return
  const theme = mode === 'system' ? null : mode
  nativeAppearance = nativeAppearance.then(async () => {
    const window = getCurrentWindow()
    await window.setTheme(theme)
    await window.setBackgroundColor(dark ? '#101012' : '#e0e0e3')
  }).catch(error => {
    console.warn('Could not synchronize native title bar appearance', error)
  })
}

function resolveDark(mode: AppearanceMode): boolean {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  mediaQuery ??= window.matchMedia('(prefers-color-scheme: dark)')
  return mediaQuery.matches
}

function apply(mode: AppearanceMode) {
  const dark = resolveDark(mode)
  appearanceMode.value = mode
  darkAppearance.value = dark
  document.documentElement.classList.toggle('dark', dark)
  syncNativeTitlebar(dark, mode)
}

function onSystemChange() {
  if (appearanceMode.value === 'system') apply('system')
}

export function initializeAppearance() {
  let initial: AppearanceMode = 'system'
  try {
    const stored = window.localStorage.getItem(preferenceKey)
    if (stored === 'light' || stored === 'dark' || stored === 'system') initial = stored
  } catch { /* Follow the system if storage is unavailable. */ }
  mediaQuery ??= window.matchMedia('(prefers-color-scheme: dark)')
  if (!listenerBound) {
    mediaQuery.addEventListener('change', onSystemChange)
    listenerBound = true
  }
  apply(initial)
}

export function setAppearance(mode: AppearanceMode) {
  apply(mode)
  try { window.localStorage.setItem(preferenceKey, mode) } catch { /* Keep the in-memory choice. */ }
}

export function toggleAppearance() {
  setAppearance(darkAppearance.value ? 'light' : 'dark')
}
