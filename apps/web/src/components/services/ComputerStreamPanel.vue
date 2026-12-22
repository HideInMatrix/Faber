<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watchEffect } from 'vue'
import { ChevronUp, CircleAlert, LockKeyhole, Monitor, MonitorPlay, Pause, Play, RefreshCw, ShieldCheck, Square } from '@lucide/vue'
import type { ComputerStreamCommand, ComputerStreamTarget, ComputerStreamView } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { desktopApi } from '@/api/desktop'
import { t } from '@/composables/useLocale'
import { streamMessage, streamPrivacyActive, targetName } from '@/lib/computer-stream'

const labels: Record<ComputerStreamView['state'], string> = {
  observing: 'AI 操作中', observed: '最新观察画面', no_image: '本次操作未返回画面',
  connecting: '连接中', ready: '实时画面', paused: '已暂停', awaiting_frame: '等待画面',
  takeover_paused: '已接管', redacted_suspended: '已暂停，等待安全输入结束或桌面解锁', confirm_required: '待确认',
  emergency_stopped: '已急停', scope_invalidated: '目标窗口或显示器已失效', closed: '已停止',
}
const view = shallowRef<ComputerStreamView | null>(null)
const live = computed(() => !!view.value && !['closed', 'emergency_stopped', 'scope_invalidated'].includes(view.value.state))
const title = computed(() => live.value && view.value ? t(labels[view.value.state]) : t('实时流'))
const expanded = ref(false)
const targets = ref<ComputerStreamTarget[]>([])
const scope = ref('')
const busy = ref(false)
const closing = ref(false)
const error = ref('')
const offline = ref(false)
const opening = ref(false)
const dismissed = ref('')
const lastAttempt = computed(() => view.value?.id === dismissed.value ? null : view.value)
const failure = computed(() => error.value || lastAttempt.value?.error || '')
const protectedContent = computed(() => ['VISUAL_SECURE_CONTENT', 'SECURE_INPUT_ACTIVE'].includes(failure.value))
const retryTarget = computed(() => protectedContent.value && lastAttempt.value?.source === 'local' ? lastAttempt.value.target : null)
// A different application's isolated window cannot include the settings panel.
watchEffect(() => {
  const target = view.value?.target
  streamPrivacyActive.value = opening.value || (live.value && (!target?.label ||
    target.scope.startsWith('display:') || /faber/i.test(target.label)))
})
let timer = 0
let request: AbortController | undefined
let disposed = false

function clearPreview() {
  if (view.value?.jpeg) {
    const { jpeg, ...metadata } = view.value
    view.value = metadata
  }
}

function setExpanded(open: boolean) {
  expanded.value = open
  if (!expanded.value) {
    clearPreview()
    targets.value = []
    scope.value = ''
    if (!live.value) dismiss()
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
  const preview = expanded.value && !document.hidden
  try {
    const next = await desktopApi.computerStream(preview, after, controller.signal)
    if (controller.signal.aborted) return
    offline.value = false
    if (next && next.id !== previous?.id) {
      if (next.state !== 'closed') expanded.value = true
      error.value = ''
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
      if (previous.source === 'observation') expanded.value = false
      targets.value = []
      scope.value = ''
    }
  } catch {
    if (controller.signal.aborted) return
    clearPreview()
    offline.value = true
  } finally {
    if (!controller.signal.aborted) {
      // Fetch the first image immediately after a metadata poll opens the panel.
      const visible = expanded.value && !document.hidden
      let delay = 500
      if (live.value || busy.value) {
        delay = view.value?.source === 'observation' ? 250 : 125
        if (!visible) delay = 400
        else if (!preview) delay = 0
      }
      timer = window.setTimeout(refresh, delay)
    }
  }
}

function leave() {
  clearPreview()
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
  streamPrivacyActive.value = false
})

function dismiss() {
  dismissed.value = view.value?.id ?? ''
  error.value = ''
}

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
  finally { lock.value = false; await refresh() }
}

function discover() {
  dismiss()
  targets.value = []
  scope.value = ''
  void run(async () => {
    const status = await desktopApi.computerUseStatus()
    if (!status.enabled || !status.allowActions) throw new Error('ACTIONS_DISABLED')
    if (!status.running) throw new Error('RUNTIME_STOPPED')
    if (!status.connected) throw new Error('Computer Use disconnected')
    const list = await desktopApi.computerStreamTargets()
    if (!list.length) throw new Error('TARGETS_EMPTY')
    if (expanded.value && !live.value) targets.value = list
  })
}

function command(input: ComputerStreamCommand) {
  if (input.operation === 'close' || (input.operation === 'configure' && input.config.paused)) clearPreview()
  if (input.operation === 'open') opening.value = true
  void run(async () => {
    if (input.operation === 'open') {
      // Remove credential fields from the rendered page before asking for capture.
      await nextTick()
      await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()))
      if (disposed || !expanded.value || live.value) return
    }
    await desktopApi.controlComputerStream(input)
  }, input.operation === 'close').finally(() => {
    if (input.operation === 'open') opening.value = false
  })
  void refresh()
}

