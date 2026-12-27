<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, watchEffect } from 'vue'
import { ChevronUp, CircleAlert, GripHorizontal, LockKeyhole, MonitorPlay, Play, ShieldCheck, Square } from '@lucide/vue'
import type { ComputerStreamCommand, ComputerStreamView } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { desktopApi } from '@/api/desktop'
import { t } from '@/composables/useLocale'
import { streamMessage, streamPrivacyActive, targetName } from '@/lib/computer-stream'

const labels: Record<ComputerStreamView['state'], string> = {
  observing: 'AI 操作中', observed: '最新观察画面', no_image: '本次操作未返回画面', active: '桌面操控中',
  connecting: '连接中', ready: '实时画面', paused: '已暂停', awaiting_frame: '等待画面',
  takeover_paused: '已接管', redacted_suspended: '已暂停，等待安全输入结束或桌面解锁', confirm_required: '待确认',
  emergency_stopped: '已急停', scope_invalidated: '目标窗口或显示器已失效', closed: '已停止',
}

function isLiveView(value: ComputerStreamView | null): boolean {
  return !!value && !['closed', 'emergency_stopped', 'scope_invalidated'].includes(value.state)
}

const view = shallowRef<ComputerStreamView | null>(null)
const live = computed(() => isLiveView(view.value))
const expanded = ref(false)
const collapsedId = ref('')
const playbackPaused = ref(false)
const busy = ref(false)
const error = ref('')
const offline = ref(false)
const dismissed = ref('')
const hasFrame = ref(false)

const headerEl = ref<HTMLElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const dragging = ref(false)
const dragOffset = ref({ x: 0, y: 0 })

const isPaused = computed(() => playbackPaused.value || view.value?.state === 'paused')
const title = computed(() => {
  if (!live.value || !view.value) return t('实时流')
  if (isPaused.value) return t('已暂停')
  return t(labels[view.value.state])
})
const canTogglePlayback = computed(() =>
  live.value
  && view.value?.state !== 'redacted_suspended'
  && view.value?.state !== 'no_image'
  && view.value?.state !== 'active'
  && (hasFrame.value || view.value?.state === 'paused'),
)
const stopLabel = computed(() => t(view.value?.source === 'local' ? '停止预览' : '退出操控'))
const footerHint = computed(() => {
  if (!live.value || !view.value) return ''
  if (view.value.state === 'takeover_paused') return t('松开 1.5 秒后继续 · 双按 Esc 急停')
  if (isPaused.value) return t('点击画面继续 · 双按 Esc 急停')
  if (canTogglePlayback.value) return t('点击画面暂停 · 双按 Esc 急停')
  return t('双按 Esc 急停')
})
const lastAttempt = computed(() => view.value?.id === dismissed.value ? null : view.value)
const failure = computed(() => error.value || lastAttempt.value?.error || '')
const protectedContent = computed(() => ['VISUAL_SECURE_CONTENT', 'SECURE_INPUT_ACTIVE'].includes(failure.value))
const panelStyle = computed(() => (dragOffset.value.x || dragOffset.value.y)
  ? { transform: `translate3d(${dragOffset.value.x}px, ${dragOffset.value.y}px, 0)` }
  : undefined)

// A different application's isolated window cannot include the settings panel.
watchEffect(() => {
  const target = view.value?.target
  streamPrivacyActive.value = live.value && (!target?.label ||
    target.scope.startsWith('display:') || /faber/i.test(target.label))
})

let timer = 0
let request: AbortController | undefined
let disposed = false
let decodeToken = 0
let renderedFrameKey = ''
let lastEscapeAt = 0
let escapeReleased = true
let escapeFallbackTimer = 0
let dragState: {
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
  minX: number
  maxX: number
  minY: number
  maxY: number
} | null = null

