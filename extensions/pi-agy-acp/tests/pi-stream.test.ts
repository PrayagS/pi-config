import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { it } from 'node:test'
import type { GenerateOptions, StreamChunk } from '../src/protocol.ts'

// Pi supplies @earendil-works/pi-ai in production; this test runs standalone with
// minimal stand-ins for the helpers streamPi uses.
const piAi = `
const text = (c) => typeof c === 'string' ? c : c.map((b) => b.text ?? '').join('')
export const getSystemMessageText = (m) => text(m.content)
export const renderSystemMessageUpdate = (m) => text(m.content)
export const getCurrentSystemPrompt = (ms) => ms.filter((m) => m.role === 'system').map((m) => text(m.content)).join('\\n\\n')
export const getCurrentTools = (ms) => ms.filter((m) => m.role === 'system').flatMap((m) => m.toolsAdded ?? [])
export const calculateCost = (_model, usage) => usage.cost
export class ToolCallArgumentsStream {}
export function createAssistantMessageEventStream() {
  const events = []
  let done
  const ended = new Promise((resolve) => { done = resolve })
  return { push: (e) => events.push(e), end: () => done(events), ended }
}
`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== '@earendil-works/pi-ai') return nextResolve(specifier, context)
    return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(piAi)}` }
  },
})
const { streamPi } = await import('../src/pi-stream.ts').finally(() => hooks.deregister())

const model = { id: 'gemini-4-neon', api: 'antigravity-acp', provider: 'antigravity-acp' }
const tool = { name: 'read', description: 'Read a file', parameters: { type: 'object' } }

async function capture(
  systemPrompt: string,
  chunks: StreamChunk[] = [{ type: 'finish', reason: { kind: 'stop' } }],
  extra: Record<string, unknown> = {},
) {
  let request: GenerateOptions | undefined
  const runtime = {
    async *stream(options: GenerateOptions) {
      request = options
      yield* chunks
    },
  }
  const context = {
    messages: [
      { role: 'system', content: systemPrompt, toolsAdded: [tool], timestamp: 1 },
      { role: 'user', content: 'hello', timestamp: 2 },
    ],
  }
  // @ts-expect-error minimal stand-ins for Pi model and transcript objects
  const stream = streamPi(runtime, model, context, { sessionId: 'pi-session', ...extra })
  // @ts-expect-error test stream stand-in
  await stream.ended
  assert.ok(request)
  return request
}

it('runs Pi compaction and branch summaries as tool-less ephemeral requests', async () => {
  const summary = await capture('You are a context summarization assistant. Your task is to read a conversation.')
  assert.equal(summary.sessionId, undefined, 'summary must not reuse or create a persistent agy session')
  assert.deepEqual(summary.tools, [])
  assert.match(summary.system ?? '', /Do not call tools/)

  const chat = await capture('You are pi, a coding agent.')
  assert.equal(chat.sessionId, 'pi-session')
  assert.deepEqual(chat.tools?.map((t) => t.name), ['read'])
  assert.equal(chat.system, undefined)
})

it('reports prompt tokens scaled out of window occupancy as separate usage', async () => {
  const recorded: unknown[] = []
  await capture('You are pi, a coding agent.', [
    {
      type: 'usage',
      usage: {
        inputTokens: 1_000,
        outputTokens: 50,
        cacheReadTokens: 9_000,
        totalTokens: 10_000,
        omittedPromptTokens: { inputTokens: 2_000, cacheReadTokens: 18_000, cacheWriteTokens: 0 },
      },
    },
    { type: 'finish', reason: { kind: 'stop' } },
  ], { onOmittedUsage: (usage: unknown) => recorded.push(usage) })
  assert.equal(recorded.length, 1)
  assert.deepEqual(
    { ...(recorded[0] as Record<string, unknown>), cost: undefined },
    { input: 2_000, output: 0, cacheRead: 18_000, cacheWrite: 0, totalTokens: 20_000, cost: undefined },
  )

  const none: unknown[] = []
  await capture('You are pi, a coding agent.', [
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ], { onOmittedUsage: (usage: unknown) => none.push(usage) })
  assert.equal(none.length, 0)
})