function start(selected = scope.value) {
  if (!selected || live.value || busy.value || closing.value) return
  if (retryTarget.value) targets.value = [retryTarget.value]
  scope.value = selected
  dismiss()
  command({ operation: 'open', scope: selected })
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
  <Collapsible :open="expanded" @update:open="setExpanded">
    <CollapsibleTrigger as-child>
      <Button :variant="live ? 'outline' : 'ghost'" :size="live ? 'sm' : 'icon'" :title="title" :aria-label="t('实时流')">
        <MonitorPlay :size="16" :class="{ active: live }" aria-hidden="true" />
        <span v-if="live" class="max-w-28 truncate">{{ title }}</span>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent as="section" class="stream-panel" :aria-label="t('实时流')">
      <header class="flex items-center gap-2">
        <MonitorPlay :size="16" aria-hidden="true" />
        <strong class="flex-1">{{ t('实时流') }}</strong>
        <Button v-if="live && view" size="sm" variant="destructiveOutline" :disabled="closing"
          :title="view.source === 'observation' ? t('撤销电脑控制授权') : undefined"
          @click="command({ operation: 'close', id: view.id })">
          <Square :size="12" />{{ t(view.state === 'connecting' ? '取消' : '停止') }}
        </Button>
        <CollapsibleTrigger as-child>
          <Button size="icon" variant="ghost" :aria-label="t('收起实时流')"><ChevronUp :size="16" /></Button>
        </CollapsibleTrigger>
      </header>

      <template v-if="view && live">
        <div class="flex items-center gap-2 text-xs text-muted-foreground">
          <span class="shrink-0">{{ t(view.source === 'local' ? '本地预览' : 'AI 共驾') }}</span>
          <span v-if="view.target.scope" class="truncate" :title="view.target.scope">{{ targetName(view.target) }}</span>
        </div>
        <div v-if="view.state !== 'no_image'" class="screen">
          <img v-if="view.jpeg" :src="'data:image/jpeg;base64,' + view.jpeg" :alt="t(view.source === 'observation' ? '最新观察画面' : '实时画面')" draggable="false">
          <ShieldCheck v-else-if="view.state === 'redacted_suspended'" :size="28" />
          <MonitorPlay v-else :size="28" />
        </div>
        <div role="status" class="flex items-center gap-2 font-medium">
          <span class="dot" :class="{ ready: view.state === 'ready' || view.state === 'observed' }" />{{ title }}
          <span v-if="view.state === 'observed'" class="hint">{{ t('AI 获取新画面时自动更新') }}</span>
          <span v-else-if="view.state === 'takeover_paused'" class="hint">{{ t('松开键鼠 1.5 秒后继续') }}</span>
          <span v-else-if="view.source === 'agent' && view.state === 'ready'" class="hint">{{ t('移动鼠标接管 · 双按 Esc 急停') }}</span>
        </div>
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

      <template v-else>
        <div v-if="lastAttempt && ['emergency_stopped', 'scope_invalidated'].includes(lastAttempt.state)" role="status" class="flex items-center gap-2">
          <Square :size="14" />{{ t(labels[lastAttempt.state]) }}
          <span v-if="lastAttempt.released" class="hint">{{ [...lastAttempt.released.keys, ...lastAttempt.released.buttons].join('、') }}</span>
        </div>
        <p>{{ t('AI 会自动选择任务窗口，手动预览仅用于检查画面。') }}</p>
        <Button size="sm" variant="outline" :disabled="busy || closing || offline" @click="command({ operation: 'revoke' })">
          <Square :size="12" />{{ t('撤销电脑控制授权') }}
        </Button>
        <Disclosure class="text-muted-foreground" :title="t('高级 · 手动预览')">
          <div v-if="targets.length" class="flex items-center gap-2">
            <select v-model="scope" class="min-w-0 flex-1" :aria-label="t('选择窗口或显示器')" :disabled="busy">
              <option disabled value="">{{ t('选择窗口或显示器') }}</option>
              <option v-for="item in targets" :key="item.scope" :value="item.scope" :title="item.scope">{{ targetName(item) }}</option>
            </select>
            <Button size="icon" variant="ghost" :disabled="busy" :title="t('刷新')" :aria-label="t('刷新')" @click="discover">
              <RefreshCw :size="15" />
            </Button>
            <Button size="sm" :disabled="!scope || busy || closing || offline" @click="start()"><Play :size="14" />{{ t('预览') }}</Button>
          </div>
          <div v-else class="flex items-center gap-2">
            <Button size="sm" variant="outline" :disabled="busy || closing" @click="discover">
              <Monitor :size="15" />{{ t(busy ? '加载中' : '选择窗口或显示器') }}
            </Button>
            <Button v-if="retryTarget" size="sm" class="min-w-0" :disabled="busy || closing || offline" :title="targetName(retryTarget)" @click="start(retryTarget.scope)">
              <RefreshCw :size="14" /><span class="truncate">{{ t('重试') }} · {{ targetName(retryTarget) }}</span>
            </Button>
          </div>
          <p v-if="scope.startsWith('display:')">{{ t('整屏包含其他窗口和通知') }}</p>
        </Disclosure>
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
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px;
  width: min(440px, calc(100vw - 32px)); max-height: calc(100vh - 80px); overflow: auto;
  padding: 8px 14px 14px; background: oklch(var(--background)); border: 1px solid oklch(var(--border));
  border-radius: 14px; box-shadow: 0 10px 36px #0002; font-size: 13px; overflow-wrap: anywhere;
}
.hint { margin-inline-start: auto; font-size: 12px; font-weight: 400; color: oklch(var(--muted-foreground)); }
.notice { display: flex; align-items: center; gap: 6px; font-size: 12px; color: oklch(var(--destructive)); }
.privacy { color: var(--warning); }
p { margin: 0; font-size: 12px; color: oklch(var(--muted-foreground)); }
select { padding: 5px; background: var(--qc-field); border: none; border-radius: 6px; font-size: 12px; }
.screen { display: grid; place-items: center; background: #141417; color: #aaa; min-height: 140px; border-radius: 8px; overflow: hidden; }
.screen img { display: block; width: 100%; max-height: 38vh; object-fit: contain; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--warning); }
.ready { background: var(--success); }
.active { color: var(--success); }
.confirmation { background: var(--qc-warning-bg); border-radius: 8px; padding: 12px; display: grid; gap: 8px; }
</style>