function panelElement(): HTMLElement | null {
  return headerEl.value?.closest<HTMLElement>('.stream-panel') ?? null
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function clampDragToViewport() {
  const panel = panelElement()
  if (!panel || panel.hidden) return
  const rect = panel.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const pad = 12
  const baseLeft = rect.left - dragOffset.value.x
  const baseTop = rect.top - dragOffset.value.y
  const minX = pad - baseLeft
  const maxX = Math.max(minX, window.innerWidth - pad - rect.width - baseLeft)
  const minY = pad - baseTop
  const maxY = Math.max(minY, window.innerHeight - pad - rect.height - baseTop)
  const nextX = clamp(dragOffset.value.x, minX, maxX)
  const nextY = clamp(dragOffset.value.y, minY, maxY)
  if (nextX !== dragOffset.value.x || nextY !== dragOffset.value.y) {
    dragOffset.value = { x: nextX, y: nextY }
  }
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0) return
  if (event.target instanceof Element && event.target.closest('button, a, input, select, [role="button"]')) return
  const header = headerEl.value
  const panel = panelElement()
  if (!header || !panel) return
  const rect = panel.getBoundingClientRect()
  const pad = 12
  const baseLeft = rect.left - dragOffset.value.x
  const baseTop = rect.top - dragOffset.value.y
  const minX = pad - baseLeft
  const maxX = Math.max(minX, window.innerWidth - pad - rect.width - baseLeft)
  const minY = pad - baseTop
  const maxY = Math.max(minY, window.innerHeight - pad - rect.height - baseTop)
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originX: dragOffset.value.x,
    originY: dragOffset.value.y,
    minX,
    maxX,
    minY,
    maxY,
  }
  dragging.value = true
  header.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function moveDrag(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  dragOffset.value = {
    x: clamp(dragState.originX + (event.clientX - dragState.startX), dragState.minX, dragState.maxX),
    y: clamp(dragState.originY + (event.clientY - dragState.startY), dragState.minY, dragState.maxY),
  }
}

function endDrag(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  if (headerEl.value?.hasPointerCapture(event.pointerId)) {
    headerEl.value.releasePointerCapture(event.pointerId)
  }
  dragState = null
  dragging.value = false
}

function resetPosition() {
  dragOffset.value = { x: 0, y: 0 }
}

function closeDecoded(decoded: ImageBitmap | HTMLImageElement) {
  if ('close' in decoded && typeof decoded.close === 'function') decoded.close()
}

async function decodeJpeg(base64: string): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      return await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    } catch {
      // Fallback to HTMLImageElement decoding when createImageBitmap is unavailable.
    }
  }
  const img = new Image()
  img.decoding = 'async'
  img.src = 'data:image/jpeg;base64,' + base64
  await img.decode()
  return img
}

function clearCanvas() {
  decodeToken++
  renderedFrameKey = ''
  hasFrame.value = false
  const canvas = canvasEl.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  ctx?.clearRect(0, 0, canvas.width, canvas.height)
}

async function renderFrame(jpeg: string, frameKey: string) {
  if (frameKey === renderedFrameKey && hasFrame.value) return
  const token = ++decodeToken
  let decoded: ImageBitmap | HTMLImageElement
  try {
    decoded = await decodeJpeg(jpeg)
  } catch {
    return
  }
  if (disposed || token !== decodeToken || !expanded.value || document.hidden
    || playbackPaused.value || !live.value || view.value?.state === 'redacted_suspended') {
    closeDecoded(decoded)
    return
  }
  const canvas = canvasEl.value
  if (!canvas) {
    closeDecoded(decoded)
    return
  }
  const width = 'naturalWidth' in decoded ? decoded.naturalWidth : decoded.width
  const height = 'naturalHeight' in decoded ? decoded.naturalHeight : decoded.height
  if (width <= 0 || height <= 0) {
    closeDecoded(decoded)
    return
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d')
  if (ctx) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded, 0, 0, width, height)
  }
  closeDecoded(decoded)
  renderedFrameKey = frameKey
  hasFrame.value = true
  void nextTick(clampDragToViewport)
}

function clearPreview() {
  clearCanvas()
  if (view.value?.jpeg) {
    const { jpeg, ...metadata } = view.value
    view.value = metadata
  }
}

function dismiss() {
  dismissed.value = view.value?.id ?? ''
  error.value = ''
}

function setExpanded(open: boolean) {
  expanded.value = open
  if (open) {
    collapsedId.value = ''
    void nextTick(clampDragToViewport)
  } else {
    collapsedId.value = live.value && view.value ? view.value.id : ''
    playbackPaused.value = false
    clearPreview()
    if (!live.value) dismiss()
  }
  void refresh(open)
}

