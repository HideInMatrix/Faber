<script setup lang="ts">
import { computed, type HTMLAttributes } from 'vue'
import {
  SwitchRoot,
  SwitchThumb,
  type SwitchRootProps,
  useForwardPropsEmits,
} from 'reka-ui'
import { cn } from '@/lib/utils'

// Vue's SFC runtime-prop extractor cannot walk Reka UI's flattened declaration
// bundle. Reka props remain type checked and are forwarded as component attrs.
interface Props extends /* @vue-ignore */ SwitchRootProps {
  class?: HTMLAttributes['class']
  title?: string
  'aria-label'?: string
}

const props = defineProps<Props>()
const emits = defineEmits<{ 'update:modelValue': [payload: boolean] }>()

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  return delegated
})

const forwarded = useForwardPropsEmits(delegatedProps, emits)
function defined<T extends object>(value: T) {
  // Reka's forwarding type includes undefined even for omitted optional props.
  // Remove them at runtime rather than weakening exactOptionalPropertyTypes.
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> }
}
</script>

<template>
  <SwitchRoot
    data-slot="switch"
    v-bind="defined(forwarded)"
    :class="cn(
      'peer relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center justify-start gap-0 rounded-full border-0 p-0.5 transition-colors outline-none',
      'data-[state=checked]:bg-primary data-[state=unchecked]:bg-[var(--border-strong)]',
      'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
      'disabled:cursor-not-allowed disabled:opacity-45',
      props.class,
    )"
  >
    <SwitchThumb
      data-slot="switch-thumb"
      class="pointer-events-none block size-4 rounded-full bg-card shadow-xs ring-0 transition-transform duration-150 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
    />
  </SwitchRoot>
</template>
