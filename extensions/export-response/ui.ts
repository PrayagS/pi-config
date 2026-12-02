import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent"
import {
  Key,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui"
import {
  buildDefaultFilename,
  type FinalResponse,
  formatLocalTime,
} from "./responses.ts"

export type ExportUIResult =
  | { action: "mdd"; response: FinalResponse }
  | { action: "save"; response: FinalResponse }

type ViewMode = "menu" | "pick"

const NARROW_WIDTH_THRESHOLD = 90
const MAX_VISIBLE_ROWS = 10
const PREVIEW_LINES_SIDE = 12
const PREVIEW_LINES_STACKED = 6

function padRight(text: string, targetWidth: number): string {
  const truncated = truncateToWidth(text, targetWidth, "…")
  const gap = Math.max(0, targetWidth - visibleWidth(truncated))
  return truncated + " ".repeat(gap)
}

function renderBoxTop(title: string, width: number, theme: Theme): string {
  const innerWidth = Math.max(4, width - 2)
  const label = `─ ${title} `
  const labelWidth = visibleWidth(label)
  if (labelWidth >= innerWidth) {
    const clipped = truncateToWidth(label, innerWidth, "…")
    return (
      theme.fg("border", "╭") +
      theme.fg("accent", clipped) +
      theme.fg("border", "╮")
    )
  }
  const rest = "─".repeat(innerWidth - labelWidth)
  return (
    theme.fg("border", "╭─ ") +
    theme.fg("accent", title) +
    theme.fg("border", ` ${rest}╮`)
  )
}

function renderBoxRow(content: string, width: number, theme: Theme): string {
  const innerWidth = Math.max(1, width - 2)
  const padded = padRight(content, innerWidth)
  return `${theme.fg("border", "│")}${padded}${theme.fg("border", "│")}`
}

function renderBoxBottom(width: number, theme: Theme): string {
  const innerWidth = Math.max(1, width - 2)
  return theme.fg("border", `╰${"─".repeat(innerWidth)}╯`)
}

function renderMenuView(
  responsesNewestFirst: FinalResponse[],
  selectedResponseIdx: number,
  selectedMenuIdx: number,
  options: { sessionName?: string; inRex: boolean },
  width: number,
  theme: Theme
): string[] {
  const target = responsesNewestFirst[selectedResponseIdx]
  if (!target) return []
  const isLatest = selectedResponseIdx === 0
  const defaultFilename = buildDefaultFilename(target, options.sessionName)
  const time = formatLocalTime(target.timestamp)

  const title = `Export Response · r${target.index}${isLatest ? " (latest)" : ""}`
  const items = [
    {
      key: "m",
      label: "Open in mdd",
      desc: options.inRex ? "Open in a Rex split" : "Open in terminal",
    },
    {
      key: "s",
      label: "Save to file",
      desc: defaultFilename,
    },
    {
      key: "p",
      label: "Pick response…",
      desc: `Browse ${responsesNewestFirst.length} final ${responsesNewestFirst.length === 1 ? "response" : "responses"} with preview`,
    },
  ]

  const innerWidth = Math.max(20, width - 2)
  const lines: string[] = [
    renderBoxTop(title, width, theme),
    renderBoxRow(
      `  ${theme.fg("muted", `#${target.index} · ${time} · `)}${target.summary}`,
      width,
      theme
    ),
    renderBoxRow("", width, theme),
  ]

  const labelColWidth = Math.min(
    22,
    Math.max(16, Math.floor(innerWidth * 0.35))
  )
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue
    const isSelected = i === selectedMenuIdx
    const cursor = isSelected ? theme.fg("accent", "❯") : " "
    const keyTag = theme.fg("dim", `[${item.key}]`)
    const labelText = isSelected ? theme.fg("accent", item.label) : item.label
    const leftPart = padRight(`${keyTag} ${labelText}`, labelColWidth)
    const descPart = theme.fg("muted", item.desc)
    lines.push(
      renderBoxRow(`  ${cursor} ${leftPart}  ${descPart}`, width, theme)
    )
  }

  lines.push(renderBoxRow("", width, theme))
  lines.push(
    renderBoxRow(
      `  ${theme.fg("dim", "↑↓ navigate · Enter/m/s run · p/Tab picker · Esc cancel")}`,
      width,
      theme
    )
  )
  lines.push(renderBoxBottom(width, theme))
  return lines
}

