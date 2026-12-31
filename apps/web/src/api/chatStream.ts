import type { ChatEvent, ChatInput } from '@micromatrix/control-plane'

const idle = Symbol('idle')
const maxRetries = 5

// Keep the previous connection alive until the daemon attaches the new reader.
// Closing it first would cancel the model and any in-flight tools.
async function waitForData<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(idle), ms)
    })])
  } finally {
    window.clearTimeout(timer)
  }
}

export async function streamChat(url: string, input: ChatInput, onEvent: (event: ChatEvent) => void) {
  const key = crypto.randomUUID()
  const controller = new AbortController()
  let received = 0
  let retries = 0
  let attempt = 0
  try {
    for (;;) {
      if (retries) await new Promise(resolve => window.setTimeout(resolve, retries * 1000))
      const resume = retries > 0
      try {
        const response = await waitForData(fetch(url + (!resume && input.originals ? '/chat-upload' : ''), {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(resume
            ? { method: 'chat_resume', args: [key, received, ++attempt] }
            : { method: 'chat_stream', args: [input, key] }),
          signal: controller.signal,
        }).catch(error => { throw resume ? idle : error }), resume ? 15_000 : 90_000)
        if (!response.ok) {
          if (resume) { await response.body?.cancel(); throw idle }
          throw new Error((await response.json()).error)
        }
        if (!response.body) throw new Error('模型响应中断')
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { done, value } = await waitForData(reader.read(), 90_000)
          if (done) throw new Error('模型响应中断')
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop()!
          for (const line of lines) {
            const event = JSON.parse(line) as ChatEvent
            retries = 0
            if (event.type === 'heartbeat') continue
            received++
            onEvent(event)
            if (event.type === 'finish') return
          }
        }
      } catch (error) {
        if (error !== idle) throw error
        if (retries === maxRetries) throw new Error('本机对话连接重试 5 次后仍未恢复，请检查历史对话。')
        retries++
      }
    }
  } finally {
    controller.abort()
  }
}
