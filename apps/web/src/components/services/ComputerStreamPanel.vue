<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ChevronUp, MonitorPlay, Pause, Play, RefreshCw, ShieldCheck, Square } from '@lucide/vue'
import type { ComputerStreamCommand, ComputerStreamTarget, ComputerStreamView } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { desktopApi } from '@/api/desktop'
import { t } from '@/composables/useLocale'

const labels: Record<ComputerStreamView['state'], string> = {
  connecting: '正在等待首帧', ready: '实时画面', paused: '已手动暂停', awaiting_frame: '正在等待新画面',
  takeover_paused: '你已接管，AI 已暂停', redacted_suspended: '敏感内容或锁屏，画面与输入已暂停',
  confirm_required: '操作等待确认', emergency_stopped: '已急停，请重新选择目标',
  scope_invalidated: '目标已失效，请重新选择', closed: '实时流已关闭',
}
const view = shallowRef<ComputerStreamView | null>(null)
const live = computed(() => !!view.value && !['closed', 'emergency_stopped', 'scope_invalidated'].includes(view.value.state))
const title = computed(() => view.value ? t(labels[view.value.state]) : t('实时流'))
const expanded = ref(false)
const targets = ref<ComputerStreamTarget[]>([])
const scope = ref('')
const busy = ref(false)
const closing = ref(false)
const error = ref('')
const offline = ref(false)
const countdown = ref(0)
let delay = 0
let timer = 0
let request: AbortController | undefined
let disposed = false

function clearPreview() {
  if (view.value?.jpeg) {
    const { jpeg, ...metadata } = view.value
    view.value = metadata
  }
}

function cancelCountdown() {
  window.clearInterval(delay)
  countdown.value = 0
}

function toggle() {
  expanded.value = !expanded.value
  if (!expanded.value) {
    clearPreview()
    cancelCountdown()
    targets.value = []
    scope.value = ''
  }
  void refresh()
}

async function refresh() {
  window.clearTimeout(timer)
  request?.abort()
  if (disposed) return
  const controller = request = new AbortController()
  const previous = view.value
  const after = previous?.jpeg ? `${previous.id}:${previous.frame}` : ''
  try {
    const next = await desktopApi.computerStream(expanded.value && !document.hidden, after, controller.signal)
    if (controller.signal.aborted) return
    offline.value = false
    if (next && next.id !== previous?.id) {
      expanded.value = true
      error.value = ''
      cancelCountdown()
      scope.value = ''
      targets.value = []
    }
    if (next?.confirmation && next.confirmation.action_id !== previous?.confirmation?.action_id) {
      expanded.value = true
      void desktopApi.showPermissionPrompt().catch(() => {})
    }
    if (next && previous?.jpeg && after === `${next.id}:${next.frame}` && expanded.value && !document.hidden) {
      next.jpeg = previous.jpeg
    }
    if (next && (document.hidden || !expanded.value || closing.value)) delete next.jpeg
    view.value = next
    if (!next && previous) {
      targets.value = []
      scope.value = ''
    }
  } catch {
    if (controller.signal.aborted) return
    clearPreview()
    offline.value = true
  } finally {
    if (!controller.signal.aborted) {
      const interval = live.value || busy.value ? expanded.value && !document.hidden ? 125 : 400 : 1000
      timer = window.setTimeout(refresh, interval)
    }
  }
}

function leave() {
  clearPreview()
  cancelCountdown()
  if (view.value?.source === 'local' && live.value && !closing.value) {
    void desktopApi.controlComputerStream({ operation: 'close', id: view.value.id }).catch(() => {})
  }
}
function visibility() {
  if (document.hidden) clearPreview()
  void refresh()
}
onMounted(() => {
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', visibility)
  void refresh()
})
onBeforeUnmount(() => {
  disposed = true
  request?.abort()
  window.clearTimeout(timer)
  leave()
  window.removeEventListener('pagehide', leave)
  document.removeEventListener('visibilitychange', visibility)
  view.value = null
})

async function run(work: () => Promise<unknown>, stop = false) {
  if (closing.value || (busy.value && !stop)) return
  const lock = stop ? closing : busy
  lock.value = true
  error.value = ''
  try { await work() }
  catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (message !== 'Stream cancelled' && (!closing.value || stop)) error.value = message
  }
  finally { lock.value = false; void refresh() }
}

