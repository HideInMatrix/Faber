<script setup lang="ts">
import { Cloud, Download, RefreshCw, CheckCircle2, Info, AlertCircle, LoaderCircle } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { desktopApi } from '../api/desktop'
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
const label = computed(() => {
  if (checking.value) return t('检查中…')
  if (updating.value) return t('更新中…')
  if (failure.value) return t('操作失败')
  if (!status.value) return t('读取中…')
  if (status.value.source === 'custom') return t('自定义组件')
  if (!status.value.supported) return t('不支持独立更新')
  if (status.value.updateAvailable) return t('新版本：') + ' ' + status.value.latestVersion
  if (status.value.latestVersion) return t('已是最新版')
  return t('独立更新')
})
const statusHint = computed(() => [
  status.value?.source === 'custom' ? t('正在使用自定义程序，请自行更新；移除自定义路径后可更新内置组件。') : '',
  status.value?.source === 'updated' ? t('当前使用独立更新版本。') : '',
  status.value?.checkedAt ? t('上次检查：') + new Date(status.value.checkedAt).toLocaleString(dateLocale.value) : '',
  status.value?.supported ? t('更新成功后下次启动隧道时生效，无需重启应用；下载或校验失败会保留原组件。') : '',
].filter(Boolean).join('\n'))
let timer: ReturnType<typeof setInterval> | undefined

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
    // Clear stale availability after a failed check; a failed install remains retryable.
    if (operation === 'checking' && status.value) status.value.updateAvailable = false
  } finally {
    action.value = ''
    componentUpdateBusy.value = false
    void refresh()
  }
}
onMounted(() => { void refresh(); timer = setInterval(() => void refresh(), 5000) })
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <section class="mt-5" aria-labelledby="cloudflared-heading">
    <div class="qc-panel flex min-w-0 items-center gap-3 px-4 py-3">
      <div class="qc-tile"><Cloud :size="17" aria-hidden="true" /></div>
      <h2 id="cloudflared-heading" class="min-w-0 flex-1 truncate text-sm font-medium" title="Cloudflare Tunnel">Cloudflare Tunnel</h2>
      <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{{ status?.version || '—' }}</span>
      <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" role="status" :title="statusHint">
        <LoaderCircle v-if="checking || updating || (!status && !failure)" :size="14" class="flex-none animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <AlertCircle v-else-if="failure" :size="14" class="flex-none text-destructive" aria-hidden="true" />
        <CheckCircle2 v-else-if="status?.latestVersion && !status.updateAvailable && status.supported" :size="14" class="flex-none text-success" aria-hidden="true" />
        <Info v-else :size="14" class="flex-none" aria-hidden="true" />
        <span class="truncate">{{ label }}</span>
      </span>
      <div class="flex flex-none items-center gap-1">
        <Button size="icon" variant="ghost" :disabled="!status?.supported || busy || appBusy || componentUpdateBusy" @click="run('checking')" :aria-label="t('检查 cloudflared 更新')" :title="t('检查 cloudflared 更新')">
          <RefreshCw :size="16" :class="{ 'animate-spin motion-reduce:animate-none': checking }" aria-hidden="true" />
        </Button>
        <span v-if="status?.updateAvailable" class="inline-flex" :title="status.runtimeBusy ? t('请先停止 Runtime 与隧道，再更新 cloudflared。') : t('更新 cloudflared')">
          <Button size="icon" variant="ghost" :disabled="status.runtimeBusy || busy || appBusy || componentUpdateBusy" @click="run('updating')" :aria-label="t('更新 cloudflared')">
            <Download :size="16" aria-hidden="true" />
          </Button>
        </span>
      </div>
    </div>
    <p v-if="status?.updateAvailable && status.runtimeBusy" class="mt-2 text-xs text-muted-foreground" role="status">{{ t('停止 Runtime 后更新') }}</p>
    <p v-if="failure" role="alert" class="mt-2 break-words text-xs text-destructive">{{ failure }}</p>
  </section>
</template>