async function refresh(forceFrame = false) {
  window.clearTimeout(timer)
  request?.abort()
  if (disposed) return
  const controller = request = new AbortController()
  const previous = view.value
  const after = !forceFrame && previous?.jpeg ? `${previous.id}:${previous.frame}` : ''
  const preview = expanded.value && !document.hidden && !playbackPaused.value
  try {
    const next = await desktopApi.computerStream(preview, after, controller.signal)
    if (controller.signal.aborted) return
    offline.value = false
    const nextIsLive = isLiveView(next)
    // Never display a decoded frame under a different target/session. For
    // successive calls on the same target leave the canvas and pause state alone.
    if (next && previous && (next.id !== previous.id || next.target.scope !== previous.target.scope)) {
      clearCanvas()
      playbackPaused.value = false
    }
    if (next && next.id !== previous?.id) {
      error.value = ''
      playbackPaused.value = false
      if (nextIsLive || (next.source === 'monitor' && next.error)) {
        collapsedId.value = ''
        expanded.value = true
      }
    } else if (next && nextIsLive && next.id !== collapsedId.value && !expanded.value) {
      expanded.value = true
    }
    if (next?.confirmation && next.confirmation.action_id !== previous?.confirmation?.action_id) {
      collapsedId.value = ''
      expanded.value = true
      void desktopApi.showPermissionPrompt().catch(() => {})
    }
    if (next && previous?.jpeg && !forceFrame && after === `${next.id}:${next.frame}` && preview) {
      next.jpeg = previous.jpeg
    }
    if (next && (document.hidden || !expanded.value || next.state === 'redacted_suspended')) {
      delete next.jpeg
    }
    view.value = next
    if (!next || !nextIsLive || next.state === 'redacted_suspended' || next.state === 'takeover_paused'
      || (next.source === 'monitor' && next.state === 'awaiting_frame')) {
      playbackPaused.value = false
      clearCanvas()
      if ((!next && previous) || (next?.state === 'closed' && !next.error && isLiveView(previous))) {
        expanded.value = false
      }
    } else if (!playbackPaused.value && next.jpeg && expanded.value && !document.hidden) {
      const frameKey = `${next.id}:${next.frame ?? 0}`
      void nextTick(() => {
        if (view.value === next && view.value.jpeg && !playbackPaused.value) {
          void renderFrame(view.value.jpeg, frameKey)
        }
      })
    } else if (!playbackPaused.value && next.state === 'paused') {
      clearCanvas()
    }
  } catch {
    if (controller.signal.aborted) return
    playbackPaused.value = false
    clearPreview()
    offline.value = true
  } finally {
    if (!controller.signal.aborted) {
      // Fetch the first image immediately after a metadata poll opens the panel.
      const visible = expanded.value && !document.hidden
      let delay = 400
      if (live.value || busy.value) {
        if (playbackPaused.value) delay = 250
        // The monitor request waits server-side for a new frame or a state change.
        else if (view.value?.source === 'monitor' && view.value.jpeg) delay = 0
        else delay = view.value?.source === 'observation' ? 200 : 100
        if (!visible) delay = 400
        else if (!preview && !playbackPaused.value) delay = 0
      }
      timer = window.setTimeout(() => void refresh(), delay)
    }
  }
}

async function run(work: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try { await work() }
  catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (message !== 'Stream cancelled') error.value = message
  } finally {
    busy.value = false
    await refresh(true)
  }
}

function command(input: ComputerStreamCommand) {
  if (input.operation === 'close' || input.operation === 'revoke' || input.operation === 'stop') {
    playbackPaused.value = false
    clearPreview()
  }
  void run(async () => {
    await desktopApi.controlComputerStream(input)
  })
}

function stopControl() {
  const current = view.value
  if (!current || !live.value || offline.value || busy.value) return
  if (current.source === 'local') {
    command({ operation: 'close', id: current.id })
    return
  }
  command({ operation: 'stop' })
}

function togglePlayback() {
  if (!canTogglePlayback.value || offline.value || busy.value) return
  if (view.value?.state === 'paused') {
    playbackPaused.value = false
    command({ operation: 'configure', id: view.value.id, config: { paused: false } })
    return
  }
  playbackPaused.value = !playbackPaused.value
  if (!playbackPaused.value) {
    renderedFrameKey = ''
    void refresh(true)
  }
}

function confirm(allow: boolean) {
  const pending = view.value?.confirmation
  if (!pending || !view.value) return
  command({ operation: 'confirm', id: view.value.id, action_id: pending.action_id, security_epoch: pending.security_epoch, allow })
}

