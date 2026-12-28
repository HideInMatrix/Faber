<script setup lang="ts">
import { ChevronDownIcon } from '@lucide/vue'
import { computed } from 'vue'
import type { AcceptableValue } from 'reka-ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { InputGroupButton } from '@/components/ui/chat-input-group'
import type { ChatModel, ChatThinkingEffort } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'

// Both menus are copied from shadcn-vue's ModelSelectorDemo.vue (see docs/shadcn-vue.md).
// The surrounding InputGroup / InputGroupAddon and editor live in PromptInput.
const props = defineProps<{
  options: readonly (ChatModel & { value: string })[]
  allowedEfforts: readonly ChatThinkingEffort[] | null
  disabled: boolean
  refreshing: boolean
}>()
const selectedModel = defineModel<string>('model', { required: true })
const selectedEffort = defineModel<ChatThinkingEffort>('effort', { required: true })

const providers = computed(() => {
  const groups = new Map<string, { id: string; name: string; models: { id: string; name: string }[] }>()
  for (const item of props.options) {
    let group = groups.get(item.provider)
    if (!group) {
      group = { id: item.provider, name: item.providerName || item.provider, models: [] }
      groups.set(item.provider, group)
    }
    group.models.push({ id: item.value, name: item.model })
  }
  return [...groups.values()]
})
const effortLabels = {
  default: '默认', none: '关闭思考', low: '低', medium: '中', high: '高',
} satisfies Record<ChatThinkingEffort, string>
const efforts = computed(() => (Object.keys(effortLabels) as ChatThinkingEffort[])
  .filter(id => !props.allowedEfforts || props.allowedEfforts.includes(id))
  .map(id => ({ id, name: t(effortLabels[id]) })))
// Reka also emits non-string values. Accept only entries in the active menu.
const model = computed<string, AcceptableValue>({
  get: () => selectedModel.value,
  set(value) {
    const match = props.options.find(item => item.value === value)
    if (match) selectedModel.value = match.value
  },
})
const effort = computed<ChatThinkingEffort, AcceptableValue>({
  get: () => selectedEffort.value,
  set(value) {
    const match = efforts.value.find(item => item.id === value)
    if (match) selectedEffort.value = match.id
  },
})
const currentModel = computed(() => props.options.find(item => item.value === model.value))
const currentEffort = computed(() => t(effortLabels[effort.value] ?? '默认'))
const modelTitle = computed(() => {
  const item = currentModel.value
  return item ? (item.providerName || item.provider) + ' · ' + item.model : t('选择模型')
})
const modelLabel = computed(() => {
  const item = currentModel.value
  if (!item || props.options.some(other => other.model === item.model && other.provider !== item.provider)) {
    return modelTitle.value
  }
  return item.model
})
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <InputGroupButton
        size="sm"
        variant="outline"
        :aria-label="t('选择模型')"
        :title="modelTitle"
        v-bind="{ 'aria-description': modelTitle }"
        :disabled="disabled || refreshing"
        class="ai-model-select ml-auto min-w-0 max-w-[min(220px,100%)]"
      >
        <span class="truncate">{{ modelLabel }}</span>
        <ChevronDownIcon :size="13" />
      </InputGroupButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" :collision-padding="8" class="qc-menu w-60 max-w-[calc(100vw-16px)] max-h-[50vh] overflow-y-auto">
      <DropdownMenuRadioGroup v-model="model">
        <template v-for="(provider, index) in providers" :key="provider.id">
          <DropdownMenuSeparator v-if="index > 0" />
          <DropdownMenuGroup v-bind="{ 'aria-label': provider.name }">
            <DropdownMenuLabel class="truncate text-xs text-muted-foreground">
              <span :title="provider.name">{{ provider.name }}</span>
            </DropdownMenuLabel>
            <DropdownMenuRadioItem
              v-for="item in provider.models"
              :key="item.id"
              :value="item.id"
            >
              <span class="truncate" :title="item.name">{{ item.name }}</span>
            </DropdownMenuRadioItem>
          </DropdownMenuGroup>
        </template>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <InputGroupButton
        size="sm"
        variant="outline"
        :aria-label="t('思考程度')"
        :title="t('思考程度（需模型支持）')"
        v-bind="{ 'aria-description': currentEffort }"
        :disabled="disabled || refreshing || allowedEfforts?.length === 0"
        class="ai-effort-select min-w-0"
      >
        <span v-if="effort !== 'none'" class="text-muted-foreground">{{ t('思考') }}</span>
        {{ currentEffort }}
        <ChevronDownIcon :size="13" />
      </InputGroupButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" :collision-padding="8" class="qc-menu w-36 max-h-[50vh] overflow-y-auto">
      <DropdownMenuGroup>
        <DropdownMenuLabel>{{ t('思考程度') }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup v-model="effort">
          <DropdownMenuRadioItem
            v-for="item in efforts"
            :key="item.id"
            :value="item.id"
          >
            {{ item.name }}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
