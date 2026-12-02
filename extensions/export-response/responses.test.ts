import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { resolveSavePath } from "./actions.ts"
import {
  buildDefaultFilename,
  extractFinalResponses,
  formatOneLiner,
  parseCommandArgs,
  slugifySessionName,
} from "./responses.ts"

test("extractFinalResponses keeps only completed assistant text responses", () => {
  const entries = [
    {
      id: "u1",
      type: "message",
      message: {
        role: "user",
        content: [{ type: "text", text: "Hello" }],
        timestamp: 1_700_000_000_000,
      },
    },
    {
      id: "a1-tool",
      type: "message",
      message: {
        role: "assistant",
        stopReason: "toolUse",
        content: [
          { type: "text", text: "Let me check that..." },
          { type: "toolCall", name: "read" },
        ],
        timestamp: 1_700_000_001_000,
      },
    },
    {
      id: "a1-final",
      type: "message",
      message: {
        role: "assistant",
        stopReason: "stop",
        content: [
          { type: "thinking", text: "hidden thoughts" },
          { type: "text", text: "## Summary\nAll checks passed." },
        ],
        timestamp: 1_700_000_002_000,
      },
    },
    {
      id: "a2-aborted",
      type: "message",
      message: {
        role: "assistant",
        stopReason: "aborted",
        content: [{ type: "text", text: "Partial..." }],
        timestamp: 1_700_000_003_000,
      },
    },
    {
      id: "a2-final",
      type: "message",
      message: {
        role: "assistant",
        stopReason: "stop",
        content: [
          { type: "text", text: "First part" },
          { type: "text", text: "Second part" },
        ],
        timestamp: 1_700_000_004_000,
      },
    },
  ]

  const result = extractFinalResponses(entries)
  assert.equal(result.length, 2)
  assert.equal(result[0]?.index, 1)
  assert.equal(result[0]?.summary, "Summary")
  assert.equal(result[0]?.lineCount, 2)
  assert.equal(result[1]?.index, 2)
  assert.equal(result[1]?.text, "First part\nSecond part")
})

test("formatOneLiner strips leading markdown markers and finds first non-empty line", () => {
  assert.equal(formatOneLiner("\n\n###  Hello   world \nBody"), "Hello world")
  assert.equal(formatOneLiner("- Bullet item\nMore"), "Bullet item")
  assert.equal(formatOneLiner("1. Numbered step"), "Numbered step")
  assert.equal(formatOneLiner("> Quoted line"), "Quoted line")
})

test("slugifySessionName and buildDefaultFilename format names cleanly", () => {
  const fixedDate = new Date(2026, 11, 2, 12, 30, 0) // 2026-12-02 local
  assert.equal(slugifySessionName("Auth Refactor: v2!"), "auth-refactor-v2")
  assert.equal(
    buildDefaultFilename({ index: 3 }, "Auth Refactor: v2!", fixedDate),
    "pi_20261202_auth-refactor-v2_r3.md"
  )
  assert.equal(
    buildDefaultFilename({ index: 1 }, undefined, fixedDate),
    "pi_20261202_r1.md"
  )
  assert.equal(
    buildDefaultFilename({ index: 2 }, "   !!!   ", fixedDate),
    "pi_20261202_r2.md"
  )
})

test("parseCommandArgs handles all subcommands and optional save path", () => {
  assert.deepEqual(parseCommandArgs(""), { kind: "menu" })
  assert.deepEqual(parseCommandArgs("  menu  "), { kind: "menu" })
  assert.deepEqual(parseCommandArgs("pick"), { kind: "pick" })
  assert.deepEqual(parseCommandArgs("mdd"), { kind: "mdd" })
  assert.deepEqual(parseCommandArgs("save"), {
    kind: "save",
    pathArg: undefined,
  })
  assert.deepEqual(parseCommandArgs("save notes/my file.md"), {
    kind: "save",
    pathArg: "notes/my file.md",
  })
  assert.deepEqual(parseCommandArgs("unknown-cmd"), {
    kind: "unknown",
    raw: "unknown-cmd",
  })
})

test("resolveSavePath handles relative paths, trailing slash, existing dir, and ~", () => {
  const cwd = "/tmp/workspace"
  const def = "pi_20261202_r1.md"

  assert.equal(
    resolveSavePath("notes/out.md", cwd, def),
    "/tmp/workspace/notes/out.md"
  )
  assert.equal(
    resolveSavePath("notes/", cwd, def),
    "/tmp/workspace/notes/pi_20261202_r1.md"
  )
  assert.equal(resolveSavePath("~/out.md", cwd, def), join(homedir(), "out.md"))

  const existingDir = mkdtempSync(join(tmpdir(), "pi-save-test-"))
  try {
    assert.equal(resolveSavePath(existingDir, cwd, def), join(existingDir, def))
  } finally {
    rmSync(existingDir, { recursive: true, force: true })
  }
})
