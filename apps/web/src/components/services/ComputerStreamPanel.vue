<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watchEffect } from 'vue'
import { ChevronUp, CircleAlert, GripHorizontal, LockKeyhole, MonitorPlay, Play, ShieldCheck, Square } from '@lucide/vue'
import type { ComputerStreamCommand, ComputerStreamView } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { desktopApi } from '@/api/desktop'
import { t } from '@/composables/useLocale'
import { useStreamPanelGeometry } from '@/composables/useStreamPanelGeometry'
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

const { headerEl, active, panelStyle, start, move, end, reset, onResizeKey } = useStreamPanelGeometry()
const canvasEl = ref<HTMLCanvasElement | null>(null)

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
    if (!next || next.id !== previous?.id || next.state !== previous.state) error.value = ''
    if (next && previous && (next.id !== previous.id || next.target.scope !== previous.target.scope)) {
      clearCanvas()
      playbackPaused.value = false
    }
    if (next && next.id !== previous?.id) {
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

onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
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
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  view.value = null
  streamPrivacyActive.value = false
})
</script>

<template>
  <Collapsible :open="expanded" @update:open="setExpanded">
    <CollapsibleTrigger as-child>
      <Button :variant="live ? 'outline' : 'subtle'" :size="live ? 'sm' : 'icon'" :class="{ 'size-8': !live }" :title="title" :aria-label="t('实时流')">
        <MonitorPlay :size="14" :class="{ active: live }" aria-hidden="true" />
        <span v-if="live" class="max-w-28 truncate">{{ title }}</span>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent
      as="section"
      class="stream-panel"
      :class="{ dragging: active === 'move', resizing: active && active !== 'move' }"
      :style="panelStyle"
      :aria-label="t('实时流')"
    >
      <header
        ref="headerEl"
        class="panel-header"
        :title="t('拖动调整位置')"
        @pointerdown="start($event, 'move')"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="end"
        @lostpointercapture="end"
        @dblclick="reset"
      >
        <GripHorizontal :size="14" class="drag-grip" aria-hidden="true" />
        <MonitorPlay :size="15" :class="{ active: live }" class="shrink-0" aria-hidden="true" />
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

      <div class="panel-body">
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
            <div class="flex flex-wrap justify-end gap-2">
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
          <footer v-else-if="!offline && !failure" class="status-bar">
            <span class="empty-text">{{ t('当前暂无 AI 实时画面') }}</span>
            <span class="hint">{{ t('双按 Esc 急停') }}</span>
          </footer>
        </template>

        <div v-if="offline || failure" role="alert" class="notice" :class="{ privacy: protectedContent && !offline }">
          <LockKeyhole v-if="protectedContent && !offline" :size="15" /><CircleAlert v-else :size="15" />
          {{ offline ? t('无法读取实时流状态') : streamMessage(failure) }}
        </div>
      </div>
      <button
        v-for="corner in (['left', 'right'] as const)" :key="corner"
        type="button" class="resize-grip" :class="corner"
        :tabindex="corner === 'left' ? 0 : -1"
        :aria-label="t('调整画面大小（方向键调整，回车恢复）')"
        :title="t('拖动调整大小，双击恢复默认大小')"
        @pointerdown="start($event, corner)"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="end"
        @lostpointercapture="end"
        @keydown="onResizeKey"
        @click="$event.detail === 0 && reset()"
        @dblclick="reset"
      />
    </CollapsibleContent>
  </Collapsible>
</template>

<style scoped>
.stream-panel:not([hidden]) {
  position: fixed; top: 62px; right: 24px; z-index: 80;
  display: flex; flex-direction: column; gap: 8px; box-sizing: border-box;
  width: 460px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 24px); overflow: hidden;
  padding: 8px 12px 12px; background: oklch(var(--background)); border: 1px solid oklch(var(--border));
  border-radius: 14px; box-shadow: 0 10px 36px #0002; font-size: 13px; overflow-wrap: anywhere;
}
.panel-body {
  display: flex; flex-direction: column; gap: 8px; min-height: 0; flex: 1 1 auto; overflow: auto;
}
.panel-body > :not(.screen) { flex: none; }
.resize-grip {
  position: absolute; bottom: 0; width: 22px; height: 22px; padding: 0; border: 0;
  background: transparent; touch-action: none; color: oklch(var(--muted-foreground));
}
.resize-grip.left { left: 0; cursor: nesw-resize; }
.resize-grip.right { right: 0; cursor: nwse-resize; }
.resize-grip::before {
  content: ''; position: absolute; bottom: 4px; right: 4px; width: 11px; height: 11px;
  background: linear-gradient(135deg, transparent 42%, currentColor 43% 51%, transparent 52% 66%, currentColor 67% 75%, transparent 76%);
  opacity: .55;
}
.resize-grip.left::before { right: auto; left: 4px; transform: scaleX(-1); }
.resize-grip:is(:hover, :focus-visible)::before, .stream-panel.resizing .resize-grip::before { opacity: 1; }
.resize-grip:focus-visible { outline-offset: -4px; border-radius: 8px; }
.stream-panel:is(.dragging, .resizing) { user-select: none; }
.panel-header {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  flex: none; cursor: grab; touch-action: none; user-select: none;
}
.stream-panel.dragging .panel-header { cursor: grabbing; }
.drag-grip { flex-shrink: 0; color: oklch(var(--muted-foreground)); opacity: 0.65; }
.target-label { min-width: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
.screen {
  position: relative; display: grid; place-items: center;
  flex: 1 1 auto; min-height: 84px; height: min(244px, 44vh);
  background: #000; color: #aaa; border-radius: 8px; overflow: hidden;
}
.screen.interactive { cursor: pointer; }
.screen-canvas {
  display: block; position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: contain; transition: opacity 120ms ease;
}
.screen.paused .screen-canvas { opacity: 0.55; }
.pause-badge {
  position: absolute; display: grid; place-items: center; width: 42px; height: 42px;
  border-radius: 999px; background: rgb(0 0 0 / 0.55); color: #fff; pointer-events: none;
}
.status-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
  padding-inline: 6px; flex-wrap: wrap; font-size: 12px; line-height: 18px;
}
.status-main { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-weight: 500; }
.empty-text { font-size: 12px; color: oklch(var(--muted-foreground)); }
.hint { max-width: 100%; font-size: 11px; font-weight: 400; color: oklch(var(--muted-foreground)); }
.notice { display: flex; align-items: center; gap: 6px; font-size: 12px; color: oklch(var(--destructive)); }
.privacy { color: var(--warning); }
p { margin: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
.dot { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--warning); }
.ready { background: var(--success); }
.active { color: var(--success); }
.confirmation { min-width: 0; grid-template-columns: minmax(0, 1fr); background: var(--qc-warning-bg); border-radius: 8px; padding: 12px; display: grid; gap: 8px; }
</style>