function onKeyDown(event: KeyboardEvent) {
  if (!live.value || event.key !== 'Escape' || event.repeat) return
  const now = performance.now()
  if (lastEscapeAt > 0 && escapeReleased && now - lastEscapeAt <= 1000) {
    lastEscapeAt = 0
    escapeReleased = false
    const current = view.value
    if (!current) return
    if (current.source === 'local') {
      command({ operation: 'close', id: current.id })
    } else if (current.source === 'observation' || current.source === 'monitor') {
      command({ operation: 'stop' })
    } else {
      // Native CoDriveGate handles global double-Esc emergency_stop; fallback only if still live.
      const streamId = current.id
      window.clearTimeout(escapeFallbackTimer)
      escapeFallbackTimer = window.setTimeout(() => {
        if (!disposed && view.value?.id === streamId && isLiveView(view.value)) {
          command({ operation: 'stop' })
        }
      }, 350)
    }
    return
  }
  lastEscapeAt = now
  escapeReleased = false
}

function onKeyUp(event: KeyboardEvent) {
  if (event.key === 'Escape') escapeReleased = true
}

function visibility() {
  if (document.hidden) {
    playbackPaused.value = false
    clearPreview()
  }
  void refresh(!document.hidden)
}

watch(expanded, open => {
  if (open) void nextTick(clampDragToViewport)
})

onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('resize', clampDragToViewport)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  void refresh()
})

onBeforeUnmount(() => {
  disposed = true
  request?.abort()
  window.clearTimeout(timer)
  window.clearTimeout(escapeFallbackTimer)
  clearPreview()
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('resize', clampDragToViewport)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  view.value = null
  streamPrivacyActive.value = false
})
</script>

<template>
  <Collapsible :open="expanded" @update:open="setExpanded">
    <CollapsibleTrigger as-child>
      <Button :variant="live ? 'outline' : 'ghost'" :size="live ? 'sm' : 'icon'" :title="title" :aria-label="t('实时流')">
        <MonitorPlay :size="16" :class="{ active: live }" aria-hidden="true" />
        <span v-if="live" class="max-w-28 truncate">{{ title }}</span>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent
      as="section"
      class="stream-panel"
      :class="{ dragging }"
      :style="panelStyle"
      :aria-label="t('实时流')"
    >
      <header
        ref="headerEl"
        class="panel-header"
        :title="t('拖动调整位置')"
        @pointerdown="startDrag"
        @pointermove="moveDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
        @dblclick="resetPosition"
      >
        <GripHorizontal :size="14" class="drag-grip" aria-hidden="true" />
        <MonitorPlay :size="15" :class="{ active: live }" class="shrink-0" aria-hidden="true" />
        <strong class="shrink-0">{{ t('实时流') }}</strong>
        <span v-if="live && view?.target.scope" class="target-label truncate" :title="view.target.scope">{{ targetName(view.target) }}</span>
        <div class="ml-auto flex shrink-0 items-center gap-1">
          <Button
            v-if="live"
            size="sm"
            variant="outline"
            class="h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
            :disabled="busy || offline"
            :aria-label="stopLabel"
            @click="stopControl"
          >
            <Square :size="11" aria-hidden="true" />
            <span>{{ stopLabel }}</span>
          </Button>
          <CollapsibleTrigger as-child>
            <Button size="icon" variant="ghost" class="shrink-0" :aria-label="t('收起实时流')"><ChevronUp :size="16" /></Button>
          </CollapsibleTrigger>
        </div>
      </header>

      <div
        v-show="live && (view?.source !== 'observation' || hasFrame)"
        class="screen"
        :class="{ interactive: canTogglePlayback, paused: isPaused }"
        :role="canTogglePlayback ? 'button' : undefined"
        :tabindex="canTogglePlayback ? 0 : undefined"
        :aria-label="canTogglePlayback ? t(isPaused ? '点击画面继续播放' : '点击画面暂停播放') : undefined"
        @click="togglePlayback"
        @keydown.enter.prevent="togglePlayback"
        @keydown.space.prevent="togglePlayback"
      >
        <canvas
          ref="canvasEl"
          v-show="live && hasFrame && view?.state !== 'redacted_suspended'"
          class="screen-canvas"
        />
        <div v-if="live && isPaused && hasFrame && view?.state !== 'redacted_suspended'" class="pause-badge" aria-hidden="true">
          <Play :size="20" />
        </div>
        <ShieldCheck v-else-if="live && view?.state === 'redacted_suspended'" :size="28" aria-hidden="true" />
        <Play v-else-if="live && isPaused" :size="28" aria-hidden="true" />
      </div>

      <template v-if="view && live">
        <footer role="status" class="status-bar">
          <span class="status-main">
            <span class="dot" :class="{ ready: !isPaused && (view.state === 'ready' || view.state === 'observed' || view.state === 'active') }" />
            <span class="truncate">{{ title }}</span>
          </span>
          <span v-if="footerHint" class="hint">{{ footerHint }}</span>
        </footer>

        <p v-if="view.released && (view.released.keys.length || view.released.buttons.length)">
          {{ t('已释放') }} · {{ [...view.released.keys, ...view.released.buttons].join('、') }}
        </p>
        <div v-if="view.confirmation && !offline" class="confirmation">
          <strong>{{ view.confirmation.summary }}</strong>
          <p>{{ view.confirmation.reason || view.confirmation.action_id }}</p>
          <div class="flex justify-end gap-2">
            <Button size="sm" variant="outline" :disabled="busy" @click="confirm(false)">{{ t('拒绝') }}</Button>
            <Button size="sm" :disabled="busy" @click="confirm(true)">{{ t('仅允许本次') }}</Button>
          </div>
        </div>
      </template>

      <template v-else>
        <div v-if="lastAttempt && ['emergency_stopped', 'scope_invalidated'].includes(lastAttempt.state)" role="status" class="status-bar">
          <span class="status-main">
            <Square :size="13" />
            <span>{{ t(labels[lastAttempt.state]) }}</span>
          </span>
          <span v-if="lastAttempt.released && (lastAttempt.released.keys.length || lastAttempt.released.buttons.length)" class="hint">
            {{ [...lastAttempt.released.keys, ...lastAttempt.released.buttons].join('、') }}
          </span>
        </div>
        <footer v-else class="status-bar">
          <span class="empty-text">{{ t('当前暂无 AI 实时画面') }}</span>
          <span class="hint">{{ t('双按 Esc 急停') }}</span>
        </footer>
      </template>

      <div v-if="offline || failure" role="alert" class="notice" :class="{ privacy: protectedContent && !offline }">
        <LockKeyhole v-if="protectedContent && !offline" :size="15" /><CircleAlert v-else :size="15" />
        {{ offline ? t('无法读取实时流状态') : streamMessage(failure) }}
      </div>
    </CollapsibleContent>
  </Collapsible>