function getPreviewLines(
  response: FinalResponse,
  maxLines: number,
  maxWidth: number,
  theme: Theme
): string[] {
  const rawLines = response.text.split(/\r?\n/)
  const hasMore = rawLines.length > maxLines
  const visibleCount = hasMore ? Math.max(1, maxLines - 1) : rawLines.length
  const out: string[] = []

  for (let i = 0; i < visibleCount; i++) {
    const line = (rawLines[i] ?? "").replace(/\t/g, "  ")
    out.push(truncateToWidth(line, maxWidth, "…"))
  }

  if (hasMore) {
    const remaining = rawLines.length - visibleCount
    out.push(
      theme.fg(
        "dim",
        `… (${remaining} more ${remaining === 1 ? "line" : "lines"})`
      )
    )
  }

  return out
}

function renderPickView(
  responsesNewestFirst: FinalResponse[],
  selectedResponseIdx: number,
  width: number,
  theme: Theme
): string[] {
  const count = responsesNewestFirst.length
  const target = responsesNewestFirst[selectedResponseIdx]
  if (!target) return []
  const title = `Export Response · Pick (${count} final ${count === 1 ? "response" : "responses"})`
  const innerWidth = Math.max(20, width - 2)

  // Compute scroll window for response list
  const visibleRows = Math.min(count, MAX_VISIBLE_ROWS)
  let scrollStart = 0
  if (count > visibleRows) {
    scrollStart = Math.max(
      0,
      Math.min(
        selectedResponseIdx - Math.floor(visibleRows / 2),
        count - visibleRows
      )
    )
  }

  const formatListRow = (idx: number, colWidth: number): string => {
    const item = responsesNewestFirst[idx]
    if (!item) return ""
    const isSelected = idx === selectedResponseIdx
    const cursor = isSelected ? theme.fg("accent", "❯") : " "
    const meta = `#${item.index} · ${formatLocalTime(item.timestamp)} · `
    const prefix = ` ${cursor} ${isSelected ? theme.fg("accent", meta) : theme.fg("muted", meta)}`
    const summaryWidth = Math.max(4, colWidth - visibleWidth(prefix))
    const summary = truncateToWidth(item.summary, summaryWidth, "…")
    return `${prefix}${isSelected ? theme.fg("accent", summary) : summary}`
  }

  const lines: string[] = [renderBoxTop(title, width, theme)]

  if (width >= NARROW_WIDTH_THRESHOLD) {
    // Side-by-side layout
    const leftWidth = Math.max(30, Math.floor((innerWidth - 3) * 0.44))
    const rightWidth = Math.max(20, innerWidth - leftWidth - 3)
    const divider = theme.fg("border", " │ ")

    const leftHeader = theme.fg("muted", " Responses (newest first)")
    const rightHeader = theme.fg(
      "muted",
      `Preview · r${target.index} · ${formatLocalTime(target.timestamp)} · ${target.lineCount} ${target.lineCount === 1 ? "line" : "lines"}`
    )
    lines.push(
      renderBoxRow(
        `${padRight(leftHeader, leftWidth)}${divider}${padRight(rightHeader, rightWidth)}`,
        width,
        theme
      )
    )
    lines.push(
      renderBoxRow(
        `${theme.fg("border", ` ${"─".repeat(Math.max(1, leftWidth - 1))}`)}${divider}${theme.fg("border", "─".repeat(Math.max(1, rightWidth - 1)))}`,
        width,
        theme
      )
    )

    const bodyRows = Math.max(visibleRows, PREVIEW_LINES_SIDE)
    const previewLines = getPreviewLines(
      target,
      bodyRows,
      rightWidth - 1,
      theme
    )

    for (let row = 0; row < bodyRows; row++) {
      const listIdx = scrollStart + row
      const leftCell =
        row < visibleRows && listIdx < count
          ? formatListRow(listIdx, leftWidth)
          : ""
      const rightCell = previewLines[row] ?? ""
      lines.push(
        renderBoxRow(
          `${padRight(leftCell, leftWidth)}${divider}${padRight(rightCell, rightWidth)}`,
          width,
          theme
        )
      )
    }
  } else {
    // Narrow stacked fallback
    const listRows = Math.min(count, 6)
    let narrowStart = 0
    if (count > listRows) {
      narrowStart = Math.max(
        0,
        Math.min(
          selectedResponseIdx - Math.floor(listRows / 2),
          count - listRows
        )
      )
    }
    for (let row = 0; row < listRows; row++) {
      lines.push(
        renderBoxRow(formatListRow(narrowStart + row, innerWidth), width, theme)
      )
    }
    lines.push(
      renderBoxRow(
        theme.fg("border", ` ${"─".repeat(Math.max(1, innerWidth - 2))}`),
        width,
        theme
      )
    )
    const previewHeader = theme.fg(
      "muted",
      ` Preview · r${target.index} · ${target.lineCount} ${target.lineCount === 1 ? "line" : "lines"}`
    )
    lines.push(renderBoxRow(previewHeader, width, theme))
    for (const pLine of getPreviewLines(
      target,
      PREVIEW_LINES_STACKED,
      innerWidth - 2,
      theme
    )) {
      lines.push(renderBoxRow(` ${pLine}`, width, theme))
    }
  }

  lines.push(renderBoxRow("", width, theme))
  lines.push(
    renderBoxRow(
      ` ${theme.fg("dim", "↑↓ select · m mdd · s save · Enter/Tab menu · Esc cancel")}`,
      width,
      theme
    )
  )
  lines.push(renderBoxBottom(width, theme))
  return lines
}

