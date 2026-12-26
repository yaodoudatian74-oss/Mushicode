"""Scores a running llama-server on requests the lessons were not made from.

    python3 android/tento/eval.py http://127.0.0.1:8137 [KEY]

Only what a request asks for is scored; `-v` prints the misses.
"""
import json
import sys
import urllib.request

from make_data import SCHEMA, SYSTEM, sheet, user_message

NEW = [
    ("蜘蛛を指でつぶしまくるやつ作って", dict(genre="tap", target="🕷️")),
    ("りんごがいっぱい降ってくるからカゴで取るゲーム", dict(genre="catch", target="🍎", amount="many")),
    ("雨にぬれないように逃げるゲームがしたい", dict(genre="dodge", target="💧")),
    ("宇宙でおばけをバンバン撃ちたい", dict(genre="shoot", target="👻", theme="space")),
    ("蚊をたたくゲーム。1分で勝負", dict(genre="tap", target="🦟", seconds=60)),
    ("ねこが魚をキャッチする", dict(genre="catch", player="🐱", target="🐟")),
    ("隕石をかわせ！ロケットを操作するやつ", dict(genre="dodge", player="🚀", target="☄️")),
    ("カエルがハエじゃなくてアリを撃つゲーム、ボス付き", dict(genre="shoot", player="🐸", target="🐜", boss=True)),
    ("風船をポンポン割るゲーム（タップ）。背景は青空で", dict(genre="tap", target="🎈", theme="sky")),
    ("コインを集めたい。爆弾に当たったら50点減点で", dict(genre="catch", target="🪙", bomb=True, penalty=50)),
    ("超むずかしいUFO撃墜ゲーム", dict(genre="shoot", target="🛸", speed="fast")),
    ("小さい子向けに、大きいちょうちょをゆっくりタップするゲーム", dict(genre="tap", target="🦋", size="big", speed="slow")),
    ("雪をよけるゲーム、残機5", dict(genre="dodge", target="❄️", lives=5)),
    ("海の中でサメから逃げる魚", dict(genre="dodge", theme="sea", target="🦈", player="🐟")),
    ("ドーナツ集め。お菓子の国で45秒", dict(genre="catch", target="🍩", theme="candy", seconds=45)),
    ("エイリアンを倒すやつ。回復できるようにしてね", dict(genre="shoot", target="👾", heal=True)),
    ("バッタをタップ。たまに星が出るとうれしい", dict(genre="tap", target="🦗", bonus=True)),
    ("宝石キャッチゲームを夜のステージで", dict(genre="catch", target="💎", theme="night")),
]
BASE_TAP = sheet("tap")
BASE_DODGE = sheet("dodge")
BASE_SHOOT = sheet("shoot", bomb=True, speed="fast")
EDITS = [
    (BASE_TAP, "たまに爆弾（💣）も落ちてきて、爆弾をタップすると点数が20減る。", dict(bomb=True, penalty=20)),
    (BASE_TAP, "制限時間を1分にしてほしい", dict(seconds=60)),
    (BASE_TAP, "虫じゃなくておばけが出るようにして", dict(target="👻")),
    (BASE_TAP, "強いボスを登場させて", dict(boss=True)),
    (BASE_TAP, "ちょっと遅すぎるからスピードアップ", dict(speed="fast")),
    (BASE_DODGE, "ハートを拾ったら回復するようにしたい", dict(heal=True)),
    (BASE_DODGE, "背景を宇宙に、よけるのは隕石に", dict(theme="space", target="☄️")),
    (BASE_DODGE, "すぐ死ぬのでライフを7に", dict(lives=7)),
    (BASE_DODGE, "雨の量を減らして", dict(amount="few")),
    (BASE_SHOOT, "爆弾いらないや", dict(bomb=False)),
    (BASE_SHOOT, "速すぎて無理、普通の速さにして", dict(speed="normal")),
    (BASE_SHOOT, "主人公をロボットにして、星のボーナスも付けて", dict(player="🤖", bonus=True)),
]


def ask(url, key, message):
    body = {
        "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": message}],
        "temperature": 0, "max_tokens": 250,
        "chat_template_kwargs": {"enable_thinking": False},
        "response_format": {"type": "json_schema", "json_schema": {"schema": SCHEMA}},
    }
    request = urllib.request.Request(url + "/v1/chat/completions", json.dumps(body).encode(),
                                     {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(request, timeout=300) as reply:
        return json.load(reply)["choices"][0]["message"]["content"]


def main():
    url, key = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "none"
    cases = [(user_message(t), want, None) for t, want in NEW]
    cases += [(user_message(t, now), want, now) for now, t, want in EDITS]
    totals = {"new": [0, 0, 0, 0], "edit": [0, 0, 0, 0]}
    for message, want, now in cases:
        try:
            got = json.loads(ask(url, key, message))
        except (ValueError, OSError) as error:
            got = {}
            print("no answer:", error)
        wrong = {k: (v, got.get(k)) for k, v in want.items() if got.get(k) != v}
        if now is not None:
            # An edit must leave the rest alone, apart from what follows from it.
            free = set(want) | {"title"} | ({"lives"} if "heal" in want else set())
            wrong.update({k: (v, got.get(k)) for k, v in now.items() if k not in free and got.get(k) != v})
        total = totals["new" if now is None else "edit"]
        total[0] += not wrong
        total[1] += 1
        total[2] += len(want) - sum(k in wrong for k in want)
        total[3] += len(want)
        if wrong and "-v" in sys.argv[2:]:
            print(message.split("依頼：")[-1], wrong)
    for kind, (right, cases_, hit, asked) in totals.items():
        print(f"{kind}: all correct {right}/{cases_}, asked settings {hit}/{asked}")


if __name__ == "__main__":
    main()