function discover() {
  targets.value = []
  scope.value = ''
  void run(async () => {
    const status = await desktopApi.computerUseStatus()
    if (!status.enabled || !status.connected || !status.allowActions) throw new Error(t('请启用电脑控制和操作权限，并启动 Runtime。'))
    const list = await desktopApi.computerStreamTargets()
    if (!list.length) throw new Error(t('没有可用的窗口或显示器'))
    if (expanded.value && !live.value) targets.value = list
  })
}

function command(input: ComputerStreamCommand) {
  if (input.operation === 'close' || (input.operation === 'configure' && input.config.paused)) clearPreview()
  void run(() => desktopApi.controlComputerStream(input), input.operation === 'close')
  void refresh()
}

function start() {
  const selected = scope.value
  if (!selected || countdown.value || live.value) return
  if (selected.startsWith('display:')) return command({ operation: 'open', scope: selected })
  // Foreground-only helpers need time for the user to switch windows.
  countdown.value = 3
  delay = window.setInterval(() => {
    if (--countdown.value > 0) return
    cancelCountdown()
    command({ operation: 'open', scope: selected })
  }, 1000)
}

function configure(config: Extract<ComputerStreamCommand, { operation: 'configure' }>['config']) {
  if (view.value) command({ operation: 'configure', id: view.value.id, config })
}
function confirm(allow: boolean) {
  const pending = view.value?.confirmation
  if (!pending || !view.value) return
  command({ operation: 'confirm', id: view.value.id, action_id: pending.action_id, security_epoch: pending.security_epoch, allow })
}
</script>

