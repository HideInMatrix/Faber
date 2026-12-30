import type { ChatAttachment } from '@micromatrix/control-plane'
import { maxCharacters, maxImageBytes } from '@micromatrix/control-plane/attachments'

const textSizeError = '附件正文合计最多 16000 个字符，请拆分文件。'
const unreadable = '文件没有可读取的文字。'

async function pdfText(bytes: Uint8Array) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: bytes, useWorkerFetch: false, useWasm: false, disableFontFace: true })
  try {
    const doc = await task.promise
    if (doc.numPages > 200) throw new Error('PDF 最多支持 200 页。')
    let text = ''
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const { items } = await page.getTextContent()
      for (const item of items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ')
        if (text.length > maxCharacters) throw new Error(textSizeError)
      }
      text += '\n'
      page.cleanup()
    }
    return text
  } finally { await task.destroy() }
}

async function officeText(bytes: Uint8Array, ext: string) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const wanted = ext === 'docx' ? /^word\/document\.xml$/ : ext === 'pptx'
    ? /^ppt\/slides\/slide\d+\.xml$/ : /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/
  let total = 0
  const files = unzipSync(bytes, { filter(entry) {
    if (!wanted.test(entry.name)) return false
    total += entry.originalSize
    if (!entry.originalSize || total > 12 * 1024 * 1024) throw new Error('文档过大或无法读取。')
    return true
  } })
  const parse = (path: string) => {
    const xml = strFromU8(files[path]!)
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('附件格式不支持。')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Error(unreadable)
    return doc
  }
  const tags = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS('*', name))
  const runs = (node: Element) => tags(node, 't').map(t => t.textContent).join('')
  const strings = files['xl/sharedStrings.xml'] ? tags(parse('xl/sharedStrings.xml'), 'si').map(runs) : []
  const paths = Object.keys(files).filter(path => path !== 'xl/sharedStrings.xml')
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  let text = ''
  for (const path of paths) {
    const doc = parse(path)
    if (ext === 'xlsx') {
      for (const row of tags(doc, 'row')) {
        for (const cell of tags(row, 'c')) {
          const value = tags(cell, 'v')[0]?.textContent ?? runs(cell)
          text += (cell.getAttribute('t') === 's' ? strings[Number(value)] ?? '' : value) + '\t'
          if (text.length > maxCharacters) throw new Error(textSizeError)
        }
        text += '\n'
      }
    } else text += tags(doc, 'p').map(runs).join('\n')
    text += '\n'
    if (text.length > maxCharacters) throw new Error(textSizeError)
  }
  return text
}

async function imageAttachment(file: File): Promise<ChatAttachment> {
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('附件格式不支持。')
    for (const size of [1600, 1280, 960, 720]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.84).split(',')[1]
      if (data && data.length <= 4 * Math.ceil(maxImageBytes / 3)) return { name: file.name, mimeType: 'image/jpeg', data }
    }
    throw new Error('图片总大小超出限制，请减少图片或降低分辨率。')
  } finally { image.close() }
}

async function videoAttachment(file: File): Promise<ChatAttachment> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(reject, 6000)
      video.onloadeddata = () => { window.clearTimeout(timer); resolve() }
      video.onerror = () => { window.clearTimeout(timer); reject() }
      video.src = url
    })
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    return { name: file.name, kind: 'video', poster: canvas.toDataURL('image/jpeg', 0.78).split(',')[1]! }
  } catch {
    return { name: file.name, kind: 'video' }
  } finally {
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

export async function readChatFile(file: File): Promise<ChatAttachment> {
  if (file.size > 10 * 1024 * 1024) throw new Error('单个文件不能超过 10 MB。')
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!file.size) throw new Error(unreadable)
  if (file.type.startsWith('video/') || /^(mp4|m4v|mov|webm|mkv|avi)$/.test(ext)) return videoAttachment(file)
  if (file.type.startsWith('image/') || /^(png|jpe?g|webp|gif|avif|bmp|heic)$/.test(ext)) {
    return imageAttachment(file).catch(() => ({ name: file.name, kind: 'file' as const }))
  }
  const opaque = { name: file.name, kind: 'file' as const }
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  if (/^(pdf|docx|xlsx|pptx)$/.test(ext)) {
    try { text = ext === 'pdf' ? await pdfText(bytes) : await officeText(bytes, ext) }
    catch (error) {
      if (error instanceof Error && error.message === textSizeError) throw error
      return opaque
    }
  } else {
    try { text = new TextDecoder('utf-8', {fatal: true}).decode(bytes) }
    catch { return opaque }
    if (/[\x00-\x08\x0e-\x1f]/.test(text)) return opaque
  }
  if (!text.trim()) return opaque
  return { name: file.name, text: text.trim() }
}
