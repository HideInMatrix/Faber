<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Eye, EyeOff, LoaderCircle, Pencil, Plus, RefreshCw, Trash2 } from '@lucide/vue'
import type { ChatProviderKind, ChatProviderSaveInput, ChatProviderView, SecretUpdate } from '@micromatrix/control-plane'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FormField } from '@/components/ui/form'
import { InputGroup, InputGroupInput } from '@/components/ui/input-group'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import { t } from '@/composables/useLocale'
import { streamPrivacyActive } from '@/lib/computer-stream'
import { useChat } from '@/composables/useChat'

const { providers, busy, refreshProviders, saveProvider, removeProvider, testProvider } = useChat()

const loading = ref(false)
const drawerOpen = ref(false)
const saving = ref(false)
const testing = ref(false)
const testingId = ref('')
const deleting = ref('')
const showKey = ref(false)
watch(streamPrivacyActive, active => { if (active) showKey.value = false })
const clearKey = ref(false)
const testedModels = ref<string[]>([])
const formError = ref('')

const form = ref({
  id: '' as string,
  name: '',
  kind: 'openai-compatible' as ChatProviderKind,
  baseUrl: '',
  apiKey: '',
  hasApiKey: false,
  modelsText: '',
  discoverModels: true,
  enabled: true,
  vision: false,
})

const kindOptions = computed(() => [
  { value: 'openai-compatible' as ChatProviderKind, label: t('OpenAI 兼容') },
  { value: 'openai-responses' as ChatProviderKind, label: 'OpenAI Responses' },
  { value: 'anthropic-messages' as ChatProviderKind, label: 'Anthropic Messages' },
  { value: 'google-generative-ai' as ChatProviderKind, label: 'Google Gemini' },
  { value: 'ollama' as ChatProviderKind, label: 'Ollama' },
])

const baseUrlPlaceholder = computed(() => ({
  'ollama': 'http://127.0.0.1:11434',
  'openai-compatible': 'https://api.example.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  'anthropic-messages': 'https://api.anthropic.com',
  'google-generative-ai': 'https://generativelanguage.googleapis.com/v1beta',
})[form.value.kind])

function parseModels(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map(item => item.trim()).filter(Boolean))]
}

async function refresh() {
  loading.value = true
  try { await refreshProviders() }
  finally { loading.value = false }
}

function startCreate() {
  formError.value = ''
  testedModels.value = []
  showKey.value = false
  clearKey.value = false
  form.value = {
    id: '',
    name: '',
    kind: 'openai-compatible',
    baseUrl: '',
    apiKey: '',
    hasApiKey: false,
    modelsText: '',
    discoverModels: true,
    enabled: true,
    vision: false,
  }
  drawerOpen.value = true
}

function startEdit(item: ChatProviderView) {
  formError.value = ''
  testedModels.value = []
  showKey.value = false
  clearKey.value = false
  form.value = {
    id: item.id,
    name: item.name,
    kind: item.kind,
    baseUrl: item.baseUrl,
    apiKey: '',
    hasApiKey: item.hasApiKey,
    modelsText: item.models.join('\n'),
    discoverModels: item.discoverModels,
    enabled: item.enabled,
    vision: item.vision,
  }
  drawerOpen.value = true
}

function buildPayload(): ChatProviderSaveInput {
  let apiKey: SecretUpdate = { action: 'unchanged' }
  if (clearKey.value) apiKey = { action: 'clear' }
  else if (form.value.apiKey.trim()) apiKey = { action: 'set', value: form.value.apiKey.trim() }
  return {
    ...(form.value.id ? { id: form.value.id } : {}),
    name: form.value.name.trim(),
    kind: form.value.kind,
    baseUrl: form.value.baseUrl.trim(),
    apiKey,
    models: parseModels(form.value.modelsText),
    discoverModels: form.value.discoverModels,
    enabled: form.value.enabled,
    vision: form.value.vision,
  }
}

async function runTest() {
  if (testing.value || saving.value) return
  formError.value = ''
  testedModels.value = []
  testing.value = true
  try {
    const result = await testProvider(buildPayload())
    testedModels.value = result.models
    toast.success(t('连接成功，发现 {count} 个模型。', { count: result.models.length }))
  } catch (e) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    testing.value = false
  }
}

