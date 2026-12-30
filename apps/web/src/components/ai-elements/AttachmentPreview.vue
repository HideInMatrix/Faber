<script setup lang="ts">
import { computed } from 'vue'
import { File, Play, Video } from '@lucide/vue'
import type { ChatAttachment } from '@micromatrix/control-plane'
import MessageMedia from './MessageMedia.vue'

const props = defineProps<{ file: ChatAttachment; compact?: boolean }>()
const preview = computed(() => {
  const file = props.file
  if ('data' in file) return `data:${file.mimeType};base64,${file.data}`
  if ('poster' in file && file.poster) return 'data:image/jpeg;base64,' + file.poster
  return undefined
})
</script>

<template>
  <span v-if="preview" class="relative inline-flex min-w-0" :title="file.name">
    <img v-if="compact" :src="preview" :alt="file.name"
      class="size-16 rounded-lg border border-border bg-muted object-contain" />
    <MessageMedia v-else :media="{ kind: 'image', name: file.name, src: preview }" />
    <span v-if="'kind' in file && file.kind === 'video'" class="pointer-events-none absolute inset-0 grid place-items-center">
      <Play class="size-6 rounded-full bg-black/65 fill-white p-1.5 text-white" />
    </span>
  </span>
  <span v-else class="inline-flex min-w-0 items-center gap-1.5">
    <Video v-if="'kind' in file && file.kind === 'video'" :size="15" class="shrink-0" />
    <File v-else :size="15" class="shrink-0" />
    <span class="max-w-44 truncate" :title="file.name">{{ file.name }}</span>
  </span>
</template>
