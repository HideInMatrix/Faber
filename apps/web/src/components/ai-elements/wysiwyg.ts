import { marked, type Token } from 'marked'

const MENTION_PATTERN = /(^|[\s(（【\[])(@[A-Za-z0-9_\u4e00-\u9fff:-]{1,48})/g
const ZERO_WIDTH = '\u200B'

export function createMentionElement(label: string, canonical?: string, doc: Document = document): HTMLSpanElement {
  const clean = label.replace(/^@/, '')
  const span = doc.createElement('span')
  span.className = 'chat-mention'
  span.setAttribute('contenteditable', 'false')
  span.setAttribute('data-mention', canonical || clean)
  span.textContent = `@${clean}`
  return span
}

function appendTextWithMentions(parent: Node, text: string, doc: Document): void {
  if (!text) return
  if (!text.includes('@')) {
    parent.appendChild(doc.createTextNode(text))
    return
  }
  let lastIndex = 0
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index ?? 0
    const prefix = match[1] ?? ''
    const mention = match[2] ?? ''
    if (start > lastIndex) parent.appendChild(doc.createTextNode(text.slice(lastIndex, start)))
    if (prefix) parent.appendChild(doc.createTextNode(prefix))
    parent.appendChild(createMentionElement(mention, mention.slice(1), doc))
    lastIndex = start + prefix.length + mention.length
  }
  if (lastIndex < text.length) parent.appendChild(doc.createTextNode(text.slice(lastIndex)))
}

function renderTokensToDom(tokens: Token[], parent: Node, doc: Document, depth = 0): void {
  if (depth > 24) {
    for (const token of tokens) parent.appendChild(doc.createTextNode(token.raw))
    return
  }
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        break
      case 'paragraph': {
        const el = doc.createElement('p')
        if ('tokens' in token && token.tokens) renderTokensToDom(token.tokens, el, doc, depth + 1)
        else appendTextWithMentions(el, 'text' in token ? token.text : token.raw, doc)
        parent.appendChild(el)
        break
      }
      case 'heading': {
        const level = Math.min(6, Math.max(3, token.depth + 2))
        const el = doc.createElement(`h${level}`)
        if ('tokens' in token && token.tokens) renderTokensToDom(token.tokens, el, doc, depth + 1)
        else appendTextWithMentions(el, token.text, doc)
        parent.appendChild(el)
        break
      }
      case 'strong':
      case 'em':
      case 'del':
      case 'blockquote': {
        const el = doc.createElement(token.type)
        if ('tokens' in token && token.tokens) renderTokensToDom(token.tokens, el, doc, depth + 1)
        else appendTextWithMentions(el, token.text, doc)
        parent.appendChild(el)
        break
      }
      case 'br':
        parent.appendChild(doc.createElement('br'))
        break
      case 'hr':
        parent.appendChild(doc.createElement('hr'))
        break
      case 'code': {
        const pre = doc.createElement('pre')
        const code = doc.createElement('code')
        code.textContent = token.text
        pre.appendChild(code)
        parent.appendChild(pre)
        break
      }
      case 'codespan': {
        const code = doc.createElement('code')
        code.textContent = token.text
        parent.appendChild(code)
        break
      }
      case 'list': {
        const list = doc.createElement(token.ordered ? 'ol' : 'ul')
        for (const item of token.items) {
          const li = doc.createElement('li')
          renderTokensToDom(item.tokens, li, doc, depth + 1)
          list.appendChild(li)
        }
        parent.appendChild(list)
        break
      }
      case 'text': {
        if ('tokens' in token && token.tokens) renderTokensToDom(token.tokens, parent, doc, depth + 1)
        else appendTextWithMentions(parent, token.text, doc)
        break
      }
      default:
        appendTextWithMentions(parent, token.raw, doc)
    }
  }
}

export function markdownToFragment(markdown: string, doc: Document = document): DocumentFragment {
  const fragment = doc.createDocumentFragment()
  if (!markdown) return fragment
  try {
    const tokens = marked.lexer(markdown, { breaks: true })
    renderTokensToDom(tokens, fragment, doc)
  } catch {
    appendTextWithMentions(fragment, markdown, doc)
  }
  return fragment
}

function serializeInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replaceAll(ZERO_WIDTH, '')
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()
  if (el.hasAttribute('data-mention')) {
    return (el.textContent ?? '').replaceAll(ZERO_WIDTH, '')
  }
  if (tag === 'br') return '\n'
  if (tag === 'hr') return '\n---\n'
  if (tag === 'pre') {
    const content = (el.textContent ?? '').replaceAll(ZERO_WIDTH, '').replace(/\n$/, '')
    return `\`\`\`\n${content}\n\`\`\``
  }
  if (tag === 'code') {
    const content = (el.textContent ?? '').replaceAll(ZERO_WIDTH, '')
    return content ? `\`${content}\`` : ''
  }
  const inner = [...el.childNodes].map(serializeInline).join('')
  if (tag === 'strong' || tag === 'b') return inner ? `**${inner}**` : ''
  if (tag === 'em' || tag === 'i') return inner ? `*${inner}*` : ''
  if (tag === 'del' || tag === 's') return inner ? `~~${inner}~~` : ''
  return inner
}

function serializeBlock(node: Node): string[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replaceAll(ZERO_WIDTH, '')
    return text ? [text] : []
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return []
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()
  if (el.hasAttribute('data-mention')) {
    return [(el.textContent ?? '').replaceAll(ZERO_WIDTH, '')]
  }
  if (tag === 'br') return ['']
  if (tag === 'pre') {
    const content = (el.textContent ?? '').replaceAll(ZERO_WIDTH, '').replace(/\n$/, '')
    return [`\`\`\`\n${content}\n\`\`\``]
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Math.max(1, Number(tag.slice(1)) - 2)
    const inner = [...el.childNodes].map(serializeInline).join('').trim()
    return inner ? [`${'#'.repeat(level)} ${inner}`] : []
  }
  if (tag === 'blockquote') {
    const inner = [...el.childNodes].map(serializeInline).join('')
    return inner.split('\n').map(line => `> ${line}`)
  }
  if (tag === 'ul' || tag === 'ol') {
    const lines: string[] = []
    let index = 1
    for (const child of el.children) {
      if (child.tagName.toLowerCase() !== 'li') continue
      const inner = [...child.childNodes].map(serializeInline).join('').replace(/\n+$/, '')
      lines.push(tag === 'ul' ? `- ${inner}` : `${index}. ${inner}`)
      index += 1
    }
    return lines
  }
  if (tag === 'p' || tag === 'div') {
    const inner = [...el.childNodes].map(serializeInline).join('')
    return [inner]
  }
  return [serializeInline(el)]
}

export function serializeToMarkdown(root: HTMLElement): string {
  const blocks: string[] = []
  let inlineBuffer = ''
  const flushInline = () => {
    if (inlineBuffer) {
      blocks.push(inlineBuffer)
      inlineBuffer = ''
    }
  }
  for (const child of root.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement
      const tag = el.tagName.toLowerCase()
      const isBlock = !el.hasAttribute('data-mention') && /^(p|div|h[1-6]|ul|ol|blockquote|pre|hr)$/.test(tag)
      if (isBlock) {
        flushInline()
        blocks.push(...serializeBlock(child))
        continue
      }
    }
    inlineBuffer += serializeInline(child)
  }
  flushInline()
  return blocks.join('\n').replace(/\u200B/g, '').replace(/\n{3,}/g, '\n\n').trim()
}

function setCaret(node: Node, offset: number): void {
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.setStart(node, offset)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

function closestBlock(node: Node, root: HTMLElement): HTMLElement | null {
  let current: Node | null = node
  while (current && current !== root) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      const tag = (current as HTMLElement).tagName.toLowerCase()
      if (/^(p|div|h[1-6]|li|blockquote|pre)$/.test(tag)) return current as HTMLElement
    }
    current = current.parentNode
  }
  return null
}

function isInsideTag(node: Node, root: HTMLElement, tagName: string): boolean {
  let current: Node | null = node
  while (current && current !== root) {
    if (current.nodeType === Node.ELEMENT_NODE && (current as HTMLElement).tagName.toLowerCase() === tagName) return true
    current = current.parentNode
  }
  return false
}

