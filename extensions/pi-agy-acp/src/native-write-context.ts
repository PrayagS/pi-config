/**
 * Carry agy native file writes into Pi's own context machinery.
 *
 * Native writes run inside agy, so Pi's transcript has no edit/write tool call
 * for them. `agy-native-write` session entries record each one; these helpers
 * feed them into compaction file lists and into the transcript other models see.
 * @module pi-agy-acp/native-write-context
 */
import { isAbsolute, relative, sep } from 'node:path'
import { hostWriter } from './native-writes.ts'

export const NATIVE_WRITE_ENTRY_TYPE = 'agy-native-write'
const MAX_LISTED_PATHS = 20

/** The parts of a Pi session entry these helpers read. */
export interface EntryLike {
  id: string
  type: string
  customType?: string
  data?: unknown
  message?: { role: string; provider?: string; timestamp?: number }
}

interface NativeWrite {
  op: 'edit' | 'write'
  path: string
}

function nativeWrite(entry: EntryLike): NativeWrite | undefined {
  if (entry.type !== 'custom' || entry.customType !== NATIVE_WRITE_ENTRY_TYPE) return
  const data = entry.data as { name?: unknown; status?: unknown; path?: unknown } | undefined
  if (data?.status !== 'completed' || typeof data.path !== 'string' || data.path.length === 0) return
  const op = hostWriter(typeof data.name === 'string' ? data.name : undefined)
  return op === undefined ? undefined : { op, path: data.path }
}

/**
 * Add completed native writes summarized by a compaction to Pi's file lists.
 * @param branchEntries - entries on the compacted branch, oldest first.
 * @param firstKeptEntryId - first entry Pi keeps; later writes stay in context.
 * @param fileOps - Pi's compaction file operations, mutated in place.
 */
export function addNativeWriteFileOps(
  branchEntries: readonly EntryLike[],
  firstKeptEntryId: string,
  fileOps: { edited: Set<string>; written: Set<string> },
): void {
  for (const entry of branchEntries) {
    if (entry.id === firstKeptEntryId) break
    const write = nativeWrite(entry)
    if (write) (write.op === 'write' ? fileOps.written : fileOps.edited).add(write.path)
  }
}

function displayPath(path: string, cwd: string | undefined): string {
  if (cwd === undefined) return path
  const rel = relative(cwd, path)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel : path
}

function formatNote(writes: readonly NativeWrite[], cwd: string | undefined): string {
  const seen = new Set<string>()
  const items: string[] = []
  for (const { op, path } of writes) {
    const item = `${op === 'write' ? 'wrote' : 'edited'} ${displayPath(path, cwd)}`
    if (seen.has(item)) continue
    seen.add(item)
    items.push(item)
  }
  const shown = items.slice(0, MAX_LISTED_PATHS)
  const more = items.length - shown.length
  return `\n\n[agy changed files with its own tools, outside Pi's tool calls: ${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}]`
}

/**
 * Append a short note of native writes to the agy assistant message that ended
 * each turn, so a different model taking over knows which files agy changed.
 * Writes are recorded while a turn streams, before its assistant message is
 * saved, so each run of write entries belongs to the next agy assistant message.
 * @param messages - the transcript about to be sent to a non-agy model.
 * @param branchEntries - entries on the active branch, oldest first.
 * @param provider - the agy provider name.
 * @param cwd - optional directory paths are shown relative to.
 * @returns annotated messages, or undefined when nothing changed.
 */
export function annotateNativeWrites<T extends { role: string }>(
  messages: readonly T[],
  branchEntries: readonly EntryLike[],
  provider: string,
  cwd?: string,
): T[] | undefined {
  const byTimestamp = new Map<number, NativeWrite[]>()
  let pending: NativeWrite[] = []
  let lastTimestamp: number | undefined
  for (const entry of branchEntries) {
    const write = nativeWrite(entry)
    if (write) {
      pending.push(write)
      continue
    }
    const message = entry.type === 'message' ? entry.message : undefined
    if (message?.role !== 'assistant' || message.provider !== provider || typeof message.timestamp !== 'number')
      continue
    lastTimestamp = message.timestamp
    if (pending.length === 0) continue
    byTimestamp.set(message.timestamp, [...(byTimestamp.get(message.timestamp) ?? []), ...pending])
    pending = []
  }
  // Writes from an interrupted turn with no later agy message attach to the last one.
  if (pending.length > 0 && lastTimestamp !== undefined)
    byTimestamp.set(lastTimestamp, [...(byTimestamp.get(lastTimestamp) ?? []), ...pending])
  if (byTimestamp.size === 0) return undefined

  let changed = false
  const next = messages.map((m) => {
    const assistant = m as unknown as { role: string; provider?: string; timestamp?: number; content?: unknown }
    if (assistant.role !== 'assistant' || assistant.provider !== provider || !Array.isArray(assistant.content))
      return m
    const writes = typeof assistant.timestamp === 'number' ? byTimestamp.get(assistant.timestamp) : undefined
    if (!writes) return m
    changed = true
    return { ...m, content: [...assistant.content, { type: 'text', text: formatNote(writes, cwd) }] }
  })
  return changed ? next : undefined
}