async function save() {
  if (saving.value || testing.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveProvider(buildPayload())
    toast.success(t('模型配置已保存'))
    drawerOpen.value = false
  } catch (e) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

async function toggleEnabled(item: ChatProviderView, enabled: boolean) {
  try {
    await saveProvider({
      id: item.id,
      name: item.name,
      kind: item.kind,
      baseUrl: item.baseUrl,
      apiKey: { action: 'unchanged' },
      models: item.models,
      discoverModels: item.discoverModels,
      enabled,
      vision: item.vision,
    })
  } catch (e) {
    toast.error(t(e instanceof Error ? e.message : String(e)))
  }
}

async function quickTest(item: ChatProviderView) {
  if (testingId.value) return
  testingId.value = item.id
  try {
    const result = await testProvider({
      id: item.id,
      name: item.name,
      kind: item.kind,
      baseUrl: item.baseUrl,
      apiKey: { action: 'unchanged' },
      models: item.models,
      discoverModels: item.discoverModels,
      enabled: true,
      vision: item.vision,
    })
    toast.success(t('连接成功，发现 {count} 个模型。', { count: result.models.length }))
  } catch (e) {
    toast.error(t(e instanceof Error ? e.message : String(e)))
  } finally {
    testingId.value = ''
  }
}

async function confirmRemove(id: string) {
  try {
    await removeProvider(id)
    deleting.value = ''
    toast.success(t('已删除'))
  } catch (e) {
    toast.error(t(e instanceof Error ? e.message : String(e)))
  }
}

function addModelToList(id: string) {
  const current = parseModels(form.value.modelsText)
  if (!current.includes(id)) current.push(id)
  form.value.modelsText = current.join('\n')
  toast(t('已加入 {name}', { name: id }))
}

onMounted(refresh)
</script>

<template>
  <section class="mx-auto max-w-[920px] space-y-4 px-4 pb-10 pt-6 sm:px-8">
    <Teleport to="#page-actions">
      <Button size="sm" variant="subtle" :disabled="loading" @click="refresh">
        <RefreshCw :size="13" :class="{ 'animate-spin': loading }" aria-hidden="true" />
        <span>{{ t('刷新') }}</span>
      </Button>
      <Button size="sm" @click="startCreate">
        <Plus :size="14" aria-hidden="true" />
        <span>{{ t('添加服务商') }}</span>
      </Button>
    </Teleport>

    <Card as="section" class="overflow-hidden">
      <div class="divide-y divide-border">
        <div v-if="!providers.length" class="px-6 py-10 text-center text-xs text-text-muted">
          {{ t(loading ? '加载中' : '暂无模型服务商，点击右上角添加') }}
        </div>

        <div
          v-for="item in providers"
          :key="item.id"
          class="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
          @click="startEdit(item)"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-sm font-medium text-foreground">{{ item.name }}</span>
              <Badge>{{ kindOptions.find(option => option.value === item.kind)?.label }}</Badge>
              <Badge v-if="item.hasApiKey">{{ t('已配置 API Key') }}</Badge>
              <Badge v-if="item.vision">{{ t('视觉') }}</Badge>
              <Badge :variant="item.enabled ? 'success' : 'default'">
                {{ t(item.enabled ? '已启用' : '已停用') }}
              </Badge>
            </div>
            <div class="mt-0.5 truncate font-mono text-xs text-text-muted" :title="item.baseUrl">
              {{ item.baseUrl }} · {{ t('{count} 个模型', { count: item.models.length }) }}{{ item.discoverModels ? ' · ' + t('自动发现') : '' }}
            </div>
          </div>

          <div class="flex items-center gap-1.5" @click.stop>
            <Button size="sm" variant="secondary" :disabled="Boolean(testingId) || busy" @click="quickTest(item)">
              <LoaderCircle v-if="testingId === item.id" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {{ testingId === item.id ? t('测试中') : t('测试') }}
            </Button>
            <Button size="icon" variant="subtle" class="size-8" :aria-label="t('编辑')" :title="t('编辑')" :disabled="busy" @click="startEdit(item)">
              <Pencil :size="14" />
            </Button>
            <template v-if="deleting === item.id">
              <Button size="sm" variant="subtle" @click="deleting = ''">{{ t('取消') }}</Button>
              <Button size="sm" variant="destructive" :disabled="busy" @click="confirmRemove(item.id)">
                {{ t('确认删除') }}
              </Button>
            </template>
            <Button v-else size="icon" variant="subtle" class="size-8" :aria-label="t('删除')" :title="t('删除')" :disabled="busy" @click="deleting = item.id">
              <Trash2 :size="14" />
            </Button>
            <Switch
              :model-value="item.enabled"
              :disabled="busy"
              class="ml-1"
              :aria-label="t(item.enabled ? '停用 {name}' : '启用 {name}', { name: item.name })"
              @update:model-value="value => toggleEnabled(item, value)"
            />
          </div>
        </div>
      </div>
    </Card>

    <p class="px-1 text-xs leading-5 text-text-muted">
      {{ t('支持 Ollama、OpenAI 兼容接口、Responses、Anthropic Messages 和 Google Gemini。API Key 仅保存在本机配置文件中。') }}
    </p>

    <SideDrawer
      v-if="drawerOpen"
      :title="t(form.id ? '编辑服务商' : '添加服务商')"
      :busy="saving || testing || busy"
      @close="drawerOpen = false"
    >
      <div class="space-y-4">
        <FormField :label="t('配置名称')">
          <input v-model="form.name" type="text" maxlength="80" :placeholder="t('例如：我的本地模型 / 自定义网关')" />
        </FormField>

        <FormField :label="t('协议类型')">
          <Select v-model="form.kind" :options="kindOptions" :aria-label="t('协议类型')" class="text-xs" />
        </FormField>

        <FormField :label="t('接口地址')">
          <input v-model="form.baseUrl" type="url" class="font-mono text-xs" :placeholder="baseUrlPlaceholder" />
        </FormField>

        <div class="space-y-1.5">
          <label class="block text-xs font-medium text-muted-foreground">{{ t('API Key（可选）') }}</label>
          <div class="flex gap-1.5">
            <InputGroup class="flex-1">
              <InputGroupInput
                v-model="form.apiKey"
                class="font-mono text-xs"
                :type="showKey ? 'text' : 'password'"
                :disabled="clearKey"
                :placeholder="form.hasApiKey && !clearKey ? t('留空则保留现有值') : t('本地服务可留空')"
                autocomplete="off"
              />
            </InputGroup>
            <Button
              type="button"
              variant="subtle"
              size="icon"
              class="size-9 flex-none rounded-[10px]"
              :disabled="streamPrivacyActive"
              :title="t(showKey ? '隐藏 API Key' : '显示 API Key')"
              :aria-label="t(showKey ? '隐藏 API Key' : '显示 API Key')"
              @click="showKey = !showKey"
            >
              <EyeOff v-if="showKey" :size="14" />
              <Eye v-else :size="14" />
            </Button>
          </div>
          <div v-if="form.hasApiKey" class="flex items-center justify-between text-[11px] text-text-muted">
            <span>{{ clearKey ? t('保存时将清除已保存的 API Key') : t('已保存 API Key，留空保留') }}</span>
            <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground underline hover:text-foreground" @click="clearKey = !clearKey; form.apiKey = ''">
              {{ clearKey ? t('撤销清除') : t('清除') }}
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 rounded-xl bg-secondary px-3.5 py-2.5">
          <div>
            <div class="text-xs font-medium text-foreground">{{ t('自动拉取模型列表') }}</div>
            <div class="text-[11px] text-text-muted">
              {{ form.kind === 'ollama' ? t('通过 /api/tags 自动发现模型') : t('通过 /models 自动发现模型') }}
            </div>
          </div>
          <Switch v-model="form.discoverModels" :aria-label="t('自动拉取模型列表')" />
        </div>

        <FormField :label="t('自定义模型（每行一个，可选）')">
          <textarea
            v-model="form.modelsText"
            class="font-mono text-xs"
            rows="3"
            :placeholder="form.kind === 'ollama' ? 'qwen3.5:9b' : 'model-name'"
          />
        </FormField>

        <div class="flex items-center justify-between gap-3 rounded-xl bg-secondary px-3.5 py-2.5">
          <div>
            <div class="text-xs font-medium text-foreground">{{ t('支持图片输入（视觉 / 截图）') }}</div>
            <div class="text-[11px] text-text-muted">{{ t('开启后会将工具返回的截图传给模型') }}</div>
          </div>
          <Switch v-model="form.vision" :aria-label="t('支持图片输入（视觉 / 截图）')" />
        </div>

        <div class="flex items-center justify-between gap-3 rounded-xl bg-secondary px-3.5 py-2.5">
          <div class="text-xs font-medium text-foreground">{{ t('启用此配置') }}</div>
          <Switch v-model="form.enabled" :aria-label="t('启用此配置')" />
        </div>

        <p v-if="formError" role="alert" class="text-xs text-danger">{{ t(formError) }}</p>

        <div v-if="testedModels.length" class="rounded-xl bg-secondary p-3">
          <div class="mb-2 text-xs font-medium text-foreground">{{ t('发现的模型（点击可加入自定义列表）') }}</div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="id in testedModels.slice(0, 24)"
              :key="id"
              type="button"
              class="cursor-pointer rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground hover:bg-accent"
              @click="addModelToList(id)"
            >
              + {{ id }}
            </button>
          </div>
          <div v-if="testedModels.length > 24" class="mt-1.5 text-[11px] text-text-muted">
            {{ t('共 {count} 个模型', { count: testedModels.length }) }}
          </div>
        </div>
      </div>

      <template #footer>
        <Button variant="subtle" size="sm" :disabled="saving || testing" @click="drawerOpen = false">{{ t('取消') }}</Button>
        <Button variant="secondary" size="sm" :disabled="saving || testing" @click="runTest">
          <LoaderCircle v-if="testing" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {{ testing ? t('测试中') : t('测试连接') }}
        </Button>
        <Button size="sm" :disabled="saving || testing" @click="save">
          <LoaderCircle v-if="saving" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {{ saving ? t('保存中') : t('保存') }}
        </Button>
      </template>
    </SideDrawer>
  </section>
</template>
