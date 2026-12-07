import { ref } from 'vue'

const preferenceKey = 'faber-interface-appearance'
export const darkAppearance = ref(false)
let preference: 'light' | 'dark' | undefined

function apply(dark: boolean) {
  darkAppearance.value = dark
  document.documentElement.classList.toggle('dark', dark)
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
