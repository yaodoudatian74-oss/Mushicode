"""Writes Tento's lessons: requests in Japanese and the design sheets they mean.

    python3 android/tento/make_data.py OUT.jsonl [COUNT]

The sheet (`game.json`) is read by `app/assets/tento/index.html`. The same
seed always writes the same lessons.
"""
import json
import random
import sys
from pathlib import Path

ASSETS = Path(__file__).parent.parent / "app" / "assets" / "tento"
SCHEMA = json.loads((ASSETS / "schema.json").read_text())
SYSTEM = (ASSETS / "system.txt").read_text().strip()

# Emoji: the words a request may use; the first is the one titles use.
ICONS = {
    "🐛": ["いもむし", "青虫", "毛虫", "イモムシ"], "🐞": ["てんとう虫", "テントウムシ", "てんとうむし"],
    "🐝": ["はち", "ハチ", "蜂", "みつばち"], "🦋": ["ちょうちょ", "蝶", "チョウ"],
    "🐜": ["あり", "アリ", "蟻"], "🕷️": ["くも", "クモ", "蜘蛛"], "🦟": ["蚊"],
    "🪲": ["カブトムシ", "かぶと虫", "甲虫"], "🦗": ["バッタ", "コオロギ"], "🐌": ["かたつむり", "カタツムリ"],
    "🐸": ["かえる", "カエル", "蛙"], "🐱": ["ねこ", "猫", "ネコ"], "🐶": ["いぬ", "犬", "イヌ"],
    "🐟": ["さかな", "魚"], "🐦": ["とり", "鳥", "小鳥"], "🐭": ["ねずみ", "ネズミ"],
    "🐰": ["うさぎ", "ウサギ"], "🦈": ["サメ", "さめ"], "🍎": ["りんご", "リンゴ"],
    "🍓": ["いちご", "イチゴ"], "🍌": ["バナナ"], "🍬": ["あめ", "キャンディ", "飴"],
    "🍩": ["ドーナツ"], "💧": ["雨", "しずく", "雨つぶ"], "❄️": ["雪", "雪の結晶"],
    "☄️": ["いん石", "隕石"], "👾": ["エイリアン", "宇宙人", "インベーダー"], "👻": ["おばけ", "ゆうれい", "幽霊"],
    "🎈": ["風船", "ふうせん"], "🚀": ["ロケット"], "🛸": ["UFO", "円盤"], "🪙": ["コイン", "お金"],
    "💎": ["宝石", "ダイヤ"], "🧺": ["かご", "カゴ"], "🤖": ["ロボット"], "🧙": ["魔法使い"],
}
FOOD = ["🍎", "🍓", "🍌", "🍬", "🍩", "🪙", "💎", "❄️", "🎈"]
HEROES = ["🐞", "🐝", "🦋", "🐜", "🪲", "🐸", "🐱", "🐶", "🐰", "🚀", "🛸", "🤖", "🧙", "🐦", "🐟"]
TITLE = {"tap": "タップ", "catch": "キャッチ", "dodge": "よけ", "shoot": "シューティング"}
DEFAULTS = {
    "tap": ("forest", "🐞", "🐛", 30, 0),
    "catch": ("forest", "🧺", "🍎", 30, 3),
    "dodge": ("sky", "🐞", "💧", 0, 3),
    "shoot": ("space", "🐝", "👾", 0, 1),
}
THEMES = {
    "forest": ["森", "森の中", "草原"], "sky": ["空", "青空", "空の上"], "space": ["宇宙", "宇宙空間"],
    "sea": ["海", "海の中", "深海"], "night": ["夜", "夜の町", "夜中"], "candy": ["お菓子の国", "おかしの世界"],
}
SECONDS = [15, 20, 30, 45, 60, 90]
PENALTY = [10, 20, 30, 50, 100]


def name(icon):
    return ICONS[icon][0]


