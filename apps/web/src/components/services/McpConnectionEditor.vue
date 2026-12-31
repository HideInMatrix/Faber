<script setup lang="ts">
import { Select } from '@/components/ui/select'
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { Switch } from '@/components/ui/switch'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import { Button } from '@/components/ui/button'
import {
  Activity, Braces, KeyRound, List, ListPlus, LoaderCircle, LogIn, Plug, Plus, RefreshCw, Save,
  Server, Settings2, SlidersHorizontal, SquareTerminal, Trash2, Wrench, X,
} from '@lucide/vue'
import { FormField, FormGrid } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { desktopApi } from '../../api/desktop'
import { t } from '../../composables/useLocale'
import type { PiMcpConnectionDto } from '../../types'

const props = defineProps<{ connection: PiMcpConnectionDto | null; connections: PiMcpConnectionDto[]; locked: boolean }>()
const emit = defineEmits<{ saved: []; cancel: [] }>()
const initial = props.connection
const draft = ref<PiMcpConnectionDto>(initial ? JSON.parse(JSON.stringify(initial)) as PiMcpConnectionDto : {
  id: `mcp_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`, name: '', enabled: true,
  startup: 'on_demand', description: '', transport: 'http', auth: 'none', command: '', args: [], url: '', envRefs: {}, headers: {}, oauthTokenAuthMethod: 'auto',
})
draft.value.startup ??= 'on_start'
const busy = ref(false), loading = ref(false), loadError = ref(''), error = ref('')
const values = ref<Record<string,string|null>>(Object.create(null))
const token = ref(''), clientSecret = ref(''), tokenCleared = ref(false), secretCleared = ref(false)
const args = ref(draft.value.args.map(value => ({ value })))
const env = ref(Object.entries(draft.value.envRefs).map(([name, reference]) => ({ name, reference, value: '' })))
const headers = ref(Object.entries(draft.value.headers).map(([name, value]) => ({ name, value, reference: '' })))
const removedEnv = new Set<string>()
const advanced = ref(false)
const argsJson = ref(JSON.stringify(draft.value.args, null, 2))
const envJson = ref(JSON.stringify(draft.value.envRefs, null, 2))
const headersJson = ref(JSON.stringify(draft.value.headers, null, 2))
const result = ref<string[] | null>(null)
let draftLogin = false, saved = false, disposed = false
const remote = computed(() => draft.value.transport !== 'stdio')
const referenceNames = computed(() => {
  try {
    const h = !remote.value ? {} : advanced.value ? JSON.parse(headersJson.value) as Record<string,string> : Object.fromEntries(headers.value.map(row => [row.name,row.value]))
    const e = !remote.value && advanced.value ? JSON.parse(envJson.value) as Record<string,string> : {}
    return [...new Set([...Object.values(h).flatMap(value => [...String(value).matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map(match => match[1]!)), ...Object.values(e)])]
  } catch { return [] }
})
function rows<T extends {name:string}>(entries:T[], label:string) {
  const filled = entries.filter(row => row.name.trim())
  if (new Set(filled.map(row => row.name.trim().toLowerCase())).size !== filled.length) throw new Error(`${label}: ${t('名称不能重复。')}`)
  return filled
}
function headerConfiguration() {
  return Object.fromEntries(rows(headers.value,'Header').map(row => {
    if (row.value && !/\$\{[A-Za-z_][A-Za-z0-9_]*\}/.test(row.value)) row.reference ||= `HEADER_${crypto.randomUUID().replaceAll('-','')}`
    return [row.name.trim(),row.reference && row.value ? '${' + row.reference + '}' : row.value]
  }))
}
function headerRows(configuration: Record<string,string>) {
  return Object.entries(configuration).map(([name,value]) => {
    const reference = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value)?.[1]
    return reference && values.value[reference] ? {name,value:values.value[reference]!,reference} : {name,value,reference:''}
  })
}
function configuration(): PiMcpConnectionDto {
  const d = draft.value
  if (!d.name.trim()) throw new Error(t('请填写服务名称。'))
  if (props.connections.some(c => c.id === d.id && c.id !== initial?.id)) throw new Error(t('MCP ID 已存在'))
  if (d.id === 'computer_use') throw new Error(t('Computer Use 已内置，请使用上方开关，不要添加重复服务。'))
  return { ...d, description: d.description?.trim() || '', name: d.name.trim(), auth: remote.value ? d.auth ?? 'none' : 'none',
    credentialRef: d.credentialRef || 'MCP_TOKEN', apiKeyHeader: d.apiKeyHeader || 'X-API-Key',
    args: remote.value ? [] : advanced.value ? JSON.parse(argsJson.value) as string[] : args.value.map(row => row.value),
    envRefs: remote.value ? {} : advanced.value ? JSON.parse(envJson.value) as Record<string,string>
      : Object.fromEntries(rows(env.value,t('环境变量')).map(row => [row.name.trim(),row.reference || `ENV_${row.name.trim()}`])),
    headers: !remote.value ? {} : advanced.value ? JSON.parse(headersJson.value) as Record<string,string>
      : headerConfiguration(),
    ...(d.auth === 'oauth' && (clientSecret.value || secretCleared.value || d.oauthClientSecretRef) ? {oauthClientSecretRef: d.oauthClientSecretRef || 'OAUTH_CLIENT_SECRET'} : {}),
  }
}
function updates(): Record<string,string|null> {
  const result = {...values.value}
  for (const reference of removedEnv) result[reference] = null
  if (!advanced.value) for (const row of env.value) if (row.name.trim() && row.value) result[row.reference || `ENV_${row.name.trim()}`] = row.value
  if (!advanced.value) for (const row of headers.value) if (row.name.trim() && row.reference && row.value) result[row.reference] = row.value
  if (token.value) result[draft.value.credentialRef || 'MCP_TOKEN'] = token.value
  else if (tokenCleared.value) result[draft.value.credentialRef || 'MCP_TOKEN'] = null
  if (clientSecret.value) result[draft.value.oauthClientSecretRef || 'OAUTH_CLIENT_SECRET'] = clientSecret.value
  else if (secretCleared.value) result[draft.value.oauthClientSecretRef || 'OAUTH_CLIENT_SECRET'] = null
  return Object.fromEntries(Object.entries(result).filter(([,value]) => value === null || value !== ''))
}
async function load() {
  if (!initial) return
  loading.value = true; loadError.value = ''
  try {
    const saved = await desktopApi.piMcpCredentials(initial.id)
    values.value = {...saved}
    // Recognize the common legacy Bearer template without requiring JSON edits.
    const authorization = headers.value.find(row => row.name.toLowerCase() === 'authorization')
    const match = !draft.value.auth || draft.value.auth === 'none' ? /^Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(authorization?.value ?? '') : null
    if (match && authorization) {
      draft.value.auth = 'bearer'; draft.value.credentialRef = match[1]!
      headers.value = headers.value.filter(row => row !== authorization)
      headersJson.value = JSON.stringify(Object.fromEntries(headers.value.map(row => [row.name,row.value])), null, 2)
    }
    token.value = saved[draft.value.credentialRef || 'MCP_TOKEN'] ?? ''
    clientSecret.value = saved[draft.value.oauthClientSecretRef || 'OAUTH_CLIENT_SECRET'] ?? ''
    for (const row of env.value) row.value = saved[row.reference] ?? ''
    headers.value = headerRows(Object.fromEntries(headers.value.map(row => [row.name,row.value])))
  } catch (failure) { loadError.value = failure instanceof Error ? failure.message : String(failure) }
  finally { loading.value = false }
}
async function perform(operation:'save'|'test'|'login') {
  if (busy.value || loading.value || loadError.value || props.locked) return
  busy.value = true; error.value = ''; result.value = null
  try {
    const config = configuration(), credentials = updates()
    if (operation === 'test') {
      result.value = (await desktopApi.testPiMcp(config, credentials)).tools
      toast.success(t('连接成功，发现 {value0} 个工具；测试连接已关闭。',{value0:result.value.length}))
    } else if (operation === 'save') {
      await desktopApi.savePiMcpConnection(config, credentials)
      saved = true; toast.success(t('MCP 配置与凭据已保存。')); emit('saved')
    } else {
      draftLogin = true
      const login = await desktopApi.loginPiMcpDraft(config,credentials)
      if (disposed) { await desktopApi.cancelPiMcpLogin(config.id); return }
      try { await desktopApi.openAuthorizationUrl(login.url) }
      catch (failure) { await desktopApi.cancelPiMcpLogin(config.id); throw failure }
      toast.success(t('请在浏览器完成授权，然后测试连接或保存配置。'))
    }
  } catch (failure) { error.value = failure instanceof Error ? failure.message : String(failure) }
  finally { busy.value = false }
}
function toggleAdvanced(requested: boolean) {
  if (requested) {
    try { headersJson.value = JSON.stringify(headerConfiguration(),null,2); values.value = updates() }
    catch (failure) { error.value = String(failure); return }
    argsJson.value = JSON.stringify(args.value.map(row => row.value),null,2)
    envJson.value = JSON.stringify(Object.fromEntries(env.value.filter(row => row.name.trim()).map(row => [row.name.trim(),row.reference || `ENV_${row.name.trim()}`])),null,2)
  } else {
    try {
      args.value = (JSON.parse(argsJson.value) as string[]).map(value => ({value}))
      env.value = Object.entries(JSON.parse(envJson.value) as Record<string,string>).map(([name,reference]) => ({name,reference,value:values.value[reference] ?? ''}))
      headers.value = headerRows(JSON.parse(headersJson.value) as Record<string,string>)
    } catch (failure) { error.value = String(failure); return }
  }
  advanced.value = requested
}
onMounted(load)
onUnmounted(() => { disposed = true; if (draftLogin && !saved) void desktopApi.cancelPiMcpLogin(draft.value.id).catch(() => {}) })
</script>

