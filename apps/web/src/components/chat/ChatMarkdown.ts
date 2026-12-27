import { defineComponent, h, type VNodeChild } from 'vue'
import { marked, type Token } from 'marked'

const MENTION_PATTERN = /(^|[\s(（【\[])(@[A-Za-z0-9_\u4e00-\u9fff:-]{1,48})/g

function renderInlineText(text: string, highlightMentions: boolean): VNodeChild[] {
  if (!highlightMentions || !text.includes('@')) return [text]
  const nodes: VNodeChild[] = []
  let lastIndex = 0
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index ?? 0
    const prefix = match[1] ?? ''
    const mention = match[2] ?? ''
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start))
    if (prefix) nodes.push(prefix)
    nodes.push(h('span', { class: 'chat-mention' }, mention))
    lastIndex = start + prefix.length + mention.length
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes.length ? nodes : [text]
}

// Only render known elements. Model HTML, URLs and images never become active DOM.
function render(tokens: Token[], highlightMentions: boolean, depth = 0): VNodeChild[] {
  if (depth > 24) return tokens.map(token => token.raw)
  return tokens.flatMap<VNodeChild>(token => {
    const children = (): VNodeChild[] =>
      'tokens' in token && token.tokens
        ? render(token.tokens, highlightMentions, depth + 1)
        : renderInlineText('text' in token ? token.text : token.raw, highlightMentions)
    switch (token.type) {
      case 'space': return []
      case 'paragraph': return [h('p', children())]
      case 'heading': return [h('h' + Math.min(6, token.depth + 2), children())]
      case 'strong': case 'em': case 'del': case 'blockquote': return [h(token.type, children())]
      case 'br': case 'hr': return [h(token.type)]
      case 'code': return [h('pre', h('code', token.text))]
      case 'codespan': return [h('code', token.text)]
      case 'list': return [h(token.ordered ? 'ol' : 'ul', render(token.items, highlightMentions, depth + 1))]
      case 'list_item': return [h('li', children())]
      case 'table': {
        const cell = (item: { tokens: Token[] }) => render(item.tokens, highlightMentions, depth + 1)
        return [h('div', { class: 'overflow-x-auto' }, h('table', [
          h('thead', h('tr', token.header.map((item: { tokens: Token[] }) => h('th', cell(item))))),
          h('tbody', token.rows.map((row: { tokens: Token[] }[]) => h('tr', row.map(item => h('td', cell(item)))))),
        ]))]
      }
      case 'text': return children()
      default: return renderInlineText(token.raw, highlightMentions)
    }
  })
}

export default defineComponent({
  props: {
    source: { type: String, required: true },
    highlightMentions: { type: Boolean, default: true },
  },
  setup(props) {
    return () => {
      try {
        return h('div', { class: 'chat-markdown' }, render(marked.lexer(props.source, { breaks: true }), props.highlightMentions))
      } catch {
        return h('div', { class: 'whitespace-pre-wrap' }, props.source)
      }
    }
  },
})