export function applyInlineMarkdownShortcut(root: HTMLElement): boolean {
  const selection = window.getSelection()
  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) return false
  const range = selection.getRangeAt(0)
  const container = range.startContainer
  if (container.nodeType !== Node.TEXT_NODE || !root.contains(container)) return false
  if (isInsideTag(container, root, 'pre')) return false

  const textNode = container as Text
  const caret = range.startOffset
  const before = textNode.data.slice(0, caret)
  const after = textNode.data.slice(caret)

  // Block-level markdown shortcuts when typing at the beginning of a line.
  const block = closestBlock(textNode, root)
  const atBlockStart = !block || (block.firstChild === textNode && !isInsideTag(textNode, root, 'li') && !isInsideTag(textNode, root, 'code'))
  const atRootStart = root.firstChild === textNode || textNode.previousSibling?.nodeName === 'BR'
  if ((atBlockStart || atRootStart) && !isInsideTag(textNode, root, 'strong') && !isInsideTag(textNode, root, 'em')) {
    const blockMatch = before.match(/^(#{1,3}|[-*]|1\.|>|```)\s$/)
    if (blockMatch) {
      const trigger = blockMatch[1]!
      let replacement: HTMLElement
      let focusTarget: Node
      if (trigger.startsWith('#')) {
        const level = Math.min(6, trigger.length + 2)
        replacement = document.createElement(`h${level}`)
        const t = document.createTextNode(after)
        replacement.appendChild(t)
        focusTarget = t
      } else if (trigger === '-' || trigger === '*') {
        replacement = document.createElement('ul')
        const li = document.createElement('li')
        const t = document.createTextNode(after)
        li.appendChild(t)
        replacement.appendChild(li)
        focusTarget = t
      } else if (trigger === '1.') {
        replacement = document.createElement('ol')
        const li = document.createElement('li')
        const t = document.createTextNode(after)
        li.appendChild(t)
        replacement.appendChild(li)
        focusTarget = t
      } else if (trigger === '>') {
        replacement = document.createElement('blockquote')
        const t = document.createTextNode(after)
        replacement.appendChild(t)
        focusTarget = t
      } else {
        replacement = document.createElement('pre')
        const code = document.createElement('code')
        const t = document.createTextNode(after)
        code.appendChild(t)
        replacement.appendChild(code)
        focusTarget = t
      }
      if (block && block.parentNode) {
        block.parentNode.replaceChild(replacement, block)
      } else {
        const parent = textNode.parentNode!
        parent.replaceChild(replacement, textNode)
      }
      setCaret(focusTarget, 0)
      return true
    }
  }

  // Inline markdown shortcuts when closing a delimiter.
  const rules: { regex: RegExp; tag: 'strong' | 'em' | 'del' | 'code' }[] = [
    { regex: /\*\*([^*\n]+)\*\*$/, tag: 'strong' },
    { regex: /~~([^~\n]+)~~$/, tag: 'del' },
    { regex: /`([^`\n]+)`$/, tag: 'code' },
    { regex: /(?:^|[^*])\*([^*\n]+)\*$/, tag: 'em' },
  ]
  for (const rule of rules) {
    if (rule.tag === 'code' && isInsideTag(textNode, root, 'code')) continue
    const match = before.match(rule.regex)
    if (!match) continue
    const inner = match[1]
    if (!inner) continue
    const rawMatch = rule.tag === 'em' && match[0].startsWith('*') === false ? match[0].slice(1) : match[0]
    const startIdx = before.length - rawMatch.length
    const prefix = before.slice(0, startIdx)
    const formatted = document.createElement(rule.tag)
    formatted.textContent = inner
    const trailing = document.createTextNode(after || ZERO_WIDTH)
    const parent = textNode.parentNode!
    if (prefix) parent.insertBefore(document.createTextNode(prefix), textNode)
    parent.insertBefore(formatted, textNode)
    parent.insertBefore(trailing, textNode)
    parent.removeChild(textNode)
    setCaret(trailing, after ? 0 : 1)
    return true
  }
  return false
}

export function wrapSelectionInTag(root: HTMLElement, tag: 'strong' | 'em' | 'code'): boolean {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return false
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false
  const el = document.createElement(tag)
  if (range.collapsed) {
    el.textContent = ZERO_WIDTH
    range.insertNode(el)
    setCaret(el.firstChild!, 1)
  } else {
    el.appendChild(range.extractContents())
    range.insertNode(el)
    const trailing = document.createTextNode(ZERO_WIDTH)
    el.parentNode?.insertBefore(trailing, el.nextSibling)
    setCaret(trailing, 1)
  }
  return true
}
