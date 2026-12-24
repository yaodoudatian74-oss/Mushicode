---
name: mushicode
description: User guide and reference for Mushi Code (interactive CLI, headless execution, slash commands, shortcuts, permissions, skills, and plugins). Use this when a user asks what Mushi Code is or how to use its CLI or features.
description_localized:
  ja: Mushi Codeのユーザーガイドおよびリファレンス（インタラクティブCLI、ヘッドレス実行、スラッシュコマンド、ショートカット、権限、スキル、プラグイン）。ユーザーがMushi Codeとは何か、またはそのCLIや機能の使い方を尋ねた際に使用する。
user-invocable: false
---

# Mushi Code

Mushi Code is a customizable AI coding agent for the terminal (`mushi`), for macOS and Linux. It is an unofficial, insect-themed fork of Sakana AI's open-source Sakana Code, not made or endorsed by Sakana AI. There is no desktop app.

## Key facts

- **Platforms:** macOS and Linux.
- **Sign-in:** Authenticate with a Sakana AI account via browser (`mushi login`) or paste an API key (`mushi login --manual`, or the `SAKANA_API_KEY` environment variable).
- **Models & Effort:** Defaults to Sakana AI's `Fugu Max` model, with selectable reasoning effort (`high`, `xhigh`).
- **Side by side:** Settings live in `~/.mushi`, apart from Sakana Code's `~/.sakana`, so both can be installed together.

## Interactive CLI (`mushi` TUI)

- `mushi` — Launch interactive TUI in the current directory (`-C <dir>` to specify workspace).
- `mushi resume` — Open interactive picker to reopen a past session (`mushi resume --last` for most recent, or `mushi resume "<name or id>"`).
- `mushi doctor` — Verify configuration, credentials, and sandbox support.
- `mushi update` — Only for signed release builds; a source build is updated by rebuilding it.

### CLI Slash Commands

| Command | Description |
| --- | --- |
| `/help` | List all slash commands and keyboard shortcuts |
| `/status` | Show active session, model, effort, workspace, permission mode, network, and web search state |
| `/usage` | Show plan usage percentages and window/weekly reset timers |
| `/model [name]` | Open the model and reasoning effort picker |
| `/effort [level]` | Switch reasoning effort (`high`, `xhigh`) |
| `/compact` | Compact the conversation history to free up context |
| `/copy` | Copy the last response to the clipboard |
| `/edit [seed]` | Edit the prompt draft in `$VISUAL` or `$EDITOR` |
| `/clear` | Clear the screen and start a fresh chat session |
| `/resume` | Reopen a past session in this workspace |
| `/rename <name>` | Name the current session so `/resume` can find it |
| `/login` / `/logout` | Sign in or remove the stored API key |
| `/exit` (or `/quit`) | Quit Mushi Code |

### CLI Keyboard Shortcuts

