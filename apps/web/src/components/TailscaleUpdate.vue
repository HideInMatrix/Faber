<script setup lang="ts">
import { Share2, Download, ExternalLink, RefreshCw, CheckCircle2, Info, AlertCircle } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { desktopApi } from '../api/desktop'
import { t } from '../composables/useLocale'
import type { TailscaleStatusDto } from '../types'
const status = ref<TailscaleStatusDto | null>(null)
const loading = ref(false)
const error = ref('')
const failure = computed(() => error.value || status.value?.error || '')
const label = computed(() => !status.value ? t('读取中…') : !status.value.installed ? t('未安装') : status.value.ready ? t('系统服务已连接') : t('需启动服务或登录'))
const hint = computed(() => status.value?.installed ? t('通过系统客户端更新 Tailscale') : t('安装并登录 Tailscale'))
let timer: ReturnType<typeof setInterval> | undefined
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
onMounted(() => { void refresh(); timer = setInterval(() => void refresh(), 10000) })
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <section class="mt-3" aria-labelledby="tailscale-heading">
    <div class="qc-panel flex min-w-0 items-center gap-3 px-4 py-3">
      <div class="qc-tile"><Share2 :size="17" aria-hidden="true" /></div>
      <h2 id="tailscale-heading" class="min-w-0 flex-1 truncate text-sm font-medium">Tailscale</h2>
      <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{{ status?.version || '—' }}</span>
      <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" role="status" :title="status?.dnsName || hint">
        <AlertCircle v-if="failure" :size="14" class="text-destructive" aria-hidden="true" />
        <CheckCircle2 v-else-if="status?.ready" :size="14" class="text-success" aria-hidden="true" />
        <Info v-else :size="14" aria-hidden="true" />
        <span class="truncate">{{ label }}</span>
      </span>
      <div class="flex flex-none items-center gap-1">
        <Button size="icon" variant="ghost" :disabled="loading" :aria-label="t('刷新 Tailscale 状态')" :title="t('刷新 Tailscale 状态')" @click="refresh">
          <RefreshCw :size="16" :class="{ 'animate-spin': loading }" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" :aria-label="hint" :title="hint" @click="openOfficial">
          <ExternalLink v-if="status?.installed" :size="16" aria-hidden="true" />
          <Download v-else :size="16" aria-hidden="true" />
        </Button>
      </div>
    </div>
    <p v-if="failure" class="mt-2 break-words text-xs text-destructive" role="alert">{{ failure }}</p>
  </section>
</template>
