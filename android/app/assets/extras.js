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
  delete panel.dataset.sheet;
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

// ---- Game templates --------------------------------------------------------

const TEMPLATES = [
  ["tap", "虫タップ", "落ちてくる虫をタップ"],
  ["dodge", "雨よけ", "指で左右に動かしてよける"],
  ["shoot", "シューティング", "弾で敵を倒す"],
];
const useTemplate = (id, title) => {
  if (work === "working") return ui.toast("作業が終わってから押してください");
  shut();
  Android.openTemplate(id, `${title}ゲーム`);
  // Left in the box for the user to finish; nothing is sent by itself.
  $("text").value = "この index.html の仕組みは残したまま、次のように作り変えてください：";
  grow();
  ui.toast("新しい作品を作りました。▶ でそのまま遊べます");
};

// ---- テントウ, the model that only designs games ------------------------------

let designing = false;
const showTento = () => {
  const { tento, downloading, progress, problem } = JSON.parse(Tool.local());
  const about = element("p", "虫のゲーム専用AIです。「落ちてくるクモをタップ。爆弾もある」のように書くと、"
    + "設計図を作り、ゲームにします。作れるのは、タップ・集める・よける・撃つの4種類です。通信なしで動きます。");
  if (!tento.downloaded) {
    const busy = downloading === "tento";
    return sheet("テントウ", about,
      element("p", busy ? `ダウンロード中 ${Math.floor(progress * 100)}%`
        : problem || `はじめに約${tento.gb.toFixed(1)}GBのダウンロードが必要です。`),
      busy ? press_("中断する", () => { Tool.cancelDownload(); setTimeout(showTento, 500); })
        : press_("ダウンロードする", () => { Tool.download("tento"); setTimeout(showTento, 300); }),
      press_("表示を更新", showTento));
  }
  const text = element("textarea");
  text.rows = 4;
  text.placeholder = "作りたいゲーム、または変えたいところ";
  const make = (change) => {
    if (designing) return ui.toast("テントウが考えています");
    if (work === "working") return ui.toast("作業が終わってから押してください");
    const request = text.value.trim();
    if (!request) return ui.toast("作りたいゲームを書いてください");
    designing = true;
    shut();
    ui.toast("テントウが考えています…");
    Tool.tento(request, change);
  };
  const playing = JSON.parse(Android.files()).some((file) => file.path === "game.json");
  sheet("テントウ", about, text,
    ...(playing ? [press_("今のゲームを変える", () => make(true))] : []),
    press_("新しいゲームを作る", () => make(false)),
    element("p", "新しい作品として作るので、ほかの作品は変わりません。"),
    press_("テントウを削除して容量を空ける", () => { Tool.deleteModel("tento"); showTento(); }));
};
/** The app calls this when テントウ has finished. */
const tentoDone = (json) => {
  designing = false;
  const { problem, title, opened } = JSON.parse(json);
  if (problem) return ui.toast(problem);
  if (opened) ui.restart();
  ui.toast(`「${title}」ができました。▶ で遊べます`);
};

// ---- トンボ, which draws pictures and writes games ---------------------------

const tonbo = { doing: "", text: "", picture: null, installing: false, first: false };
const tonboShown = () => !$("panel-tools").hidden && $("panel-tools").dataset.sheet === "tonbo";

