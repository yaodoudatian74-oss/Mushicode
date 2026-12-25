// The 🧰 tools: quick requests, history, changes, exporting and settings.
"use strict";

const option = (name, fallback) => localStorage.getItem(name) ?? fallback;
const element = (tag, text, className) => {
  const made = document.createElement(tag);
  if (text) made.textContent = text;
  if (className) made.className = className;
  return made;
};

/** Shows a panel built from `parts`, with a button to leave it. */
const sheet = (title, ...parts) => {
  const panel = $("panel-tools");
  panel.textContent = "";
  const close = element("button", "閉じる", "close");
  close.addEventListener("click", shut);
  panel.append(element("h1", title), ...parts, close);
  open("panel-tools");
  panel.scrollTop = 0;
};
const press_ = (label, action) => {
  const button = element("button", label);
  button.addEventListener("click", action);
  return button;
};
const group = (heading, ...buttons) => {
  const box = element("div", "", "tools");
  box.append(element("h2", heading), ...buttons);
  return box;
};
const choice = (label, name, fallback, choices, changed) => {
  const line = element("label", label);
  const select = element("select");
  for (const [value, text] of choices) {
    const item = element("option", text);
    item.value = value;
    select.append(item);
  }
  select.value = option(name, fallback);
  select.addEventListener("change", () => {
    localStorage.setItem(name, select.value);
    if (changed) changed();
  });
  line.append(select);
  return line;
};
const onOff = [["on", "オン"], ["off", "オフ"]];

// ---- Quick requests --------------------------------------------------------

const QUICK = [
  "難易度を少し上げて", "難易度を少し下げて", "見た目をもっとかわいくして", "効果音とBGMを付けて",
  "スマホの指で操作しやすくして", "タイトル画面とスコアを付けて", "不具合がないか確認して直して",
];

// ---- History and changes ---------------------------------------------------

const showHistory = () => {
  const list = element("div", "", "list");
  for (const { id, label } of JSON.parse(Tool.history())) {
    const time = new Date(Number(id)).toLocaleString("ja-JP",
      { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    row(list, [`${time}　${label || "（依頼の前）"}`, () => {
      if (work === "working") return ui.toast("作業を止めてから戻してください");
      loop = null;
      Tool.restore(id);
      shut();
    }]);
  }
  if (!list.children.length) list.append(element("p", "まだ履歴はありません。"));
  const again = press_("戻したのを取り消す", () => { Android.undo(true); shut(); });
  sheet("履歴", element("p", "選んだ依頼の「前」の状態に、ファイルを戻します。"), list, again);
};

// The lines that differ, by their longest common subsequence.
const difference = (before, after) => {
  const a = before.split("\n"), b = after.split("\n");
  if (a.length * b.length > 4e6) return null;
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
    }
  }
  const lines = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
    else if (j >= b.length || (i < a.length && same[i + 1][j] >= same[i][j + 1])) lines.push(["-", a[i++]]);
    else lines.push(["+", b[j++]]);
  }
  return lines;
};
const showChanges = () => {
  const found = JSON.parse(Tool.changes());
  const parts = found.map(({ path, before, after }) => {
    const box = element("details");
    const what = before === null && after !== null ? "新規" : after === null && before !== null ? "削除" : "変更";
    box.append(element("summary", `${what}：${path}`));
    const lines = difference(before || "", after || "");
    if (!lines || (before === null && after === null)) {
      box.append(element("p", "中身は表示できません（画像や大きなファイルです）。"));
    } else {
      const code = element("pre");
      for (const [sign, text] of lines.slice(0, 400)) {
        code.append(element("div", `${sign} ${text}`, sign === "+" ? "added" : "removed"));
      }
      if (lines.length > 400) code.append(element("div", `…ほか ${lines.length - 400} 行`));
      box.append(code);
    }
    return box;
  });
  sheet("直前の依頼で変わったところ", ...(parts.length ? parts : [element("p", "変更はありません。")]));
};

// ---- Usage, help and the butterfly -----------------------------------------

const showUsage = () => {
  const { input, output, conversations } = JSON.parse(Tool.usage());
  const number = (n) => n.toLocaleString("ja-JP");
  sheet("使用量", element("p", `この作品の会話 ${conversations} 件の合計です。`),
    element("p", `AIに送った量：${number(input)} トークン`),
    element("p", `AIが書いた量：${number(output)} トークン`),
    element("p", "無料枠の残りは、各サービスのサイトで確認してください。"));
};
const HELP = [
  ["/model", "AIのモデルを選ぶ"], ["/status", "今の状態を見る"], ["/clear", "新しい会話にする"],
  ["/resume", "前の会話を開く"], ["/copy", "最後の返事をコピー"], ["/help", "すべての操作を見る"],
  ["■ 止める・閉じる", "作業を止める、画面を閉じる"], ["↑ ↓ 決定", "一覧から選ぶ"],
];
const showHelp = () => sheet("端末画面の見かた",
  element("p", "端末画面の表示は英語です。よく使う操作は次のとおりです。"),
  ...HELP.map(([key, what]) => element("p", `${key}　…　${what}`)));

const dress = () => {
  pet.hidden = option("pet-show", "on") === "off";
  pet.style.width = pet.style.height = `${option("pet-size", "240")}px`;
  pet.style.setProperty("--hue", `${option("pet-hue", "0")}deg`);
  settle();
};

// ---- The menu --------------------------------------------------------------

const showTools = () => sheet("道具",
  group("よく使う依頼", ...QUICK.map((text) => press_(text, () => {
    if (work === "working") return ui.toast("作業が終わってから押してください");
    shut();
    ask(text);
  }))),
  group("作品", press_("直前の変更点を見る", showChanges), press_("履歴から戻す", showHistory),
    press_("ZIPで書き出す", () => { shut(); Tool.export("zip"); }),
    press_("ZIPを読み込む", () => { shut(); Tool.pickZip(); }),
    press_("ゲームをAPKにする", () => { shut(); ui.toast("APKを作っています…"); Tool.export("apk"); })),
  group("AIの動き",
    choice("自動改良の回数（最大）", "rounds", "50", [["5", "5回"], ["10", "10回"], ["20", "20回"], ["50", "50回"]]),
    choice("自動で試し遊びする", "autotest", "on", onOff),
    choice("作る前に計画を確認する", "plan", "off", onOff),
    choice("混雑時に別の無料サービスへ切り替える", "failover", "on", onOff),
    element("p", "切り替えには、Groq と NVIDIA の両方のキーを一度ずつ保存してください。"),
    press_("使用量を見る", showUsage)),
  group("ちょうちょ",
    choice("表示", "pet-show", "on", onOff, dress),
    choice("大きさ", "pet-size", "240", [["160", "小"], ["200", "中"], ["240", "大"]], dress),
    choice("色", "pet-hue", "0",
      [["0", "黄緑"], ["90", "水色"], ["150", "青"], ["200", "紫"], ["280", "赤"], ["320", "オレンジ"]], dress)),
  group("助け", press_("端末画面の見かた", showHelp)));

$("mic").addEventListener("click", () => Tool.speak());
$("approve").addEventListener("click", () => {
  if (work === "working") return;
  $("plan").hidden = true;
  ask("その計画で作ってください。", true);
});
dress();
