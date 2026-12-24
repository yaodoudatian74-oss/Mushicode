# Mushi Code ユーザーガイド

[English](USER_GUIDE.md) | [日本語](USER_GUIDE_JA.md)

Mushi Code（ムシコード）は、macOS / Linux 向けの **ターミナル CLI（`mushi`）** として利用できる AI コーディングエージェントです。Sakana AI のオープンソース「Sakana Code」を虫テーマに改造した非公式版で、デスクトップアプリはありません。

---

## 目次

1. [対話型 CLI（`mushi` TUI）](#1-対話型-climushi-tui)
   - [インストールと認証](#インストールと認証)
   - [セッションの開始と再開](#セッションの開始と再開)
   - [スラッシュコマンド](#スラッシュコマンド)
   - [CLI キーボードショートカット](#cli-キーボードショートカット)
   - [権限モードとサンドボックス](#権限モードとサンドボックス)
2. [ヘッドレス実行とスクリプト連携（`mushi exec` / `-p`）](#2-ヘッドレス実行とスクリプト連携mushi-exec---p)
   - [ワンショット実行と標準入力パイプ](#ワンショット実行と標準入力パイプ)
   - [JSON イベントストリームと出力ファイル保存](#json-イベントストリームと出力ファイル保存)
   - [CLI オプション一覧](#cli-オプション一覧)
   - [環境変数と保存先パス](#環境変数と保存先パス)
3. [設定ファイル仕様（`config.toml`）](#3-設定ファイル仕様configtoml)
   - [設定の優先順位](#設定の優先順位)
   - [設定ファイルの場所とスコープ](#設定ファイルの場所とスコープ)
   - [設定キー一覧](#設定キー一覧)
   - [設定例](#設定例)

---

## 1. 対話型 CLI（`mushi` TUI）

### インストールと認証

macOS または Linux で以下のワンライナーを実行してインストールします：

```sh
cargo install --git https://github.com/yaodoudatian74-oss/Mushicode mushicode --locked
```

サインインと動作確認：

```sh
mushi login             # ブラウザサインインを開く（SSH 接続時は手動貼り付けに自動フォールバック）
mushi login --manual    # ターミナル上で API キーを直接手動貼り付け
mushi login --browser   # ブラウザサインインを強制
mushi doctor            # 設定、認証状態、サンドボックス対応状況を確認
mushi logout            # 保存されている API キーを削除
```

### セッションの開始と再開

```sh
mushi                        # カレントディレクトリで対話型 TUI を起動
mushi -C /path/to/repo       # 指定したワークスペースで対話型 TUI を起動
mushi resume                 # このワークスペースの過去セッション選択一覧を開く
mushi resume --last          # 最も新しいセッションを直接再開
mushi resume "auth refactor" # /rename で付けた名前や短縮セッション ID で直接再開
mushi resume --last --fork   # セッション（名前・ID・--last で指定）のコピーで続行。元のセッションはそのまま
```

プロジェクトディレクトリ内で作成されたセッションの会話ログは、そのプロジェクト配下（`<project>/.mushi/sessions/`）に保存されます。

### スラッシュコマンド

コンポーザーで `/` を入力すると、コマンドパレットが開きます（`↑`/`↓` で選択、`Tab` で補完、`Enter` で実行）：

| コマンド | 説明 |
| --- | --- |
| `/help` | 利用可能なスラッシュコマンドとキーショートカットの一覧を表示 |
| `/status` | セッションID/名前、モデル、推論エフォート、ワークスペース、権限モード、ネットワーク、Web検索状態を表示 |
| `/usage` | プランの利用率および制限リセット日時の確認 |
| `/model [name]` | モデルと推論エフォートの選択ピッカーを開く（または直接指定） |
| `/effort [level]` | 推論エフォートを切り替え（`high`, `xhigh`） |
| `/compact` | 会話コンテキストを要約圧縮してトークン容量を確保 |
| `/copy` | 直前の応答をクリップボードにコピー |
| `/edit [seed]` | `$VISUAL` または `$EDITOR` でプロンプトを下書き編集 |
| `/clear` | 画面をクリアして新しいチャットセッションを開始 |
| `/resume` | セッションピッカーを開き、このワークスペースの過去セッションに切り替え |
| `/fork` | 現在のセッションを新しいセッションにコピーして続行（元のセッションは `/resume` に残る） |
| `/rename <name>` | `/resume` で見つけやすいようにセッションに名前を付与（空文字で解除） |
| `/login` | サインインして API キーを保存 |
| `/logout` | サインアウトして保存された API キーを削除 |
| `/exit`（別名: `/quit`） | Mushi Code を終了 |

### CLI キーボードショートカット

| キー | 操作 |
| --- | --- |
| `Enter` | プロンプトを送信（末尾が `\` の場合は改行を挿入） |
| `Shift+Enter` / `Alt+Enter` / `Ctrl+Enter` / `Ctrl+J` | 送信せずに改行を挿入 |
| `Up` / `Down` | 複数行の下書き内を行移動（先頭・末尾で行移動するとプロンプト入力履歴を呼び出し） |
| `Ctrl+R` | 入力した文字列を含む過去のプロンプトを検索（もう一度 `Ctrl+R` でさらに古い候補、`Enter` で入力欄に取り込んで編集、`Esc` で元の下書きに戻る） |
| `Shift+Tab` | 権限モードを `workspace-write` と `read-only` で切り替え（`full-access` からは `workspace-write` に戻る） |
| `Ctrl+G` | 現在の下書きを `$VISUAL` または `$EDITOR` で編集 |
| `Ctrl+O` | ツール呼び出しビューを開く：このセッションのツール呼び出しを一覧表示し、選択中の呼び出しのコマンドと出力を全文表示（`Esc` でチャットに戻る。実行中のターンは止まらない） |
| `Ctrl+Z` | 直前の入力を取り消す（Undo） |
| `Alt+Left` / `Alt+Right`（または `Alt+B` / `Alt+F`） | 単語単位でカーソルを前後に移動 |
| `Ctrl+A` / `Ctrl+E`（または `Home` / `End`） | 行頭 / 行末にジャンプ |
| `Ctrl+W` / `Alt+Backspace` | カーソル前の 1 単語を削除 |
| `Ctrl+U` / `Ctrl+K` | カーソル位置から行頭 / 行末まで一括削除 |
| `Esc` | 実行中の応答を中断、開いているモーダルパネルを閉じる、または 2 回押すと下書きを消去 |
| `Ctrl+C` | 実行中の中断、下書きの消去、入力欄が空の状態で 2 回押すと終了 |
| `Ctrl+D` | 実行中の中断、入力欄が空のときは直ちに終了 |

### 権限モードとサンドボックス

TUI 待機中に `Shift+Tab` で `workspace-write` と `read-only` を切り替えるか、起動時に `--permission-mode` オプションでモードを指定できます：

- **`workspace-write`（デフォルト）：** ファイル書き込みやシェル実行は対象ワークスペースおよび一時フォルダ内に制限されます。`.git/hooks`、`.git/config`、`.cargo/config.toml`、`.mushi` などの重要設定ファイルは書き換えから保護されます。シェルの外部ネットワーク接続は標準で許可されます（`--deny-network` で拒否可能）。
- **`read-only`：** ファイルの読み取りのみ可能で、書き込みは禁止されます。シェルの外部ネットワーク接続は標準で許可されます（`--deny-network` で拒否可能）。
- **`full-access`（または `--yolo`）：** OS のサンドボックス保護を無効化し、全領域へのアクセスを許可します。

macOS では、シェルのサンドボックス化に `/usr/bin/sandbox-exec` を使用します。Linux 6.2 以降では、Landlock と seccomp が常に適用されます。

`workspace-write` の保護を提供するには bubblewrap（`/usr/bin/bwrap`）が必要です。Mushi Code は bubblewrap を同梱していないため、別途インストールしてください。

WSL以外のLinuxホストでは、bubblewrap がインストールされていない、または実行できない場合、Mushi Code は Landlock と seccomp のみにフォールバックし、サンドボックスの保護が弱まります。このモードでは、`.git/hooks`、`.git/config`、`.cargo/config.toml`、`.mushi` などの重要なワークスペース内パスがシェルコマンドによって変更される可能性があります。TUI の起動時に警告が表示されます。

WSL では、Linux のコマンドから Windows プログラムを起動でき、起動されたプログラムはサンドボックスの外で動作します。そのため Mushi Code は、`full-access` 以外のすべてのモードで bubblewrap を使用して WSL の相互運用ソケット（`/run/WSL`）をシェルコマンドから隠し、`cmd.exe` などの Windows プログラムを起動できないようにします。WSL ではフォールバックはありません。bubblewrap がインストールされていない、または実行できない場合、`full-access` 以外ではシェルコマンドの実行が拒否されます。

現在のサンドボックス構成は `mushi doctor` で確認できます。

---

## 2. ヘッドレス実行とスクリプト連携（`mushi exec` / `-p`）

スクリプト、CI パイプライン、シェルの自動処理には、`mushi exec` または短縮形 `-p` / `--prompt` を使用して 1 ターンを非対話形式で実行できます。

ヘッドレス実行では、リポジトリの指示を信頼確認なしで読み込みます。信頼できるコードにのみ使用してください。信頼できないコードを扱う場合は、機密情報にアクセスできない分離された CI ランナーを使用し、外部ネットワークアクセスを制限してください。`--deny-network` はシェルコマンドの通信を制限するもので、Mushi Code 自体のモデル接続を制限するものではありません。

### ワンショット実行と標準入力パイプ

```sh
# プロンプトを直接引数として指定
mushi exec "cargo test を実行して失敗したテストを修正して"
mushi -p "core/src/engine のアーキテクチャ概要を説明して"

# 標準入力からパイプで渡す（プロンプトを省略するか '-' を指定）
echo "現在の git diff に潜むバグをレビューして" | mushi -p
cat prompt.txt | mushi exec -
```

ヘッドレスモードでは、処理状況やツールの実行経過は、`stderr` がターミナルかどうかによらず `stderr` に出力され、AI の最終回答本文のみが `stdout` に出力されます。

### JSON イベントストリームと出力ファイル保存

- **構造化 JSONL ストリーム（`--json`）：** セッション開始、ツール呼び出し、ストリーミング差分、トークン消費量、完了イベントを 1 行 1 JSON オブジェクトとして `stdout` に出力します：
  ```sh
  mushi exec "core/src/lib.rs 内の公開構造体を一覧化して" --json
  ```
- **最終回答のファイル保存（`-o` / `--output-last-message <PATH>`）：** 最終回答テキストのみを直接指定したファイルに書き出します：
  ```sh
  mushi exec "直近5つのコミットからリリースノートの下書きを作成して" -o RELEASE_NOTES.md
  ```

### CLI オプション一覧

対話型 `mushi`、セッション再開 `mushi resume`、ヘッドレス実行 `mushi exec` / `-p` で共通して利用できる主なオプションです：

| オプション | 説明 |
| --- | --- |
| `-p, --prompt [PROMPT]` | ヘッドレスで 1 プロンプトを実行して終了（省略時または `-` で標準入力から読み取り） |
| `-C, --cwd <DIR>`（別名: `--cd`） | セッションの作業ディレクトリを指定 |
| `--model <NAME>` | 使用するモデルを指定（環境変数 `MUSHI_MODEL` より優先） |
| `--effort <NAME>` | 推論エフォートを指定: `high`, `xhigh`（環境変数 `MUSHI_REASONING_EFFORT` より優先） |
| `--permission-mode <MODE>` | サンドボックスモード: `read-only`, `workspace-write`, `full-access` |
| `--yolo` | `--permission-mode full-access` の短縮形（サンドボックス無効） |
| `--deny-network` | サンドボックス内のシェルからのネットワークアクセスを遮断（`read-only` と `workspace-write` の両方） |
| `--no-web-search` | プロバイダーの Web 検索ツールを無効化 |
| `--engine <ENGINE>` | エージェントループエンジン: `builtin`（デフォルト）または Wasm エンジンの `manifest.toml` パス |
| `--json` | 機械可読な JSONL イベント（`exec` / `-p`）または JSON 配列（`module list`）を出力 |
| `-o, --output-last-message <PATH>` | 最終回答のメッセージ本文を指定したファイルに書き出し（`exec` / `-p`） |

### 環境変数と保存先パス

#### 主な環境変数

| 環境変数 | 説明 |
| --- | --- |
| `SAKANA_API_KEY` | モデルリクエストの認証に使用する API キー |
| `SAKANA_BASE_URL` | API ベース URL（デフォルト: `https://api.sakana.ai/v1`） |
| `MUSHI_MODEL` | デフォルトで使用するモデル名 |
| `MUSHI_REASONING_EFFORT` | デフォルトの推論エフォート（`high`, `xhigh`） |
| `MUSHI_HOME` | 設定、セッション、スキルの基底ディレクトリ（デフォルト: `~/.mushi`） |
| `MUSHI_THEME` | CLI の配色パレットを強制（`dark` または `light`） |
| `MUSHI_DISABLE_AUTOUPDATE` | `1` に設定すると CLI のバックグラウンド自動アップデートを無効化 |
| `MUSHI_NO_MODIFY_PATH` | `1` に設定すると `mushi install` によるシェル設定ファイルの変更を防止 |

#### ファイル・ディレクトリ構成（`$MUSHI_HOME`、デフォルト `~/.mushi`）

| パス | 用途 |
| --- | --- |
| `~/.mushi/config.toml` | ユーザー設定（デフォルトモデル、`[runtime.client] web_search`、Wasm ツール登録など） |
| `~/.mushi/credentials.json` | Linux および未署名ビルドでの認証情報ファイル（`0600` 権限。署名済み macOS ビルドはキーチェーンを使用） |
| `<project>/.mushi/sessions/<id>.jsonl` | 会話のログおよび実行イベント履歴 |
| `~/.mushi/skills/<name>/SKILL.md` | 全ワークスペースで読み込まれるユーザー共通スキル |
| `~/.agents/skills/<name>/SKILL.md` | 他のエージェントとも共有できるユーザー共通スキル |
| `<project>/.mushi/skills/<name>/SKILL.md` | プロジェクト個別スキル（同名のユーザースキルより優先） |
| `<project>/.agents/skills/<name>/SKILL.md` | リポジトリで共有できるプロジェクト個別スキル |
| `<project>/AGENTS.md` | エージェントのコンテキストに自動読み込みされるプロジェクト指示書 |
| `~/.mushi/cli-log.txt` | CLI の診断ログ（ログレコードとパニック時のバックトレース） |

同名のスキルはプロジェクト側がユーザー側より優先されます。同じスコープ内では `.agents/skills` が `.mushi/skills` より優先されます。

---

## 3. 設定ファイル仕様（`config.toml`）

Mushi Code は、ユーザー共通およびプロジェクト個別で、手動編集できる TOML 形式の設定ファイルをサポートしています。API キーや認証トークンは `config.toml` に保存されません。

### 設定の優先順位

複数の方法で指定できる項目の優先順位は、高い順に、明示的な CLI オプション、環境変数、該当する設定ファイル、組み込みの既定値です。2 種類の設定ファイルは対象が異なります。プロジェクト設定はミドルウェアの有効化のみを制御し、グローバル設定を上書きしません。

### 設定ファイルの場所とスコープ

| スコープ | 配置パス | 用途と動作 |
| --- | --- | --- |
| **グローバル / ユーザ** | `~/.mushi/config.toml`<br>（または `$MUSHI_HOME/config.toml`） | すべてのワークスペース共通。主な設定は `[runtime.client]`、`[runtime.context]`、`[runtime.tool_activation]`、`[runtime.tool_services]`、`[runtime.component_parameters]` です。 |
| **プロジェクト / ワークスペース** | `<workspace>/.mushi/config.toml` | リポジトリにコミットして共有できます。そのワークスペースの `[runtime.middleware_activation]` を制御します。全体設定が有効であれば、明示的に無効化していないミドルウェアは有効です。 |

> **セキュリティに関する注意：** API キーや秘密情報を `config.toml` に記述しないでください。認証情報は macOS キーチェーン（`mushicode`）またはアクセス権限が制限された `~/.mushi/credentials.json`（`0600`）に安全に保存されます。

### 設定キー一覧

設定項目はすべて `[runtime.<セクション>]` テーブル配下に整理されています。あるセクションを保存しても、他の `[runtime.*]` セクションはそのまま保持されます。

| セクション | キー | 型 | デフォルト値 | スコープ | 説明 |
| --- | --- | --- | --- | --- | --- |
| `[runtime.client]` | `web_search` | boolean | `true` | グローバル | CLI におけるプロバイダー側 Web 検索ツールの既定の利用可否。`false` にすると CLI 実行時の Web 検索を無効化します（実行時に `--no-web-search` で一時的に無効化も可能）。 |
| `[runtime.context]` | `auto_compact_tokens` | integer | モデルから自動算出 | グローバル | 会話履歴の自動要約（コンパクション）を開始するトークン数閾値。未設定の場合は選択中のモデルのコンテキスト長から自動算出されます。 |
| `[runtime.tool_activation.modules]` | `"<module-id>"` | boolean | モジュール既定値 | グローバル | ツールモジュール ID（`"@std/fs"`、`"@std/shell"`、`"@std/continue"` など）ごとに有効（`true`）または無効（`false`）を指定します。未指定のモジュールは各モジュールの既定値に従います。 |
| `[runtime.tool_services."<module-id>"]` | `"<service-id>"` | boolean | マニフェスト既定値 | グローバル | 複数サービスを持つツールモジュール（Google Workspace 等）のサービス単位での有効／無効切り替え。 |
| `[runtime.component_parameters.components."<module-id>"]` | `<parameter-name>` | string / integer / boolean | マニフェスト既定値 | グローバル | 拡張機能マニフェストの `[parameters]` で定義されたパラメータの上書き（例: `@std/output-limit` の `max_bytes = 40000`）。 |
| `[runtime.middleware_activation]` | `enabled` | boolean | `true` | プロジェクト | ワークスペース内の全ミドルウェアのマスター切り替え。`false` に設定するとこのプロジェクトでのすべてのミドルウェアの実行を停止します。 |
| `[runtime.middleware_activation.modules]` | `"<module-id>"` | boolean | `true`（オプトアウト） | プロジェクト | プロジェクト内でのミドルウェアモジュールごとの有効化。未指定のモジュールは有効なまま維持され、特定のモジュールを `false` で無効化できます。 |

### 設定例

#### グローバル設定例（`~/.mushi/config.toml`）

```toml
# ~/.mushi/config.toml — ユーザー共通設定

[runtime.client]
# CLI で Web 検索ツールを既定で有効化（または無効化）
web_search = true

[runtime.context]
# 会話履歴の自動要約をトリガーするトークン閾値を明示的に指定
auto_compact_tokens = 272000

[runtime.tool_activation.modules]
# 各種ツールの個別有効化・無効化
"@std/fs" = true
"@std/shell" = true
"@std/continue" = false

[runtime.component_parameters.components."@std/output-limit"]
# @std/output-limit の max_bytes 上書き（1024 未満の値は 1024 に切り上げられます）
max_bytes = 40000
```

#### プロジェクト個別設定例（`<workspace>/.mushi/config.toml`）

```toml
# .mushi/config.toml — プロジェクト個別設定（Git コミット対象）

[runtime.middleware_activation]
# このリポジトリでミドルウェアを有効化
enabled = true

[runtime.middleware_activation.modules]
# 特定のミドルウェアのみオプトアウト（無効化）
"@std/agents-md-loader" = true
"@std/read-before-write" = true
"@std/output-limit" = false
```