// How games get written: in seconds with a free cloud key, or slowly on the phone.
const fastSettings = (fast, fastOn) => {
  const parts = [];
  if (fast) {
    const label = element("label");
    const on = element("input");
    on.type = "checkbox";
    on.checked = fastOn;
    on.addEventListener("change", () => { Tool.tonboFast(on.checked); showTonbo(); });
    label.append(on, ` ゲームを高速クラウド（${fast}）で作る`);
    parts.push(label);
  }
  if (fast === "Gemini") return parts;
  const key = element("input");
  key.type = "password";
  key.placeholder = "Gemini の無料キー（AIza…）";
  key.autocomplete = "off";
  return [
    ...parts,
    element("p", "正しいゲームを数秒で作るには、Gemini の無料キーを一度だけ入れてください（18歳以上。支払い情報は不要です）。"
      + "無料枠では、送った内容が Google の製品改善に使われます。Groq のキー（gsk_…）でも速くできます。"),
    press_("無料キーを取りに行く", () => Android.browse("https://aistudio.google.com/apikey")),
    key,
    press_("高速化キーを保存", () => {
      if (!Tool.tonboSaveKey(key.value)) return ui.toast("Gemini か Groq のキーを入れてください");
      ui.toast("保存しました。ゲームが速くなります");
      showTonbo();
    }),
  ];
};

const showTonbo = () => {
  const local = JSON.parse(Tool.local());
  const { downloading, progress, problem } = local;
  const { downloaded, text, gb, textGb } = local.tonbo;
  const { fast, fastOn } = local.tonbo;
  const ready = downloaded && text;
  const quick = fast && fastOn;
  tonbo.installing = !ready;
  if (ready && !state.configured) {
    // A first start: the phone's model becomes the one that talks, so that
    // nothing else needs setting up.
    tonbo.first = true;
    Android.save(JSON.stringify({
      provider: "local", key: "", url: "", model: "", commands: true, long: false,
      size: local.chosen, think: false,
    }));
    return;
  }
  const about = element("p", quick
    ? `絵はスマホの中で描きます。ゲームは高速クラウド（${fast}）で書くので速く、依頼とゲームの中身が${fast}に送られます。`
    : "絵を描いて、ゲームも書くAIです。どちらもスマホの中だけで動き、通信は使いません。");
  const parts = [about];
  if (!ready) {
    const left = (downloaded ? 0 : gb) + (text ? 0 : textGb);
    if (downloading) {
      parts.push(element("p", `ダウンロード中（${downloading === "tonbo" ? "絵のモデル" : "文章のモデル"}）`
        + `${Math.floor(progress * 100)}%。他のアプリを使っていても続きます。`),
        press_("中断する", () => { Tool.cancelDownload(); setTimeout(showTonbo, 500); }));
    } else {
      parts.push(element("p", problem
        || `はじめに約${left.toFixed(1)}GBをダウンロードします（Wi-Fiがおすすめです）。終われば、そのまま使えます。`),
        press_("トンボを入れる", () => { Tool.installTonbo(); setTimeout(showTonbo, 300); }));
    }
  }
  if (ready || quick) {
    const box = element("textarea");
    box.rows = 4;
    box.placeholder = "例：緑のトンボ、ドット絵 ／ トンボが虫を集めるゲーム";
    box.value = tonbo.text;
    box.addEventListener("input", () => { tonbo.text = box.value; });
    const run = (job) => () => {
      if (tonbo.doing) return ui.toast("トンボが作っています");
      if (work === "working") return ui.toast("作業が終わってから押してください");
      const request = box.value.trim();
      if (!request) return ui.toast("作りたいものを書いてください");
      tonbo.doing = "準備しています…";
      job(request);
      showTonbo();
    };
    parts.push(box);
    if (ready) {
      parts.push(press_("絵を作る", run((request) =>
        Tool.tonboPicture(request, Number(option("tonboSize", "384"))))),
      choice("絵の大きさ", "tonboSize", "384", [["384", "速い（384）"], ["512", "きれい（512）"]]));
    }
    parts.push(press_("新しいゲームを作る", run((request) => Tool.tonboGame(request, false))));
    if (JSON.parse(Android.files()).some((file) => file.path === "index.html")) {
      parts.push(press_("今のゲームを変える", run((request) => Tool.tonboGame(request, true))));
    }
    if (tonbo.doing) {
      const status = element("p", tonbo.doing);
      status.id = "tonbo-status";
      parts.push(status, press_("中止する", () => Tool.tonboStop()));
    }
    const made = tonbo.picture;
    if (made) {
      const image = element("img");
      image.src = made.image;
      image.alt = "できた絵";
      parts.push(image, element("p", `${made.path} に保存しました（${made.seconds.toFixed(1)}秒・`
        + `${made.gpu ? "GPU" : "CPU"}）。このあと「ゲームを作る」と、この絵を使えます。`),
        press_("この絵を他のアプリに送る", () => Android.share(made.path)));
    }
    parts.push(element("p", quick ? "ゲームは数秒〜1分でできます。できたら ▶ で遊べます。"
      : "ゲームは数分以上かかることがあります。できたら ▶ で遊べます。"));
    if (downloaded) {
      parts.push(press_("絵のモデルを削除して容量を空ける", () => { Tool.deleteModel("tonbo"); showTonbo(); }));
    }
  }
  parts.push(...fastSettings(fast, fastOn));
  sheet("トンボ", ...parts);
  $("panel-tools").dataset.sheet = "tonbo";
};
// The download is only read, so the sheet has to ask again while it runs.
setInterval(() => {
  if (tonbo.installing && tonboShown() && document.activeElement.type !== "password") showTonbo();
}, 1000);

