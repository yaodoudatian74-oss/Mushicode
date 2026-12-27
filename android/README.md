# Mushi Code for Android

Android スマホで `mushi` を使うためのアプリです。`cli/` の `mushi` をそのまま中に入れ、
指で操作できる画面を付けています。エージェントの処理はここにはありません。

- Android 8.0 以上、64 ビット（arm64）の端末で動きます。iPhone では動きません。
- 最初から使う AI は、スマホの中で動く「アゲハ」です。キーはいりません。最初に一度だけ
  モデル（約 0.5〜2.7GB）をダウンロードします。
- API キーがあれば、Groq、NVIDIA、Sakana AI などの外部の AI も選べます（通信が必要です）。

## 使い方

1. APK を端末で開いてインストールします（「不明なアプリ」の許可を求められます）。
2. 初回の設定画面で「アゲハ」のままダウンロードを押し、終わったら「保存して起動」を押します。
   外部の AI を使うときは、サービスを選んで API キーを入れます。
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
最大 50 回くり返します。スマホの中の AI のときは、最大 3 回です（🧰 で 1〜10 回に変えられます）。ファイルに変更がなくなるか、「■ 止める」を押すと終わります。
毎回、画面の裏でゲームを数秒動かし、エラー、何も表示されない、始めてすぐ終わる、制限時間の
減り方が異常、タップしても変化しない、といった問題を AI に伝えます。すべての不具合を
見つけられるわけではありません。
「▶」で遊んだときにエラーが出ると、アプリに戻ったとき「🐞 AIに直してもらう」が表示されます。
「▶」には作ったファイルが並びます。
AI がコードを返事に書くだけで保存しなかったときは、アプリが代わりに保存します（ページ全体が
書かれている場合）。「保存して」と送ったときも、AI を待たずにアプリが保存します。途中で
切れたコードは保存しません。上書きした内容は「↩ 戻す」で戻せます。

## スマホの中の AI

