<script setup lang="ts">
import { Select } from '@/components/ui/select'
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { t } from '../../composables/useLocale'

import { computed, ref, watch } from 'vue'
import { chatApi } from '../../api/desktop'
import type { ChatModel } from '@micromatrix/control-plane'
import { streamPrivacyActive } from '@/lib/computer-stream'
import { Check, Copy, Eye, EyeOff, FolderOpen, Link2, LockKeyhole, RotateCcw, Trash2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { CheckField, FormField, FormGrid } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import type { NetworkProviderDto, RuntimeDraft } from '../../types'
import OAuthClientsField from './OAuthClientsField.vue'
import PermissionModeField from './PermissionModeField.vue'

const draft = defineModel<RuntimeDraft>('draft', { required: true })
const reviewModels = ref<ChatModel[]>([])
const reviewBusy = ref(false)
const reviewError = ref(false)
const reviewChoice = computed({
  get: () => draft.value.approval_reviewer ? JSON.stringify([draft.value.approval_reviewer.provider,draft.value.approval_reviewer.model]) : 'human',
  set: (value: string) => {
    const found = reviewModels.value.find(item => JSON.stringify([item.provider,item.model]) === value)
    draft.value.approval_reviewer = found ? {provider:found.provider,model:found.model} : null
  },
})
const reviewChoices = computed(() => {
  const options = [{value:'human',label:t('人工审批（未选择模型）')}, ...reviewModels.value.map(item => ({
    value: JSON.stringify([item.provider,item.model]), label: (item.providerName || item.provider) + ' · ' + item.model,
  }))]
  if (reviewChoice.value && !options.some(item=>item.value===reviewChoice.value)) options.push({
    value:reviewChoice.value, label: draft.value.approval_reviewer!.model + ' · ' + t('已配置'),
  })
  return options
})
async function loadReviewModels() {
  if (reviewBusy.value) return
  reviewBusy.value=true
  reviewError.value=false
  try { reviewModels.value=await chatApi.models() }
  catch { reviewError.value=true }
  finally { reviewBusy.value=false }
}
watch(() => draft.value.permission_mode, mode => {
  if (mode==='trusted') void loadReviewModels()
}, {immediate:true})
const tunnelTokenVisible = ref(false)
const oauthPasswordVisible = ref(false)
watch(streamPrivacyActive, active => {
  if (active) tunnelTokenVisible.value = oauthPasswordVisible.value = false
})

const props = defineProps<{
  locked: boolean
  hotLocked: boolean
  running: boolean
  savedWorkspace: string
  copiedUrl: string
  runtimeUrl: string
  networkProviders: NetworkProviderDto[]
  projectMemoryEnabled: boolean
  projectMemoryEditable: boolean
}>()

const workspaceDirtyWhileRunning = computed(() => (
  props.running && Boolean(draft.value.workspace.trim()) && draft.value.workspace.trim() !== props.savedWorkspace
))

const selectedProvider = computed(() => (
  props.networkProviders.find(item => item.key === draft.value.network.provider)
))
const transportOption = computed(() => selectedProvider.value?.options.find(option => option.key === 'protocol' && !option.secret && option.choices?.length))
const networkOptions = computed(() => (selectedProvider.value?.options ?? []).filter(option => option !== transportOption.value))
const singleNetworkSecret = computed(() => networkOptions.value.length === 1 && networkOptions.value[0]?.secret)

function secretConfigured(key: string) {
  return draft.value.network.configured_secrets.includes(key)
}

// Use the emitted new value: a forwarded native input listener can run before
// v-model updates, misclassifying a first paste as an unchanged empty secret.
function updateNetworkSecret(key: string, value: string) {
  draft.value.network.options[key] = value
  draft.value.network.secret_actions[key] = value ? 'set' : 'unchanged'
}

function toggleNetworkSecretClear(key: string) {
  const clearing = draft.value.network.secret_actions[key] === 'clear'
  draft.value.network.options[key] = ''
  draft.value.network.secret_actions[key] = clearing ? 'unchanged' : 'clear'
}

function updateOAuthPassword(value: string) {
  draft.value.oauth_password = value
  draft.value.oauth_password_action = value ? 'set' : 'unchanged'
}

function toggleOAuthPasswordClear() {
  const clearing = draft.value.oauth_password_action === 'clear'
  draft.value.oauth_password = ''
  draft.value.oauth_password_action = clearing ? 'unchanged' : 'clear'
}

const emit = defineEmits<{
  chooseWorkspace: []
  applyWorkspace: []
  setPermissionMode: [mode: RuntimeDraft['permission_mode']]
  copyUrl: [value: string]
  setProjectMemory: [enabled: boolean]
}>()

function onProjectMemoryChange(event: Event) {
  const field = event.target as HTMLInputElement
  const enabled = field.checked
  // Display the saved value until the local Runtime confirms the change.
  field.checked = props.projectMemoryEnabled
  emit('setProjectMemory', enabled)
}
</script>

<template>
  <section class="min-w-0">
    <div v-if="runtimeUrl" class="qc-panel mb-6 flex flex-wrap items-center gap-3 p-4" aria-labelledby="runtime-url-title">
      <div class="qc-tile"><Link2 :size="18" aria-hidden="true" /></div>
      <div class="min-w-0 flex-1 basis-44">
        <strong id="runtime-url-title" class="font-semibold">{{ t('MCP 连接地址') }}</strong>
        <code class="mt-1 block select-all font-mono text-sm [overflow-wrap:anywhere]">{{ runtimeUrl }}</code>
      </div>
      <Button variant="outline" @click="emit('copyUrl', runtimeUrl)">
        <Check v-if="copiedUrl === runtimeUrl" :size="16" aria-hidden="true" /><Copy v-else :size="16" aria-hidden="true" />
        {{ t(copiedUrl === runtimeUrl ? '完成' : '复制') }}
      </Button>
    </div>
    <div class="qc-pair">
      <section class="min-w-0">
        <h2 class="qc-section-title qc-rule-head">{{ t('常规设置') }}</h2>
        <FormGrid>
          <FormField :label="t('Runtime 名称')" span="2">
            <input v-model.trim="draft.name" :disabled="locked" :placeholder="t('例如：Faber Runtime')" />
          </FormField>
          <FormField :label="t('本地端口')">
            <input v-model.number="draft.port" :disabled="locked" type="number" min="1" max="65535" />
          </FormField>
          <FormField :label="t('监听地址')"><input v-model.trim="draft.host" disabled /></FormField>
          <FormField :label="t('工作目录')" span="2">
            <InputGroup>
              <InputGroupInput
                v-model="draft.workspace"
                :disabled="hotLocked"
                @keydown.enter="workspaceDirtyWhileRunning && emit('applyWorkspace')"
              />
              <InputGroupButton
                v-if="workspaceDirtyWhileRunning"
                :disabled="hotLocked"
                :aria-label="t('应用工作目录')"
                :title="t('立即切换工作目录')"
                @click="emit('applyWorkspace')"
              ><Check :size="15" /></InputGroupButton>
              <InputGroupButton
                :disabled="hotLocked"
                :aria-label="t('选择 Runtime 工作目录')"
                :title="t('选择 Runtime 工作目录')"
                @click="emit('chooseWorkspace')"
              ><FolderOpen :size="15" /></InputGroupButton>
            </InputGroup>
          </FormField>
          <PermissionModeField
            :model-value="draft.permission_mode"
            class="col-span-2"
            :disabled="hotLocked"
            @update:model-value="emit('setPermissionMode', $event)"
          />
          <FormField v-if="draft.permission_mode === 'trusted'" :label="t('AI 审核模型')" span="2">
            <Select v-model="reviewChoice" :options="reviewChoices" :aria-label="t('AI 审核模型')" :disabled="locked || reviewBusy" />
            <p class="text-xs text-muted-foreground">{{ t('将待审核的工具请求发送给所选模型，模型不可用时交由用户审批。') }}</p>
            <Button v-if="reviewError" variant="outline" size="sm" :disabled="locked || reviewBusy" @click="loadReviewModels">{{ t('重试') }}</Button>
          </FormField>
          <CheckField span="2">
            <input :checked="projectMemoryEnabled" :disabled="hotLocked || !projectMemoryEditable" type="checkbox" @change="onProjectMemoryChange" />
            <span>{{ t('自动项目记忆') }}</span>
          </CheckField>
        </FormGrid>
      </section>
      <section class="min-w-0">
        <h2 class="qc-section-title qc-rule-head">{{ t('网络与认证') }}</h2>
        <FormGrid>
          <FormField :label="t('网络方案')" :span="transportOption ? '1' : '2'">
            <Select
              v-model="draft.network.provider"
              :disabled="locked"
              :options="networkProviders.map(item => ({ value: item.key, label: t(item.label) }))"
            />
          </FormField>

          <FormField v-if="transportOption" :label="t(transportOption.label)">
            <Select
              :model-value="draft.network.options[transportOption.key] || transportOption.default_value"
              :disabled="locked"
              @update:model-value="draft.network.options[transportOption.key] = $event"
              :options="(transportOption.choices ?? []).map(item => ({ value: item.value, label: t(item.label) }))"
            />
          </FormField>
          <FormField :label="t('公网域名')" span="2">
            <input
              v-model.trim="draft.network.public_url"
              :disabled="locked || selectedProvider?.supports_public_url === false"
              :placeholder="t('例如 https://mcp.example.com')"
            />
          </FormField>
          <div v-for="field in networkOptions" :key="field.key" class="min-w-0" :class="{ 'col-span-2': !singleNetworkSecret && field.span === '2' }">
            <FormField :label="t(field.label)">
              <div v-if="field.secret" class="grid gap-1.5">
                <span v-if="streamPrivacyActive" class="qc-field flex h-9 items-center gap-2 rounded-lg px-2.5">
                  <LockKeyhole :size="14" />{{ t('预览期间已隐藏') }}
                </span>
                <InputGroup v-else>
                  <InputGroupInput
                    :model-value="draft.network.options[field.key]"
                    :disabled="locked || draft.network.secret_actions[field.key] === 'clear'"
                    :type="tunnelTokenVisible ? 'text' : 'password'"
                    autocomplete="new-password"
                    :placeholder="t('留空则保留现有值')"
                    @update:model-value="updateNetworkSecret(field.key, $event)"
                  />
                  <InputGroupButton
                    :aria-label="tunnelTokenVisible ? t('隐藏网络密钥') : t('显示网络密钥')"
                    :aria-pressed="tunnelTokenVisible"
                    @click="tunnelTokenVisible = !tunnelTokenVisible"
                  ><EyeOff v-if="tunnelTokenVisible" :size="15" /><Eye v-else :size="15" /></InputGroupButton>
                  <InputGroupButton
                    :disabled="locked || (!secretConfigured(field.key) && !draft.network.options[field.key])"
                    :aria-label="draft.network.secret_actions[field.key] === 'clear' ? t('撤销清除网络密钥') : t('清除网络密钥')"
                    :title="draft.network.secret_actions[field.key] === 'clear' ? t('撤销清除') : t('保存时清除')"
                    @click="toggleNetworkSecretClear(field.key)"
                  ><RotateCcw v-if="draft.network.secret_actions[field.key] === 'clear'" :size="15" /><Trash2 v-else :size="15" /></InputGroupButton>
                </InputGroup>
              </div>
              <Select
                v-else-if="field.choices" :model-value="draft.network.options[field.key] || field.default_value"
                :disabled="locked"
                @update:model-value="draft.network.options[field.key] = $event"
                :options="field.choices.map(item => ({ value: item.value, label: t(item.label) }))"
              />
              <input
                v-else
                v-model.trim="draft.network.options[field.key]"
                :disabled="locked"
                type="text"
                autocomplete="off"
              />
            </FormField>
            <Disclosure v-if="field.description" class="text-xs font-normal text-muted-foreground" :title="t('配置说明')">
              <p class="mt-1 leading-5">{{ t(field.description) }}</p>
            </Disclosure>
          </div>

          <FormField :label="t('OAuth 密码')" :span="singleNetworkSecret ? '1' : '2'">
            <div class="grid gap-1.5">
              <span v-if="streamPrivacyActive" class="qc-field flex h-9 items-center gap-2 rounded-lg px-2.5">
                <LockKeyhole :size="14" />{{ t('预览期间已隐藏') }}
              </span>
              <InputGroup v-else>
                <InputGroupInput
                  :model-value="draft.oauth_password"
                  :disabled="locked || draft.oauth_password_action === 'clear'"
                  :type="oauthPasswordVisible ? 'text' : 'password'"
                  autocomplete="new-password"
                  :placeholder="t('留空则保留现有值')"
                  @update:model-value="updateOAuthPassword"
                />
                <InputGroupButton
                  :aria-label="oauthPasswordVisible ? t('隐藏 OAuth 密码') : t('显示 OAuth 密码')"
                  :aria-pressed="oauthPasswordVisible"
                  @click="oauthPasswordVisible = !oauthPasswordVisible"
                ><EyeOff v-if="oauthPasswordVisible" :size="15" /><Eye v-else :size="15" /></InputGroupButton>
                <InputGroupButton
                  :disabled="locked || (!draft.oauth_password_configured && !draft.oauth_password)"
                  :aria-label="draft.oauth_password_action === 'clear' ? t('撤销清除 OAuth 密码') : t('清除 OAuth 密码')"
                  :title="draft.oauth_password_action === 'clear' ? t('撤销清除') : t('保存时清除')"
                  @click="toggleOAuthPasswordClear"
                ><RotateCcw v-if="draft.oauth_password_action === 'clear'" :size="15" /><Trash2 v-else :size="15" /></InputGroupButton>
              </InputGroup>
            </div>
          </FormField>
          <CheckField span="2"><input v-model="draft.remember_secrets" type="checkbox" /><span>{{ t("在本机保存网络令牌与 OAuth 密码") }}</span></CheckField>
        </FormGrid>
      </section>
    </div>
    <OAuthClientsField class="mt-6" :locked="locked" />
  </section>
</template>
