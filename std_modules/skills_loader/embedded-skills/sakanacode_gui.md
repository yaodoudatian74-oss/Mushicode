---
name: sakanacode_gui
description: User guide for the Sakana Code Desktop GUI (projects, composer, attachments, steering, permission modes, settings, and keyboard shortcuts). Use this when a user asks how to operate the Sakana Code Desktop app.
_sakana_supported_ui_kinds: ["gui"]
user-invocable: false
---

# Sakana Code Desktop App (GUI)

## Multi-linguality & UI Labels

The Sakana Code Desktop GUI supports English and Japanese (**Settings → General → Language**). When responding in Japanese, use the localized labels below:

| English | Japanese |
| --- | --- |
| Settings | 設定 |
| Back to chat | チャットに戻る |
| General | 一般 |
| Tools | ツール |
| Packages | パッケージ |
| Update | 更新 |
| Account | アカウント |
| Contact us | お問い合わせ |
| Projects | プロジェクト |
| Chats | チャット |
| New chat | 新しいチャット |
| Add | 追加 |

Note: Tool permission controls inside **Settings → Tools** (**Connect**, **Disconnect**, **Read**, **Read + write**, **Off**) remain in English in both locales.

## Core Workflows

### 1. Starting a Project vs. Ad-Hoc Chat

- **Project (`⌘O` / `Ctrl+O` or `+` next to Projects):**
  1. Click the **+** button beside **Projects (プロジェクト)** in the sidebar (or press `⌘O` / `Ctrl+O`).
  2. Choose a local folder in the file picker.
  3. Confirm the project name and click **Add (追加)**.
  4. Project sessions run in that directory, load `<project>/AGENTS.md` and skills from `<project>/.sakana/skills/` and `<project>/.agents/skills/`, and enable the right-hand workspace file tree panel.
- **Ad-Hoc Chat (`⌘N` / `Ctrl+N`):**
  - Press `⌘N` / `Ctrl+N` (or click the new chat button) to start a standalone conversation in an isolated scratch workspace without selecting a folder.

### 2. Composer, Attachments & Steering

- **Attachments & Clipboard Images:** Click `+` in the composer, drag and drop files onto the window, or press `⌘V` / `Ctrl+V` to paste images directly from the clipboard.
- **Prompt History:** Press `↑` / `↓` (at the top/bottom edge of the input) or `Ctrl+P` / `Ctrl+N` to recall previous prompts.
- **Enter Key Behavior:** Toggle between `Enter to send` (`Shift+Enter` for newline) and `Enter for newline` (`⌘Enter` / `Ctrl+Enter` to send) under **Settings → General**.
- **Steering & Queuing:** While a turn is running, submit another message to queue it. Use the queue action button to switch between **Steer** (redirect the current turn at the next boundary) and **Queue** (run after the current turn finishes).

### 3. Models, Effort & Permission Modes

In the composer toolbar:
- **Model & Reasoning Effort:** Switch models and select reasoning effort (`High`, `Extra High`).
- **Permission Mode:** Choose **Read Only**, **Workspace Write** (default), or **Full Access**.

### 4. Checking Quota, Updating & Reporting Feedback

- **Usage / Quota:** Open **Settings → Account (設定 → アカウント)** to check current window/weekly usage and reset times.
- **App Updates:** Open **Settings → Update (設定 → 更新)** to check for updates, restart to apply an update, or view open-source licenses.
- **Bug Reports:** Open **Settings → Contact us (設定 → お問い合わせ)** to submit feedback with optional diagnostic metadata and logs.

## Keyboard Shortcuts

### Global

- `⌘N` (`Ctrl+N`): Start a new chat
- `⌘O` (`Ctrl+O`): Open / add a project folder
- `⌘⌥P` (`Ctrl+Alt+P`): Pin or unpin the active chat
- `⌘K` (`Ctrl+K`): Search across sessions
- `⌘,` (`Ctrl+,`): Open Settings (`Esc` to close Settings or dialogs)
- `⌃⌘S` (`Ctrl+S`): Toggle the left sidebar
- `⌘[` / `⌘]` (`Ctrl+[` / `Ctrl+]`): Navigate back / forward in session history
- `⇧⌘[` / `⇧⌘]` (`Ctrl+Shift+[` / `Ctrl+Shift+]`): Select the previous / next session in the sidebar

### Composer (Input Box)

- `↑` / `↓` or `Ctrl+P` / `Ctrl+N`: Recall previous / next prompt from history
- `Esc` (or `Ctrl+[` on macOS): Move focus from the composer to the conversation history pane

### Conversation History Pane

- `j` / `k`: Scroll down / up
- `p` / `n`: Jump to the previous / next user message
- `G`: Jump to the bottom of the chat history
