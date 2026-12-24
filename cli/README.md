# mushi

The terminal frontend for [mushicode-core](../core/README.md). The core
library runs in-process and owns the agent logic.

See the **[CLI user guide](../docs/USER_GUIDE.md#1-interactive-cli-mushi-tui)**
for a walkthrough, and [Issues](https://github.com/yaodoudatian74-oss/Mushicode/issues) for bug reports.

```bash
mushi                        # launch the interactive terminal UI (TUI)
mushi resume                 # pick a past session in this workspace to reopen
mushi resume --last          # reopen the most recently active session
mushi resume "flaky hunt"    # reopen a session by its /rename name or short ID
mushi resume --last --fork   # continue in a copy of a session, leaving the original as it is
mushi exec "fix the tests"   # run one prompt headlessly and exit
echo "prompt" | mushi -p     # pipe a prompt in from stdin
mushi exec … --json          # emit machine-readable JSONL event stream
mushi exec … -o out.md       # write the final assistant message to a file
mushi login                  # browser sign-in; stores the key on this machine
mushi login --manual         # paste a key instead (default over SSH / headless)
mushi login --browser        # force the browser flow
mushi logout                 # remove the stored key
mushi doctor                 # report effective config, auth, and sandbox state
mushi update                 # install the latest release (release builds)
mushi module list            # list middleware modules + load status
mushi module check <path>    # validate one module (middleware or engine)
mushi module new @me/guard --kind middleware --language go --hooks tool.before_execute
mushi module build guard/manifest.toml
```

## Interactive TUI (`mushi` & `mushi resume`)

Running `mushi` (or `mushi resume`) opens the interactive terminal UI in the
current workspace (`-C` / `--cwd <DIR>` overrides the workspace directory).

### Slash commands

Type `/` in the composer to open the command palette (`Up`/`Down` to select,
`Tab` to complete, `Enter` to run):

| Command | Description |
| --- | --- |
| `/help` | List the commands and keyboard shortcuts |
| `/status` | Show the session, model, reasoning effort, workspace, permissions, network, and web search state |
| `/usage` | Show plan usage percentages and when limits reset |
| `/model [name]` | Switch the model and reasoning effort |
| `/effort [level]` | Switch the reasoning effort (`high`, `xhigh`) |
| `/compact` | Compact the conversation to free up context |
| `/copy` | Copy the last response to the clipboard |
| `/edit [seed]` | Edit the prompt in `$VISUAL` or `$EDITOR` |
| `/clear` | Clear the screen and start a new chat |
| `/resume` | Reopen a past session in this workspace |
| `/fork` | Continue in a copy of this session |
| `/rename <name>` | Name this session so `/resume` can find it |
| `/login` | Sign in and store an API key on this machine |
| `/logout` | Sign out and remove the stored API key |
| `/exit` (alias: `/quit`) | Quit Mushi Code |

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Enter` | Submit prompt (or insert newline if the line ends with `\`) |
| `Shift+Enter` / `Alt+Enter` / `Ctrl+Enter` / `Ctrl+J` | Insert a newline without sending |
| `Up` / `Down` | Move across lines in a multi-line draft, or recall previous / next prompt at the top/bottom edge |
| `Ctrl+R` | Search earlier prompts for the text you type (`Ctrl+R` again for an older match, `Enter` to edit it in the composer, `Esc` to go back to your draft) |
| `Shift+Tab` | Switch permission mode between `workspace-write` and `read-only` (from `full-access`, back to `workspace-write`) |
| `Ctrl+G` | Edit the current prompt in `$VISUAL` or `$EDITOR` |
| `Ctrl+O` | Open the tool call view: every tool call this session, the selected one with its full command and output (`Esc` returns to the chat; the turn keeps running) |
| `Ctrl+Z` | Undo the last composer edit |
| `Alt+Left` / `Alt+Right` (or `Alt+B` / `Alt+F`) | Move cursor by word |
| `Ctrl+A` / `Ctrl+E` (or `Home` / `End`) | Jump to the start / end of the line |
| `Ctrl+W` / `Alt+Backspace` | Delete the word before the cursor |
| `Ctrl+U` / `Ctrl+K` | Delete to the start / end of the line |
| `Esc` | Stop the running response, close an open modal, or press twice to clear what you typed |
| `Ctrl+C` | Stop a running turn, clear non-empty input, or press twice on empty input to quit |
| `Ctrl+D` | Stop a running turn, or quit when the composer is empty |

## Headless & scripting (`mushi exec` / `-p`)

Use `mushi exec [PROMPT]` or `-p` / `--prompt [PROMPT]` for non-interactive
automation and shell pipelines. Omit `PROMPT` (or pass `-`) to read the prompt
from `stdin`:

Headless runs load repository instructions without a trust prompt. Only run
them on code you trust. For untrusted code, use an isolated CI runner without
access to sensitive credentials and with restricted network access.
`--deny-network` limits shell commands, not Mushi Code's own model connection.

```sh
# Direct prompt
mushi exec "run cargo test and summarize any failures"

# Stdin pipeline
echo "review the current git diff for bugs" | mushi -p
cat prompt.txt | mushi exec -

# Machine-readable JSONL event stream on stdout + save final message
mushi exec "generate release notes" --json -o RELEASE_NOTES.md
```

### Global & headless flags

| Flag | Description |
| --- | --- |
| `-p, --prompt [PROMPT]` | Run one prompt headlessly and exit (shorthand for `exec`) |
| `-C, --cwd <DIR>` (alias: `--cd`) | Working directory for the session |
| `--model <NAME>` | Override the model for this run (over `MUSHI_MODEL`) |
| `--effort <NAME>` | Override reasoning effort (`high`, `xhigh`; over `MUSHI_REASONING_EFFORT`) |
| `--permission-mode <MODE>` | Sandbox mode: `read-only`, `workspace-write` (default), or `full-access` |
| `--yolo` | Shorthand for `--permission-mode full-access` |
| `--deny-network` | Block network access in sandboxed shell commands |
| `--no-web-search` | Disable the provider's `web_search` tool for this run |
| `--json` | Emit JSONL events (`exec` / `-p`) |
| `-o, --output-last-message <PATH>` | Write the final assistant message to `<PATH>` (`exec` / `-p`) |

## Auth & environment

- Builds with the `keychain` feature use the system Keychain (service
  `mushicode`). Default builds use `$MUSHI_HOME/credentials.json`
  (owner-only, plain text; `MUSHI_HOME` defaults to `~/.mushi`).
- Env: `SAKANA_API_KEY`, `MUSHI_MODEL`, and `MUSHI_REASONING_EFFORT` override the defaults.
- Theme: the terminal UI asks the terminal for its background and paints a
  dark or a light palette to match; `MUSHI_THEME=dark` or `light` forces one.
- Web search: the provider's `web_search` tool is on by default. Switch it
  off for one run with `--no-web-search`, or persistently with
  `[runtime.client] web_search = false` in `$MUSHI_HOME/config.toml`.
  `doctor` reports the effective setting.
- Configuration reference: see [Configuration Reference (`config.toml`)](../docs/USER_GUIDE.md#3-configuration-reference-configtoml) for supported keys, types, precedence, and working examples.
- `doctor` exits non-zero when no key is configured, so it works as a
  preflight check in scripts.

## Install & updates

```bash
cargo install --git https://github.com/yaodoudatian74-oss/Mushicode mushicode --locked
```

Rerun it with `--force` to update. Mushi Code has no release server, so it
never downloads or replaces itself: `mushi update` and `mushi install` only
work in a build stamped with `MUSHI_RELEASE_VERSION`, an update host
(`MUSHI_CODE_BUILD_UPDATER_BASE_URL`) and a signing key
(`MUSHI_UPDATE_PUBKEY`) of your own.

## Build

```bash
cd cli
cargo build --release
cargo test
```