// ---- トンボ from the input box, on either screen ------------------------------

const TONBO_COMMAND = /^[/／](絵|画像|ゲーム|直す)(?:\s+|$)([\s\S]*)$/;
// A plain request for a picture and nothing else.
const PICTURE_ASKED = /^(.*?)(?:の)?(?:絵|イラスト|画像)を?(?:描いて|かいて|書いて|作って|つくって|生成して)(?:ください|ほしい|欲しい)?[。！!]*$/;
const NOT_A_PICTURE = /ゲーム|アプリ|ページ|サイト|コード|ファイル|html|index/i;

/** Starts a job and shows it in the conversation; false when it cannot be. */
const startTonbo = (kind, request, shown) => {
  if (tonbo.doing) { ui.toast("トンボが作っています。終わってからお願いします"); return false; }
  if (work === "working") { ui.toast("作業が終わってからお願いします"); return false; }
  const local = JSON.parse(Tool.local());
  // A game written in the cloud needs nothing downloaded.
  const quick = local.tonbo.fast && local.tonbo.fastOn && kind !== "絵" && kind !== "画像";
  if (!quick && (!local.tonbo.downloaded || !local.tonbo.text)) {
    tonbo.text = request;
    showTonbo();
    return false;
  }
  if (kind === "直す" && !JSON.parse(Android.files()).some((file) => file.path === "index.html")) {
    ui.toast("この作品には、まだ直すゲームがありません");
    return false;
  }
  tonbo.doing = "準備しています…";
  const note = { after: messages.length, role: "assistant", text: `🐉 ${tonbo.doing}`, stop: true };
  notes.push({ after: messages.length, role: "user", text: shown }, note);
  tonbo.note = note;
  paintCard();
  draw();
  $("chat").scrollTop = $("chat").scrollHeight;
  if (kind === "絵" || kind === "画像") Tool.tonboPicture(request, Number(option("tonboSize", "384")));
  else Tool.tonboGame(request, kind === "直す");
  return true;
};

/**
 * Whether what was typed is for トンボ: "" when not, "started", or "keep" when
 * it is but cannot start yet, so the words stay in the box.
 */
const askTonbo = (text) => {
  const command = TONBO_COMMAND.exec(text);
  if (command) {
    const [, kind, rest] = command;
    if (!rest.trim()) ui.toast(`/${kind} のあとに、作りたいものを書いてください`);
    else if (startTonbo(kind, rest.trim(), text)) return "started";
    return "keep";
  }
  const asked = PICTURE_ASKED.exec(text);
  if (!asked || picture || NOT_A_PICTURE.test(text)) return "";
  // Without トンボ installed the chat's own model gets the request as before.
  if (!JSON.parse(Tool.local()).tonbo.downloaded) return "";
  return startTonbo("絵", asked[1].trim() || text, text) ? "started" : "keep";
};

