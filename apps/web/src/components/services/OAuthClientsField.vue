<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { Copy, Eye, EyeOff, Plus, RotateCcw, Trash2 } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { t } from '../../composables/useLocale'
import { desktopApi } from '../../api/desktop'
import type { OAuthClientDto } from '../../types'
import { Button } from '@/components/ui/button'
import { FormField, FormGrid } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'

const props = defineProps<{ locked: boolean }>()
const clients = ref<OAuthClientDto[]>([])
const busy = ref(false)
const loaded = ref(false)
const error = ref('')
const expanded = ref(false)
const name = ref('')
const redirectUri = ref('')
const method = ref<'client_secret_basic' | 'client_secret_post'>('client_secret_post')
const visible = ref<string[]>([])
const pending = ref<{ id: string; action: 'rotate' | 'remove' } | null>(null)

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try { await action() }
  catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { busy.value = false }
}
function load() {
  return run(async () => { clients.value = await desktopApi.listOAuthClients(); loaded.value = true })
}
onMounted(load)
watch(() => props.locked, (locked, previous) => { if (!locked && previous && !busy.value) void load() })

function generate() {
  if (props.locked || busy.value || !redirectUri.value.trim()) return
  return run(async () => {
    const client = await desktopApi.createOAuthClient({
      client_name: name.value.trim() || t('OAuth 客户端'),
      redirect_uris: redirectUri.value.trim().split(/\s+/),
      token_endpoint_auth_method: method.value,
      grant_types: ['authorization_code', 'refresh_token'],
    })
    clients.value = [...clients.value, { ...client, manual: true }]
    name.value = ''
    redirectUri.value = ''
    expanded.value = false
  })
}
function confirmAction() {
  const action = pending.value
  if (!action || props.locked || busy.value) return
  return run(async () => {
    if (action.action === 'rotate') {
      const updated = await desktopApi.rotateOAuthClient(action.id)
      clients.value = clients.value.map(client => client.client_id === action.id ? { ...updated, manual: true } : client)
    } else {
      await desktopApi.removeOAuthClient(action.id)
      clients.value = clients.value.filter(client => client.client_id !== action.id)
    }
    visible.value = visible.value.filter(id => id !== action.id)
    pending.value = null
  })
}
function toggleSecret(id: string) {
  visible.value = visible.value.includes(id) ? visible.value.filter(item => item !== id) : [...visible.value, id]
}
async function copy(value: string) {
  try { await navigator.clipboard.writeText(value); toast.success(t('已复制')) }
  catch (cause) { toast.error(cause instanceof Error ? cause.message : String(cause)) }
}
</script>

<template>
  <section class="col-span-2 grid gap-3 border-t border-border pt-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="m-0 text-sm font-semibold">{{ t('OAuth 客户端') }}</h3>
      <div class="flex items-center gap-2">
        <Button variant="ghost" size="icon" :disabled="busy" :title="t('刷新客户端')" :aria-label="t('刷新客户端')" @click="load"><RotateCcw :size="14" /></Button>
        <Button size="sm" variant="outline" :disabled="locked || busy || !loaded" @click="expanded = !expanded">
          <Plus :size="14" />{{ t('生成凭证') }}
        </Button>
      </div>
    </div>
    <p v-if="error" role="alert" class="m-0 text-xs text-destructive [overflow-wrap:anywhere]">{{ error }}</p>
    <Button v-if="!loaded && !busy" size="sm" variant="outline" @click="load">{{ t('重新加载配置') }}</Button>
    <FormGrid v-if="expanded">
      <FormField :label="t('客户端名称')" span="2"><input v-model="name" :disabled="locked || busy" maxlength="200" /></FormField>
      <FormField :label="t('重定向 URI')" span="2"><textarea v-model="redirectUri" :disabled="locked || busy" rows="2" :placeholder="t('粘贴客户端提供的重定向 URI')" /></FormField>
      <FormField :label="t('客户端认证方式')" span="2">
        <select v-model="method" :disabled="locked || busy">
          <option value="client_secret_basic">client_secret_basic</option>
          <option value="client_secret_post">client_secret_post</option>
        </select>
      </FormField>
      <div class="col-span-2 flex justify-end gap-2">
        <Button variant="outline" size="sm" @click="expanded = false">{{ t('取消') }}</Button>
        <Button size="sm" :disabled="locked || busy || !redirectUri.trim()" @click="generate">{{ t('生成凭证') }}</Button>
      </div>
    </FormGrid>
    <div v-for="client in clients" :key="client.client_id" class="grid gap-3 rounded-lg border border-border p-3">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0"><strong class="text-sm [overflow-wrap:anywhere]">{{ client.client_name }}</strong><div class="text-xs text-muted-foreground">{{ t(client.manual ? '手动注册' : '动态注册') }}</div></div>
        <div class="flex gap-1">
          <Button variant="ghost" size="icon" :disabled="locked || busy || !client.client_secret" :title="t('重置密钥')" :aria-label="t('重置密钥')" @click="pending = { id: client.client_id, action: 'rotate' }"><RotateCcw :size="15" /></Button>
          <Button variant="ghost" size="icon" :disabled="locked || busy" :title="t('删除客户端')" :aria-label="t('删除客户端')" @click="pending = { id: client.client_id, action: 'remove' }"><Trash2 :size="15" /></Button>
        </div>
      </div>
      <FormField :label="t('客户端 ID')">
        <InputGroup>
          <InputGroupInput :model-value="client.client_id" readonly />
          <InputGroupButton :aria-label="t('复制客户端 ID')" @click="copy(client.client_id)"><Copy :size="15" /></InputGroupButton>
        </InputGroup>
      </FormField>
      <FormField v-if="client.client_secret" :label="t('客户端密钥')">
        <InputGroup>
          <InputGroupInput :model-value="client.client_secret" :type="visible.includes(client.client_id) ? 'text' : 'password'" readonly autocomplete="off" />
          <InputGroupButton :aria-label="t('显示或隐藏客户端密钥')" :aria-pressed="visible.includes(client.client_id)" @click="toggleSecret(client.client_id)"><EyeOff v-if="visible.includes(client.client_id)" :size="15" /><Eye v-else :size="15" /></InputGroupButton>
          <InputGroupButton :aria-label="t('复制客户端密钥')" @click="copy(client.client_secret!)"><Copy :size="15" /></InputGroupButton>
        </InputGroup>
      </FormField>
      <FormField :label="t('重定向 URI')">
        <div class="grid gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]"><span v-for="uri in client.redirect_uris" :key="uri">{{ uri }}</span></div>
      </FormField>
      <span class="text-xs text-muted-foreground">{{ client.token_endpoint_auth_method }}</span>
      <div v-if="pending?.id === client.client_id" class="grid gap-2 border-t border-border pt-2">
        <p class="m-0 text-xs">{{ t(pending.action === 'rotate' ? '重置后旧密钥将失效。' : '删除后此客户端将无法连接。') }}</p>
        <div class="flex justify-end gap-2">
          <Button variant="outline" size="sm" @click="pending = null">{{ t('取消') }}</Button>
          <Button variant="destructiveOutline" size="sm" :disabled="locked || busy" @click="confirmAction">{{ t('确认') }}</Button>
        </div>
      </div>
    </div>
  </section>
</template>