- `Enter`: Submit prompt (or insert newline after trailing `\`).
- `Shift+Enter` / `Alt+Enter` / `Ctrl+Enter` / `Ctrl+J`: Insert newline without sending.
- `Up` / `Down`: Recall previous / next prompt from history (at top/bottom edge of draft).
- `Shift+Tab`: Switch permission mode between `workspace-write` and `read-only` (from `full-access`, back to `workspace-write`).
- `Ctrl+G`: Edit current prompt in `$VISUAL` or `$EDITOR`.
- `Ctrl+O`: Open the tool call view: every tool call this session, the selected one with its full command and output (`Esc` returns to the chat; the turn keeps running).
- `Ctrl+Z`: Undo last composer edit.
- `Alt+Left` / `Alt+Right` (`Alt+B` / `Alt+F`): Move cursor by word.
- `Ctrl+A` / `Ctrl+E`: Jump to start / end of line.
- `Ctrl+W` / `Ctrl+U` / `Ctrl+K`: Delete word backward / kill to start or end of line.
- `Esc`: Interrupt running response, close modal, or clear draft.
- `Ctrl+C`: Interrupt running turn, clear non-empty input, or press twice on empty input to quit.
- `Ctrl+D`: Interrupt running turn, or quit immediately when composer is empty.

## Headless & Scripting (`mushi exec` / `-p`)

- `mushi exec "<prompt>"` or `mushi -p "<prompt>"`: Run one turn non-interactively and print the final response to `stdout`.
- `echo "review the current git diff" | mushi -p` (or `cat prompt.txt | mushi exec -`): Read the prompt from `stdin` when `PROMPT` is omitted or `-`.
- `--json`: Emit machine-readable JSONL event stream on `stdout`.
- `-o, --output-last-message <PATH>`: Save the final assistant message to `<PATH>`.
- `--permission-mode <read-only|workspace-write|full-access>` (or `--yolo` for `full-access`).
- `--deny-network`: Block network access in sandboxed shell commands (allowed by default).
- `--model <NAME>`, `--effort <high|xhigh>`, `--no-web-search`, `-C / --cwd <DIR>`.

## Configuration & Storage Paths (`$MUSHI_HOME`, default `~/.mushi`)

| Item | Path |
| --- | --- |
| User config | `~/.mushi/config.toml` |
| Session transcripts | `<project>/.mushi/sessions/<id>.jsonl` |
| User skills | `~/.mushi/skills/<name>/SKILL.md` |
| Shared user skills | `~/.agents/skills/<name>/SKILL.md` |
| Project skills | `<project>/.mushi/skills/<name>/SKILL.md` |
| Shared project skills | `<project>/.agents/skills/<name>/SKILL.md` |
| Project instructions | `<project>/AGENTS.md` |
| Application log | `~/.mushi/application-log.txt` |
| CLI log | `~/.mushi/cli-log.txt` |

### Configuration Reference (`config.toml`)

Mushi Code accepts hand-authored TOML configuration at the global level (`~/.mushi/config.toml` or `$MUSHI_HOME/config.toml`) and the project level (`<workspace>/.mushi/config.toml`). Secrets such as API keys are stored in the OS Keychain or `~/.mushi/credentials.json` and are **never** stored in `config.toml`.

**Precedence:**
For settings available from multiple sources: explicit CLI flags > environment variables > the applicable config file > built-in defaults. Project configuration controls middleware activation only; it does not override global settings.

**Supported sections and keys:**
- `[runtime.client]` (Global)
  - `web_search = true|false`: Enable/disable server-side web search tool by default in the CLI (default: `true`; overridden by `--no-web-search`).
- `[runtime.context]` (Global)
  - `auto_compact_tokens = <int>`: Custom token threshold triggering automatic conversation history compaction.
- `[runtime.tool_activation.modules]` (Global)
  - `"<module-id>" = true|false`: Enable or disable specific tool modules (e.g., `"@std/fs" = true`, `"@std/continue" = false`).
- `[runtime.tool_services."<module-id>"]` (Global)
  - `"<service-id>" = true|false`: Granular service toggles for multi-service modules (e.g. Google Workspace).
- `[runtime.component_parameters.components."<module-id>"]` (Global)
  - Overrides for extension manifest `[parameters]` (e.g., `max_bytes = 40000` for `@std/output-limit`).
- `[runtime.middleware_activation]` (Project: `<workspace>/.mushi/config.toml`)
  - `enabled = true|false`: Master switch for all middleware in the workspace.
  - `[runtime.middleware_activation.modules]`: `"<module-id>" = true|false` (projects are opt-out; omitted modules stay enabled).

**Example `~/.mushi/config.toml` (Global):**
```toml
[runtime.client]
web_search = true

[runtime.context]
auto_compact_tokens = 272000

[runtime.tool_activation.modules]
"@std/fs" = true
"@std/shell" = true
"@std/continue" = false

[runtime.component_parameters.components."@std/output-limit"]
max_bytes = 40000
```

**Example `<workspace>/.mushi/config.toml` (Project, committed to git):**
```toml
[runtime.middleware_activation]
enabled = true

[runtime.middleware_activation.modules]
"@std/agents-md-loader" = true
"@std/read-before-write" = true
"@std/output-limit" = false
```

## Extending Mushi Code

- **Middleware** (`middleware.wasm_module`): Runs at hooks (`model.before_call`, `tool.before_execute`, etc.) to inspect/modify prompts, inject tools, or gate tool execution.
- **Tools** (`tool.wasm_module`): Add portable Wasm tools callable by the model.
- **Engine** (`engine.wasm_module`): Customizes the agent turn loop.
- **Skills**: Markdown files under `skills/<name>/SKILL.md` in either `.mushi` or `.agents`, in your home or project directory. Project skills override user skills with the same name; within each scope, `.agents` wins.
- **Reporting issues**: Open an issue at https://github.com/yaodoudatian74-oss/Mushicode/issues.