/** The 🐉 buttons hand トンボ what is in the input box. */
const tonboKey = (kind) => {
  const text = $("text").value.trim();
  if (!text) return ui.toast("下の欄に作りたいものを書いてから押してください");
  if (startTonbo(kind, text, `/${kind} ${text}`)) {
    $("text").value = "";
    grow();
  }
};

/** Puts what became of a job into the conversation. */
const noteTonbo = (made) => {
  let note = tonbo.note;
  tonbo.note = null;
  if (!note) return;
  if (made.opened) {
    // The new game's project has its own conversation.
    note = { after: 0, role: "assistant" };
    notes.push(note);
  }
  note.stop = false;
  note.text = made.problem ? `🐉 ${made.problem}`
    : made.image ? `🐉 ${made.path} に保存しました（${made.seconds.toFixed(1)}秒・${made.gpu ? "GPU" : "CPU"}）`
      : `🐉 「${made.title}」ができました（${Math.round(made.seconds)}秒）。▶ で遊べます`;
  if (made.image) Object.assign(note, { image: made.image, path: made.path });
  paintCard();
  draw();
  $("chat").scrollTop = $("chat").scrollHeight;
};

/** The app says how far トンボ has got. */
const tonboProgress = (text) => {
  tonbo.doing = text;
  if (tonbo.note) {
    tonbo.note.text = `🐉 ${text}`;
    paintCard();
    draw();
  }
  const status = $("tonbo-status");
  if (status) status.textContent = text;
};
/** The app calls this when トンボ has finished. */
const tonboDone = (json) => {
  tonbo.doing = "";
  const made = JSON.parse(json);
  const typed = tonbo.note;
  if (made.problem) {
    ui.toast(made.problem);
  } else if (made.image) {
    tonbo.picture = made;
    if (!tonboShown() && !typed) ui.toast("絵ができました。「道具」→「トンボ」で見られます");
  } else {
    if (made.opened) {
      tonbo.picture = null;
      shut();
      ui.restart();
    }
    ui.toast(`「${made.title}」ができました（約${Math.max(1, Math.round(made.seconds / 60))}分）。▶ で遊べます`);
  }
  noteTonbo(made);
  if (tonboShown()) showTonbo();
};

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

// ---- Usage and help --------------------------------------------------------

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

// ---- Skills ----------------------------------------------------------------

const STARTERS = [
  ["ゲーム職人", "ゲームを企画から仕上げまで丁寧に作るときに使う",
    "1. 遊び方、勝ち負け、操作を短く決める。\n2. まず最小の遊べる形を作り、index.html に保存する。\n3. スコア、難易度の上昇、効果音（mushi-sound.js）、タイトルと結果の画面を足す。\n4. 調整したい値は tuning.json にまとめる。\n5. ファイルを読み直して不具合を直す。"],
  ["不具合ハンター", "動かない、おかしい、エラーが出るときに使う",
    "1. 起きている現象を確認する。\n2. 関係するファイルを最後まで読む。\n3. 原因を一つに絞ってから直す。\n4. 同じ原因の箇所が他にないか調べる。\n5. 何が原因で、何を直したかを日本語で短く報告する。"],
  ["見た目デザイナー", "画面をきれいに、かわいくしたいときに使う",
    "色は3〜4色に絞る。文字と背景の差をはっきりさせる。ボタンは指で押せる大きさ（48px以上）にする。動きと当たりの演出を足す。スマホの縦画面で確認する。"],
];
const skillText = (name, description, body) => body.startsWith("---") ? body
  : `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n${body}\n`;

const editSkill = () => {
  const form = element("form");
  const field = (label, tag) => {
    const line = element("label", label);
    const input = element(tag);
    input.required = true;
    line.append(input);
    form.append(line);
    return input;
  };
  const name = field("名前", "input");
  const description = field("いつ使うか", "input");
  const body = field("手順（Claude Code の SKILL.md を貼り付けても使えます）", "textarea");
  body.rows = 8;
  form.append(element("button", "保存", "primary"));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const called = name.value.trim();
    if (!Tool.saveSkill(called, skillText(called, description.value.trim(), body.value.trim()))) {
      return ui.toast("その名前は使えません");
    }
    showSkills();
  });
  sheet("スキルを作る", form);
};

