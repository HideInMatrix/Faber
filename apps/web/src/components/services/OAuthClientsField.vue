<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { computed, onMounted, ref } from 'vue'
import { Check, Copy, RefreshCw, Trash2, X } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { t } from '../../composables/useLocale'
import { desktopApi } from '../../api/desktop'
import type { OAuthClientDto } from '../../types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

const props = defineProps<{ locked: boolean }>()
const pendingDelete = ref<string | null>(null)
const clients = ref<OAuthClientDto[]>([])
const busy = ref(false)
const error = ref('')

const duplicateCount = computed(() => {
  const bySignature = new Map<string, OAuthClientDto[]>()
  for (const client of clients.value) {
    const sig = JSON.stringify([
      client.client_name,
      [...client.redirect_uris].sort(),
      client.token_endpoint_auth_method,
    ])
    const list = bySignature.get(sig)
    if (list) list.push(client)
    else bySignature.set(sig, [client])
  }
  let removable = 0
  for (const sameSig of bySignature.values()) {
    if (sameSig.length <= 1) continue
    const hasAuthorizedOrActive = sameSig.some((c) => (c.active_sessions ?? 0) > 0 || c.last_authorized_at !== undefined)
    const groups = new Map<string, OAuthClientDto[]>()
    for (const client of sameSig) {
      if ((client.active_sessions ?? 0) === 0 && client.last_authorized_at === undefined && hasAuthorizedOrActive) {
        removable++
        continue
      }
      const key = client.last_resource ?? ''
      const list = groups.get(key)
      if (list) list.push(client)
      else groups.set(key, [client])
    }
    for (const list of groups.values()) {
      if (list.length <= 1) continue
      const activeCount = list.filter((c) => (c.active_sessions ?? 0) > 0).length
      removable += list.length - Math.max(1, activeCount)
    }
  }
  return removable
})

function formatResource(resource: string): string {
  try {
    return new URL(resource).origin
  } catch {
    return resource
  }
}

function statusLabel(client: OAuthClientDto): string {
  const active = client.active_sessions ?? 0
  if (active > 0) return t('有效会话 ({count})', { count: active })
  if (client.last_authorized_at) return t('已授权 · 无活跃会话')
  return t('未完成授权')
}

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
async function remove(id: string) {
  if (busy.value || props.locked || pendingDelete.value !== id) return
  busy.value = true
  error.value = ''
  try {
    await desktopApi.removeOAuthClient(id)
    clients.value = clients.value.filter(client => client.client_id !== id)
    pendingDelete.value = null
    toast.success(t('已删除'))
  } catch (cause) {
    toast.error(cause instanceof Error ? cause.message : String(cause))
  } finally { busy.value = false }
}
async function pruneDuplicates() {
  if (busy.value || props.locked || duplicateCount.value <= 0) return
  busy.value = true
  error.value = ''
  try {
    const count = await desktopApi.pruneOAuthClients()
    clients.value = await desktopApi.listOAuthClients()
    pendingDelete.value = null
    toast.success(count > 0 ? t('已清理 {count} 条重复凭证', { count }) : t('没有可清理的闲置重复凭证'))
  } catch (cause) {
    toast.error(cause instanceof Error ? cause.message : String(cause))
  } finally { busy.value = false }
}
onMounted(refresh)
</script>

<template>
  <Card as="section" class="overflow-hidden">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-6 py-4">
      <h2 class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('OAuth 客户端') }}</h2>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          v-if="duplicateCount > 0"
          variant="secondary"
          size="sm"
          :disabled="locked || busy"
          :title="locked ? t('停止 Runtime 后可修改') : t('清理同域名下的闲置重复凭证')"
          @click="pruneDuplicates"
        >{{ t('清理重复 ({count})', { count: duplicateCount }) }}</Button>
        <Button variant="subtle" size="sm" :disabled="busy" @click="refresh">
          <RefreshCw :size="13" aria-hidden="true" />{{ t('刷新') }}
        </Button>
      </div>
    </div>

    <p v-if="error" role="alert" class="px-6 py-4 text-xs text-danger">{{ error }}</p>
    <p v-else-if="!clients.length" class="px-6 py-8 text-center text-xs text-text-muted">{{ t('暂无客户端') }}</p>
    <div v-else class="divide-y divide-border">
      <div v-for="client in clients" :key="client.client_id" class="grid min-w-0 gap-2 px-6 py-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <strong class="text-sm font-medium text-foreground">{{ client.client_name }}</strong>
            <Badge :variant="(client.active_sessions ?? 0) > 0 ? 'success' : 'default'">{{ statusLabel(client) }}</Badge>
            <span class="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{{ client.token_endpoint_auth_method }}</span>
          </div>
          <Button
            variant="destructive"
            size="sm"
            :disabled="locked || busy"
            :title="locked ? t('停止 Runtime 后可修改') : t('删除 OAuth 客户端')"
            @click="pendingDelete = client.client_id"
          ><Trash2 :size="13" aria-hidden="true" />{{ t('删除') }}</Button>
        </div>

        <div v-if="pendingDelete === client.client_id" class="flex flex-wrap items-center gap-2 rounded-xl bg-secondary px-3 py-2 text-xs" role="group" :aria-label="t('删除 OAuth 客户端')">
          <span class="flex-1 text-foreground">{{ t('删除后该客户端需重新注册及授权。') }}</span>
          <Button size="sm" variant="subtle" :disabled="busy" @click="pendingDelete = null"><X :size="13" aria-hidden="true" />{{ t('取消') }}</Button>
          <Button size="sm" variant="destructive" :disabled="locked || busy" @click="remove(client.client_id)"><Check :size="13" aria-hidden="true" />{{ t('确认') }}</Button>
        </div>

        <div v-if="client.last_resource" class="flex min-w-0 items-center gap-2 text-xs">
          <span class="text-text-muted">{{ t('绑定域名') }}</span>
          <code class="min-w-0 flex-1 break-all font-mono text-muted-foreground">{{ formatResource(client.last_resource) }}</code>
        </div>
        <div class="flex min-w-0 items-center gap-2">
          <span class="text-xs text-text-muted">Client ID</span>
          <code class="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">{{ client.client_id }}</code>
          <Button variant="subtle" size="icon" class="size-7" :aria-label="t('复制')" @click="copy(client.client_id)"><Copy :size="13" /></Button>
        </div>
        <Disclosure class="text-xs text-muted-foreground">
          <template #title>{{ t('重定向 URI') }} ({{ client.redirect_uris.length }})</template>
          <div class="grid gap-1 break-all font-mono text-[11px] text-muted-foreground"><div v-for="uri in client.redirect_uris" :key="uri">{{ uri }}</div></div>
        </Disclosure>
      </div>
    </div>
  </Card>
</template>
