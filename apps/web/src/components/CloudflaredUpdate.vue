<script setup lang="ts">
import { Download, LoaderCircle, RefreshCw } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { desktopApi, onDesktopEvent } from '../api/desktop'
import type { CloudflaredStatusDto } from '../types'
import { dateLocale, t } from '../composables/useLocale'
import { componentUpdateBusy } from '../composables/useComponentUpdate'
import { useAppUpdater } from '../composables/useAppUpdater'

const status = ref<CloudflaredStatusDto | null>(null)
const error = ref('')
const loading = ref(false)
const action = ref<'checking' | 'updating' | ''>('')
const updater = useAppUpdater()
const busy = computed(() => Boolean(action.value) || (status.value && status.value.phase !== 'idle'))
const appBusy = computed(() => ['checking', 'downloading', 'installing', 'installed'].includes(updater.state.phase))
const checking = computed(() => action.value === 'checking' || status.value?.phase === 'checking')
const updating = computed(() => action.value === 'updating' || status.value?.phase === 'updating')
const failure = computed(() => error.value || status.value?.error || '')
const badgeVariant = computed<'default' | 'success' | 'warning' | 'danger'>(() => {
  if (failure.value) return 'danger'
  if (status.value?.updateAvailable) return 'warning'
  if (status.value?.supported && !checking.value && !updating.value) return 'success'
  return 'default'
})
const label = computed(() => {
  if (checking.value) return t('检查中')
  if (updating.value) return t('更新中')
  if (failure.value) return t('操作失败')
  if (!status.value) return t('读取中')
  if (status.value.source === 'custom') return t('自定义组件')
  if (!status.value.supported) return t('不支持')
  if (status.value.updateAvailable) return t('新版本') + ' ' + status.value.latestVersion
  if (status.value.latestVersion) return t('已是最新版')
  return t('已内置')
})
const statusHint = computed(() => [
  status.value?.source === 'custom' ? t('正在使用自定义程序，请自行更新；移除自定义路径后可更新内置组件。') : '',
  status.value?.source === 'updated' ? t('当前使用独立更新版本。') : '',
  status.value?.checkedAt ? t('上次检查：') + new Date(status.value.checkedAt).toLocaleString(dateLocale.value) : '',
  status.value?.supported ? t('更新成功后下次启动隧道时生效，无需重启应用；下载或校验失败会保留原组件。') : '',
].filter(Boolean).join('\n'))
let unsubscribe: () => void

async function refresh() {
  if (loading.value || action.value) return
  loading.value = true
  try { status.value = await desktopApi.cloudflaredStatus() }
  catch (failure) { error.value = failure instanceof Error ? failure.message : String(failure) }
  finally { loading.value = false }
}
async function run(operation: 'checking' | 'updating') {
  if (busy.value || appBusy.value || componentUpdateBusy.value || !status.value?.supported) return
  if (operation === 'updating' && (status.value.runtimeBusy || !status.value.updateAvailable)) return
  action.value = operation
  componentUpdateBusy.value = true
  error.value = ''
  try {
    status.value = operation === 'checking' ? await desktopApi.checkCloudflaredUpdate()
      : await desktopApi.updateCloudflared(status.value.latestVersion)
    if (operation === 'updating') toast.success(t('cloudflared 更新完成，下次启动隧道时生效。'))
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    if (operation === 'checking' && status.value) status.value.updateAvailable = false
  } finally {
    action.value = ''
    componentUpdateBusy.value = false
    void refresh()
  }
}
onMounted(() => {
  void refresh()
  unsubscribe = onDesktopEvent('runtime', () => void refresh())
})
onUnmounted(() => unsubscribe?.())
</script>

<template>
  <div class="flex flex-col justify-between gap-2 rounded-xl bg-secondary px-4 py-3" :title="statusHint">
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-mono text-sm font-medium text-foreground">cloudflared</span>
          <Badge :variant="badgeVariant" role="status">
            <LoaderCircle v-if="checking || updating || !status" :size="11" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {{ label }}
          </Badge>
        </div>
        <div class="mt-0.5 font-mono text-xs text-text-muted tabular-nums">{{ status?.version || '—' }}</div>
      </div>
      <div class="flex flex-none items-center gap-1">
        <Button
          size="icon"
          variant="subtle"
          class="size-7"
          :disabled="!status?.supported || busy || appBusy || componentUpdateBusy"
          :aria-label="t('检查 cloudflared 更新')"
          :title="t('检查 cloudflared 更新')"
          @click="run('checking')"
        >
          <RefreshCw :size="13" :class="{ 'animate-spin motion-reduce:animate-none': checking }" aria-hidden="true" />
        </Button>
        <Button
          v-if="status?.updateAvailable"
          size="sm"
          class="h-7 px-2.5 text-[11px]"
          :disabled="status.runtimeBusy || busy || appBusy || componentUpdateBusy"
          :title="status.runtimeBusy ? t('请先停止 Runtime 与隧道，再更新 cloudflared。') : t('更新 cloudflared')"
          :aria-label="t('更新 cloudflared')"
          @click="run('updating')"
        >
          <Download :size="12" aria-hidden="true" />{{ t('更新') }}
        </Button>
      </div>
    </div>
    <p v-if="status?.updateAvailable && status.runtimeBusy" class="text-[11px] text-text-muted" role="status">{{ t('停止 Runtime 后更新') }}</p>
    <p v-if="failure" role="alert" class="break-words text-[11px] text-danger">{{ failure }}</p>
  </div>
</template>
