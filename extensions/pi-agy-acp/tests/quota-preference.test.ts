import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { it } from 'node:test'
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent'
import { SETTINGS_FILE } from '../src/config.ts'
import type { CommandOutput } from '../src/preflight.ts'

it('only checks quota manually or automatically when opted in', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-agy-quota-preference-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, SETTINGS_FILE), JSON.stringify({
    command: process.execPath,
    home: join(dir, 'state'),
  }))

  // Pi supplies these dependencies in production; the hook test runs standalone.
  const modules: Record<string, string> = {
    '@earendil-works/pi-coding-agent': `export const getAgentDir = () => ${JSON.stringify(dir)}; export let BorderedLoader, generateUnifiedPatch;`,
    '@earendil-works/pi-ai': 'export let createAssistantMessageEventStream, calculateCost, getCurrentSystemPrompt, getCurrentTools, getSystemMessageText, renderSystemMessageUpdate, ToolCallArgumentsStream;',
    '@earendil-works/pi-tui': 'export let Text;',
  }
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const source = modules[specifier]
      if (source === undefined) return nextResolve(specifier, context)
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` }
    },
  })
  const { default: extension } = await import('../index.ts').finally(() => hooks.deregister())

  type EventHandler = (event: unknown, ctx: ExtensionCommandContext) => unknown
  const events = new Map<string, EventHandler>()
  let handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> = async () => {
    assert.fail('command not registered')
  }
  let complete: (prefix: string) => Array<{ value: string }> | null = () => {
    assert.fail('command completions not registered')
  }
  const pi = {
    on: (event: string, callback: EventHandler) => events.set(event, callback),
    registerCommand: (_name: string, command: { handler: typeof handler; getArgumentCompletions: typeof complete }) => {
      handler = command.handler
      complete = command.getArgumentCompletions
    },
    registerEntryRenderer: () => {},
    registerProvider: () => {},
  } as unknown as ExtensionAPI
  const notices: string[] = []
  const statuses: Array<string | undefined> = []
  const ctx = {
    hasUI: true,
    ui: {
      notify: (message: string) => notices.push(message),
      setStatus: (_key: string, value?: string) => statuses.push(value),
    },
    model: { provider: 'antigravity-acp', id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
    sessionManager: { getSessionId: () => 'pi-session' },
    isIdle: () => true,
  } as unknown as ExtensionCommandContext
  const usage: CommandOutput = {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({ command: { data: { groups: [{
      name: 'Gemini 3.1 Pro',
      buckets: [{ id: 'weekly', window: 'weekly', remaining_fraction: 0.04 }],
    }] } } }),
  }
  let now = 0
  let reads = 0
  let pending: Promise<CommandOutput> | undefined
  extension(pi, {
    quotaNow: () => now,
    runCommand: async (argv) => {
      if (argv[1] !== 'usage' || argv[2] !== '--json') throw new Error('ACP discovery unavailable in this test')
      reads++
      return pending ?? usage
    },
  })
  const settle = () => {
    const onSettled = events.get('agent_settled')
    assert.ok(onSettled)
    onSettled({}, ctx)
  }
  t.after(async () => { await events.get('session_shutdown')?.({}, ctx) })

  settle()
  await setImmediate()
  assert.equal(reads, 0, 'no automatic quota command by default')
  await handler('quota', ctx)
  await handler('quota remaining', ctx)
  assert.equal(reads, 0, 'no manual quota command by default')
  assert.match(notices.at(-1) ?? '', /quota checks are disabled/i)
  assert.equal(complete('quota'), null)

  await handler('config quotaAutoRefresh on', ctx)
  assert.deepEqual(complete('quota')?.map((item) => item.value), ['quota', 'quota used', 'quota remaining'])
  await handler('quota', ctx)
  assert.equal(reads, 1)
  assert.match(notices.at(-1) ?? '', /Antigravity Quota/)
  assert.equal(statuses.at(-1), 'AGY 96%')
  now += 120_000
  settle()
  await setImmediate()
  assert.equal(reads, 2)
  assert.match(notices.at(-1) ?? '', /Antigravity quota low/)

  now += 120_000
  const deferred = Promise.withResolvers<CommandOutput>()
  pending = deferred.promise
  settle()
  assert.equal(reads, 3)
  await handler('config quotaAutoRefresh off', ctx)
  assert.equal(complete('quota'), null)
  assert.equal(statuses.at(-1), undefined)
  const statusCount = statuses.length
  deferred.resolve(usage)
  await setImmediate()
  assert.equal(statuses.length, statusCount, 'ignore an in-flight background result after opting out')
  now += 120_000
  settle()
  await setImmediate()
  await handler('quota', ctx)
  assert.equal(reads, 3, 'no further checks after opting out')
})
