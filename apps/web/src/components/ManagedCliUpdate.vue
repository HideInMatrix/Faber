<script setup lang="ts">
import { Network, Globe, Download, RefreshCw, LoaderCircle, AlertCircle, Info } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { desktopApi } from '../api/desktop'
import type { NgrokStatusDto } from '../types'
import { t } from '../composables/useLocale'
import { componentUpdateBusy } from '../composables/useComponentUpdate'
import { useAppUpdater } from '../composables/useAppUpdater'
const props = defineProps<{ component: 'ngrok' | 'frpc' }>()
const name = computed(() => props.component === 'frpc' ? 'FRP (frpc)' : 'ngrok')
const status = ref<NgrokStatusDto | null>(null)
const error = ref('')
const running = ref(false)
const loading = ref(false)
const updater = useAppUpdater()
const busy = computed(() => running.value || status.value?.phase === 'updating')
const appBusy = computed(() => ['checking', 'downloading', 'installing', 'installed'].includes(updater.state.phase))
const failure = computed(() => error.value || status.value?.error || '')
const label = computed(() => busy.value ? t('更新中…') : !status.value ? t('读取中…') : !status.value.supported ? t('不支持独立更新') : status.value.installed ? t('独立更新') : t('未安装'))
const action = computed(() => status.value?.installed ? t('更新 {name}', { name: props.component }) : t('从官网下载 {name}', { name: props.component }))
const hint = computed(() => status.value?.runtimeBusy ? t('停止 Runtime 后更新') : action.value)
let timer: ReturnType<typeof setInterval> | undefined
async function refresh() {
  if (loading.value || running.value) return
  loading.value = true
  try { status.value = await (props.component === 'frpc' ? desktopApi.frpcStatus() : desktopApi.ngrokStatus()) }
  catch (e) { error.value = e instanceof Error ? e.message : String(e) }
  finally { loading.value = false }
}
async function install() {
  if (!status.value?.supported || status.value.runtimeBusy || busy.value || appBusy.value || componentUpdateBusy.value) return
  running.value = true
  componentUpdateBusy.value = true
  error.value = ''
  try {
    status.value = await (props.component === 'frpc' ? desktopApi.installFrpc() : desktopApi.installNgrok())
    toast.success(t('{name} 组件已就绪', { name: props.component }))
  } catch (e) { error.value = e instanceof Error ? e.message : String(e) }
  finally { running.value = false; componentUpdateBusy.value = false; void refresh() }
}
onMounted(() => { void refresh(); timer = setInterval(() => void refresh(), 5000) })
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <section class="mt-3" :aria-labelledby="component + '-heading'">
    <div class="qc-panel flex min-w-0 items-center gap-3 px-4 py-3">
      <div class="qc-tile"><Network v-if="component === 'frpc'" :size="17" aria-hidden="true" /><Globe v-else :size="17" aria-hidden="true" /></div>
      <h2 :id="component + '-heading'" class="min-w-0 flex-1 truncate text-sm font-medium">{{ name }}</h2>
      <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{{ status?.version || '—' }}</span>
      <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <LoaderCircle v-if="busy || (!status && !failure)" :size="14" class="animate-spin" aria-hidden="true" />
        <AlertCircle v-else-if="failure" :size="14" class="text-destructive" aria-hidden="true" />
        <Info v-else :size="14" aria-hidden="true" />
        <span class="truncate">{{ label }}</span>
      </span>
      <span class="inline-flex flex-none" :title="hint">
        <Button size="icon" variant="ghost" :disabled="!status?.supported || status.runtimeBusy || busy || appBusy || componentUpdateBusy" :aria-label="action" @click="install">
          <RefreshCw v-if="status?.installed" :size="16" :class="{ 'animate-spin': busy }" aria-hidden="true" />
          <Download v-else :size="16" aria-hidden="true" />
        </Button>
      </span>
    </div>
    <p v-if="failure" class="mt-2 break-words text-xs text-destructive" role="alert">{{ failure }}</p>
  </section>
</template>
