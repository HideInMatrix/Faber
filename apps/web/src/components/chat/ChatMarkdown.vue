<script setup lang="ts">
import { computed, defineComponent, h, markRaw } from 'vue'
import { isTauri, invoke } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import {
  Markdown,
  type ComarkPlugin,
  type DownloadEvent,
  type Node as MarkdownNode,
} from 'vue-stream-markdown'
import { darkAppearance } from '@/composables/useAppearance'
import { dateLocale, t } from '@/composables/useLocale'
import { MENTION_PATTERN } from '../ai-elements/wysiwyg'
import SafeChartPreview from './SafeChartPreview.vue'
import SafeHtmlPreview from './SafeHtmlPreview.vue'

const props = withDefaults(defineProps<{
  source: string
  streaming?: boolean
  mentionLabels?: ReadonlyMap<string, string> | undefined
  highlightMentions?: boolean
}>(), {
  streaming: false,
  highlightMentions: true,
})

const SKIP_TAGS = new Set(['a', 'code', 'pre', 'math', 'chat-mention'])

function splitMentions(text: string): MarkdownNode[] | undefined {
  if (!text.includes('@')) return undefined
  const parts: MarkdownNode[] = []
  let lastIndex = 0
  let matched = false
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index ?? 0
    const prefix = match[1] ?? ''
    const mention = match[2] ?? ''
    if (!mention) continue
    matched = true
    if (start > lastIndex) parts.push(text.slice(lastIndex, start))
    if (prefix) parts.push(prefix)
    parts.push(['chat-mention', { mention }])
    lastIndex = start + prefix.length + mention.length
  }
  if (!matched) return undefined
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  return parts
}

function transformElement(node: MarkdownNode, depth: number): void {
  if (depth > 24 || !Array.isArray(node) || node[0] === null || SKIP_TAGS.has(node[0].toLowerCase())) return
  for (let c = 2; c < node.length; c++) {
    const child = node[c]
    if (typeof child === 'string') {
      const replaced = splitMentions(child)
      if (replaced) {
        node.splice(c, 1, ...replaced)
        c += replaced.length - 1
      }
    } else if (Array.isArray(child)) {
      transformElement(child, depth + 1)
    }
  }
}

function transformMentionNodes(nodes: MarkdownNode[], depth = 0): void {
  if (depth > 24) return
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (typeof node === 'string') {
      const replaced = splitMentions(node)
      if (replaced) {
        nodes.splice(i, 1, ...replaced)
        i += replaced.length - 1
      }
    } else if (node !== undefined) {
      transformElement(node, depth + 1)
    }
  }
}

const mentionPlugin: ComarkPlugin = {
  name: 'faber-mentions',
  post(state) {
    if (!props.highlightMentions) return
    transformMentionNodes(state.tree.nodes)
  },
}

const MentionChip = markRaw(defineComponent({
  name: 'ChatMentionChip',
  inheritAttrs: false,
  props: {
    mention: { type: String, required: true },
  },
  setup(chipProps) {
    return () => h('span', { class: 'chat-mention' }, props.mentionLabels?.get(chipProps.mention) ?? chipProps.mention)
  },
}))

const parserOptions = { plugins: [mentionPlugin] }
const markdownComponents = { 'chat-mention': MentionChip }
const previewers = {
  html: { sandbox: '' },
  components: {
    html: markRaw(SafeHtmlPreview),
    chart: markRaw(SafeChartPreview),
  },
}
const codeOptions = {
  variant: 'classic' as const,
  stickyHeader: false,
  maxHeight: '60vh',
  lineNumbers: false,
}
const imageOptions = { referrerPolicy: 'no-referrer' as const }
const hardenOptions = { allowDataImages: true }

const locale = computed(() => dateLocale.value)

function handleCopied(): void {
  toast.success(t('已复制'))
}

async function handleBeforeDownload(event: DownloadEvent): Promise<boolean> {
  if (!isTauri() || event.type === 'image') return true
  const name = event.type === 'table'
    ? 'table.csv'
    : event.type === 'mermaid'
      ? 'diagram.mmd'
      : 'message.txt'
  try {
    const saved = await invoke<boolean>('save_chat_artifact', { name, content: event.content })
    if (saved) toast.success(t('文件已保存'))
  } catch {
    toast.error(t('文件保存失败'))
  }
  return false
}
</script>

<template>
  <Markdown
    class="chat-markdown"
    :content="source"
    :mode="streaming ? 'streaming' : 'static'"
    :locale="locale"
    :is-dark="darkAppearance"
    :components="markdownComponents"
    :parser-options="parserOptions"
    :previewers="previewers"
    :code-options="codeOptions"
    :image-options="imageOptions"
    :harden-options="hardenOptions"
    :before-download="handleBeforeDownload"
    @copied="handleCopied"
  />
</template>
