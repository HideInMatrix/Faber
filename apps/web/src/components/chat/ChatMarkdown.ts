import { defineComponent, h, type VNodeChild } from 'vue'
import { marked, type Token } from 'marked'

// Only render known elements. Model HTML, URLs and images never become active DOM.
function render(tokens: Token[], depth = 0): VNodeChild[] {
  if (depth > 24) return tokens.map(token => token.raw)
  return tokens.map(token => {
    const children = () => 'tokens' in token && token.tokens ? render(token.tokens, depth + 1) : 'text' in token ? token.text : token.raw
    switch (token.type) {
      case 'space': return null
      case 'paragraph': return h('p', children())
      case 'heading': return h('h' + Math.min(6, token.depth + 2), children())
      case 'strong': case 'em': case 'del': case 'blockquote': return h(token.type, children())
      case 'br': case 'hr': return h(token.type)
      case 'code': return h('pre', h('code', token.text))
      case 'codespan': return h('code', token.text)
      case 'list': return h(token.ordered ? 'ol' : 'ul', render(token.items, depth + 1))
      case 'list_item': return h('li', children())
      case 'table': {
        const cell = (item: { tokens: Token[] }) => render(item.tokens, depth + 1)
        return h('div', { class: 'overflow-x-auto' }, h('table', [
          h('thead', h('tr', token.header.map((item: { tokens: Token[] }) => h('th', cell(item))))),
          h('tbody', token.rows.map((row: { tokens: Token[] }[]) => h('tr', row.map(item => h('td', cell(item)))))),
        ]))
      }
      case 'text': return children()
      default: return token.raw
    }
  })
}

export default defineComponent({
  props: { source: { type: String, required: true } },
  setup(props) {
    return () => {
      try { return h('div', { class: 'chat-markdown' }, render(marked.lexer(props.source, { breaks: true }))) }
      catch { return h('div', { class: 'whitespace-pre-wrap' }, props.source) }
    }
  },
})
