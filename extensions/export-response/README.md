# export-response

Pi extension for exporting or viewing completed assistant responses from the active session branch.

## Usage

```text
/export-response
/export-response mdd
/export-response save [path]
/export-response pick
/export-response menu
```

- `/export-response` (or `/export-response menu`) opens the action menu targeting the latest final assistant response (`stopReason === "stop"`). Press `p` or `Tab` to switch directly into the response picker.
- `/export-response pick` opens the side-by-side response picker directly (one-liner list on the left, live preview on the right; stacks vertically below 90 columns).
- `/export-response mdd` opens the latest final response in `mdd`.
- `/export-response save [path]` saves the latest final response to a file.

## Keybindings

### Action menu
- `↑`/`↓` or `j`/`k` — move selection
- `m` — open targeted response in `mdd`
- `s` — save targeted response to a file
- `p` or `Tab` — switch to the response picker
- `Enter` — run the highlighted item
- `Esc` or `q` — cancel

### Response picker
- `↑`/`↓` or `j`/`k` — select response and update the live preview
- `m` — open highlighted response in `mdd`
- `s` — save highlighted response to a file
- `Enter` or `Tab` — return to the action menu with the highlighted response targeted
- `Esc` or `q` — cancel

## Default filename

When saving without an explicit path, the prompt prefills:

```text
pi_<YYYYMMDD>_<session>_r<n>.md
```

- `<YYYYMMDD>` is the local date.
- `<session>` is the slugified session name from `ctx.sessionManager.getSessionName()` (omitted when the session is unnamed, producing `pi_<YYYYMMDD>_r<n>.md`).
- `<n>` is the 1-based chronological index of the final response on the current branch.

Passing a directory path (or a path ending in `/`) appends the default filename automatically. Existing files prompt for overwrite confirmation in TUI mode.

## Interactive viewers (`mdd`) and Rex splits

When running inside [Rex](https://www.superlogical.com/rex/docs) (`REX_BLOCK` set), `mdd` opens in a right-hand Rex split beside Pi so Pi's TUI stays live. The split closes and removes its temporary file automatically when `mdd` exits. Outside Rex, `mdd` falls back to suspending Pi's TUI while the viewer runs.

## Requirements

- `mdd` on `PATH` for the `mdd` action
- Optional: `rex` CLI and an active Rex session (`REX_BLOCK`) for split panes
