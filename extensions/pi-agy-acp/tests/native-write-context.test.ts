import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addNativeWriteFileOps,
  annotateNativeWrites,
  type EntryLike,
} from '../src/native-write-context.ts'

const provider = 'antigravity-acp'
const write = (id: string, name: string, path: string, status = 'completed'): EntryLike => ({
  id,
  type: 'custom',
  customType: 'agy-native-write',
  data: { toolCallId: id, name, status, path },
})
const assistant = (id: string, timestamp: number, p = provider): EntryLike => ({
  id,
  type: 'message',
  message: { role: 'assistant', provider: p, timestamp },
})
const user = (id: string): EntryLike => ({ id, type: 'message', message: { role: 'user', timestamp: 0 } })

const branch: EntryLike[] = [
  user('u1'),
  write('w1', 'replace_file_content', '/repo/src/a.ts'),
  write('w2', 'write_to_file', '/repo/src/new.ts'),
  write('w3', 'replace_file_content', '/repo/src/failed.ts', 'failed'),
  assistant('a1', 100),
  user('u2'),
  assistant('a2', 200, 'anthropic'),
  user('u3'),
  write('w4', 'multi_replace_file_content', '/repo/src/b.ts'),
  assistant('a3', 300),
]

describe('native write compaction file lists', () => {
  it('adds completed native writes before the first kept entry', () => {
    const fileOps = { read: new Set<string>(), edited: new Set<string>(), written: new Set<string>() }
    addNativeWriteFileOps(branch, 'u3', fileOps)
    assert.deepEqual([...fileOps.edited], ['/repo/src/a.ts'])
    assert.deepEqual([...fileOps.written], ['/repo/src/new.ts'])
    assert.equal(fileOps.read.size, 0)
  })
})

describe('native write handoff notes', () => {
  const messages = [
    { role: 'user', content: 'hi', timestamp: 0 },
    { role: 'assistant', provider, timestamp: 100, content: [{ type: 'text', text: 'done' }] },
    { role: 'assistant', provider: 'anthropic', timestamp: 200, content: [{ type: 'text', text: 'ok' }] },
    { role: 'assistant', provider, timestamp: 300, content: [{ type: 'text', text: 'done again' }] },
  ]

  it('notes the files agy changed on the agy message that ended each turn', () => {
    const next = annotateNativeWrites(messages, branch, provider, '/repo')
    assert.ok(next)
    const text = (i: number) => (next[i] as { content: { text: string }[] }).content.map((b) => b.text).join('')
    assert.match(text(1), /wrote src\/new\.ts/)
    assert.match(text(1), /edited src\/a\.ts/)
    assert.doesNotMatch(text(1), /failed\.ts/)
    assert.equal(text(2), 'ok')
    assert.match(text(3), /edited src\/b\.ts/)
    assert.equal(messages[1]?.content.length, 1, 'input messages are not mutated')
  })

  it('returns undefined when there are no native writes', () => {
    assert.equal(annotateNativeWrites(messages, [user('u1'), assistant('a1', 100)], provider), undefined)
  })
})