const showSkills = () => {
  const list = element("div", "", "list");
  for (const { name } of JSON.parse(Tool.skills())) {
    row(list, [`${name} を使う`, () => {
      $("text").value = `「${name}」スキルを使って、${$("text").value}`;
      grow();
      shut();
    }], ["削除", () => { Tool.deleteSkill(name); showSkills(); }]);
  }
  if (!list.children.length) list.append(element("p", "まだスキルはありません。"));
  sheet("スキル",
    element("p", "スキルは、AIが必要なときに読む手順書です。どの作品でも使えます。"),
    list,
    group("追加", press_("おすすめ3つを追加", () => {
      for (const [name, description, body] of STARTERS) {
        Tool.saveSkill(name, skillText(name, description, body));
      }
      showSkills();
    }), press_("自分で作る", editSkill)));
};

// ---- Sub-agents ------------------------------------------------------------

// `mushi` itself runs at most this many beside the main agent.
const MOST_AGENTS = 150;
const ROLE_STARTERS = [
  { name: "設計係", job: "遊び方と画面の構成を考えて、短くまとめる" },
  { name: "プログラム係", job: "ゲームの動きを作り、ファイルに保存する" },
  { name: "見た目係", job: "色、形、動きの演出を整える" },
  { name: "点検係", job: "ファイルを読み直して、不具合を見つけて報告する" },
];
const roles = () => JSON.parse(option("roles", "[]"));
const keepRoles = (list) => localStorage.setItem("roles", JSON.stringify(list));

/** Adds a role, or changes the one at `index`. */
const editRole = (index) => {
  const old = roles()[index] || { name: "", job: "" };
  const form = element("form");
  const field = (label, tag, value) => {
    const line = element("label", label);
    const input = element(tag);
    input.required = true;
    input.value = value;
    line.append(input);
    form.append(line);
    return input;
  };
  const name = field("役割の名前（例：効果音係）", "input", old.name);
  const job = field("してほしい仕事", "textarea", old.job);
  job.rows = 4;
  form.append(element("button", "保存", "primary"));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const role = { name: name.value.trim(), job: job.value.trim() };
    if (!role.name || !role.job) return ui.toast("名前と仕事を入力してください");
    const list = roles();
    list[index ?? list.length] = role;
    keepRoles(list);
    localStorage.setItem("subagent", "on");
    applyParallel();
    showAgents();
  });
  sheet(index === undefined ? "役割を作る" : "役割を変える", form);
};

/** How many may run at once: any number up to the most. */
const agentCount = () => {
  const line = element("label", `同時に動かす数（1〜${MOST_AGENTS}）`);
  const input = element("input");
  input.type = "number";
  input.min = "1";
  input.max = String(MOST_AGENTS);
  input.inputMode = "numeric";
  input.value = option("agents", "15");
  input.addEventListener("change", () => {
    const wanted = Math.round(Number(input.value)) || 15;
    input.value = String(Math.min(Math.max(wanted, 1), MOST_AGENTS));
    localStorage.setItem("agents", input.value);
  });
  line.append(input);
  return line;
};

/** The phone's model works on several requests only while helpers share the work. */
const applyParallel = () => Tool.setParallel(option("subagent", "off") === "on"
  ? Number(option("localParallel", "3")) : 1);