def sheet(genre, **change):
    theme, player, target, seconds, lives = DEFAULTS[genre]
    made = {
        "title": "", "genre": genre, "theme": theme, "player": player, "target": target,
        "seconds": seconds, "lives": lives, "speed": "normal", "amount": "normal",
        "size": "normal", "bomb": False, "penalty": 20, "bonus": False, "heal": False,
        "boss": False,
    }
    made.update(change)
    made["title"] = name(made["target"]) + TITLE[genre]
    return made


def pick(r, *choices):
    return r.choice(choices)


def core(r, genre, player, target, say_player, say_target):
    """The part of a request that says what kind of game it is."""
    t = r.choice(ICONS[target]) if say_target else None
    p = r.choice(ICONS[player]) if say_player else None
    if genre == "tap":
        thing = t or pick(r, "虫", "出てくる虫")
        return pick(r, f"{thing}をタップするゲーム", f"落ちてくる{thing}をタップして点を取るゲーム",
                    f"{thing}を叩くゲーム", f"{thing}を指でつぶすゲーム", f"{thing}タップゲーム",
                    f"{thing}をさわって消すゲーム")
    if genre == "catch":
        thing = t or pick(r, "落ちてくる物", "くだもの")
        who = f"{p}で" if p else ""
        return pick(r, f"{who}{thing}を集めるゲーム", f"{who}落ちてくる{thing}をキャッチするゲーム",
                    f"{who}{thing}を受け止めるゲーム", f"{who}{thing}を拾うゲーム", f"{who}{thing}キャッチ")
    if genre == "dodge":
        thing = t or pick(r, "落ちてくる物", "雨")
        who = f"{p}が" if p else ""
        return pick(r, f"{who}{thing}をよけるゲーム", f"{who}落ちてくる{thing}を避けるゲーム",
                    f"{who}{thing}から逃げるゲーム", f"{who}{thing}をかわすゲーム", f"{who}{thing}よけゲーム")
    thing = t or pick(r, "敵", "モンスター")
    who = f"{p}が" if p else ""
    return pick(r, f"{who}{thing}を撃つゲーム", f"{who}{thing}を倒すシューティングゲーム",
                f"{who}弾で{thing}をやっつけるゲーム", f"{thing}シューティング",
                f"{who}{thing}を撃ち落とすゲーム")


def extras(r, genre, made):
    """Picks some settings, changes `made` and returns the words for them."""
    said = []
    wanted = r.sample(["seconds", "lives", "speed", "amount", "size", "bomb", "bonus", "heal", "boss",
                       "theme"], r.choice([0, 0, 1, 1, 1, 2, 2, 3, 4]))
    for key in wanted:
        if key == "seconds":
            if r.random() < 0.15 and genre in ("tap", "catch") and made["lives"] > 0:
                made["seconds"] = 0
                said.append(pick(r, "時間制限はなし", "制限時間なしで"))
            else:
                v = made["seconds"] = r.choice(SECONDS)
                said.append(pick(r, f"制限時間は{v}秒", f"{v}秒で終わる", f"時間は{v}秒", f"{v}秒の勝負"))
        elif key == "lives":
            v = made["lives"] = r.choice([1, 2, 3, 4, 5, 7, 9])
            said.append(pick(r, f"ライフは{v}", f"{v}回ミスしたら終わり", f"命は{v}個", f"ライフ{v}つ"))
        elif key == "speed":
            v = made["speed"] = r.choice(["slow", "fast"])
            said.append(pick(r, "速さはゆっくり", "ゆっくりめで", "簡単にして", "スピードは遅く") if v == "slow"
                        else pick(r, "速めで", "スピードは速く", "難しくして", "すごい速さで"))
        elif key == "amount":
            v = made["amount"] = r.choice(["few", "many"])
            said.append(pick(r, "数は少なめ", "あまり出ないように", "少しだけ出る") if v == "few"
                        else pick(r, "たくさん出る", "数は多め", "いっぱい出して"))
        elif key == "size":
            v = made["size"] = r.choice(["small", "big"])
            said.append(pick(r, "小さめで", "サイズは小さく") if v == "small" else pick(r, "大きめで", "サイズは大きく", "でかくして"))
        elif key == "bomb":
            made["bomb"] = True
            if r.random() < 0.5:
                v = made["penalty"] = r.choice(PENALTY)
                said.append(pick(r, f"爆弾を触ると{v}点減る", f"爆弾は{v}点マイナス", f"爆弾に当たると{v}点引く"))
            else:
                said.append(pick(r, "爆弾も出る", "爆弾を混ぜて", "たまに爆弾も落ちてくる", "爆弾ありで"))
        elif key == "bonus":
            made["bonus"] = True
            said.append(pick(r, "ボーナスの星も出る", "たまに星が出て高得点", "ボーナスアイテムあり", "星を取るとボーナス"))
        elif key == "heal":
            made["heal"] = True
            made["lives"] = made["lives"] or 3
            said.append(pick(r, "回復アイテムも出る", "ハートで回復できる", "回復ありで"))
        elif key == "boss" and genre in ("tap", "shoot"):
            made["boss"] = True
            said.append(pick(r, "ボスも出る", "たまにボスを出して", "ボスありで"))
        elif key == "theme":
            v = made["theme"] = r.choice(list(THEMES))
            where = r.choice(THEMES[v])
            said.append(pick(r, f"舞台は{where}", f"{where}がステージ", f"背景は{where}"))
    return said