<template>
  <SideDrawer :title="t(initial ? '编辑 MCP 服务' : '添加 MCP 服务')" :busy="busy" @close="emit('cancel')">
    <p v-if="loading" class="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
      <LoaderCircle :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {{ t('正在读取已保存的配置') }}
    </p>
    <div v-if="loadError" class="mb-3 flex items-center justify-between gap-3 text-xs"><p role="alert" class="min-w-0 break-words text-destructive">{{ loadError }}</p><Button size="sm" variant="outline" @click="load" :aria-label="t('重新加载配置')"><RefreshCw :size="15" aria-hidden="true" />{{ t('重载') }}</Button></div>
    <fieldset :disabled="locked || busy || loading || Boolean(loadError)" class="min-w-0 disabled:opacity-60">
      <h3 class="mb-3 flex items-center gap-2 text-sm font-semibold"><Server :size="16" aria-hidden="true" />{{ t('基本信息') }}</h3>
      <FormGrid>
        <FormField :label="t('名称')" class="col-span-2 min-w-0 sm:col-span-1"><input v-model="draft.name" :placeholder="t('文档服务')" type="text" /></FormField>
        <FormField :label="t('启动方式')" class="col-span-2 min-w-0 sm:col-span-1">
          <Select
            v-model="draft.startup"
            :options="[
              { value: 'on_demand', label: t('按需启动') },
              { value: 'on_start', label: t('随对话或 Runtime 启动') },
            ]"
          />
        </FormField>
        <FormField :label="t('用途说明（可选）')" span="2"><textarea v-model="draft.description" maxlength="2048" :placeholder="t('读取 Figma 设计稿、导出图片')" rows="2" class="resize-y" /></FormField>
      </FormGrid>
      <h3 class="mb-3 mt-6 border-t border-border pt-4 flex items-center gap-2 text-sm font-semibold"><Plug :size="16" aria-hidden="true" />{{ t('连接设置') }}</h3>
      <FormGrid>
        <FormField :label="t('传输')" :span="remote ? '1' : '2'">
          <Select
            v-model="draft.transport"
            :options="[
              { value: 'http', label: 'Streamable HTTP' },
              { value: 'sse', label: t('HTTP + SSE（旧版）') },
              { value: 'stdio', label: t('stdio · 本地子进程') },
            ]"
          />
        </FormField>
        <template v-if="remote">
          <FormField :label="t('认证')">
            <Select
              v-model="draft.auth"
              :options="[
                { value: 'none', label: t('无认证') },
                { value: 'bearer', label: 'Bearer Token' },
                { value: 'api_key', label: 'API Key' },
                { value: 'oauth', label: t('OAuth 浏览器授权') },
              ]"
            />
          </FormField>
          <FormField :label="t('MCP 地址')" span="2"><input v-model="draft.url" type="text" placeholder="https://example.com/mcp" /></FormField>
          <FormField v-if="draft.auth === 'api_key'" :label="t('密钥 Header 名称')" span="2"><input v-model="draft.apiKeyHeader" type="text" placeholder="X-API-Key" /></FormField>
          <FormField v-if="draft.auth === 'bearer' || draft.auth === 'api_key'" :label="draft.auth === 'bearer' ? 'Token' : 'API Key'" span="2">
            <InputGroup><InputGroupInput v-model="token" type="text" autocomplete="off" :placeholder="t('填写自己的服务密钥')" @update:model-value="tokenCleared = false" /><InputGroupButton :aria-label="t('清除')" @click="token = ''; tokenCleared = true"><Trash2 :size="15" /></InputGroupButton></InputGroup>
          </FormField>
          <div v-if="draft.auth === 'oauth'" class="col-span-2 grid min-w-0 gap-2">
            <div class="flex items-center justify-between gap-3">
              <span class="inline-flex items-center gap-2 text-xs text-muted-foreground"><KeyRound :size="15" aria-hidden="true" />{{ t('自动发现授权方式') }}</span>
              <Button size="sm" variant="outline" @click="perform('login')" :aria-label="t('授权登录')"><LogIn :size="15" aria-hidden="true" />{{ t('登录') }}</Button>
            </div>
            <Disclosure class="text-xs" :title="t('OAuth 客户端（可选）')">
              <FormGrid>
                <FormField :label="'Client ID ' + t('（可选）')" span="2"><input v-model="draft.oauthClientId" type="text" /></FormField>
                <FormField :label="'Client Secret ' + t('（可选）')" span="2"><InputGroup><InputGroupInput v-model="clientSecret" type="text" autocomplete="off" @update:model-value="secretCleared = false" /><InputGroupButton :aria-label="t('清除')" @click="clientSecret = ''; secretCleared = true"><Trash2 :size="15" /></InputGroupButton></InputGroup></FormField>
                <FormField :label="t('OAuth 回调地址（可选）')" span="2"><input v-model="draft.oauthRedirectUri" type="text" placeholder="http://127.0.0.1:18456/oauth/callback" /></FormField>
                <FormField :label="t('授权范围（可选）')"><input v-model="draft.oauthScopes" type="text" placeholder="files:read" /></FormField>
                <FormField :label="t('客户端认证方式')">
                  <Select
                    v-model="draft.oauthTokenAuthMethod"
                    :options="[
                      { value: 'auto', label: t('自动选择') },
                      { value: 'none', label: 'none' },
                      { value: 'client_secret_basic', label: 'client_secret_basic' },
                      { value: 'client_secret_post', label: 'client_secret_post' },
                    ]"
                  />
                </FormField>
                <FormField :label="t('CIMD 文档 URL（可选）')" span="2"><input v-model="draft.clientMetadataUrl" type="text" placeholder="https://your-domain.example/oauth/client.json" /></FormField>
              </FormGrid>
            </Disclosure>
          </div>
          <div v-if="!advanced" class="col-span-2 grid min-w-0 gap-2">
            <div class="flex items-center justify-between gap-3">
              <span class="inline-flex items-center gap-2 text-xs font-medium"><ListPlus :size="15" aria-hidden="true" />{{ t('额外 Header') }}</span>
              <Button class="shrink-0 gap-1.5" variant="outline" size="sm" @click="headers.push({name:'',value:'',reference:''})" :aria-label="t('添加 Header')"><Plus :size="15" aria-hidden="true" />{{ t('添加') }}</Button>
            </div>
            <InputGroup v-for="(row,index) in headers" :key="index">
              <InputGroupInput v-model="row.name" :aria-label="t('Header 名称')" placeholder="Header" type="text" />
              <InputGroupInput v-model="row.value" :aria-label="t('Header 值')" class="border-l border-border" type="text" />
              <InputGroupButton :aria-label="t('移除')" @click="row.reference && removedEnv.add(row.reference); headers.splice(index,1)"><Trash2 :size="15" /></InputGroupButton>
            </InputGroup>
          </div>
        </template>
        <template v-else>
          <FormField :label="t('可执行程序')" span="2"><input v-model="draft.command" type="text" :placeholder="t('npx 或绝对路径（不是 shell 命令）')" /></FormField>
          <template v-if="!advanced">
            <div class="col-span-2 grid min-w-0 gap-2">
              <div class="flex items-center justify-between gap-3">
                <span class="inline-flex items-center gap-2 text-xs font-medium"><SquareTerminal :size="15" aria-hidden="true" />{{ t('启动参数') }}</span>
                <Button class="shrink-0 gap-1.5" variant="outline" size="sm" @click="args.push({value:''})" :aria-label="t('添加参数')"><Plus :size="15" aria-hidden="true" />{{ t('添加') }}</Button>
              </div>
              <InputGroup v-for="(row,index) in args" :key="index">
                <InputGroupInput v-model="row.value" :aria-label="t('参数值')" type="text" />
                <InputGroupButton :aria-label="t('移除')" @click="args.splice(index,1)"><Trash2 :size="15" /></InputGroupButton>
              </InputGroup>
            </div>
            <div class="col-span-2 grid min-w-0 gap-2">
              <div class="flex items-center justify-between gap-3">
                <span class="inline-flex items-center gap-2 text-xs font-medium"><Braces :size="15" aria-hidden="true" />{{ t('环境变量') }}</span>
                <Button class="shrink-0 gap-1.5" variant="outline" size="sm" @click="env.push({name:'',value:'',reference:''})" :aria-label="t('添加环境变量')"><Plus :size="15" aria-hidden="true" />{{ t('添加') }}</Button>
              </div>
              <InputGroup v-for="(row,index) in env" :key="index">
                <InputGroupInput v-model="row.name" :aria-label="t('环境变量名称')" placeholder="API_KEY" type="text" />
                <InputGroupInput v-model="row.value" :aria-label="t('环境变量值')" class="border-l border-border" :placeholder="row.reference ? '${' + row.reference + '}' : t('值')" type="text" />
                <InputGroupButton :aria-label="t('移除')" @click="row.reference && removedEnv.add(row.reference); env.splice(index,1)"><Trash2 :size="15" /></InputGroupButton>
              </InputGroup>
            </div>
          </template>
        </template>
        <Disclosure class="col-span-2 border-t border-border text-sm">
          <template #title><Settings2 :size="16" aria-hidden="true" />{{ t('高级配置') }}</template>
          <FormGrid>
            <FormField label="ID" span="2"><input v-model="draft.id" :disabled="Boolean(initial)" type="text" /></FormField>
            <label class="col-span-2 flex items-center justify-between gap-3 text-xs font-medium">
              <span class="inline-flex items-center gap-2"><SlidersHorizontal :size="15" aria-hidden="true" />{{ t('JSON 编辑') }}</span>
              <Switch :model-value="advanced" :disabled="locked || busy || loading || Boolean(loadError)" :aria-label="t('JSON 编辑')" @update:model-value="toggleAdvanced" />
            </label>
            <template v-if="advanced"><FormField v-if="!remote" :label="t('参数 JSON 数组')" span="2"><textarea v-model="argsJson" class="h-20" /></FormField><FormField v-if="!remote" :label="t('环境变量引用 JSON')" span="2"><textarea v-model="envJson" class="h-20" /></FormField><FormField v-if="remote" :label="t('Header 引用 JSON')" span="2"><textarea v-model="headersJson" class="h-20" /></FormField></template>
          </FormGrid>
        </Disclosure>
        <FormField v-for="reference in referenceNames" :key="reference" :label="reference" span="2"><InputGroup><InputGroupInput :model-value="values[reference] ?? ''" type="text" autocomplete="off" :placeholder="t('留空保留 / 使用服务环境变量')" @update:model-value="values[reference] = $event" /><InputGroupButton :aria-label="t('清除')" @click="values[reference] = null"><Trash2 :size="15" /></InputGroupButton></InputGroup></FormField>
      </FormGrid>
      <p v-if="error" role="alert" class="mt-3 whitespace-pre-wrap break-words text-xs text-destructive">{{ error }}</p>
      <Disclosure v-if="result" class="mt-3 text-xs">
        <template #title><Wrench :size="15" aria-hidden="true" /><span role="status">{{ t('发现 {value0} 个工具。',{value0:result.length}) }}</span></template>
        <ul class="max-h-40 overflow-auto break-all font-mono"><li v-for="name in result" :key="name">{{ name }}</li></ul>
      </Disclosure>
    </fieldset>
    <template #footer="{ dismiss, closing }">
      <Button variant="outline" :disabled="busy || closing" @click="dismiss" :aria-label="t('取消')"><X :size="15" aria-hidden="true" />{{ t('取消') }}</Button>
      <Button variant="outline" :disabled="closing || locked || busy || loading || Boolean(loadError)" @click="perform('test')"><Activity :size="15" />{{ busy ? t('处理') : t('测试') }}</Button>
      <Button :disabled="closing || locked || busy || loading || Boolean(loadError)" @click="perform('save')" :aria-label="t('保存配置')"><Save :size="15" aria-hidden="true" />{{ t('保存') }}</Button>
    </template>
  </SideDrawer>
</template>
