export type SessionMessageContentBlock = {
  type?: string
  text?: string
}

export type SessionEntryLike = {
  id?: string
  type?: string
  timestamp?: string
  message?: {
    role?: string
    stopReason?: string
    timestamp?: number
    content?: unknown
  }
}

export type FinalResponse = {
  id: string
  index: number
  timestamp: number
  text: string
  summary: string
  lineCount: number
}

export type ParsedCommandArgs =
  | { kind: "menu" }
  | { kind: "pick" }
  | { kind: "mdd" }
  | { kind: "save"; pathArg?: string }
  | { kind: "unknown"; raw: string }

function extractTextContent(content: unknown): string {
  if (typeof content === "string") {
    return content.trim()
  }
  if (!Array.isArray(content)) {
    return ""
  }

  return content
    .filter(
      (block): block is { type: "text"; text: string } =>
        Boolean(block) &&
        typeof block === "object" &&
        (block as SessionMessageContentBlock).type === "text" &&
        typeof (block as SessionMessageContentBlock).text === "string"
    )
    .map((block) => block.text)
    .join("\n")
    .trim()
}

function resolveTimestamp(
  messageTimestamp: unknown,
  entryTimestamp: unknown
): number {
  if (
    typeof messageTimestamp === "number" &&
    Number.isFinite(messageTimestamp)
  ) {
    return messageTimestamp
  }
  if (typeof entryTimestamp === "string") {
    const parsed = Date.parse(entryTimestamp)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return 0
}

export function formatOneLiner(text: string): string {
  for (const rawLine of text.split(/\r?\n/)) {
    const cleaned = rawLine
      .trim()
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/^>\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
    if (cleaned.length > 0) {
      return cleaned
    }
  }
  return "(empty response)"
}

export function extractFinalResponses(
  entries: ReadonlyArray<SessionEntryLike>
): FinalResponse[] {
  const responses: FinalResponse[] = []

  for (const entry of entries) {
    if (entry.type !== "message" || !entry.message) continue
    const msg = entry.message
    if (msg.role !== "assistant") continue
    if (msg.stopReason !== "stop") continue

    const text = extractTextContent(msg.content)
    if (!text) continue

    const index = responses.length + 1
    responses.push({
      id: entry.id ?? `response-${index}`,
      index,
      timestamp: resolveTimestamp(msg.timestamp, entry.timestamp),
      text,
      summary: formatOneLiner(text),
      lineCount: text.split(/\r?\n/).length,
    })
  }

  return responses
}

export function slugifySessionName(name: string | undefined): string {
  if (!name) return ""
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "")
}

export function formatLocalDate(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}${month}${day}`
}

export function formatLocalTime(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "--:--"
  const date = new Date(timestamp)
  const hours = String(date.getHours()).padStart(2, "0")
  const minutes = String(date.getMinutes()).padStart(2, "0")
  return `${hours}:${minutes}`
}

export function buildDefaultFilename(
  response: Pick<FinalResponse, "index">,
  sessionName?: string,
  now: Date = new Date()
): string {
  const datePart = formatLocalDate(now)
  const sessionSlug = slugifySessionName(sessionName)
  if (sessionSlug) {
    return `pi_${datePart}_${sessionSlug}_r${response.index}.md`
  }
  return `pi_${datePart}_r${response.index}.md`
}

export function parseCommandArgs(rawArgs: string): ParsedCommandArgs {
  const trimmed = rawArgs.trim()
  if (!trimmed) return { kind: "menu" }

  const spaceIdx = trimmed.search(/\s/)
  const subcommand = (
    spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)
  ).toLowerCase()
  const rest = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim()

  switch (subcommand) {
    case "menu":
      return { kind: "menu" }
    case "pick":
      return { kind: "pick" }
    case "mdd":
      return { kind: "mdd" }
    case "save":
      return { kind: "save", pathArg: rest || undefined }
    default:
      return { kind: "unknown", raw: trimmed }
  }
}
