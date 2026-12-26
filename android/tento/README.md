# テントウ（ゲーム専用の小型モデル）

日本語の依頼から、ゲームの設計表（`game.json`）を作るモデルです。ゲームを動かす部分は
`app/assets/tento/index.html` に用意してあるため、テントウはコードを書きません。

もとは Alibaba の公開モデル [Qwen3 0.6B](https://huggingface.co/Qwen/Qwen3-0.6B)
（Apache License 2.0）です。このプロジェクトでは追加の学習（LoRA）だけを行いました。
学習分は `app/assets/tento/lora.gguf`（約 10MB）で、もとのモデル（約 0.6GB）はアプリが
[公式の GGUF](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF) からダウンロードします。

## できること

- ジャンルは、タップ、キャッチ、よける、シューティングの 4 つです。
- 変えられるのは、題名、背景、キャラクター、速さ、量、大きさ、爆弾、減点、ボーナス、回復、
  ボス、残機、制限時間です。それ以外の遊びは作れません。

## 採点

教材に使っていない依頼文で採点しました。依頼文は開発側で作ったもので、数は少なめです。

| | 新しいゲーム（全部正しい / 18） | 頼んだ項目 / 57 | 作り変え（全部正しい / 12） | 頼んだ項目 / 15 |
| --- | --- | --- | --- | --- |
| 学習前 | 0 | 17 | 6 | 11 |
| 学習後 | 16 | 55 | 9 | 13 |

スマホでの速さとメモリは確かめていません。

## 作り直し方

`torch`、`transformers`、`peft` を入れた Python と、llama.cpp が必要です。CPU 4 コアで
学習に約 5 時間かかりました。

```sh
python3 android/tento/make_data.py lessons.jsonl
python3 android/tento/train.py Qwen3-0.6B lessons.jsonl lora
python3 llama.cpp/convert_lora_to_gguf.py lora --base Qwen3-0.6B --outtype f16 \
    --outfile android/app/assets/tento/lora.gguf
python3 android/tento/eval.py http://127.0.0.1:8080  # llama-server を --lora 付きで起動してから
```
