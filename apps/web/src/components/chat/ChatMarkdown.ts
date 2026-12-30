import { defineComponent, h, type PropType, type VNodeChild } from 'vue'
import { marked, type Token } from 'marked'
import { messageMedia, mediaElement } from '@/lib/message-media'
import MessageMedia from '../ai-elements/MessageMedia.vue'
import MessageArtifact from '../ai-elements/MessageArtifact.vue'
import { MENTION_PATTERN } from '../ai-elements/wysiwyg'

type MentionLabels = ReadonlyMap<string, string>
const defaultLabels: MentionLabels = new Map()

function renderInlineText(text: string, labels: MentionLabels | undefined): VNodeChild[] {
  if (!labels || !text.includes('@')) return [text]
  const nodes: VNodeChild[] = []
  let lastIndex = 0
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index ?? 0
    const prefix = match[1] ?? ''
    const mention = match[2] ?? ''
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start))
    if (prefix) nodes.push(prefix)
    nodes.push(h('span', { class: 'chat-mention' }, labels.get(mention) ?? mention))
    lastIndex = start + prefix.length + mention.length
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes.length ? nodes : [text]
}

// Only completed assistant messages can create media or sandboxed previews.
function richToken(token: Token) {
  if (token.type === 'code') return h(MessageArtifact, { source: token.text, info: token.lang ?? '' })
  if (token.type === 'image' || token.type === 'link') {
    const media = messageMedia(token.href, token.text, token.type === 'image' ? 'image' : undefined)
    if (media) return h(MessageMedia, { media })
  }
  // Marked can split a paired <video>/<audio> into several inline tokens.
  if (token.type === 'paragraph' || token.type === 'html') {
    const media = mediaElement(token.raw)
    if (media) return h(MessageMedia, { media })
    if (token.type === 'html' && token.block) return h(MessageArtifact, { source: token.raw, info: 'html' })
  }
}

function render(tokens: Token[], labels: MentionLabels | undefined, rich: boolean, depth = 0): VNodeChild[] {
  if (depth > 24) return tokens.map(token => token.raw)
  return tokens.flatMap<VNodeChild>(token => {
    const special = rich && richToken(token)
    if (special) return special
    const children = (): VNodeChild[] =>
      'tokens' in token && token.tokens
        ? render(token.tokens, labels, rich, depth + 1)
        : renderInlineText('text' in token ? token.text : token.raw, labels)
    switch (token.type) {
      case 'space': return []
      case 'paragraph': return [h('p', children())]
      case 'heading': return [h('h' + Math.min(6, token.depth + 2), children())]
      case 'strong': case 'em': case 'del': case 'blockquote': return [h(token.type, children())]
      case 'br': case 'hr': return [h(token.type)]
      case 'code': return [h('pre', h('code', token.text))]
      case 'codespan': return [h('code', token.text)]
      case 'list': return [h(token.ordered ? 'ol' : 'ul', render(token.items, labels, rich, depth + 1))]
      case 'list_item': return [h('li', children())]
      case 'table': {
        const cell = (item: { tokens: Token[] }) => render(item.tokens, labels, rich, depth + 1)
        return [h('div', { class: 'overflow-x-auto' }, h('table', [
          h('thead', h('tr', token.header.map((item: { tokens: Token[] }) => h('th', cell(item))))),
          h('tbody', token.rows.map((row: { tokens: Token[] }[]) => h('tr', row.map(item => h('td', cell(item)))))),
        ]))]
      }
      case 'text': return children()
      default: return renderInlineText(token.raw, labels)
    }
  })
}

export default defineComponent({
  props: {
    source: { type: String, required: true },
    rich: Boolean,
    mentionLabels: Map as PropType<MentionLabels | undefined>,
    highlightMentions: { type: Boolean, default: true },
  },
  setup(props) {
    return () => {
      try {
        return h('div', { class: 'chat-markdown' }, render(marked.lexer(props.source, { breaks: true }), props.highlightMentions ? props.mentionLabels ?? defaultLabels : undefined, props.rich))
      } catch {
        return h('div', { class: 'whitespace-pre-wrap' }, props.source)
      }
    }
  },
})
