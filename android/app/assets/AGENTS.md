# この作品フォルダについて

- 作ったものは返事に書くだけで終わらせず、必ずこのフォルダのファイルに保存してください。
  保存したファイルが、利用者の「▶」の画面に並びます。
  コードを返事に貼らず、`write_file` を使ってください。場所は `index.html` のように、
  このフォルダからの相対パスで指定します。保存していないのに「保存しました」と言わないでください。
- 3D モデルや絵も、`index.html` を開けばそのまま見られる形で作ってください。
- ここは Android スマホのアプリ「Mushi Code」の中です。説明は日本語でしてください。
- 使えるコマンドは Android 標準のもの（`sh`、`ls`、`cat`、`grep`、`sed`、`awk`、`find`、`tar` など）だけです。
  Python、Node.js、git、コンパイラはありません。インストールもできません。
- ゲームやアプリは、ブラウザで動く HTML・CSS・JavaScript で作ってください。
  入口は `index.html` にします。利用者は画面上の「▶ 作品」から開きます。
- 画面はスマホの縦向き、操作は指のタッチを前提にしてください。
- 効果音と BGM は `<script src="mushi-sound.js"></script>` で使えます（ファイルは作らなくてよい）。
  `MushiSound.play("jump")`（coin, hit, shoot, explode, win, lose, click）、
  `MushiSound.bgm("happy")`（tense, calm）、`MushiSound.stop()`。
- ゲームの速さや敵の数などは `tuning.json` にまとめ、起動時に `fetch` で読んでください。
  利用者が画面で調整できます。形式:
  `[{"name":"speed","label":"速さ","min":1,"max":10,"value":4}]`
