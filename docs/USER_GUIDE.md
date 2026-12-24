# Mushi Code User Guide

[English](USER_GUIDE.md) | [日本語](USER_GUIDE_JA.md)

Mushi Code is an AI coding agent for the terminal (`mushi`), for macOS and Linux. It is an unofficial, insect-themed fork of Sakana AI's open-source Sakana Code. There is no desktop app.

---

## Contents

1. [Interactive CLI (`mushi` TUI)](#1-interactive-cli-mushi-tui)
   - [Installation & Authentication](#installation--authentication)
   - [Starting & Resuming Sessions](#starting--resuming-sessions)
   - [Slash Commands](#slash-commands)
   - [CLI Keyboard Shortcuts](#cli-keyboard-shortcuts)
   - [Permission Modes & Sandboxing](#permission-modes--sandboxing)
2. [Headless & Scripting (`mushi exec` / `-p`)](#2-headless--scripting-mushi-exec---p)
   - [One-Shot Execution & Stdin Piping](#one-shot-execution--stdin-piping)
   - [JSON Event Streams & Output Files](#json-event-streams--output-files)
   - [CLI Flags Reference](#cli-flags-reference)
   - [Environment Variables & Storage Paths](#environment-variables--storage-paths)
3. [Configuration Reference (`config.toml`)](#3-configuration-reference-configtoml)
   - [Precedence Order](#precedence-order)
   - [Configuration Scopes & Paths](#configuration-scopes--paths)
   - [Supported Keys & Sections](#supported-keys--sections)
   - [Example Configurations](#example-configurations)

---

## 1. Interactive CLI (`mushi` TUI)

### Installation & Authentication

Install the `mushi` CLI on macOS or Linux:

```sh
cargo install --git https://github.com/yaodoudatian74-oss/Mushicode mushicode --locked
```

Sign in and verify your setup:

```sh
mushi login             # Opens browser sign-in (falls back to manual paste over SSH)
mushi login --manual    # Paste an API key directly in the terminal
mushi login --browser   # Force browser sign-in
mushi doctor            # Verify configuration, credentials, and sandbox support
mushi logout            # Remove stored API key
```

### Starting & Resuming Sessions

```sh
mushi                        # Launch interactive TUI in the current directory
mushi -C /path/to/repo       # Launch interactive TUI in a specific workspace
mushi resume                 # Open interactive picker of past sessions in this workspace
mushi resume --last          # Reopen the most recently active session immediately
mushi resume "auth refactor" # Reopen a session by its /rename title or short session ID
mushi resume --last --fork   # Continue in a copy of a session (by name, ID, or --last); the original is left as it is
```

Sessions created in a project directory store their transcripts under that project (`<project>/.mushi/sessions/`).

### Slash Commands

Type `/` in the composer to open the command palette (`↑`/`↓` to select, `Tab` to complete, `Enter` to run):

| Command | Description |
| --- | --- |
| `/help` | List all slash commands and keyboard shortcuts |
| `/status` | Show active session ID/name, model, effort, workspace, permission mode, network, and web search state |
| `/usage` | Show plan usage percentages and window/weekly reset times |
| `/model [name]` | Open the interactive model + reasoning effort picker (or switch directly) |
| `/effort [level]` | Switch reasoning effort (`high`, `xhigh`) |
| `/compact` | Compact conversation history to free up context window space |
| `/copy` | Copy the last response to the clipboard |
| `/edit [seed]` | Edit the current prompt draft in `$VISUAL` or `$EDITOR` |
| `/clear` | Clear the terminal screen and start a fresh chat session |
| `/resume` | Open the session picker to switch to a past session in this workspace |
| `/fork` | Copy the current session into a new one and continue there; the original stays in `/resume` |
| `/rename <name>` | Give the current session a memorable name for `/resume` (empty clears the name) |
| `/login` | Sign in and store an API key |
| `/logout` | Sign out and remove the stored API key |
| `/exit` (alias: `/quit`) | Quit Mushi Code |

### CLI Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Enter` | Submit prompt (or insert newline if the line ends with `\`) |
| `Shift+Enter` / `Alt+Enter` / `Ctrl+Enter` / `Ctrl+J` | Insert a newline without sending |
| `Up` / `Down` | Move cursor across lines in a multi-line draft, or recall previous / next prompt at the top/bottom edge |
| `Ctrl+R` | Search earlier prompts for the text you type (`Ctrl+R` again for an older match, `Enter` to edit it in the composer, `Esc` to go back to your draft) |
| `Shift+Tab` | Switch permission mode between `workspace-write` and `read-only` (from `full-access`, back to `workspace-write`) |
| `Ctrl+G` | Open the current draft in `$VISUAL` or `$EDITOR` |
| `Ctrl+O` | Open the tool call view: every tool call this session, the selected one with its full command and output (`Esc` returns to the chat; the turn keeps running) |
| `Ctrl+Z` | Undo the last composer edit |
| `Alt+Left` / `Alt+Right` (or `Alt+B` / `Alt+F`) | Move cursor backward / forward by word |
| `Ctrl+A` / `Ctrl+E` (or `Home` / `End`) | Jump to start / end of line |
| `Ctrl+W` / `Alt+Backspace` | Delete word before cursor |
| `Ctrl+U` / `Ctrl+K` | Delete to start / end of line |
| `Esc` | Interrupt a running turn, close an open modal panel, or press twice to clear the composer draft |
| `Ctrl+C` | Interrupt a running turn, clear non-empty input, or press twice on empty input to quit |
| `Ctrl+D` | Interrupt a running turn, or quit immediately when composer is empty |

### Permission Modes & Sandboxing

In the TUI, press `Shift+Tab` while idle to switch between `workspace-write` and `read-only`, or pass `--permission-mode` at startup:

- **`workspace-write` (Default):** File writes and shell commands are confined to the workspace directory and temporary directories; `.git/hooks`, `.git/config`, `.cargo/config.toml`, and `.mushi` are protected from modification by file tools. Outbound network access is enabled by default (disable with `--deny-network`).
- **`read-only`:** Tools can read files but cannot write to disk; outbound network access in shell commands stays enabled (disable with `--deny-network`).
- **`full-access` (or `--yolo`):** Disables OS sandboxing completely.

On macOS, shell sandboxing uses `/usr/bin/sandbox-exec`. On Linux 6.2+, Landlock and seccomp are always enforced.

Bubblewrap (`/usr/bin/bwrap`) is required to provide the workspace-write protections. Mushi Code does not bundle bubblewrap, so users must install it separately.

On non-WSL Linux hosts, if bubblewrap is unavailable or cannot run, Mushi Code falls back to Landlock and seccomp with reduced sandbox protection. In this mode, sensitive workspace paths such as `.git/hooks`, `.git/config`, `.cargo/config.toml`, and `.mushi` may be modified by shell commands. A warning is displayed in the TUI at startup.

On WSL, a Linux command can start Windows programs, which run outside the sandbox. Mushi Code therefore uses bubblewrap in every mode except `full-access` to hide WSL's interop sockets (`/run/WSL`) from shell commands, so they cannot start Windows programs such as `cmd.exe`. There is no fallback on WSL: if bubblewrap is unavailable or cannot run, shell commands are refused outside `full-access`.

Run `mushi doctor` to check the active sandbox configuration.

---

## 2. Headless & Scripting (`mushi exec` / `-p`)

Use `mushi exec` or the `-p` / `--prompt` shorthand to run one turn non-interactively in scripts, CI pipelines, or shell pipelines.

Headless runs load repository instructions without a trust prompt. Only run them on code you trust. For untrusted code, use an isolated CI runner without access to sensitive credentials and with restricted network access. `--deny-network` limits shell commands, not Mushi Code’s own model connection.

### One-Shot Execution & Stdin Piping

```sh
# Pass the prompt as an argument
mushi exec "run cargo test and fix any failing unit tests"
mushi -p "summarize the architecture of core/src/engine"

# Pipe input from stdin (omit the prompt argument or pass '-')
echo "review the current git diff for bugs" | mushi -p
cat prompt.txt | mushi exec -
```

In headless mode, progress and tool activity stream to `stderr` whether or not `stderr` is a terminal, and the final assistant response is printed to `stdout`.

### JSON Event Streams & Output Files

- **Structured JSONL stream (`--json`):** Emits one JSON event per line to `stdout` covering session startup, tool invocations, streaming deltas, token usage, and turn completion:
  ```sh
  mushi exec "list all public structs in core/src/lib.rs" --json
  ```
- **Save final response (`-o` / `--output-last-message <PATH>`):** Writes only the final assistant message text to `<PATH>`:
  ```sh
  mushi exec "draft release notes for the last 5 commits" -o RELEASE_NOTES.md
  ```

### CLI Flags Reference

All global flags can be used with interactive `mushi`, `mushi resume`, or headless `mushi exec` / `-p`:

| Flag | Description |
| --- | --- |
| `-p, --prompt [PROMPT]` | Run one prompt headlessly and exit (reads stdin when `PROMPT` is omitted or `-`) |
| `-C, --cwd <DIR>` (alias: `--cd`) | Set the working directory for the session |
| `--model <NAME>` | Override the model for this run (overrides `MUSHI_MODEL`) |
| `--effort <NAME>` | Override reasoning effort: `high` or `xhigh` (overrides `MUSHI_REASONING_EFFORT`) |
| `--permission-mode <MODE>` | Sandbox mode: `read-only`, `workspace-write`, or `full-access` |
| `--yolo` | Shorthand for `--permission-mode full-access` (no sandbox) |
| `--deny-network` | Block network access inside sandboxed shell commands (in `read-only` and `workspace-write`) |
| `--no-web-search` | Disable the provider's `web_search` tool for this run |
| `--engine <ENGINE>` | Agent loop engine: `builtin` (default) or path to a Wasm engine `manifest.toml` |
| `--json` | Emit machine-readable JSONL events (`exec` / `-p`) or JSON array (`module list`) |
| `-o, --output-last-message <PATH>` | Write the final assistant message to `<PATH>` (`exec` / `-p`) |

### Environment Variables & Storage Paths

#### Environment Variables

| Variable | Description |
| --- | --- |
| `SAKANA_API_KEY` | API key override for authenticating model requests |
| `SAKANA_BASE_URL` | API base URL override (default: `https://api.sakana.ai/v1`) |
| `MUSHI_MODEL` | Default model identifier |
| `MUSHI_REASONING_EFFORT` | Default reasoning effort (`high`, `xhigh`) |
| `MUSHI_HOME` | Base directory for config, sessions, and skills (default: `~/.mushi`) |
| `MUSHI_THEME` | Force CLI theme palette (`dark` or `light`) |
| `MUSHI_DISABLE_AUTOUPDATE` | Set to `1` to disable background CLI self-updates |
| `MUSHI_NO_MODIFY_PATH` | Set to `1` to prevent `mushi install` from editing shell RC files |

#### Files & Directories (`$MUSHI_HOME`, default `~/.mushi`)

| Path | Purpose |
| --- | --- |
| `~/.mushi/config.toml` | User configuration (default model, `[runtime.client] web_search`, registered Wasm tool manifests) |
| `~/.mushi/credentials.json` | Fallback credential file on Linux and unsigned source builds (`0600` permissions; signed macOS builds use macOS Keychain `mushicode`) |
| `<project>/.mushi/sessions/<id>.jsonl` | Conversation transcripts and event trajectories |
| `~/.mushi/skills/<name>/SKILL.md` | User-level skills loaded across all workspaces |
| `~/.agents/skills/<name>/SKILL.md` | User-level skills shared with other agents |
| `<project>/.mushi/skills/<name>/SKILL.md` | Project-level skills (override user skills of the same name) |
| `<project>/.agents/skills/<name>/SKILL.md` | Project-level skills shared through the repository |
| `<project>/AGENTS.md` | Project instructions automatically loaded into the agent's context |
| `~/.mushi/cli-log.txt` | CLI diagnostic log (log records and panic backtraces) |

For skills with the same name, project skills take priority over user skills; within each scope, `.agents/skills` takes priority over `.mushi/skills`.

---

## 3. Configuration Reference (`config.toml`)

Mushi Code supports declarative, hand-authored TOML configuration files at both the user level and project level. API keys and credentials are never stored in `config.toml`.

### Precedence Order

For settings available from more than one source, explicit CLI flags take precedence over environment variables, then the applicable config file, then built-in defaults. The config files cover different settings: the project file controls middleware activation and does not override global settings.

### Configuration Scopes & Paths

| Scope | Location | Purpose & Behavior |
| --- | --- | --- |
| **Global / User** | `~/.mushi/config.toml`<br>(or `$MUSHI_HOME/config.toml`) | Shared across all workspaces. Common settings include `[runtime.client]`, `[runtime.context]`, `[runtime.tool_activation]`, `[runtime.tool_services]`, and `[runtime.component_parameters]`. |
| **Project / Workspace** | `<workspace>/.mushi/config.toml` | Can be committed to version control. Controls `[runtime.middleware_activation]` for that workspace. Individual middleware modules are enabled unless explicitly disabled or the master switch is off. |

> **Security Note:** Do not put API keys or credentials in `config.toml`. Authentication tokens are stored securely in the macOS Keychain (`mushicode`) or in `~/.mushi/credentials.json` with restricted `0600` permissions.

### Supported Keys & Sections

All configuration sections are organized under `[runtime.<section>]` tables. Saving one section preserves all sibling `[runtime.*]` sections.

| Section | Key | Type | Default | Scope | Description |
| --- | --- | --- | --- | --- | --- |
| `[runtime.client]` | `web_search` | boolean | `true` | Global | Controls whether the CLI enables the provider-side web search tool by default. Set to `false` to disable web search across CLI runs (can also be disabled per run with `--no-web-search`). |
| `[runtime.context]` | `auto_compact_tokens` | integer | Derived from model | Global | Threshold in tokens at which automatic conversation history compaction triggers. When unset, the threshold is automatically calculated from the active model's context window. |
| `[runtime.tool_activation.modules]` | `"<module-id>"` | boolean | Module default | Global | Explicitly enable (`true`) or disable (`false`) individual tool modules by ID (e.g., `"@std/fs"`, `"@std/shell"`, `"@std/continue"`). Omitted modules keep their own default. |
| `[runtime.tool_services."<module-id>"]` | `"<service-id>"` | boolean | Manifest default | Global | Granular service toggles for multi-service modules (e.g., enabling or disabling specific Google Workspace services). |
| `[runtime.component_parameters.components."<module-id>"]` | `<parameter-name>` | string / integer / boolean | Manifest default | Global | Overrides default parameters declared under `[parameters]` in an extension manifest (e.g. `max_bytes = 40000` for `@std/output-limit`). |
| `[runtime.middleware_activation]` | `enabled` | boolean | `true` | Project | Master switch for all middleware in the workspace. Setting `enabled = false` stops all middleware from executing in this project. |
| `[runtime.middleware_activation.modules]` | `"<module-id>"` | boolean | `true` (opt-out) | Project | Per-module middleware activation in the project. Projects are opt-out: any omitted module remains enabled. Set to `false` to disable a specific middleware for this project. |

### Example Configurations

#### Global Configuration (`~/.mushi/config.toml`)

```toml
# ~/.mushi/config.toml — Global User Configuration

[runtime.client]
# Enable or disable server-side web search by default in the CLI
web_search = true

[runtime.context]
# Explicitly set the token threshold for automatic conversation compaction
auto_compact_tokens = 272000

[runtime.tool_activation.modules]
# Explicit tool module overrides
"@std/fs" = true
"@std/shell" = true
"@std/continue" = false

[runtime.component_parameters.components."@std/output-limit"]
# Override max_bytes for @std/output-limit (values below 1024 are clamped to 1024)
max_bytes = 40000
```

#### Project-Level Configuration (`<workspace>/.mushi/config.toml`)

```toml
# .mushi/config.toml — Project Configuration (committed to git)

[runtime.middleware_activation]
# Master switch for middleware in this workspace
enabled = true

[runtime.middleware_activation.modules]
# Selectively disable specific middleware for this repository
"@std/agents-md-loader" = true
"@std/read-before-write" = true
"@std/output-limit" = false
```
