import DOMPurify from 'dompurify'

const allowed = 'div span header main footer section article aside nav h1 h2 h3 h4 h5 h6 p b i em strong blockquote ol ul li dl dt dd pre code br hr table caption thead tbody tfoot tr th td details summary small mark figure figcaption time style'.split(' ')
const policy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"

export function staticPreview(source: string) {
  // Parse outside the live document. Allow only static layout and styling,
  // with a second, independent network and script boundary in the frame.
  const template = document.createElement('template')
  template.innerHTML = source
  const html = DOMPurify.sanitize(template.content, {
    ALLOWED_TAGS: allowed, ALLOWED_ATTR: ['class', 'id', 'style', 'colspan', 'rowspan', 'dir', 'lang', 'open'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  })
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>body{font:16px system-ui;overflow-wrap:anywhere;margin:16px}</style>${html}`
}

export function downloadName(info: string) {
  const language = info.split(/\s/)[0]!.toLowerCase()
  const requested = info.match(/\b(?:file|name|filename)\s*=\s*["']?([\p{L}\d_-][\p{L}\d_.-]{0,79})/u)?.[1]
  if (requested && /\.(txt|json|md|diff|patch|log|css|yaml|yml|csv)$/i.test(requested)) return requested
  if (language === 'chart') return 'chart.json'
  if (/^(md|json|diff|patch|css|yaml|yml|csv)$/.test(language)) return 'message.' + language
  // Keep executable content (including HTML) inert after download.
  return /^(html|js|ts|py|sh|sql)$/.test(language) ? 'message.' + language + '.txt' : 'message.txt'
}

export function parseChart(source: string) {
  if (source.length > 128_000) return
  try {
    const { type, data, ...rest } = JSON.parse(source)
    if (type !== 'bar' && type !== 'line' && type !== 'doughnut' && type !== 'pie') return
    const { labels, datasets } = data ?? rest
    const valid = (label: unknown) => typeof label === 'string' && label.length <= 100
    if (!Array.isArray(labels) || !labels.length || labels.length > 500 || !labels.every(valid)
        || !Array.isArray(datasets) || !datasets.length || datasets.length > 12) return
    const series: { label: string; data: number[] }[] = []
    for (const item of datasets) {
      if (!Array.isArray(item.data) || item.data.length !== labels.length || !item.data.every(Number.isFinite)) return
      series.push({ label: valid(item.label) ? item.label : String(series.length + 1), data: item.data })
    }
    // Never forward provider-defined options, plugins or callbacks.
    return { type: type as 'bar' | 'line' | 'doughnut' | 'pie', data: { labels: labels as string[], datasets: series } }
  } catch { return }
}
