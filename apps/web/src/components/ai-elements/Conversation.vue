<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { ArrowDown } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'

const viewport = ref<HTMLElement | null>(null)
const follow = ref(true)

function updateFollow() {
  const el = viewport.value
  if (!el) return
  follow.value = el.scrollHeight - el.clientHeight - el.scrollTop < 80
}

async function scrollToBottom(force = false) {
  if (force) follow.value = true
  await nextTick()
  const el = viewport.value
  if (el && follow.value) el.scrollTop = el.scrollHeight
}

defineExpose({ scrollToBottom })
</script>

<template>
  <div class="relative min-h-0 flex-1 overflow-hidden">
    <div ref="viewport" class="ai-conversation-scroll" @scroll="updateFollow">
      <div class="ai-conversation-inner">
        <slot />
      </div>
    </div>
    <Transition name="ai-scroll-btn">
      <Button
        v-if="!follow"
        type="button"
        variant="outline"
        size="icon"
        class="ai-scroll-button"
        :aria-label="t('滚动到底部')"
        :title="t('滚动到底部')"
        @click="scrollToBottom(true)"
      >
        <ArrowDown :size="16" />
      </Button>
    </Transition>
  </div>
</template>

<style scoped>
.ai-conversation-scroll {
  height: 100%;
  overflow: auto;
  padding-bottom: 12px;
}
.ai-conversation-inner {
  width: min(780px, 100% - var(--qc-gutter) * 2);
  min-height: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}
.ai-scroll-button {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
  background: oklch(var(--background));
}
.ai-scroll-btn-enter-active,
.ai-scroll-btn-leave-active {
  transition: opacity 140ms ease, transform 140ms ease;
}
.ai-scroll-btn-enter-from,
.ai-scroll-btn-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}
</style>