<template>
  <Button :variant="live ? 'outline' : 'ghost'" :size="live ? 'sm' : 'icon'" :title="title" :aria-label="t('实时流')"
    :aria-expanded="expanded" aria-controls="computer-stream" @click="toggle">
    <MonitorPlay :size="16" :class="{ active: live }" aria-hidden="true" />
    <span v-if="live" class="max-w-28 truncate">{{ title }}</span>
  </Button>
  <section v-if="expanded" id="computer-stream" class="stream-panel" :aria-label="t('实时流')">
    <header class="flex items-center gap-2">
      <MonitorPlay :size="16" aria-hidden="true" />
      <strong class="flex-1">{{ t('实时流') }}</strong>
      <Button v-if="live && view" size="sm" variant="destructiveOutline" :disabled="closing" @click="command({ operation: 'close', id: view.id })">
        <Square :size="12" />{{ t(view.state === 'connecting' ? '取消' : '停止') }}
      </Button>
      <Button size="icon" variant="ghost" :aria-label="t('收起实时流')" @click="toggle"><ChevronUp :size="16" /></Button>
    </header>

    <template v-if="view">
      <div class="flex items-center gap-2 text-xs text-muted-foreground">
        <span class="shrink-0">{{ t(view.source === 'agent' ? 'AI 共驾' : '本地预览') }}</span>
        <span class="truncate" :title="view.target.scope">{{ view.target.label || view.target.scope }}</span>
      </div>
      <div v-if="live" class="screen">
        <img v-if="view.jpeg" :src="'data:image/jpeg;base64,' + view.jpeg" :alt="t('实时画面')" draggable="false">
        <ShieldCheck v-else-if="view.state === 'redacted_suspended'" :size="28" />
        <MonitorPlay v-else :size="28" />
      </div>
      <div role="status" class="flex items-center gap-2 font-medium">
        <span v-if="live" class="dot" :class="{ ready: view.state === 'ready' }" />{{ title }}
      </div>
      <p v-if="view.state === 'takeover_paused'">{{ t('松开键鼠约 1.5 秒后自动继续。双按 Esc 急停。') }}</p>
      <p v-if="view.released && (view.released.keys.length || view.released.buttons.length)">
        {{ t('已释放') }} · {{ [...view.released.keys, ...view.released.buttons].join('、') }}
      </p>
      <div v-if="view.confirmation && !offline" class="confirmation">
        <strong>{{ view.confirmation.summary }}</strong>
        <p>{{ view.confirmation.reason || view.confirmation.action_id }}</p>
        <div class="flex justify-end gap-2">
          <Button size="sm" variant="outline" :disabled="busy || closing" @click="confirm(false)">{{ t('拒绝') }}</Button>
          <Button size="sm" :disabled="busy || closing" @click="confirm(true)">{{ t('仅允许本次') }}</Button>
        </div>
      </div>
      <template v-if="view.state === 'ready' || view.state === 'paused'">
        <p v-if="view.source === 'agent'">{{ t('移动鼠标可接管，1 秒内双按 Esc 急停。') }}</p>
        <div class="flex flex-wrap items-center gap-3">
          <label>{{ t('帧率') }}
            <select :value="view.fps" :disabled="busy || closing || offline || view.state !== 'ready'" @change="configure({ max_fps: Number(($event.target as HTMLSelectElement).value) })">
              <option v-for="fps in 8" :key="fps" :value="fps">{{ fps }} fps</option>
            </select>
          </label>
          <label>{{ t('画质') }}
            <select :value="view.quality" :disabled="busy || closing || offline || view.state !== 'ready'" @change="configure({ jpeg_quality: Number(($event.target as HTMLSelectElement).value) })">
              <option v-for="q in [...new Set([0.4, 0.65, 0.85, view.quality])].sort()" :key="q" :value="q">{{ Math.round(q * 100) }}%</option>
            </select>
          </label>
          <Button class="ml-auto" variant="outline" size="sm" :disabled="busy || closing || offline" @click="configure({ paused: view.state === 'ready' })">
            <Pause v-if="view.state === 'ready'" :size="14" /><Play v-else :size="14" />{{ t(view.state === 'ready' ? '暂停' : '继续') }}
          </Button>
        </div>
      </template>
    </template>

    <template v-if="!live">
      <p>{{ t('AI 开启共驾时会在这里显示。也可以选择目标，仅在本机预览。') }}</p>
      <div class="flex items-center gap-2">
        <select v-if="targets.length" v-model="scope" class="min-w-0 flex-1" :aria-label="t('选择窗口或显示器')" :disabled="busy || !!countdown">
          <option disabled value="">{{ t('选择窗口或显示器') }}</option>
          <option v-for="item in targets" :key="item.scope" :value="item.scope">{{ item.label || t('显示器') }} · {{ item.scope }}</option>
        </select>
        <Button size="sm" variant="outline" :disabled="busy || !!countdown" @click="discover">
          <RefreshCw :size="14" />{{ t(targets.length ? '刷新' : '选择窗口或显示器') }}
        </Button>
      </div>
      <template v-if="scope">
        <p>{{ t(scope.startsWith('display:') ? '整屏会包含其他窗口和通知。' : '开始后请在 3 秒内切到目标窗口。') }}</p>
        <Button v-if="countdown" size="sm" variant="outline" @click="cancelCountdown">{{ t('取消') }} · {{ countdown }}s</Button>
        <Button v-else size="sm" :disabled="busy || closing || offline" @click="start"><Play :size="14" />{{ t('开始预览') }}</Button>
      </template>
    </template>
    <div v-if="offline || error || view?.error" class="text-destructive" role="alert">
      {{ offline ? t('无法读取实时流状态') : error || view?.error }}
    </div>
  </section>
</template>

<style scoped>
.stream-panel {
  position: fixed; top: 62px; right: var(--qc-gutter); z-index: 80;
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px;
  width: min(440px, calc(100vw - 32px)); max-height: calc(100vh - 80px); overflow: auto;
  padding: 14px 16px 16px; background: oklch(var(--background)); border: 1px solid oklch(var(--border));
  border-radius: 14px; box-shadow: 0 10px 36px #0002; font-size: 13px; overflow-wrap: anywhere;
}
p { margin: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
select { padding: 5px; background: var(--qc-field); border: none; border-radius: 6px; font-size: 12px; }
.screen { display: grid; place-items: center; background: #141417; color: #aaa; min-height: 140px; border-radius: 8px; overflow: hidden; }
.screen img { display: block; width: 100%; max-height: 38vh; object-fit: contain; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--warning); }
.ready { background: var(--success); }
.active { color: var(--success); }
.confirmation { background: var(--qc-warning-bg); border-radius: 8px; padding: 12px; display: grid; gap: 8px; }
</style>