export async function openExportResponseUI(
  responsesNewestFirst: FinalResponse[],
  options: {
    initialMode: ViewMode
    sessionName?: string
    inRex: boolean
  },
  ctx: ExtensionContext
): Promise<ExportUIResult | null> {
  return ctx.ui.custom<ExportUIResult | null>((tui, theme, _kb, done) => {
    let mode: ViewMode = options.initialMode
    let selectedResponseIdx = 0
    let selectedMenuIdx = 0

    const totalResponses = responsesNewestFirst.length

    return {
      render(width: number): string[] {
        const safeWidth = Math.max(40, width)
        if (mode === "menu") {
          return renderMenuView(
            responsesNewestFirst,
            selectedResponseIdx,
            selectedMenuIdx,
            options,
            safeWidth,
            theme
          )
        }
        return renderPickView(
          responsesNewestFirst,
          selectedResponseIdx,
          safeWidth,
          theme
        )
      },

      invalidate(): void {
        // Stateless render; nothing cached
      },

      handleInput(data: string): void {
        if (
          matchesKey(data, Key.escape) ||
          matchesKey(data, Key.ctrl("c")) ||
          data === "q"
        ) {
          done(null)
          return
        }

        const current = responsesNewestFirst[selectedResponseIdx]
        if (!current) {
          done(null)
          return
        }

        if (data === "m" || data === "M") {
          done({ action: "mdd", response: current })
          return
        }

        if (data === "s" || data === "S") {
          done({ action: "save", response: current })
          return
        }

        if (mode === "menu") {
          if (matchesKey(data, Key.up) || data === "k") {
            selectedMenuIdx = (selectedMenuIdx + 2) % 3
            tui.requestRender()
            return
          }
          if (matchesKey(data, Key.down) || data === "j") {
            selectedMenuIdx = (selectedMenuIdx + 1) % 3
            tui.requestRender()
            return
          }
          if (matchesKey(data, Key.tab) || data === "p" || data === "P") {
            mode = "pick"
            tui.requestRender()
            return
          }
          if (matchesKey(data, Key.enter)) {
            if (selectedMenuIdx === 0) {
              done({ action: "mdd", response: current })
            } else if (selectedMenuIdx === 1) {
              done({ action: "save", response: current })
            } else {
              mode = "pick"
              tui.requestRender()
            }
          }
          return
        }

        // Pick mode
        if (matchesKey(data, Key.up) || data === "k") {
          selectedResponseIdx =
            (selectedResponseIdx - 1 + totalResponses) % totalResponses
          tui.requestRender()
          return
        }
        if (matchesKey(data, Key.down) || data === "j") {
          selectedResponseIdx = (selectedResponseIdx + 1) % totalResponses
          tui.requestRender()
          return
        }
        if (matchesKey(data, Key.enter) || matchesKey(data, Key.tab)) {
          mode = "menu"
          selectedMenuIdx = 0
          tui.requestRender()
        }
      },
    }
  })
}
