<script setup lang="ts">
import { computed, ref } from 'vue'
import { Eye, EyeOff, Pencil, Plus, Trash2 } from '@lucide/vue'
import type { ChatProviderKind, ChatProviderSaveInput, ChatProviderView, SecretUpdate } from '@micromatrix/control-plane'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import { t } from '@/composables/useLocale'
import { useChat } from '@/composables/useChat'

const emit = defineEmits<{ close: [] }>()
const { providers, busy, saveProvider, removeProvider, testProvider } = useChat()

const editing = ref(false)
const saving = ref(false)
const testing = ref(false)
const testingId = ref('')
const deleting = ref('')
const showKey = ref(false)
const clearKey = ref(false)
const testedModels = ref<string[]>([])
const formError = ref('')

const form = ref({
  id: '' as string,
  builtin: false,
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
  { value: 'ollama' as ChatProviderKind, label: 'Ollama' },
])

const baseUrlPlaceholder = computed(() =>
  form.value.kind === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.example.com/v1',
)

function parseModels(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map(item => item.trim()).filter(Boolean))]
}

function startCreate() {
  formError.value = ''
  testedModels.value = []
  showKey.value = false
  clearKey.value = false
  form.value = {
    id: '',
    builtin: false,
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
  editing.value = true
}

function startEdit(item: ChatProviderView) {
  formError.value = ''
  testedModels.value = []
  showKey.value = false
  clearKey.value = false
  form.value = {
    id: item.id,
    builtin: Boolean(item.builtin),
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
  editing.value = true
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
    editing.value = false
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
}
</script>

<template>
  <SideDrawer
    :title="editing ? t(form.id ? '编辑模型配置' : '添加模型配置') : t('模型配置')"
    :busy="saving || testing || busy"
    @close="emit('close')"
  >
    <template v-if="!editing">
      <p class="mb-4 text-xs leading-5 text-muted-foreground">
        {{ t('支持本机或远程 Ollama，以及任意 OpenAI 兼容接口。API Key 仅保存在本机配置文件中。') }}
      </p>
      <div class="grid gap-2.5">
        <div
          v-for="item in providers"
          :key="item.id"
          class="rounded-xl border border-border p-3"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <strong class="truncate text-sm font-semibold">{{ item.name }}</strong>
                <span class="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {{ item.kind === 'ollama' ? 'Ollama' : t('OpenAI 兼容') }}
                </span>
                <span v-if="item.hasApiKey" class="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {{ t('已配置 API Key') }}
                </span>
                <span v-if="item.vision" class="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {{ t('视觉') }}
                </span>
              </div>
              <div class="mt-1 truncate font-mono text-xs text-muted-foreground" :title="item.baseUrl">
                {{ item.baseUrl }}
              </div>
              <div v-if="item.models.length" class="mt-1 truncate text-xs text-muted-foreground">
                {{ item.models.slice(0, 3).join(', ') }}{{ item.models.length > 3 ? ` +${item.models.length - 3}` : '' }}
              </div>
            </div>
            <Switch
              :model-value="item.enabled"
              :disabled="busy"
              :aria-label="t(item.enabled ? '停用 {name}' : '启用 {name}', { name: item.name })"
              @update:model-value="value => toggleEnabled(item, value)"
            />
          </div>
          <div class="mt-3 flex flex-wrap items-center justify-end gap-1.5">
            <Button size="sm" variant="outline" :disabled="Boolean(testingId) || busy" @click="quickTest(item)">
              {{ testingId === item.id ? t('测试中…') : t('测试') }}
            </Button>
            <Button size="sm" variant="ghost" :disabled="busy" @click="startEdit(item)">
              <Pencil :size="14" />{{ t('编辑') }}
            </Button>
            <template v-if="!item.builtin">
              <template v-if="deleting === item.id">
                <Button size="sm" variant="ghost" @click="deleting = ''">{{ t('取消') }}</Button>
                <Button size="sm" variant="destructive" :disabled="busy" @click="confirmRemove(item.id)">
                  {{ t('确认删除') }}
                </Button>
              </template>
              <Button v-else size="sm" variant="ghost" :disabled="busy" :aria-label="t('删除')" @click="deleting = item.id">
                <Trash2 :size="14" />
              </Button>
            </template>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="grid gap-4">
        <FormField :label="t('配置名称')">
          <input v-model="form.name" type="text" maxlength="80" :placeholder="t('例如：我的本地模型 / 自定义网关')" />
        </FormField>

        <FormField :label="t('协议类型')">
          <Select v-model="form.kind" :options="kindOptions" :disabled="form.builtin" :aria-label="t('协议类型')" />
        </FormField>

        <FormField :label="t('接口地址')">
          <input v-model="form.baseUrl" type="url" :placeholder="baseUrlPlaceholder" />
        </FormField>

        <FormField :label="t('API Key（可选）')">
          <InputGroup>
            <InputGroupInput
              v-model="form.apiKey"
              :type="showKey ? 'text' : 'password'"
              :disabled="clearKey"
              :placeholder="form.hasApiKey && !clearKey ? t('留空则保留现有值') : t('本地服务可留空')"
              autocomplete="off"
            />
            <InputGroupButton
              type="button"
              :aria-label="t(showKey ? '隐藏 API Key' : '显示 API Key')"
              @click="showKey = !showKey"
            >
              <EyeOff v-if="showKey" :size="15" />
              <Eye v-else :size="15" />
            </InputGroupButton>
          </InputGroup>
          <div v-if="form.hasApiKey" class="flex items-center justify-between text-xs text-muted-foreground">
            <span>{{ clearKey ? t('保存时将清除已保存的 API Key') : t('已保存 API Key，留空保留') }}</span>
            <button type="button" class="cursor-pointer underline hover:text-foreground" @click="clearKey = !clearKey; form.apiKey = ''">
              {{ clearKey ? t('撤销清除') : t('清除') }}
            </button>
          </div>
        </FormField>

        <div class="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
          <div>
            <div class="text-xs font-medium">{{ t('自动拉取模型列表') }}</div>
            <div class="text-[11px] text-muted-foreground">
              {{ form.kind === 'ollama' ? t('通过 /api/tags 自动发现模型') : t('通过 /models 自动发现模型') }}
            </div>
          </div>
          <Switch v-model="form.discoverModels" :aria-label="t('自动拉取模型列表')" />
        </div>

        <FormField :label="t('自定义模型（每行一个，可选）')">
          <textarea
            v-model="form.modelsText"
            rows="3"
            :placeholder="form.kind === 'ollama' ? 'qwen3:1.7b' : 'model-name'"
          />
        </FormField>

        <div class="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
          <div>
            <div class="text-xs font-medium">{{ t('支持图片输入（视觉 / 截图）') }}</div>
            <div class="text-[11px] text-muted-foreground">{{ t('开启后会将工具返回的截图传给模型') }}</div>
          </div>
          <Switch v-model="form.vision" :aria-label="t('支持图片输入（视觉 / 截图）')" />
        </div>

        <div class="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
          <div class="text-xs font-medium">{{ t('启用此配置') }}</div>
          <Switch v-model="form.enabled" :aria-label="t('启用此配置')" />
        </div>

        <p v-if="formError" role="alert" class="text-xs text-destructive">{{ t(formError) }}</p>

        <div v-if="testedModels.length" class="rounded-lg bg-secondary p-2.5">
          <div class="mb-1.5 text-xs font-medium">{{ t('发现的模型（点击可加入自定义列表）') }}</div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="id in testedModels.slice(0, 24)"
              :key="id"
              type="button"
              class="cursor-pointer rounded bg-background px-2 py-0.5 font-mono text-[11px] hover:bg-accent"
              @click="addModelToList(id)"
            >
              {{ id }}
            </button>
          </div>
          <div v-if="testedModels.length > 24" class="mt-1.5 text-[11px] text-muted-foreground">
            {{ t('共 {count} 个模型', { count: testedModels.length }) }}
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <template v-if="!editing">
        <Button @click="startCreate">
          <Plus :size="15" />{{ t('添加模型配置') }}
        </Button>
      </template>
      <template v-else>
        <Button variant="ghost" :disabled="saving || testing" @click="editing = false">{{ t('取消') }}</Button>
        <Button variant="outline" :disabled="saving || testing" @click="runTest">
          {{ testing ? t('测试中…') : t('测试连接') }}
        </Button>
        <Button :disabled="saving || testing" @click="save">
          {{ saving ? t('保存中…') : t('保存') }}
        </Button>
      </template>
    </template>
  </SideDrawer>
</template>
