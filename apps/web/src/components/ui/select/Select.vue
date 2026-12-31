<script setup lang="ts" generic="T extends string">
import { computed, onMounted, ref, shallowRef, type HTMLAttributes } from 'vue'
import { Check, ChevronDown } from '@lucide/vue'
import {
  SelectContent, SelectIcon, SelectItem, SelectItemIndicator, SelectItemText,
  SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectViewport,
} from 'reka-ui'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })
interface Props extends /* @vue-ignore */ HTMLAttributes {
  modelValue: T | undefined
  options: readonly { value: NoInfer<T>; label: string }[]
  disabled?: boolean | undefined
  compact?: boolean
  class?: HTMLAttributes['class']
}
const props = defineProps<Props>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const value = computed<string>({
  get: () => props.modelValue ?? '',
  set(next) {
    const option = props.options.find(item => item.value === next)
    if (option) emit('update:modelValue', option.value)
  },
})
const selected = computed(() => props.options.find(option => option.value === props.modelValue))
const trigger = ref<{ $el: HTMLElement }>()
const portal = shallowRef<HTMLElement | string>('body')
onMounted(() => {
  // A modal dialog makes content portalled outside it inert.
  portal.value = trigger.value?.$el.closest('dialog') ?? 'body'
})
</script>

<template>
  <SelectRoot v-model="value" :disabled="!!disabled">
    <SelectTrigger
      ref="trigger"
      v-bind="$attrs"
      data-slot="select-trigger"
      :class="cn(
        'flex h-9 w-full min-w-0 cursor-pointer items-center rounded-[10px] border border-border bg-secondary font-normal leading-none text-foreground transition-colors',
        'focus:border-border-strong focus:bg-card focus:outline-none',
        'disabled:cursor-not-allowed disabled:opacity-55',
        compact ? 'justify-center px-1 text-xs' : 'justify-between gap-2 px-3 text-sm',
        props.class,
      )"
    >
      <SelectValue class="inline-flex min-w-0 items-center truncate leading-none"><slot>{{ selected?.label }}</slot></SelectValue>
      <SelectIcon v-if="!compact" as-child><ChevronDown class="size-3.5 shrink-0 opacity-60" /></SelectIcon>
    </SelectTrigger>
    <SelectPortal :to="portal">
      <SelectContent
        data-slot="select-content"
        position="popper" align="start" :side-offset="4" :collision-padding="8"
        class="z-40 min-w-40 overflow-hidden rounded-xl border border-border bg-card p-1 text-sm font-normal text-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12)]"
        style="min-width: var(--reka-select-trigger-width); max-width: var(--reka-select-content-available-width)"
      >
        <SelectViewport style="max-height: min(18rem, calc(var(--reka-select-content-available-height) - 8px))">
          <SelectItem
            v-for="option in options" :key="option.value" :value="option.value"
            data-slot="select-item"
            class="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-2.5 pr-8 text-[13px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-accent"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
            <SelectItemIndicator class="absolute right-2 flex"><Check class="size-3.5" /></SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
