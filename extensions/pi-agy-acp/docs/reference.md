# Reference

For installation and your first request, start with the
[installation guide](../README.md#install). For internal protocol and runtime
details, see [architecture](architecture.md).

## Commands

| Command | Behavior |
| --- | --- |
| `/agy-acp` or `/agy-acp status` | Show a status panel with runtime state, paths, account details, sessions, model reasoning levels, and the last turn. |
| `/agy-acp config [key [value]]` | Show effective settings or save a change while idle. |
| `/agy-acp native-writes [on\|off]` | Show the current write mode or save and switch it while idle. |
| `/agy-acp quota [used\|remaining]` | When `quotaAutoRefresh` is on, show account details, grouped quota bars, and reset countdowns, optionally switching and saving the display mode. |
| `/agy-acp refresh` | Force a live model catalog refresh from `agy` and update `catalog.json`. |
| `/agy-acp reset` | Dispose the ACP runtime (stopping `agy`), clear sessions, status indicator, quota cache, and warning history; the next request rebuilds from Pi's history. |

Subcommands support Tab completion. Unknown arguments show a usage warning.
When quota checks are off, `quota` is omitted from usage and Tab completion.

In interactive TUI mode, `/agy-acp quota` (`Fetching Antigravity quota...`) and
`/agy-acp refresh` (`Refreshing Antigravity models...`) display a cancellable
loader. Pressing Escape returns to the editor: `/agy-acp refresh` cancels the
caller's wait, while `/agy-acp quota` hides the pending panel even if the
underlying `agy usage` query finishes updating the cache. Non-TUI modes run
directly without a loader.

### Status panel

The panel reports the runtime as `idle`, `starting`, `ready`, or `error`.
Viewing status never starts `agy`; before `agy` has been probed (by a turn,
`/agy-acp refresh`, or plan discovery), it shows the isolated home and notes
that `agy` starts lazily. Models list their supported reasoning levels,
including a fixed level where applicable.

Once a turn finishes, its summary shows the model, effort, outcome (`completed`,
`aborted`, or `error`), duration, and retry notice count when nonzero. Duration
covers the ACP turn, including time waiting for Pi tools, but excludes startup.
A parked tool call is still part of an active turn, not a completed turn.
Runtime errors use an error notification; a failed last turn with an otherwise
healthy runtime uses a warning.

### Quota panel

Quota is read through `agy usage --json`. Disabled quota
buckets are excluded. Each model group renders one row per usable quota window
with a 12-cell bar, a rounded percentage, and a relative reset countdown:

```text
Antigravity Quota
  Account:  user@example.com · Google AI Ultra

  Gemini Models
    Gemini Flash, Gemini Pro
    5h      [░░░░░░░░░░░░]   0%
    weekly  [█░░░░░░░░░░░]   9% · resets in 6d 7h
```

- **Display mode:** Default is `used` (bars and percentages count up from `0%`).
  Pass `remaining` (`/agy-acp quota remaining`) to count down from `100%`. When
  a mode is passed, it is saved to `antigravity-acp.json` immediately,
  even if the quota query is cancelled or fails.
- **Reset labels:** Untouched rolling windows at `0%` used (`100%` remaining)
  whose reset time is still a full window away omit the countdown. Otherwise,
  missing values show `n/a`, elapsed resets show `resetting soon`, unparseable
  timestamps show `reset time unavailable`, and sub-minute windows show
  `resets in <1m`.
- **Empty and stale responses:** A group with no usable windows shows
  `No quota windows available.`, and an empty successful response shows
  `No quota data available.`. Failed queries include the reason; if cached
  groups exist, the title marks them `(stale)` and still renders their bars.

Notification severity uses the actual remaining fraction rather than the rounded
percentage:

| Condition | Notification |
| --- | --- |
| All known windows above 20% remaining (<80% used) | Info |
| Any window at or below 20% remaining (≥80% used), none at or below 5% remaining | Warning |
| Any window at or below 5% remaining (≥95% used), or a failed quota query | Error |

### Account details

Both panels display the email and subscription plan when known and omit
unavailable fields:

- **Plan:** If no plan is cached, the first `/agy-acp quota` query attempts
  discovery using a temporary tool-less ACP session (stopped afterward if the
  runtime was idle) without sending a model prompt. Failure does not block quota
  display; use `/agy-acp reset` to retry discovery. Viewing status never probes
  `agy`.
- **Email:** Read from `agy` login logs. With the default state directory, the
  extension also checks `ANTIGRAVITY_CLI_HOME`, `AGY_HOME`, and
  `~/.gemini/antigravity-cli`; a custom `home` stays isolated. Cached
  plans and login logs can be stale after an account change.

### Quota status and warnings

Manual and automatic quota checks are off by default. Review the
[account suspension warning](../README.md) before enabling them with
`/agy-acp config quotaAutoRefresh on`. When enabled, the extension checks
`agy usage` in the background after an interactive `antigravity-acp` run settles,
sharing any in-flight request and respecting the 2-minute TTL. The status bar
can show `AGY 20%` (or `AGY 80%` in `remaining` mode):

- The percentage reflects the lowest known remaining window across the active
  model's matching quota group(s). When group ownership is unknown or ambiguous
  (including effort-capped pools without a known effort), the indicator and
  low-quota warning are omitted.
- Background query failures stay silent and also respect the 2-minute TTL.
- Low-quota warnings fire once per group, window, reset time, and threshold at
  or below 20% remaining (≥80% used) and 5% remaining (≥95% used).
- When enabled, `/agy-acp quota` refreshes quota and updates the indicator;
  `/agy-acp status` uses fresh cached quota only. Neither session start nor
  model selection starts a quota command. Switching between `antigravity-acp`
  models during a post-turn check retargets it to the newly selected model.
- Turning checks off hides the indicator and prevents new quota queries. An
  already running quota subprocess may finish, but won't update the UI.
- Selecting another provider hides the indicator; returning to Antigravity uses
  only a fresh in-memory snapshot. `/agy-acp reset` clears the indicator and
  warning history; shutdown clears the indicator.

One automatic Pi safeguard also applies when `antigravity-acp` is the active
provider (other providers are untouched):

- **Prompt-cache warming veto:** Cancels Pi's automatic prompt-cache warming so
  background warming requests do not consume Antigravity quota.

## Configuration

Settings live in `~/.pi/agent/antigravity-acp.json` (under Pi's agent directory,
independent of the agy state directory). Run `/agy-acp config` to see the
file path and effective settings, `/agy-acp config <key>` to inspect one,
or `/agy-acp config <key> <value>` to save a change. `default` removes the
override. Changes to `command`, `home`, `nativeWrites`, or `nativeWriteScope`
replace the ACP runtime for the next turn without clearing Pi's chat. Editing
the file by hand takes effect on restart.

| JSON key | Slash command value | Default | Replaces |
| --- | --- | --- | --- |
| `command` | Absolute path to the `agy` executable | Automatic discovery | `PI_AGY_COMMAND` |
| `home` | Absolute ACP state directory | `~/.pi/agent/cache/antigravity-acp` | `PI_AGY_HOME` |
| `quotaDisplay` | `used` or `remaining` | `used` | `PI_AGY_QUOTA_DISPLAY` |
| `quotaAutoRefresh` | `on`/`off` (`true`/`false` in JSON) | `false` | — |
| `debug` | `on`/`off` (`true`/`false` in JSON) | `false` | `PI_AGY_DEBUG` |
| `nativeWrites` | `on`/`off` (`true`/`false` in JSON) | `false` | — |
| `nativeWriteScope` | `workspace` or `unrestricted` | `workspace` | — |

For example, `/agy-acp config debug on` enables runtime warnings on stderr.
The old `PI_AGY_*` variables are no longer read. If the new file is absent,
previously saved quota and native-write preferences in the default state
directory's `settings.json` still apply and are carried over on the first
save. If you previously used a custom state directory, set its `home` and
any other overrides explicitly in the new file.

### Stored data and authentication

The state directory (`home`) isolates the bridge agent from your normal `agy`
tools and plugins. It stores `catalog.json`, ACP logs, and `agy/` (isolated
`agy` state, generated settings, and session databases).

- **Cleanup:** Temporary session artifacts and old logs are removed
  automatically (best-effort if locked). Current logs, `catalog.json`, and
  authentication files are retained; sessions rebuild from Pi's history. Avoid
  sharing a state directory between concurrent Pi processes: startup cleanup
  assumes exclusive directory ownership.
- **OAuth sync:** With the default state directory and file-backed auth, the
  extension atomically syncs `antigravity-oauth-token` from your normal `agy`
  directory (`ANTIGRAVITY_CLI_HOME`, `AGY_HOME`, or `~/.gemini/antigravity-cli`)
  with `0600` permissions when the isolated copy is missing, empty, or older,
  refusing symlinked paths. Sync failures warn rather than aborting startup. A
  custom `home` stays isolated and never copies tokens from default `agy`
  directories.
- **Global quota scope:** `agy usage` does not accept `--gemini-dir`, so
  quota queries always reflect the global `agy` CLI account. Do not commit or
  share this state directory; authentication and token refresh remain `agy`'s
  responsibility.

### Native file writes

Start Pi from the intended workspace and run `/agy-acp native-writes on`, then
select an `antigravity-acp` model. The command saves `"nativeWrites": true` in
`antigravity-acp.json` and switches the mode for the next turn without clearing Pi's conversation
history. Run `/agy-acp native-writes` to check it or `/agy-acp native-writes off`
to switch back. You can also edit the JSON file directly and restart Pi. Native
writes are off by default. Other providers are unchanged. The bridge
keeps Pi's read tools, removes Pi `edit` and `write` from Antigravity's tool
list, and enables `replace_file_content`, `multi_replace_file_content`, and
`write_to_file` in agy. Depending on the agy version, ACP may report these as
`edit_file`, `write_file`, or `create_file`.

Leave Pi `edit` and `write` enabled in Pi itself: their availability on each
request determines whether the corresponding native operation may be approved.
A read-only Pi request does not gain write access. Even without a Pi sandbox
or permission extensions, the bridge automatically grants one-time ACP
approvals only for identified native writes whose reported and requested
paths agree and resolve inside the Pi launch directory (by default,
`nativeWriteScope: "workspace"`). Set `/agy-acp config nativeWriteScope unrestricted`
to allow native writes to any filesystem path, matching Pi's built-in `edit`/`write`
tools while still requiring consistent reported and requested targets. There is no prompt.
Native agy shell is not enabled; any Pi shell tool that was already enabled
keeps its existing permissions. This is not an OS sandbox. Native writes
execute in agy, so they bypass Pi's `tool_call` permission extensions. Do not
use this mode where those extensions must review writes.

Finished native file operations appear in the Pi chat and are saved in the
session. Press `Ctrl+O` to expand their diffs when agy reports one. Failed
writes are shown without a proposed diff; very large previews are bounded.
These entries do not run a Pi tool. Completed writes are added to Pi's
compaction file lists, and when another provider's model takes over, a short
note naming the changed files is appended to the agy reply that made them (agy
itself already remembers its own writes, so its requests are unchanged).

The mode uses a separate `native-writes` subdirectory under the configured
state directory for agy's internal settings and session state.

## Models and context

- **Discovery and caching:** Loading the extension restores `catalog.json` (or
  seeds from the hardcoded cold-start catalog in `src/models.ts`) without
  starting `agy`. Non-forced refreshes (Pi startup or opening `/model`) reuse
  `catalog.json` without spawning `agy` whenever cached models match the current
  `agy` binary fingerprint. Live ACP discovery runs when no matching cache
  exists, on `/agy-acp refresh`, on the first live request, or after an `agy`
  binary upgrade once refreshed or restarted. Standalone discovery stops its
  temporary ACP process afterward, and idle ACP processes shut down
  automatically after sessions expire.
- **Reasoning levels:** The `/model` selector exposes only the levels offered
  for each model (`low`, `medium`, `high`, `xhigh`, `max`). Direct requests map
  `minimal` to `low`, clamp requested levels to the nearest offered effort, and
  treat `off` as the runtime default (`high`).
- **Context windows and replay:** Context windows and max output token limits
  are resolved statically from `src/models.ts` (`1M` for Gemini and Claude
  families, `128K` for GPT-OSS) so Pi's context gauge and compaction thresholds
  work immediately from startup without adopting `agy`'s tier-clamped 512K
  `max_context_tokens`. History replay uses a 160,000-byte budget (with a
  50,000-byte preamble cap for `<harness_tool_instructions>`)—older turns can be
  omitted to fit, while recent historical images are preserved natively when
  image input is supported.

## Usage and costs

Usage comes from the ACP session rather than per-step HTTP headers. Parked
`toolUse` steps emit zero usage; statistics arrive on the final step when the
ACP turn completes (accumulated across any automatic `max_tokens` continuations)
whenever `session/prompt` reports usage.

The extension separates cumulative turn consumption from final-call context
occupancy:

- `output` and `reasoning` preserve cumulative turn totals; prompt buckets
  (`input`, `cacheRead`, `cacheWrite`) stay unscaled when within `totalTokens`
  and are proportionally scaled to `totalTokens` on multi-step turns (preserving
  cache hit ratios) so Pi's silent-overflow check (`input + cacheRead >
  contextWindow`) does not falsely compact long tool-calling turns.
- `totalTokens` (feeding Pi's context meter and auto-compaction threshold) uses
  the final call's live token occupancy when reported by `agy`, falling back to
  the same turn's session metadata estimate and then a final-segment average
  estimate.
- Prompt tokens scaled out of the assistant message are recorded as a separate
  `agy_rounds` usage entry (`pi.appendUsage`) for the current Pi session, so
  footer and `/session` totals still count every internal round.

Default model prices are zero because upstream pricing is unavailable. With Pi
pricing overrides, flat per-million rates price the message and `agy_rounds`
entries, which together cover cumulative turn buckets; tiered
`inputTokensAbove` rules evaluate each part's own prompt tokens. These numbers are estimates,
not an invoice or a promise of free access.

Read-only SQLite inspection is restricted strictly to session-scoped databases
inside the state directory (for context windows, occupancy estimates, and hidden
terminal API error detection); the extension never reads global `agy` databases
or invokes/distributes binary patches.

## Compatibility limits

- Requires Node.js >= 22.19.0, Pi (`@earendil-works/*`) 1.5.x, and `agy` >=
  1.5.22. Older `@mariozechner/*` Pi interfaces are not supported.
- Sampling parameters, output limits, forced `toolChoice`, and provider-scoped
  environment overrides are not mapped to ACP.

See [verification](development.md#verification) for the automated test and
compatibility scope.