def new_game(r):
    genre = r.choice(list(TITLE))
    say_target = r.random() < 0.85
    say_player = genre != "tap" and r.random() < 0.4
    change = {}
    if say_target:
        pool = FOOD if genre == "catch" else [i for i in ICONS if i != "🧺"]
        change["target"] = r.choice(pool if r.random() < 0.85 else [i for i in ICONS if i != "🧺"])
    if say_player:
        change["player"] = r.choice([h for h in HEROES + (["🧺"] if genre == "catch" else []) if h != change.get("target")])
    made = sheet(genre, **change)
    text = core(r, genre, made["player"], made["target"], say_player, say_target)
    said = extras(r, genre, made)
    ending = pick(r, "を作って", "を作ってください", "が作りたい", "お願い", "を作って！", "ほしい", "")
    if not said:
        return text + ending, made
    joined = r.choice(["、", "。", "　"]).join(said)
    return pick(r, f"{text}{ending}。{joined}", f"{joined}の{text}{ending}", f"{text}。{joined}{pick(r, 'にして', '', 'でお願い')}"), made


def one_change(r, made, used):
    """Changes one thing of the sheet `made` and returns the words asking for it."""
    genre = made["genre"]
    kinds = ["bomb", "penalty", "speed", "amount", "size", "seconds", "lives", "bonus", "heal", "theme", "target"]
    if genre in ("tap", "shoot"):
        kinds.append("boss")
    if genre != "tap":
        kinds.append("player")
    key = r.choice([k for k in kinds if k not in used])
    used.add(key)
    if key in ("bomb", "bonus", "heal", "boss"):
        word = {"bomb": "爆弾", "bonus": pick(r, "ボーナスの星", "星"), "heal": pick(r, "回復アイテム", "回復のハート"), "boss": "ボス"}[key]
        if made[key]:
            made[key] = False
            return pick(r, f"{word}をなくして", f"{word}はいらない", f"{word}を消して", f"{word}は出ないようにして")
        made[key] = True
        if key == "heal":
            made["lives"] = made["lives"] or 3
        if key == "bomb" and r.random() < 0.5:
            v = made["penalty"] = r.choice(PENALTY)
            return pick(r, f"爆弾を追加して、触ると{v}点減るようにして",
                        f"たまに爆弾（💣）も落ちてきて、爆弾をタップすると点数が{v}減る", f"爆弾を足して。当たったら{v}点マイナス")
        return pick(r, f"{word}を追加して", f"{word}を入れて", f"{word}を足して", f"{word}も出るようにして", f"たまに{word}が出るようにして")
    if key == "penalty":
        v = made["penalty"] = r.choice([p for p in PENALTY if p != made["penalty"]])
        made["bomb"] = True
        return pick(r, f"爆弾の減点を{v}点にして", f"爆弾は{v}点減るようにして")
    if key in ("speed", "amount", "size"):
        low, high = {"speed": ("slow", "fast"), "amount": ("few", "many"), "size": ("small", "big")}[key]
        steps = [low, "normal", high]
        up = made[key] == low or (made[key] == "normal" and r.random() < 0.5)
        made[key] = steps[steps.index(made[key]) + (1 if up else -1)]
        words = {"speed": (["もっと速くして", "スピードを上げて", "遅いので速くして", "もう少し速く"], ["もっと遅くして", "ゆっくりにして", "速すぎる", "もう少し簡単にして"]),
                 "amount": (["数を増やして", "もっとたくさん出して", "出る量を多く"], ["数を減らして", "出すぎだから少なく", "出る量を少なく"]),
                 "size": (["大きくして", "もっと大きく", "小さすぎるから大きく"], ["小さくして", "もっと小さく", "大きすぎるから小さく"])}[key]
        return r.choice(words[0 if up else 1])
    if key == "seconds":
        if made["seconds"] > 0 and made["lives"] > 0 and r.random() < 0.3:
            made["seconds"] = 0
            return pick(r, "時間制限をなくして", "制限時間はなしにして")
        v = made["seconds"] = r.choice([s for s in SECONDS if s != made["seconds"]])
        return pick(r, f"制限時間を{v}秒にして", f"時間を{v}秒に変えて", f"{v}秒にして")
    if key == "lives":
        if 0 < made["lives"] <= 7 and r.random() < 0.4:
            made["lives"] += 2
            return pick(r, "ライフを2つ増やして", "命を2個増やして")
        v = made["lives"] = r.choice([n for n in [1, 2, 3, 4, 5, 7, 9] if n != made["lives"]])
        return pick(r, f"ライフを{v}にして", f"{v}回ミスしたら終わりにして", f"命を{v}個にして")
    if key == "theme":
        v = made["theme"] = r.choice([t for t in THEMES if t != made["theme"]])
        where = r.choice(THEMES[v])
        return pick(r, f"舞台を{where}にして", f"背景を{where}に変えて", f"{where}にして")
    pool = [i for i in ICONS if i not in (made["player"], made["target"], "🧺")]
    v = made[key] = r.choice(pool if key == "target" else [h for h in HEROES if h not in (made["player"], made["target"])])
    word = r.choice(ICONS[v])
    if key == "target":
        made["title"] = name(v) + TITLE[genre]
        what = {"tap": "タップする相手", "catch": "集める物", "dodge": "よける物", "shoot": "敵"}[genre]
        return pick(r, f"{what}を{word}にして", f"{what}を{word}に変えて", f"{word}に変えて")
    return pick(r, f"自分のキャラを{word}にして", f"主人公を{word}に変えて", f"操作するのを{word}にして")


def random_sheet(r):
    return new_game(r)[1]


def edit(r):
    before = random_sheet(r)
    made = dict(before)
    used = set()
    said = [one_change(r, made, used) for _ in range(r.choice([1, 1, 1, 2]))]
    return "。".join(said), before, made


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def user_message(text, current=None):
    """What the app sends: the request, with the sheet it changes when there is one."""
    if current is None:
        return f"依頼：{text}"
    return f"今の設計図：{compact(current)}\n依頼：{text}"


def lesson(r):
    if r.random() < 0.55:
        text, made = new_game(r)
        user = user_message(text)
    else:
        text, before, made = edit(r)
        user = user_message(text, before)
    return {"system": SYSTEM, "user": user, "answer": compact(made)}


if __name__ == "__main__":
    r = random.Random(7)
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 2000
    with open(sys.argv[1], "w") as out:
        for _ in range(count):
            out.write(json.dumps(lesson(r), ensure_ascii=False) + "\n")
