# Mushi Code for Android

Android スマホで `mushi` を使うためのアプリです。`cli/` の `mushi` をそのまま中に入れ、
指で操作できる画面を付けています。エージェントの処理はここにはありません。

- Android 8.0 以上、64 ビット（arm64）の端末で動きます。iPhone では動きません。
- AI との通信にはインターネットと、AI サービスの API キーが必要です。

## 使い方

1. APK を端末で開いてインストールします（「不明なアプリ」の許可を求められます）。
2. 初回の設定画面で AI サービスを選び、API キーを入れます。
3. 下の欄に作りたいものを書いて「送信」を押します。
4. できた Web ページやゲームは「▶ 作品」から動かせます。

最初はふつうのチャット画面です。右上の「端末」で、元の端末の画面と切り替えられます。
返事は一文ずつではなく、書き終わってから表示されます。「🌐」は内蔵ブラウザ（Android の
Chrome エンジン）で、返事の中の URL もここで開きます。

「📷」で画像を添付できます（画像が見えるモデルが必要です。Groq なら `qwen/qwen3.8-27b`）。
「↩ 戻す」は、作品のファイルを直前の変更の前に戻します（直近 10 回分、隠しファイルは対象外）。
無料で使うなら、設定で Groq か NVIDIA を選びます。
NVIDIA の標準モデルは最大 1M のコンテキストで動きます。ほかの 1M 対応モデルは、設定の
「最大1Mのコンテキストを使う」をオンにします。
「🔁 自動改良」がオンのときは、ファイルを作る依頼のあと、不具合と品質の確認・修正を自動で
最大 50 回くり返します。ファイルに変更がなくなるか、「■ 止める」を押すと終わります。
AI がコードを読んで確認するもので、ゲームを実際に動かした試験ではありません。
「▶」で遊んだときにエラーが出ると、アプリに戻ったとき「🐞 AIに直してもらう」が表示されます。
「▶」には作ったファイルが並びます。返事に書かれただけで保存されていないコードは、そこから保存できます。

画面の端には黄緑のちょうちょがいます。タップすると跳ね、スライドすると移動します。
作業を始めると「開始!」の看板、作業中はパソコン、終わると「完成!」の看板に変わります。

ファイルは Android の「ファイル」アプリに「Mushi Code」として出るので、取り出しや取り込みが
できます。**アプリを削除すると作品も消えます。** 大事なものは先にコピーしてください。

## できること・できないこと

- 使えるコマンドは Android 標準のもの（`sh`、`ls`、`grep`、`sed` など）だけです。
  Python、Node.js、git は入っていません。
- 「AI にコマンドの実行を許可する」がオンのとき、`mushi` は `full-access` で動きます。
  Android ではアプリの中に別のサンドボックスを作れず、制限付きのモードはコマンドをすべて
  断るためです。届く範囲は Android がこのアプリの中だけに限りますが、アプリの中にある
  API キーと作品は読めます。オフにすると `workspace-write` になり、コマンドは動かず、
  ファイルの作成と編集だけができます。
- API キーはアプリ専用の領域に、暗号化せずに保存されます。他のアプリからは読めず、
  バックアップの対象にもなりません。
- 自動更新はありません。新しい APK を上から入れると、作品と設定は残ります
  （同じ鍵で署名した APK に限ります）。

## Building

`android/build.sh` needs only the Android SDK's own tools and Rust; its header
lists them. There is no Gradle project and no third-party Android library.

```sh
rustup target add aarch64-linux-android
ANDROID_HOME=/path/to/sdk android/build.sh     # android/build/mushicode-<version>.apk
```

Build the `std_modules/` first if their `.wasm` files are missing (see
`core/README.md`).

| Path | What it is |
| --- | --- |
| `app/src/` | The activity, the session and its service, the preview, the Files-app provider |
| `app/cpp/pty.c` | Starts `mushi` on a pseudo-terminal |
| `app/assets/` | The touch screen (`index.html`, `app.css`, `app.js`) and the guide put in each new project (`AGENTS.md`) |
| `app/assets/xterm/` | [xterm.js](https://xtermjs.org) 5.5.0 with its fit (0.10.0) and unicode11 (0.8.0) addons, unmodified apart from the removed source map links (6.0 needs a 2021 WebView); MIT, see `LICENSE` there |

## 道具（🧰）

- よく使う依頼、直前の変更点、履歴から戻す、使用量、端末画面の見かた
- ZIP の書き出しと読み込み、ゲームの APK 化（`index.html` が入口。初回は Android の
  「この提供元を許可」が必要で、許可するとアプリが一度再起動します。▶ の一覧から続けられます）
- 自動改良の回数、自動試し遊び、作る前の計画確認、混雑時の Groq と NVIDIA の切り替え
  （両方のキーを一度ずつ保存しておきます）
- ちょうちょの表示、大きさ、色

🎤 は音声入力です（スマホに音声認識アプリが必要です）。
▶ で遊んでいる画面の「📷 AIに送る」は画面を添付し、`tuning.json` があるゲームは
「🎚 調整」で値を変えられます。ページは `mushi-sound.js` を読むだけで効果音と BGM を使えます。

「スキル」で、AI が必要なときに読む手順書を作れます（Claude Code の `SKILL.md` の貼り付けも可）。
「サブエージェントに分担させる」をオンにすると、依頼に分担の指示が付きます。サブエージェントと
スキルの仕組み自体は `mushi` に元からあるものです。

APK の署名には、Android SDK の `apksig`（Apache License 2.0）をアプリに組み込んでいます。
書き出したゲームの署名鍵はスマホ内で作られ、外に出ません。アプリを消すと鍵も消えるため、
同じゲームを上書き更新できなくなります。
