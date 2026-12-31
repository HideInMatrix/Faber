<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { desktopApi, onDesktopEvent } from '../api/desktop'
import type { NgrokStatusDto } from '../types'
import { t } from '../composables/useLocale'
import { componentUpdateBusy } from '../composables/useComponentUpdate'
import { useAppUpdater } from '../composables/useAppUpdater'

const props = defineProps<{ component: 'ngrok' | 'frpc' }>()
const status = ref<NgrokStatusDto | null>(null)
const error = ref('')
const running = ref(false)
const loading = ref(false)
const updater = useAppUpdater()
const busy = computed(() => running.value || status.value?.phase === 'updating')
const appBusy = computed(() => ['checking', 'downloading', 'installing', 'installed'].includes(updater.state.phase))
const failure = computed(() => error.value || status.value?.error || '')
const badgeVariant = computed<'default' | 'success' | 'warning' | 'danger'>(() => {
  if (failure.value) return 'danger'
  if (status.value?.installed) return 'success'
  return 'default'
})
const label = computed(() => busy.value ? t('更新中') : !status.value ? t('读取中') : !status.value.supported ? t('不支持') : status.value.installed ? t('已安装') : t('未安装'))
const action = computed(() => status.value?.installed ? t('更新 {name}', { name: props.component }) : t('从官网下载 {name}', { name: props.component }))
const hint = computed(() => status.value?.runtimeBusy ? t('停止 Runtime 后更新') : action.value)
let unsubscribe: () => void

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
onMounted(() => {
  void refresh()
  unsubscribe = onDesktopEvent('runtime', () => void refresh())
})
onUnmounted(() => unsubscribe?.())
</script>

<template>
  <div class="flex flex-col justify-between gap-2 rounded-xl bg-secondary px-4 py-3">
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-mono text-sm font-medium text-foreground">{{ component }}</span>
          <Badge :variant="badgeVariant" role="status">
            <LoaderCircle v-if="busy || !status" :size="11" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {{ label }}
          </Badge>
        </div>
        <div class="mt-0.5 font-mono text-xs text-text-muted tabular-nums">{{ status?.version || '—' }}</div>
      </div>
      <Button
        size="sm"
        :variant="status?.installed ? 'outline' : 'default'"
        class="h-7 flex-none px-2.5 text-[11px]"
        :disabled="!status?.supported || status.runtimeBusy || busy || appBusy || componentUpdateBusy"
        :title="hint"
        :aria-label="action"
        @click="install"
      >{{ status?.installed ? t('更新') : t('安装') }}</Button>
    </div>
    <p v-if="failure" class="break-words text-[11px] text-danger" role="alert">{{ failure }}</p>
  </div>
</template>
