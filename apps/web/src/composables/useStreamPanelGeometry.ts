import { computed, nextTick, ref, watch } from 'vue'

type Handle = 'move' | 'left' | 'right'
const inset = 12

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

// Keep geometry local to the window. Resizing must not touch the video
// transport, playback state or the canvas backing resolution.
export function useStreamPanelGeometry() {
  const headerEl = ref<HTMLElement | null>(null)
  const panel = () => headerEl.value?.closest<HTMLElement>('.stream-panel')
  const position = ref<{ x: number; y: number }>()
  const size = ref<{ width: number; height: number }>()
  const active = ref<Handle>()
  const panelStyle = computed(() => ({
    ...(position.value && { left: position.value.x + 'px', top: position.value.y + 'px', right: 'auto' }),
    ...(size.value && { width: size.value.width + 'px', height: size.value.height + 'px' }),
  }))

  let gesture: {
    id: number
    el: HTMLElement
    rect: DOMRect
    x: number
    y: number
  } | undefined

  function place(left: number, top: number, width: number, height: number) {
    const x = clamp(left, inset, window.innerWidth - inset - width)
    const y = clamp(top, inset, window.innerHeight - inset - height)
    if (x !== left || y !== top || active.value || size.value) position.value = { x, y }
  }

  function fit() {
    const rect = panel()?.getBoundingClientRect()
    if (rect?.width && rect.height) place(rect.left, rect.top, rect.width, rect.height)
  }

  function resize(rect: DOMRect, dx: number, dy: number, fromLeft: boolean) {
    const width = clamp(rect.width + dx, 272, window.innerWidth - 2 * inset)
    const height = clamp(rect.height + dy, 216, window.innerHeight - 2 * inset)
    size.value = { width, height }
    place(fromLeft ? rect.right - width : rect.left, rect.top, width, height)
  }

  function start(event: PointerEvent, handle: Handle) {
    if (gesture || !event.isPrimary || event.button !== 0) return
    if (handle === 'move' && event.target instanceof Element && event.target.closest('button, a, input, select, [role="button"]')) return
    const rect = panel()?.getBoundingClientRect()
    const el = event.currentTarget
    if (!rect || !(el instanceof HTMLElement)) return
    el.setPointerCapture(event.pointerId)
    gesture = { id: event.pointerId, el, rect, x: event.clientX, y: event.clientY }
    active.value = handle
    event.preventDefault()
  }

  function move(event: PointerEvent) {
    if (!gesture || gesture.id !== event.pointerId) return
    const { rect, x, y } = gesture
    const dx = event.clientX - x
    const dy = event.clientY - y
    if (active.value === 'move') place(rect.left + dx, rect.top + dy, rect.width, rect.height)
    else resize(rect, active.value === 'left' ? -dx : dx, dy, active.value === 'left')
  }

  function end(event?: PointerEvent) {
    if (!gesture || (event && gesture.id !== event.pointerId)) return
    const { el, id } = gesture
    gesture = undefined
    active.value = undefined
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
  }

  function reset() {
    end()
    position.value = undefined
    size.value = undefined
    void nextTick(fit)
  }

  function onResizeKey(event: KeyboardEvent) {
    const rect = panel()?.getBoundingClientRect()
    if (!rect || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 16
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
    resize(rect, dx, dy, true)
  }

  watch(headerEl, (_, __, onCleanup) => {
    const element = panel()
    if (!element) return
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    const onResize = () => { end(); fit() }
    window.addEventListener('resize', onResize)
    onCleanup(() => {
      observer.disconnect()
      window.removeEventListener('resize', onResize)
      end()
    })
  }, { flush: 'post' })

  return { headerEl, active, panelStyle, start, move, end, reset, onResizeKey }
}
