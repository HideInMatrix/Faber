<script setup lang="ts">
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { t } from '../../composables/useLocale'

import { computed, ref, watch } from 'vue'
import { streamPrivacyActive } from '@/lib/computer-stream'
import { Check, Copy, Eye, EyeOff, FolderOpen, Link2, LoaderCircle, LockKeyhole, RotateCcw, Trash2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FormField, FormGrid } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import type { NetworkProviderDto, RuntimeDraft } from '../../types'
import OAuthClientsField from './OAuthClientsField.vue'
import PermissionModeField from './PermissionModeField.vue'

const draft = defineModel<RuntimeDraft>('draft', { required: true })
const tunnelTokenVisible = ref(false)
const oauthPasswordVisible = ref(false)
watch(streamPrivacyActive, active => {
  if (active) tunnelTokenVisible.value = oauthPasswordVisible.value = false
})

const props = defineProps<{
  locked: boolean
  hotLocked: boolean
  running: boolean
  statusLabel?: string
  statusTone?: 'success' | 'warning' | 'danger' | undefined
  statusLoading?: boolean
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

function onProjectMemoryToggle(enabled: boolean) {
  // Forward to runtime manager; displayed value stays synced with saved prop until confirmed.
  emit('setProjectMemory', enabled)
}
</script>

<template>
  <section class="min-w-0 space-y-6">
    <!-- MCP Connection URL Card -->
    <Card v-if="runtimeUrl" class="flex flex-wrap items-center justify-between gap-4 p-5" aria-labelledby="runtime-url-title">
      <div class="flex min-w-0 items-center gap-3.5">
        <div class="flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-border bg-secondary text-foreground">
          <Link2 :size="16" aria-hidden="true" />
        </div>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span id="runtime-url-title" class="text-sm font-medium text-foreground">{{ t('MCP 连接地址') }}</span>
            <Badge v-if="statusLabel" :variant="statusTone ?? 'default'" :dot="Boolean(statusTone) && !statusLoading" role="status">
              <LoaderCircle v-if="statusLoading" :size="11" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {{ statusLabel }}
            </Badge>
          </div>
          <code class="mt-0.5 block select-all truncate font-mono text-xs text-muted-foreground">{{ runtimeUrl }}</code>
        </div>
      </div>
      <Button variant="secondary" size="sm" @click="emit('copyUrl', runtimeUrl)">
        <Check v-if="copiedUrl === runtimeUrl" :size="14" aria-hidden="true" /><Copy v-else :size="14" aria-hidden="true" />
        {{ t(copiedUrl === runtimeUrl ? '已复制' : '复制地址') }}
      </Button>
    </Card>

    <!-- Two-Column Settings Grid -->
    <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
      <Card as="section" class="min-w-0 p-6">
        <h2 class="m-0 mb-4 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('常规设置') }}</h2>
        <div class="space-y-4">
          <FormField :label="t('Runtime 名称')">
            <input v-model.trim="draft.name" :disabled="locked" :placeholder="t('例如：Faber Runtime')" />
          </FormField>

          <FormGrid>
            <FormField :label="t('本地端口')">
              <input v-model.number="draft.port" :disabled="locked" type="number" min="1" max="65535" class="font-mono" />
            </FormField>
            <FormField :label="t('监听地址')">
              <input v-model.trim="draft.host" disabled class="font-mono" />
            </FormField>
          </FormGrid>

          <FormField :label="t('工作目录')">
            <InputGroup>
              <InputGroupInput
                v-model="draft.workspace"
                class="font-mono text-xs"
                :disabled="hotLocked"
                @keydown.enter="workspaceDirtyWhileRunning && emit('applyWorkspace')"
              />
              <InputGroupButton
                v-if="workspaceDirtyWhileRunning"
                :disabled="hotLocked"
                :aria-label="t('应用工作目录')"
                :title="t('立即切换工作目录')"
                @click="emit('applyWorkspace')"
              ><Check :size="14" /></InputGroupButton>
              <InputGroupButton
                :disabled="hotLocked"
                :aria-label="t('选择 Runtime 工作目录')"
                :title="t('选择 Runtime 工作目录')"
                @click="emit('chooseWorkspace')"
              ><FolderOpen :size="14" /></InputGroupButton>
            </InputGroup>
          </FormField>

          <PermissionModeField
            :model-value="draft.permission_mode"
            :disabled="hotLocked"
            @update:model-value="emit('setPermissionMode', $event)"
          />
          <p v-if="draft.permission_mode === 'trusted'" class="text-xs text-muted-foreground">{{ t('本机对话由当前模型审核。外部客户端未提供可用的当前模型时，Runtime 请求人工审批。') }}</p>

          <div class="flex items-center justify-between rounded-xl bg-secondary px-3.5 py-2.5">
            <span class="text-xs font-medium text-foreground">{{ t('自动项目记忆') }}</span>
            <Switch
              :model-value="projectMemoryEnabled"
              :disabled="hotLocked || !projectMemoryEditable"
              :aria-label="t('自动项目记忆')"
              @update:model-value="onProjectMemoryToggle"
            />
          </div>
        </div>
      </Card>

      <Card as="section" class="min-w-0 p-6">
        <h2 class="m-0 mb-4 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('网络与认证') }}</h2>
        <div class="space-y-4">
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
          </FormGrid>

          <FormField :label="t('公网域名')">
            <input
              v-model.trim="draft.network.public_url"
              class="font-mono text-xs"
              :disabled="locked || selectedProvider?.supports_public_url === false"
              :placeholder="t('例如 https://mcp.example.com')"
            />
          </FormField>

          <div v-for="field in networkOptions" :key="field.key" class="min-w-0">
            <FormField :label="t(field.label)">
              <div v-if="field.secret" class="grid gap-1.5">
                <span v-if="streamPrivacyActive" class="flex h-9 items-center gap-2 rounded-[10px] border border-border bg-secondary px-3 text-xs text-muted-foreground">
                  <LockKeyhole :size="14" />{{ t('预览期间已隐藏') }}
                </span>
                <div v-else class="flex gap-1.5">
                  <InputGroup class="flex-1">
                    <InputGroupInput
                      :model-value="draft.network.options[field.key]"
                      class="font-mono text-xs"
                      :disabled="locked || draft.network.secret_actions[field.key] === 'clear'"
                      :type="tunnelTokenVisible ? 'text' : 'password'"
                      autocomplete="new-password"
                      :placeholder="t('留空则保留现有值')"
                      @update:model-value="updateNetworkSecret(field.key, $event)"
                    />
                    <InputGroupButton
                      :disabled="locked || (!secretConfigured(field.key) && !draft.network.options[field.key])"
                      :aria-label="draft.network.secret_actions[field.key] === 'clear' ? t('撤销清除网络密钥') : t('清除网络密钥')"
                      :title="draft.network.secret_actions[field.key] === 'clear' ? t('撤销清除') : t('保存时清除')"
                      @click="toggleNetworkSecretClear(field.key)"
                    ><RotateCcw v-if="draft.network.secret_actions[field.key] === 'clear'" :size="14" /><Trash2 v-else :size="14" /></InputGroupButton>
                  </InputGroup>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    class="size-9 flex-none rounded-[10px]"
                    :aria-label="tunnelTokenVisible ? t('隐藏网络密钥') : t('显示网络密钥')"
                    :aria-pressed="tunnelTokenVisible"
                    @click="tunnelTokenVisible = !tunnelTokenVisible"
                  ><EyeOff v-if="tunnelTokenVisible" :size="15" /><Eye v-else :size="15" /></Button>
                </div>
              </div>
              <Select
                v-else-if="field.choices"
                :model-value="draft.network.options[field.key] || field.default_value"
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

          <FormField :label="t('OAuth 密码')">
            <div class="grid gap-1.5">
              <span v-if="streamPrivacyActive" class="flex h-9 items-center gap-2 rounded-[10px] border border-border bg-secondary px-3 text-xs text-muted-foreground">
                <LockKeyhole :size="14" />{{ t('预览期间已隐藏') }}
              </span>
              <div v-else class="flex gap-1.5">
                <InputGroup class="flex-1">
                  <InputGroupInput
                    :model-value="draft.oauth_password"
                    class="font-mono text-xs"
                    :disabled="locked || draft.oauth_password_action === 'clear'"
                    :type="oauthPasswordVisible ? 'text' : 'password'"
                    autocomplete="new-password"
                    :placeholder="t('留空则保留现有值')"
                    @update:model-value="updateOAuthPassword"
                  />
                  <InputGroupButton
                    :disabled="locked || (!draft.oauth_password_configured && !draft.oauth_password)"
                    :aria-label="draft.oauth_password_action === 'clear' ? t('撤销清除 OAuth 密码') : t('清除 OAuth 密码')"
                    :title="draft.oauth_password_action === 'clear' ? t('撤销清除') : t('保存时清除')"
                    @click="toggleOAuthPasswordClear"
                  ><RotateCcw v-if="draft.oauth_password_action === 'clear'" :size="14" /><Trash2 v-else :size="14" /></InputGroupButton>
                </InputGroup>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  class="size-9 flex-none rounded-[10px]"
                  :aria-label="oauthPasswordVisible ? t('隐藏 OAuth 密码') : t('显示 OAuth 密码')"
                  :aria-pressed="oauthPasswordVisible"
                  @click="oauthPasswordVisible = !oauthPasswordVisible"
                ><EyeOff v-if="oauthPasswordVisible" :size="15" /><Eye v-else :size="15" /></Button>
              </div>
            </div>
          </FormField>

          <div class="flex items-center justify-between gap-3 rounded-xl bg-secondary px-3.5 py-2.5">
            <span class="text-xs font-medium text-foreground">{{ t("在本机保存网络令牌与 OAuth 密码") }}</span>
            <Switch
              v-model="draft.remember_secrets"
              :aria-label="t('在本机保存网络令牌与 OAuth 密码')"
            />
          </div>
        </div>
      </Card>
    </div>

    <OAuthClientsField :locked="locked" />
  </section>
</template>
