import { ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

const preferenceKey = 'faber-interface-appearance'
export const darkAppearance = ref(false)
let preference: 'light' | 'dark' | undefined
let nativeAppearance = Promise.resolve()

function syncNativeTitlebar(dark: boolean) {
  // Only macOS uses a transparent native title bar. Other platforms keep
  // their window-manager decorations and the shared web toolbar.
  if (!isTauri() || !/Mac/i.test(navigator.platform)) return
  const theme = preference ?? null
  nativeAppearance = nativeAppearance.then(async () => {
    const window = getCurrentWindow()
    await window.setTheme(theme)
    await window.setBackgroundColor(dark ? '#101012' : '#e0e0e3')
  }).catch(error => {
    console.warn('Could not synchronize native title bar appearance', error)
  })
}

function apply(dark: boolean) {
  darkAppearance.value = dark
  document.documentElement.classList.toggle('dark', dark)
  syncNativeTitlebar(dark)
}

export function initializeAppearance() {
  try {
    const stored = window.localStorage.getItem(preferenceKey)
    if (stored === 'light' || stored === 'dark') preference = stored
  } catch { /* Follow the system if storage is unavailable. */ }
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const sync = () => apply(preference === undefined ? system.matches : preference === 'dark')
  sync()
  system.addEventListener('change', sync)
}

export function toggleAppearance() {
  preference = darkAppearance.value ? 'light' : 'dark'
  apply(preference === 'dark')
  try { window.localStorage.setItem(preferenceKey, preference) } catch { /* Keep the in-memory choice. */ }
}
