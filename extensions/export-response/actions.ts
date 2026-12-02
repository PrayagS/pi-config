import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import type { ExtensionContext } from "@earendil-works/pi-coding-agent"
import { buildDefaultFilename, type FinalResponse } from "./responses.ts"

export function resolveSavePath(
  inputPath: string,
  cwd: string,
  defaultFilename: string
): string {
  const trimmed = inputPath.trim()
  const expanded =
    trimmed === "~"
      ? homedir()
      : trimmed.startsWith("~/")
        ? join(homedir(), trimmed.slice(2))
        : trimmed

  const resolved = resolve(cwd, expanded)
  const trailingSep = trimmed.endsWith("/") || trimmed.endsWith(sep)
  if (trailingSep) {
    return join(resolved, defaultFilename)
  }

  try {
    if (existsSync(resolved) && statSync(resolved).isDirectory()) {
      return join(resolved, defaultFilename)
    }
  } catch {
    // Fall through to treat as a regular file path
  }

  return resolved
}

export function formatDisplayPath(targetPath: string, cwd: string): string {
  const rel = relative(cwd, targetPath)
  if (rel && !rel.startsWith("..") && rel !== targetPath) {
    return rel
  }
  return targetPath
}

export async function saveResponseToFile(
  response: FinalResponse,
  ctx: ExtensionContext,
  options: { sessionName?: string; pathArg?: string } = {}
): Promise<string | null> {
  const defaultFilename = buildDefaultFilename(response, options.sessionName)
  let requestedPath = options.pathArg?.trim()

  if (!requestedPath) {
    if (ctx.mode === "tui") {
      const entered = await ctx.ui.input(
        `Save response #${response.index} to file:`,
        defaultFilename
      )
      if (entered === undefined) {
        return null
      }
      requestedPath = entered.trim() || defaultFilename
    } else {
      requestedPath = defaultFilename
    }
  }

  const targetPath = resolveSavePath(requestedPath, ctx.cwd, defaultFilename)

  if (existsSync(targetPath) && ctx.mode === "tui") {
    const confirmed = await ctx.ui.confirm(
      "Overwrite existing file?",
      formatDisplayPath(targetPath, ctx.cwd)
    )
    if (!confirmed) {
      ctx.ui.notify("Save cancelled", "info")
      return null
    }
  }

  try {
    mkdirSync(dirname(targetPath), { recursive: true })
    writeFileSync(targetPath, response.text, "utf8")
    ctx.ui.notify(
      `Saved response #${response.index} to ${formatDisplayPath(targetPath, ctx.cwd)}`,
      "info"
    )
    return targetPath
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    ctx.ui.notify(`Failed to save file: ${message}`, "error")
    return null
  }
}

export type InteractiveLaunchResult = {
  ok: boolean
  mode: "rex" | "tui"
  error?: string
}

export async function openInteractiveInRexSplit(
  commandArgs: [string, ...string[]],
  options: {
    label: string
    cwd: string
    cleanupDir?: string
    rexBlock?: string
    ctx: ExtensionContext
  }
): Promise<InteractiveLaunchResult> {
  const { label, cwd, cleanupDir, rexBlock, ctx } = options

  if (rexBlock) {
    const rexArgs = [
      "split",
      "-b",
      rexBlock,
      "--split=right",
      "--label",
      label,
      "-c",
      cwd,
      "--",
    ]

    if (cleanupDir) {
      rexArgs.push(
        "sh",
        "-c",
        'cleanup="$1"; shift; "$@"; status=$?; rm -rf "$cleanup"; exit "$status"',
        "_",
        cleanupDir,
        ...commandArgs
      )
    } else {
      rexArgs.push(...commandArgs)
    }

    const rexResult = spawnSync("rex", rexArgs, {
      encoding: "utf8",
      env: process.env,
    })

    if (!rexResult.error && rexResult.status === 0) {
      return { ok: true, mode: "rex" }
    }
  }

  // Fallback: run interactively by suspending Pi's TUI
  if (ctx.mode !== "tui") {
    if (cleanupDir) {
      rmSync(cleanupDir, { recursive: true, force: true })
    }
    return {
      ok: false,
      mode: "tui",
      error: "Interactive viewer requires a Rex session or interactive TUI",
    }
  }

  try {
    const exitCode = await ctx.ui.custom<number | null>(
      (tui, _theme, _kb, done) => {
        tui.stop()
        process.stdout.write("\x1b[2J\x1b[H")

        const result = spawnSync(commandArgs[0], commandArgs.slice(1), {
          stdio: "inherit",
          env: process.env,
          cwd,
        })

        tui.start()
        tui.requestRender(true)
        done(result.error ? -1 : result.status)
        return { render: () => [], invalidate: () => {} }
      }
    )

    if (exitCode === -1) {
      return {
        ok: false,
        mode: "tui",
        error: `Failed to launch ${commandArgs[0]} (is it on PATH?)`,
      }
    }

    return { ok: true, mode: "tui" }
  } finally {
    if (cleanupDir) {
      rmSync(cleanupDir, { recursive: true, force: true })
    }
  }
}

export async function openResponseInMdd(
  response: FinalResponse,
  ctx: ExtensionContext,
  options: { sessionName?: string } = {}
): Promise<void> {
  const filename = buildDefaultFilename(response, options.sessionName)
  const tmpDir = mkdtempSync(join(tmpdir(), "pi-mdd-"))
  const filePath = join(tmpDir, filename)

  try {
    writeFileSync(filePath, response.text, "utf8")
  } catch (error) {
    rmSync(tmpDir, { recursive: true, force: true })
    const message = error instanceof Error ? error.message : String(error)
    ctx.ui.notify(`Failed to prepare temp file for mdd: ${message}`, "error")
    return
  }

  const result = await openInteractiveInRexSplit(["mdd", filePath], {
    label: `mdd · r${response.index}`,
    cwd: ctx.cwd,
    cleanupDir: tmpDir,
    rexBlock: process.env.REX_BLOCK,
    ctx,
  })

  if (!result.ok) {
    ctx.ui.notify(result.error ?? "Failed to open mdd", "error")
    return
  }

  if (result.mode === "rex") {
    ctx.ui.notify(
      `Opened response #${response.index} in Rex split (mdd)`,
      "info"
    )
  }
}
