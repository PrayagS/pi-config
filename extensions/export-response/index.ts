import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"
import type { AutocompleteItem } from "@earendil-works/pi-tui"
import { openResponseInMdd, saveResponseToFile } from "./actions.ts"
import { extractFinalResponses, parseCommandArgs } from "./responses.ts"
import { openExportResponseUI } from "./ui.ts"

const SUBCOMMAND_COMPLETIONS: AutocompleteItem[] = [
  {
    value: "mdd",
    label: "mdd",
    description: "Open last final response in mdd",
  },
  {
    value: "save",
    label: "save",
    description: "Save last final response to a file",
  },
  {
    value: "pick",
    label: "pick",
    description: "Pick from all final responses with preview",
  },
  {
    value: "menu",
    label: "menu",
    description: "Open action menu for last final response",
  },
]

export default function (pi: ExtensionAPI) {
  pi.registerCommand("export-response", {
    description:
      "Export or view final assistant responses (save to file or open in mdd)",
    getArgumentCompletions(prefix: string): AutocompleteItem[] | null {
      const trimmed = prefix.trimStart()
      if (trimmed.includes(" ")) return null
      const lower = trimmed.toLowerCase()
      const matches = SUBCOMMAND_COMPLETIONS.filter((item) =>
        item.value.startsWith(lower)
      )
      return matches.length > 0 ? matches : null
    },
    async handler(args, ctx) {
      const parsed = parseCommandArgs(args)
      if (parsed.kind === "unknown") {
        ctx.ui.notify(
          `Unknown subcommand "${parsed.raw}". Use: /export-response [mdd | save [path] | pick | menu]`,
          "error"
        )
        return
      }

      const branch = ctx.sessionManager.getBranch()
      const responses = extractFinalResponses(branch)
      if (responses.length === 0) {
        ctx.ui.notify(
          "No completed assistant responses found on this branch",
          "warning"
        )
        return
      }

      const sessionName = ctx.sessionManager.getSessionName()
      const latest = responses[responses.length - 1]
      if (!latest) return

      if (parsed.kind === "mdd") {
        await openResponseInMdd(latest, ctx, { sessionName })
        return
      }

      if (parsed.kind === "save") {
        await saveResponseToFile(latest, ctx, {
          sessionName,
          pathArg: parsed.pathArg,
        })
        return
      }

      if (ctx.mode !== "tui") {
        ctx.ui.notify(
          "/export-response menu/pick requires interactive TUI mode",
          "error"
        )
        return
      }

      const newestFirst = [...responses].reverse()
      const selection = await openExportResponseUI(
        newestFirst,
        {
          initialMode: parsed.kind === "pick" ? "pick" : "menu",
          sessionName,
          inRex: Boolean(process.env.REX_BLOCK),
        },
        ctx
      )

      if (!selection) return

      if (selection.action === "mdd") {
        await openResponseInMdd(selection.response, ctx, { sessionName })
      } else {
        await saveResponseToFile(selection.response, ctx, { sessionName })
      }
    },
  })
}
