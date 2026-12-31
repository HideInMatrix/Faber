// Run with --stdio to expose qwen_chat to Faber, or pass a prompt to test the Faber client.
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const model = 'qwen3:1.7b'
if (process.argv[2] === '--stdio') {
  const server = new McpServer({ name: 'local-qwen', version: '1.0.0' })
  server.registerTool('qwen_chat', {
    description: 'Ask the local Qwen model a single text question. No file, network search or desktop tools.',
    inputSchema: { prompt: z.string().trim().min(1).max(3000) },
  }, async ({ prompt }, { signal }) => {
    const response = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(55000)]),
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }],
        stream: false, think: false, options: { temperature: 0, num_ctx: 4096, num_predict: 512 } }),
    })
    if (!response.ok) throw new Error('Local Ollama HTTP ' + response.status)
    const { message } = await response.json()
    if (!message?.content?.trim()) throw new Error('Empty Qwen response')
    return { content: [{ type: 'text', text: message.content }] }
  })
  await server.connect(new StdioServerTransport())
} else {
  const { McpConnection } = await import('@micromatrix/plugin-mcp')
  const connection = new McpConnection({
    id: 'local_qwen', name: 'Local Qwen', enabled: true, transport: 'stdio',
    command: process.execPath, args: [fileURLToPath(import.meta.url), '--stdio'],
    envRefs: {}, headers: {}, url: '',
  })
  try {
    const tools = await connection.connect(process.cwd())
    console.log('Faber MCP →', tools.map(t => t.name).join(', '), '→', model)
    const prompt = process.argv.slice(2).join(' ') || '请用中文写一句简短的问候语。'
    const result = await connection.call('qwen_chat', { prompt })
    if (result.isError) throw new Error(result.content[0].text)
    console.log(result.content[0].text)
  } finally { await connection.close() }
}
