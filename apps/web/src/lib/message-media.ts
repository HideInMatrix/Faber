export type MediaKind = 'image' | 'audio' | 'video'
export interface MessageMedia {
  kind: MediaKind
  src: string
  name: string
  host?: string
}

function extension(path: string): MediaKind | undefined {
  if (/\.(png|jpe?g|gif|webp|avif)$/i.test(path)) return 'image'
  if (/\.(mp4|webm|ogv|mov)$/i.test(path)) return 'video'
  if (/\.(mp3|wav|ogg|oga|m4a|aac|flac)$/i.test(path)) return 'audio'
}

export function messageMedia(src: string, name: string, hint?: MediaKind): MessageMedia | undefined {
  if (src.startsWith('data:')) {
    if (src.length > 8 * 1024 * 1024) return
    const match = /^data:(image\/(?:png|jpeg|gif|webp|avif)|audio\/(?:mpeg|wav|ogg|mp4|webm|aac|flac)|video\/(?:mp4|webm|ogg));base64,[a-zA-Z\d+/]+=*$/.exec(src)
    if (!match) return
    const kind = match[1]!.split('/')[0] as MediaKind
    if (hint && hint !== kind) return
    return { kind, src, name }
  }
  if (src.length > 4096 || !/^https:\/\//i.test(src)) return
  let url: URL
  try { url = new URL(src) } catch { return }
  // Do not allow local files, credentials, IP literals or local hostnames.
  const host = url.hostname.replace(/\.$/, '')
  if (url.username || url.password || !host.includes('.') || /(?:\.\d+|\.(?:local|localhost|internal|lan))$/i.test(host)) return
  const kind = extension(url.pathname) ?? hint
  if (kind) return { kind, src: url.href, name, host: url.host }
}

// Parse only a standalone media element in an inert template. Never mount
// model markup, event handlers, autoplay, poster or arbitrary attributes.
export function mediaElement(raw: string): MessageMedia | undefined {
  if (!/^\s*<(?:img|video|audio)\b/i.test(raw) || raw.length > 8 * 1024 * 1024) return
  if (/^\s*<(?:video|audio)\b/i.test(raw) && !/(?:<\/(?:video|audio)>|\/>)\s*$/i.test(raw)) return
  const template = document.createElement('template')
  template.innerHTML = raw.trim()
  const element = template.content.firstElementChild
  if (!element || template.content.childNodes.length !== 1) return
  const kind = element.localName === 'img' ? 'image' : element.localName
  if (kind !== 'audio' && kind !== 'image' && kind !== 'video') return
  return messageMedia(element.getAttribute('src') ?? element.querySelector('source')?.getAttribute('src') ?? '',
    element.getAttribute('alt') ?? element.getAttribute('title') ?? '', kind)
}
