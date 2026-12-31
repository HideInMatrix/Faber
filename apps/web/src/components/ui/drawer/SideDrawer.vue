<script setup lang="ts">
import { inject, onBeforeUnmount, ref, useId, watchEffect } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import { approvalModalActive } from './context'

const props = defineProps<{ title: string; busy?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const closing = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | undefined
const approval = inject(approvalModalActive, ref(false))

watchEffect(() => {
  const dialog = panel.value
  if (!dialog) return
  if (approval.value && dialog.open) dialog.close()
  else if (!approval.value && !dialog.open) dialog.showModal()
}, { flush: 'post' })

function finishDismiss() {
  if (closeTimer !== undefined) clearTimeout(closeTimer)
  closeTimer = undefined
  panel.value?.close()
  emit('close')
}
function dismiss() {
  if (props.busy || closing.value) return
  if (!panel.value?.open || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishDismiss()
    return
  }
  closing.value = true
  closeTimer = setTimeout(finishDismiss, 180)
}
function onAnimationEnd(event: AnimationEvent) {
  if (event.animationName === 'qc-drawer-out' && !event.pseudoElement) finishDismiss()
}
onBeforeUnmount(() => {
  if (closeTimer !== undefined) clearTimeout(closeTimer)
  panel.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="panel"
      class="qc-drawer fixed inset-y-0 right-0 left-auto m-0 h-full max-h-none w-[min(460px,100%)] max-w-none grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden border-0 border-l border-border bg-card p-0 text-foreground shadow-[-12px_0_40px_rgba(0,0,0,0.16)]"
      :class="{ 'is-closing': closing }"
      :aria-labelledby="titleId"
      @cancel.prevent="dismiss"
      @animationend.self="onAnimationEnd"
    >
      <header class="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <h2 :id="titleId" class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ title }}</h2>
        <Button variant="subtle" size="icon" class="size-7 [@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:w-10" :aria-label="t('关闭')" :disabled="busy || closing" @click="dismiss">
          <X :size="15" aria-hidden="true" />
        </Button>
      </header>
      <div class="qc-drawer-body min-h-0 overflow-auto overscroll-contain p-5 [&_[role=alert]]:[overflow-wrap:anywhere] [&_[role=status]]:[overflow-wrap:anywhere] [&_fieldset]:m-0 [&_fieldset]:min-w-0 [&_fieldset]:border-0 [&_fieldset]:p-0">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3.5">
        <slot name="footer" :dismiss="dismiss" :closing="closing" />
      </footer>
    </dialog>
  </Teleport>
</template>
