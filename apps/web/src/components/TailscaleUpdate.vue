<script setup lang="ts">
import { ExternalLink, LoaderCircle, RefreshCw } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { desktopApi, onDesktopEvent } from '../api/desktop'
import { t } from '../composables/useLocale'
import type { TailscaleStatusDto } from '../types'

const status = ref<TailscaleStatusDto | null>(null)
const loading = ref(false)
const error = ref('')
const failure = computed(() => error.value || status.value?.error || '')
const badgeVariant = computed<'default' | 'success' | 'warning' | 'danger'>(() => {
  if (failure.value) return 'danger'
  if (status.value?.ready || status.value?.installed) return 'success'
  return 'default'
})
const label = computed(() => !status.value ? t('读取中') : !status.value.installed ? t('未安装') : status.value.ready ? t('已连接') : t('已检测到'))
const hint = computed(() => status.value?.installed ? t('通过系统客户端更新 Tailscale') : t('安装并登录 Tailscale'))
let unsubscribe: () => void

async function refresh() {
  if (loading.value) return
  loading.value = true
  try { status.value = await desktopApi.tailscaleStatus(); error.value = '' }
  catch (e) { error.value = e instanceof Error ? e.message : String(e) }
  finally { loading.value = false }
}
async function openOfficial() {
  try { await desktopApi.openAuthorizationUrl(status.value?.installed ? 'https://tailscale.com/docs/features/client/update' : 'https://tailscale.com/download') }
  catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
}
onMounted(() => {
  void refresh()
  unsubscribe = onDesktopEvent('runtime', () => void refresh())
})
onUnmounted(() => unsubscribe?.())
</script>

<template>
  <div class="flex flex-col justify-between gap-2 rounded-xl bg-secondary px-4 py-3" :title="status?.dnsName || hint">
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-mono text-sm font-medium text-foreground">tailscale</span>
          <Badge :variant="badgeVariant" role="status">
            <LoaderCircle v-if="!status" :size="11" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {{ label }}
          </Badge>
        </div>
        <div class="mt-0.5 truncate font-mono text-xs text-text-muted tabular-nums">{{ status?.version || t('系统客户端') }}</div>
      </div>
      <div class="flex flex-none items-center gap-1">
        <Button size="icon" variant="subtle" class="size-7" :disabled="loading" :aria-label="t('刷新 Tailscale 状态')" :title="t('刷新 Tailscale 状态')" @click="refresh">
          <RefreshCw :size="13" :class="{ 'animate-spin': loading }" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="subtle" class="size-7" :aria-label="hint" :title="hint" @click="openOfficial">
          <ExternalLink :size="13" aria-hidden="true" />
        </Button>
      </div>
    </div>
    <p v-if="failure" class="break-words text-[11px] text-danger" role="alert">{{ failure }}</p>
  </div>
</template>