Alibaba の公開モデル [Qwen3.5](https://huggingface.co/Qwen/Qwen3.5-4B)（Apache License 2.0）を
もとにしています。このプロジェクトが学習させたモデルではありません。
[Unsloth が変換した GGUF](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF)（Q4_K_M）を
ダウンロードし、[llama.cpp](https://github.com/ggml-org/llama.cpp)（MIT License）で動かします。
名前を名乗らせる一文を、会話の書式（`app/assets/ageha.jinja`）に足しています。

### カブト

[Gemma 4 E2B](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF)（Google、Apache License 2.0）をもとにした
もう 1 つのモデルです。ダウンロードは約 3.1GB で、8GB 以上のメモリを推奨します。
名前を名乗らせる一文は `app/assets/kabuto.jinja` にあります。

### クワガタ

[Gemma 4 E4B](https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF)（Google、Apache License 2.0）をもとにした
大型のモデルです。ダウンロードは約 5GB で、12GB 以上のメモリを推奨します。
名前を名乗らせる一文は `app/assets/kuwagata.jinja` にあります。

### テントウ（ゲーム専用）

「設定」の「使うモデル」で「テントウ（ゲーム専用）」を選んでダウンロードするか、
「🧰 道具」の「テントウにゲームを作ってもらう」で使います。会話用の AI とは別のもので、選んでも
会話に使うモデルは変わりません。日本語で頼むと、用意してある
4 種類のゲーム（タップ、キャッチ、よける、シューティング）の中身を決めて作ります。初回は
約 0.6GB のダウンロードが必要です。もとは [Qwen3 0.6B](https://huggingface.co/Qwen/Qwen3-0.6B)
（Alibaba、Apache License 2.0）で、このプロジェクトで追加の学習をしました。くわしくは
[`tento/README.md`](tento/README.md) にあります。

### トンボ（絵とゲーム）

「🧰 道具」の「トンボで作る」か、「設定」の「使うモデル」の「トンボ」から使います。「トンボを
入れる」を押すと、足りないファイル（絵のモデル約 0.7GB と、会話用のモデル）をダウンロードし、
そのまま使えるようになります。

- **絵**：公開モデル [SDXS-512 DreamShaper](https://huggingface.co/IDKiro/sdxs-512-dreamshaper)
  （IDKiro、[OpenRAIL++](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md)、
  使い方に制限があります）を、[GGUF に変換されたもの](https://huggingface.co/concedo/sdxs-512-tinySDdistilled-GGUF)で
  ダウンロードし、[stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)（MIT License）で
  1 ステップで描きます。このプロジェクトが学習させたモデルではありません。日本語の依頼は、
  会話用のモデルで英語にしてから描きます。性的な内容の依頼は断ります。
  絵を描くには Android 9 以上が必要です。
- **ゲーム**：会話用のモデル（アゲハなど）に、`index.html` 1 つのゲームを 1 回で書かせます。
  「今のゲームを変える」は全体を書き直します。小さいモデルなので、複雑なゲームは 1 回では
  うまく作れないことがあります。
- **速くする工夫**：絵は、処理装置（CPU）と画像装置（GPU）の両方を 1 回ずつ試して、速い方を
  使います。GPU が使えない、失敗する場合は CPU で描きます。ゲームは、会話の仕組み（長い指示文と
  何度ものやり取り）を通さず、短い指示で 1 回で書かせます。
- パソコン（CPU 4 コア）の測定では、絵は 384×384 が約 5 秒、512×512 が約 9 秒、ゲーム
  （アゲハ 4B）は新しく作るのに約 9 分、書き直しに約 13 分でした。スマホでの速さと GPU は
  確かめていません。

#### ゲームを数秒で作る

Gemini か Groq の無料キーが保存されていると、トンボはゲームを高速クラウドで書きます。Gemini
（`gemini-3.5-flash-lite`）を先に使い、失敗したら Groq（`openai/gpt-oss-120b`）を使います。
キーがない場合や、トンボの画面でオフにした場合は、スマホの中で書きます（数分以上かかります）。
絵は常にスマホの中です。クラウドを使うと、依頼の文と今のゲームの中身がそのサービスに送られます。
Gemini の無料枠では、送った内容が Google の製品改善に使われます。

パソコンからの測定では、`gemini-3.5-flash-lite`（考える深さ medium）は新しいゲームに約11〜12秒でした。混雑や通信で
変わります。無料枠には上限があります。

#### チャットと端末から使う

下の入力欄から、チャット画面でも端末画面でもトンボに頼めます。結果は、チャットでは会話の中に、
端末では下の枠に出ます。

- 「緑のトンボの絵を描いて」のような、絵だけの依頼（トンボが入っているとき）
- `/絵 内容`、`/ゲーム 内容`、`/直す 内容`
- 入力欄に書いてから「🐉 絵」か「🐉 ゲーム」を押す

これはアプリがトンボに直接渡すもので、会話中の AI は内容を知りません。

### アゲハの大きさ

| 大きさ | ダウンロード | 自動で選ばれるメモリ | 一度に覚えられる量 |
| --- | --- | --- | --- |
| 大（4B） | 2.7GB | 8GB 以上 | 16K（12GB 以上は 32K） |
| 中（2B） | 1.3GB | 6GB | 16K |
| 小（0.8B） | 0.5GB | 4GB 以下 | 8K |

- 1M のコンテキストは外部の AI を使うときだけです。
- 画像は見えません（絵を描くのは「トンボ」です）。Web 検索もできません。
- 外部の AI よりかなり遅くなります。パソコン（4 コア）で 4B を試したときは、小さいゲーム
  1 本の作成に約 7 分かかりました。スマホでの速さは確かめていません。
- 1 回で完璧には作れないことがあります。上の試験では、時間がすぐ切れる不具合があり、
  「じっくり考える」をオンにして直させると直りました。
- 動いている間はメモリを多く使い、電池の減りや発熱があります。
- サーバーはスマホの中だけで待ち受け、起動のたびに作る合言葉がないと使えません。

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

`android/build.sh` needs only the Android SDK's own tools, Rust and CMake; its
header lists them. It fetches llama.cpp at a pinned commit and builds its server
into the app; the model itself is not in the APK. There is no Gradle project and no third-party Android library.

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
| `app/assets/ageha.jinja` | Qwen3.5's chat template with Ageha's name added |
| `app/assets/` | The touch screen (`index.html`, `app.css`, `app.js`) and the guide put in each new project (`AGENTS.md`) |
| `app/assets/xterm/` | [xterm.js](https://xtermjs.org) 5.5.0 with its fit (0.10.0) and unicode11 (0.8.0) addons, unmodified apart from the removed source map links (6.0 needs a 2021 WebView); MIT, see `LICENSE` there |

## 道具（🧰）

- **ゲームのひな形**：虫タップ、雨よけ、シューティングの 3 つ。新しい作品として作られ、
  そのまま遊べます。入力欄の続きに作り変えたい内容を書いて送ります。

- よく使う依頼、直前の変更点、履歴から戻す、使用量、端末画面の見かた
- ZIP の書き出しと読み込み、ゲームの APK 化（`index.html` が入口。初回は Android の
  「この提供元を許可」が必要で、許可するとアプリが一度再起動します。▶ の一覧から続けられます）
- 自動改良の回数、自動試し遊び、作る前の計画確認、混雑時の Groq と NVIDIA の切り替え
  （両方のキーを一度ずつ保存しておきます）

🎤 は音声入力です（スマホに音声認識アプリが必要です）。
▶ で遊んでいる画面の「📷 AIに送る」は画面を添付し、`tuning.json` があるゲームは
「🎚 調整」で値を変えられます。ページは `mushi-sound.js` を読むだけで効果音と BGM を使えます。

「スキル」で、AI が必要なときに読む手順書を作れます（Claude Code の `SKILL.md` の貼り付けも可）。
「サブエージェント（人数と役割）」では、同時に動かす数（1〜150、はじめは 15）を入力し、役割を
自分で作れます（150 個まで）。多くすると、無料の枠では混雑のエラーが出やすくなります。
スマホの中の AI は、分担させると 3〜6 件を同時に処理します（はじめは 3。反映には会話の始め直しが
必要です）。全体の速さはほとんど変わらず、数が多いほどメモリを使います。
パソコンでの測定では、6 件にすると 1 件のときより、アゲハ（4B）で約 1GB、クワガタで約 0.4GB、
カブトで約 0.2GB 多く確保しました。スマホでは確かめていません。

「分担させる」をオンにすると、依頼に人数と役割の指示が付きます。AI への指示なので、
必ずそのとおりに動くとは限りません。サブエージェントとスキルの仕組み自体は `mushi` に元からあるものです。

APK の署名には、Android SDK の `apksig`（Apache License 2.0）をアプリに組み込んでいます。
書き出したゲームの署名鍵はスマホ内で作られ、外に出ません。アプリを消すと鍵も消えるため、
同じゲームを上書き更新できなくなります。