</template>

<style scoped>
.stream-panel:not([hidden]) {
  position: fixed; top: 62px; right: var(--qc-gutter); z-index: 80;
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px;
  width: min(460px, calc(100vw - 32px)); max-height: calc(100vh - 80px); overflow: auto;
  padding: 8px 12px 12px; background: oklch(var(--background)); border: 1px solid oklch(var(--border));
  border-radius: 14px; box-shadow: 0 10px 36px #0002; font-size: 13px; overflow-wrap: anywhere;
  will-change: transform;
}
.stream-panel.dragging { user-select: none; }
.panel-header {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  cursor: grab; touch-action: none; user-select: none;
}
.stream-panel.dragging .panel-header { cursor: grabbing; }
.drag-grip { flex-shrink: 0; color: oklch(var(--muted-foreground)); opacity: 0.65; }
.target-label { min-width: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
.screen {
  position: relative; display: grid; place-items: center;
  background: #000; color: #aaa; min-height: 160px; border-radius: 8px; overflow: hidden;
}
.screen.interactive { cursor: pointer; }
.screen-canvas {
  display: block; max-width: 100%; max-height: 44vh; width: auto; height: auto;
  object-fit: contain; transition: opacity 120ms ease;
}
.screen.paused .screen-canvas { opacity: 0.55; }
.pause-badge {
  position: absolute; display: grid; place-items: center; width: 42px; height: 42px;
  border-radius: 999px; background: rgb(0 0 0 / 0.55); color: #fff; pointer-events: none;
}
.status-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
  font-size: 12px; line-height: 18px;
}
.status-main { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-weight: 500; }
.empty-text { font-size: 12px; color: oklch(var(--muted-foreground)); }
.hint { flex-shrink: 0; font-size: 11px; font-weight: 400; color: oklch(var(--muted-foreground)); }
.notice { display: flex; align-items: center; gap: 6px; font-size: 12px; color: oklch(var(--destructive)); }
.privacy { color: var(--warning); }
p { margin: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
.dot { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--warning); }
.ready { background: var(--success); }
.active { color: var(--success); }
.confirmation { background: var(--qc-warning-bg); border-radius: 8px; padding: 12px; display: grid; gap: 8px; }
</style>
