import { h, render, type Component } from 'vue'
import { CassetteTape, Globe, KeyRound, Link, Power, TriangleAlert } from '@lucide/vue'
import { startScene } from './scene'

const icons: Record<string, Component> = { tape: CassetteTape, globe: Globe, key: KeyRound, link: Link, power: Power, warn: TriangleAlert }
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const icon = icons[el.dataset.icon ?? '']
  if (icon) render(h(icon, { size: 18, 'aria-hidden': 'true' }), el)
}

let timer = 0
function toast(message: string) {
  const box = document.getElementById('toast')
  if (!box) return
  box.textContent = message
  box.classList.add('show')
  clearTimeout(timer)
  timer = window.setTimeout(() => box.classList.remove('show'), 3500)
}
const password = document.querySelector<HTMLInputElement>('input[name=password]')
password?.addEventListener('invalid', (event) => {
  event.preventDefault()
  password.focus()
  toast('请先输入 OAuth 密码')
})

try { startScene() } catch { /* 无 WebGL 时保留纯色背景 */ }
