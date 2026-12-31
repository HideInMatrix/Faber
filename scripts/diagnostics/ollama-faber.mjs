// Run after npm run typecheck and ollama pull qwen3:1.7b.
// The only available tool reads a disposable file. No tunnel or desktop access.
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createProtocolServer } from '@micromatrix/mcp-server'
import { PluginRegistry } from '@micromatrix/plugin-kit'
import { createWorkspacePlugin } from '@micromatrix/plugin-workspace'

const model = process.argv[2] ?? 'qwen3:1.7b'
const messages = [{ role: 'user', content: '请调用 read 工具读取 check.txt。根据工具返回的内容，只回答文件中的六位数字。' }]
async function chat(tools) {
  const response = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ model, messages, tools, stream: false, think: false,
      options: { temperature: 0, num_ctx: 4096, num_predict: 180 } }),
  })
  const data = await response.json()
  if (!response.ok || !data.message) throw new Error(data.error ?? response.statusText)
  console.log(model, data.eval_count, 'tokens', Math.round(data.total_duration / 1e6), 'ms')
  return data.message
}

const workspace = await mkdtemp(join(tmpdir(), 'faber-qwen-'))
const registry = new PluginRegistry({ workspace, logger: console })
const client = new Client({ name: 'faber-local-check', version: '1' })
const server = createProtocolServer(registry)
try {
  const code = String(randomInt(100000, 1000000))
  await writeFile(join(workspace, 'check.txt'), code)
  const plugin = createWorkspacePlugin()
  registry.register({ ...plugin, createTools: ctx => plugin.createTools(ctx).filter(tool => tool.name === 'read') })
  const [local, remote] = InMemoryTransport.createLinkedPair()
  await server.connect(remote)
  await client.connect(local)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), ['read'])
  const request = await chat(tools.map(({ name, description, inputSchema }) =>
    ({ type: 'function', function: { name, description, parameters: inputSchema } })))
  const calls = request.tool_calls ?? []
  assert.equal(calls.length, 1, 'Expected one tool request')
  const call = calls[0].function
  assert.equal(call.name, 'read')
  assert.equal(call.arguments.path, 'check.txt')
  const result = await client.callTool({ name: call.name, arguments: { path: call.arguments.path } })
  assert.ok(!result.isError && result.content[0].text.trim() === code)
  console.log('Faber MCP read(check.txt) →', code)
  messages.push(request, { role: 'tool', tool_name: call.name, content: result.content[0].text })
  const answer = await chat()
  console.log('Qwen →', answer.content.trim())
  assert.equal(answer.content.trim(), code)
  console.log('PASS')
} finally {
  await Promise.allSettled([client.close(), server.close(), registry.dispose()])
  await rm(workspace, { recursive: true, force: true })
}
