# pi-agy-acp

Use Google Antigravity in Pi through the official, locally installed `agy` CLI.
This extension registers the `antigravity-acp` provider and lets Pi execute the
model's tool calls directly, supporting streaming text and reasoning, images,
mid-turn steering, parallel tool calls, and session persistence across restarts
and `/tree` rewinds.

Local fork (v0.3.0) of [`fdkevin0/pi-agy-acp`](https://github.com/fdkevin0/pi-agy-acp)
(v0.2.3), maintained in-tree in `pi-config`. See [NOTICE](NOTICE) and
[LICENSE](LICENSE) for upstream attribution.

> [!WARNING]
> **Account suspension risk.** Google's [Antigravity terms](https://antigravity.google/terms)
> say third-party access can lead to suspension or termination of Antigravity or
> Gemini CLI access. Using the official `agy` binary through this extension does
> not eliminate that risk. If you choose to use this extension, use a separate
> Google account you can afford to lose (a burner), not your main or work account.
> A separate account does not make this use permitted or prevent suspension.
>
> **Quota checks are off by default**, including `/agy-acp quota`, to avoid
> extra requests that could contribute to suspension risk. Google does not
> identify `/usage` itself as a ban trigger. The extension checks quota by
> running `agy -p /usage --output-format json` against the account signed in to
> the regular `agy` CLI. If you accept the risk, run
> `/agy-acp config quotaAutoRefresh on` to enable manual checks and background
> checks after interactive Antigravity runs. Background checks reuse results for
> two minutes. Use `/agy-acp config quotaAutoRefresh off` to disable both.

## Prerequisites

- Node.js >= 22.19.0 (uses built-in `node:sqlite`).
- Pi (`@earendil-works/pi-coding-agent`) >= 1.5.x.
- The official `agy` CLI >= 1.5.10, signed in with your Google account.
  Run `agy` in your terminal to complete sign-in before using the extension.

## Installation in `pi-config`

This extension is registered directly in the repository's root `package.json`
under `pi.extensions` (`./extensions/pi-agy-acp/index.ts`). If you previously
installed the upstream `npm:pi-agy-acp` or `git:github.com/fdkevin0/pi-agy-acp`
package in `~/.pi/agent/settings.json`, remove or disable it to avoid duplicate
`antigravity-acp` provider registration.

## Fork highlights (v0.3.0)

- **Hardcoded 1M model specs & cold-start catalog (`src/models.ts`, `src/catalog.ts`):**
  Seeds the cold-start catalog with known Antigravity models and resolves
  `contextWindow` (`1M` for Gemini and Claude families, `128K` for GPT-OSS) and
  `maxTokens` statically rather than adopting `agy`'s tier-clamped 512K
  `max_context_tokens`. Live ACP discovery still refreshes the available model
  list and reasoning efforts. Standard Pi compaction runs normally according to
  your Pi settings.
- **Persistent sessions & copy-on-rewind forks (`src/session-store.ts`, `src/session-db.ts`):**
  Saves ACP session checkpoints in `session-index.json` for `session/resume`
  across restarts and forks SQLite session databases cleanly via `VACUUM INTO`
  when rewinding with `/tree`.
- **Cancel-and-drain tool detach (`src/conversation.ts`, `src/runtime.ts`):**
  Detaches long-running parked tool calls at 140 s (before `agy`'s 180 s MCP
  deadline) via cancel-and-drain and delivers the completed result (including
  images) in a fresh turn, replacing the legacy `pi_await_result` relay.
- **MCP boundary validation & schema compaction (`src/schema-validate.ts`, `src/mcp-bridge.ts`):**
  Validates tool arguments against JSON Schema at the MCP bridge boundary and
  compacts tool schemas over 1,200 bytes (`MAX_EAGER_BRIDGE_TOOL_BYTES`).
- **`codemode` tool filtering & preamble budgeting (`index.ts`, `src/pi-stream.ts`, `src/history.ts`):**
  Excludes Pi tools marked `exposure: "codemode"` from top-level model tool
  schemas and caps `<harness_tool_instructions>` at 50 KB during history replay
  so large tool sets do not trigger `agy`'s 192 KB single-input truncation limit.
- **Effort-suffixed models, mid-turn steering, and historical images:**
  Supports effort-suffixed ACP model IDs directly, native mid-turn steering
  while tools are parked, and native preservation of recent historical images on
  fallback replay.

## Usage

Start `pi`, then use `/model` to select a model under `antigravity-acp` (or run
`/agy-acp refresh` to force a live catalog refresh).

| Command | Purpose |
| --- | --- |
| `/agy-acp` or `/agy-acp status` | Show runtime state, account details, models, sessions, and the last turn. |
| `/agy-acp config [key [value]]` | Show or update settings in `~/.pi/agent/antigravity-acp.json`. |
| `/agy-acp native-writes [on\|off]` | Show or save whether agy handles file edits and writes. |
| `/agy-acp quota [used\|remaining]` | Show grouped quota bars and reset countdowns when `quotaAutoRefresh` is on (remembers the last selected mode). |
| `/agy-acp refresh` | Force a live model catalog refresh from `agy` without starting a conversation. |
| `/agy-acp reset` | Dispose the ACP runtime and clear sessions, quota cache, and warning history; the next request rebuilds from Pi's history. |

See [quota status and warnings](docs/reference.md#quota-status-and-warnings)
for how the status bar and low-quota warnings work when checks are enabled.

Default prices are zero, not a promise of free calls. Pi pricing overrides are
used when configured.

### Configuration

Run `/agy-acp config` to show effective settings. Save a setting with
`/agy-acp config <key> <value>` or remove an override with `default`.
See the [configuration reference](docs/reference.md#configuration) for keys
and migration from the old environment variables.

To opt in to [native file writes](docs/reference.md#native-file-writes), run
`/agy-acp native-writes on` from the intended workspace.

## Tests

```sh
npm run test:pi-agy-acp
```

## More information

- [Reference](docs/reference.md): commands, quota UI, configuration, stored data, model discovery, and limits.
- [Development](docs/development.md): local setup, source layout, verification, and CI.
- [Architecture](docs/architecture.md): runtime, transport, security boundaries, and SQLite persistence/telemetry internals.
- [Attribution](NOTICE) and [MIT license](LICENSE).