const showAgents = () => {
  const list = element("div", "", "list");
  roles().forEach(({ name, job }, index) => {
    row(list, [`${name}：${job}`, () => editRole(index)], ["削除", () => {
      keepRoles(roles().filter((_, i) => i !== index));
      showAgents();
    }]);
  });
  const count = roles().length;
  if (!count) list.append(element("p", "役割はまだありません。このままでも、AIが自分で分担します。"));
  const add = [];
  if (count < MOST_AGENTS) add.push(press_("自分で役割を作る", () => editRole()));
  if (!count) add.push(press_("おすすめの4つを追加", () => { keepRoles(ROLE_STARTERS); showAgents(); }));
  const notes = [element("p", "サブエージェントは、作業を手分けする助手のAIです。人数を増やすと、その分だけ無料枠を早く使い切ります。")];
  if (state.provider === "local") {
    notes.push(element("p", "スマホの中の AI は、分担させると3〜6件を同時に処理します。ただし全体の速さは"
      + "ほとんど変わらず、1件ずつは遅くなります。数が多いほどメモリを使うので、動かないときは減らしてください。"));
  }
  sheet("サブエージェント", ...notes,
    group("使い方",
      choice("サブエージェントに分担させる", "subagent", "off", onOff, applyParallel),
      ...(state.provider === "local" ? [
        choice("スマホ内AIが同時に処理する数", "localParallel", "3",
          [["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"], ["1", "1（順番）"]], applyParallel),
        press_("今すぐ反映する（会話を始め直します）", () => { shut(); Android.openProject(state.project); }),
      ] : []),
      agentCount(),
      element("p", "多くすると、無料の枠では「混雑」のエラーが出やすくなります。まずは15前後がおすすめです。")),
    group(`役割（${count}/${MOST_AGENTS}）`, list, ...add));
};

// ---- The menu --------------------------------------------------------------

const showTools = () => sheet("道具",
  group("よく使う依頼", ...QUICK.map((text) => press_(text, () => {
    if (work === "working") return ui.toast("作業が終わってから押してください");
    shut();
    ask(text);
  }))),
  group("トンボ（絵とゲーム）", press_("トンボで作る", showTonbo)),
  group("テントウ（ゲーム専用AI）", press_("テントウにゲームを作ってもらう", showTento)),
  group("ゲームのひな形（動く土台から作る）",
    ...TEMPLATES.map(([id, title, about]) => press_(`${title}：${about}`, () => useTemplate(id, title)))),
  group("作品", press_("直前の変更点を見る", showChanges), press_("履歴から戻す", showHistory),
    press_("ZIPで書き出す", () => { shut(); Tool.export("zip"); }),
    press_("ZIPを読み込む", () => { shut(); Tool.pickZip(); }),
    press_("ゲームをAPKにする", () => { shut(); ui.toast("APKを作っています…"); Tool.export("apk"); })),
  group("スキル", press_("スキルを見る・追加する", showSkills)),
  group("AIの動き",
    press_("サブエージェント（人数と役割）", showAgents),
    choice("自動改良の回数（最大）", "rounds", "50", [["5", "5回"], ["10", "10回"], ["20", "20回"], ["50", "50回"]]),
    choice("スマホ内AIのときの回数（最大）", "localRounds", "3", [["1", "1回"], ["3", "3回"], ["5", "5回"], ["10", "10回"]]),
    choice("自動で試し遊びする", "autotest", "on", onOff),
    choice("作る前に計画を確認する", "plan", "off", onOff),
    choice("混雑時に別の無料サービスへ切り替える", "failover", "on", onOff),
    element("p", "切り替えには、Groq と NVIDIA の両方のキーを一度ずつ保存してください。"),
    press_("使用量を見る", showUsage)),
  group("助け", press_("端末画面の見かた", showHelp)));

$("mic").addEventListener("click", () => Tool.speak());
$("approve").addEventListener("click", () => {
  if (work === "working") return;
  $("plan").hidden = true;
  ask("その計画で作ってください。", true);
});
ui.tento = tentoDone;
ui.tonbo = tonboDone;
ui.tonboProgress = tonboProgress;
const restartScreen = ui.restart.bind(ui);
ui.restart = () => {
  restartScreen();
  if (tonbo.first) {
    tonbo.first = false;
    showTonbo();
  }
};
applyParallel();
