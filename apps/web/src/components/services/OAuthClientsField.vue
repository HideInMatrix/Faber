<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Copy, RefreshCw } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { t } from '../../composables/useLocale'
import { desktopApi } from '../../api/desktop'
import type { OAuthClientDto } from '../../types'
import { Button } from '@/components/ui/button'
const clients = ref<OAuthClientDto[]>([])
const busy = ref(false)
const error = ref('')
async function refresh() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try { clients.value = await desktopApi.listOAuthClients() }
  catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { busy.value = false }
}
async function copy(id: string) {
  try { await navigator.clipboard.writeText(id); toast.success(t('已复制')) }
  catch (cause) { toast.error(String(cause)) }
}
onMounted(refresh)
</script>
<template>
  <section class="min-w-0">
    <div class="qc-rule-head flex items-center justify-between gap-3">
      <h2 class="qc-section-title">{{ t('OAuth 客户端') }}</h2>
      <Button variant="outline" size="sm" :disabled="busy" @click="refresh"><RefreshCw :size="15" />{{ t('刷新') }}</Button>
    </div>
    <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
    <p v-else-if="!clients.length" class="py-3 text-sm text-muted-foreground">{{ t('暂无客户端') }}</p>
    <div v-else class="grid gap-3">
      <div v-for="client in clients" :key="client.client_id" class="grid min-w-0 gap-2 rounded-lg border border-border p-3">
        <div class="flex items-center justify-between gap-3"><strong>{{ client.client_name }}</strong><span class="text-xs text-muted-foreground">{{ client.token_endpoint_auth_method }}</span></div>
        <div class="flex min-w-0 items-center gap-2"><span class="text-xs text-muted-foreground">Client ID</span><code class="min-w-0 flex-1 break-all text-xs">{{ client.client_id }}</code><Button variant="ghost" size="icon" :aria-label="t('复制')" @click="copy(client.client_id)"><Copy :size="15" /></Button></div>
        <details class="text-xs"><summary class="cursor-pointer">{{ t('重定向 URI') }} ({{ client.redirect_uris.length }})</summary><div class="mt-2 grid gap-1 break-all text-muted-foreground"><div v-for="uri in client.redirect_uris" :key="uri">{{ uri }}</div></div></details>
      </div>
    </div>
  </section>
</template>
