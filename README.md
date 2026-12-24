# Mushi Code 🐛

<p align="center">
  <img src="assets/logo.png" alt="Mushi Code" width="128" />
</p>

<p align="center">
  <b>群れの知能を、ターミナルに。</b><br>
  The intelligence of a swarm, in your terminal.
</p>

<p align="center">
  <img src="assets/cli.png" alt="Mushi Code のターミナル画面。虫の群れの中に1匹だけ黄緑の虫がいる" width="640" />
</p>

**Mushi Code（ムシコード）** は、Sakana AI のオープンソース AI コーディングツール
[Sakana Code](https://github.com/SakanaAI/SakanaCode) 0.2.1 を、まるごと虫版に改造した
**非公式**のツールです。機能は元のまま、魚を虫に置き換えています。
Sakana AI が作成・公認・サポートしているものではありません。

| | 魚（Sakana Code） | 虫（Mushi Code） |
| --- | --- | --- |
| コマンド | `sakana` | `mushi` |
| マーク | `><>` | `8o<`（おなか・頭・触角） |
| 作業中 | 魚が泳ぐ | 虫が歩く |
| 色 | 赤 | ホタルの黄緑 |
| 会話の圧縮中 | 水の青 | 繭（まゆ）の紫 |
| 設定の保存先 | `~/.sakana` | `~/.mushi` |

設定の保存先が別なので、両方を同時に入れても混ざりません。

## 使い方

macOS または Linux と、最新版の [Rust](https://rustup.rs) が必要です（Rust 1.100 で確認。
古い場合は `rustup update` で更新してください）。

```sh
cargo install --git https://github.com/yaodoudatian74-oss/Mushicode mushicode --locked
mushi login     # サインイン
mushi           # 起動
```

AI の頭脳には Sakana AI の API（Fugu モデル）を使います。Sakana AI のアカウントが必要で、
利用料は Sakana AI の料金に従います。API キーがある場合は、環境変数 `SAKANA_API_KEY` に
入れればサインインを省けます。

### Android スマホで使う

[android/](android/README.md) に、`mushi` をそのまま入れた Android アプリがあります。
日本語の入力欄と操作ボタンが付き、作った Web ゲームをその場で動かせます。iPhone では動きません。

### 別の AI サービスで動かす（実験的）

`~/.mushi/providers.json` を作ると、OpenAI 互換の Responses API を持つ別のサービスにつなげます。
Groq での例です（バグ修正からテスト実行までの一連の動作を確認済み）。

```json
{"providers": [{
  "id": "groq", "display_name": "groq",
  "base_url": "https://api.groq.com/openai/v1",
  "reasoning_efforts": ["low", "medium", "high"],
  "env_keys": {"api_key": "GROQ_API_KEY"}
}]}
```

```sh
export GROQ_API_KEY=あなたのキー
mushi --model openai/gpt-oss-120b --no-web-search
```

Groq の無料枠は 1 分あたりの量が少ないため、途中で待ち時間が入ります（自動で再開します）。

詳しくは [ユーザーガイド（日本語）](docs/USER_GUIDE_JA.md) /
[User Guide (English)](docs/USER_GUIDE.md) をご覧ください。

## 元の Sakana Code との違い

- **自動更新はしません。** 元の更新サーバーにつなぐと `mushi` が `sakana` に
  置き換わるため、切り離しました。更新は上の `cargo install` に `--force` を付けて実行します。
- **プラグインはそのまま使えます。** Sakana Code 用プラグインとの互換を保つため、
  規格の名前（`sakanacode.tool.v0` など）は変えていません。
- **デスクトップアプリはありません。** 元のアプリはソースが公開されていないためです。

## 開発

```sh
cargo test --manifest-path core/Cargo.toml
cargo test --manifest-path cli/Cargo.toml
```

構成と決まりごとは [AGENTS.md](AGENTS.md)、CLI の一覧は [cli/README.md](cli/README.md) にあります。

## ライセンス

[Apache License 2.0](LICENSE)。元のソースの著作権は Sakana AI K.K. にあります。
変更の内容は [NOTICE](NOTICE) に記載しています。
