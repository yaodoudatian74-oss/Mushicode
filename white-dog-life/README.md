# WHITE DOG LIFE

ふわふわの白い犬になって、島で気ままに暮らすAndroid用の3Dゲームです。
決まった物語もクリア条件もありません。
Mushi Code本体とは独立していて、同じリポジトリの1フォルダに入っています。

## 遊び方

| 操作 | タッチ | キーボード |
|---|---|---|
| 歩く・小走り | 画面の左側をなぞる(倒す量で速さが変わる) | WASD・矢印 |
| ダッシュ / ジャンプ | 右下のボタン | Shift / Space |
| 見回す / 拡大 | 画面の右側をなぞる / 2本指 | ドラッグ / ホイール |
| ほえる・かぐ・ほる | 右下のボタン | Q・F・R |
| すわる・ふせる・しっぽをふる | 「しぐさ」 | C・X・Z |
| 食べる・飲む・釣る・畑など | 近づくと出るボタン | E、1〜5 |
| 一人称 / 地図 / もちもの / 写真 | 上のボタン | V / M / B / P |

自動で保存されます。アプリを閉じても「つづきから」で同じ場所・同じ状態に戻ります。

## 構成

| 場所 | 役割 |
|---|---|
| `src/sim/` | ゲームの中身(世界・犬・動物・畑・天気・保存する内容)。描画に頼らず、Nodeだけで検査できる |
| `src/render/` | 3D描画(Three.js)。地形、草、木、毛並み、空、水、建物、天気 |
| `src/ui/` | 画面の部品とタッチ操作 |
| `src/audio.js` | 音楽と効果音(その場で合成) |
| `src/store.js` | 保存。1つ前の記録も残す |
| `public/assets/` | 3Dモデルと質感の画像 |
| `android/` | Androidアプリの外枠とAPKの作成 |
| `tools/` | 素材づくりとビルド |
| `test/` | 自動テストと撮影 |

## 開発の順番

1. 世界の計算(地形・当たり判定・季節・天気)と単体テスト
2. 犬と動物の3Dモデル、骨格、動き、毛並み
3. 自然、建物、空、水、天気の描画
4. 暮らし(食事・睡眠・畑・釣り・料理・建築・動物・成長)
5. 操作画面、音、保存
6. 通しのプレイテスト、軽量化
7. APKの作成と起動確認

## ビルドとテスト

```sh
npm ci
npm test                               # 単体テスト
node tools/build.mjs                   # dist/ を作る(テスト撮影用は --dev)
node test/playtest.mjs controls        # 操作
node test/playtest.mjs life            # 暮らし・保存・復元
node test/playtest.mjs travel          # 全エリアの走破
node test/playtest.mjs quality:medium  # 描画量(low / medium / high / ultra)
ANDROID_HOME=~/android-sdk android/build.sh
```

`playtest` と撮影にはPlaywrightとChromiumが必要です。
APKは `android/build/` にできます。署名の鍵はリポジトリに入れません。
同じ鍵で署名しないと上書き更新できないので、公開するときは
`WDL_KEYSTORE` と `WDL_KEYSTORE_PASSWORD` で自分の鍵を指定し、大切に保管してください。

## 描画量(標準的な場面での実測の最大値)

| 画質 | 描画回数 | 面数 |
|---|---|---|
| 軽量 | 167 | 41万 |
| 標準 | 183 | 62万 |
| 高画質 | 208 | 86万 |
| 最高画質 | 222 | 129万 |

Android 8.0以上、OpenGL ES 3.0が必要です。端末が熱くなると、描画の細かさと
コマ数を自動で下げます(Android 10以上)。

## 素材

地面・木・岩・家具などの写真素材と3Dスキャンは
[Poly Haven](https://polyhaven.com)のCC0素材です。
犬と動物の3Dモデル、動き、音は、このゲームのために作りました。
描画には[Three.js](https://threejs.org)(MIT)を使っています。
