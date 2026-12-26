// The touch screen around the terminal. `Android` is the bridge in MainActivity.
"use strict";

const $ = (id) => document.getElementById(id);
let state = JSON.parse(Android.state());

// ---- Terminal -------------------------------------------------------------

const term = new Terminal({
  allowProposedApi: true, // for the Unicode 11 widths
  fontSize: Number(localStorage.fontSize) || 13,
  fontFamily: "monospace",
  scrollback: 5000,
  cursorInactiveStyle: "bar",
  theme: { background: "#101410", foreground: "#f4f3ee", cursor: "#a6e22e" },
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon.Unicode11Addon());
term.unicode.activeVersion = "11";
term.open($("screen"));
// Text comes from the box below, where Japanese keyboards work as usual; the
// terminal's own hidden field must never raise the keyboard.
term.textarea.readOnly = true;
term.textarea.inputMode = "none";
term.textarea.tabIndex = -1;
// Answers to the program's questions (colors, cursor position) come here.
term.onData((data) => Android.write(data));
term.onResize(({ cols, rows }) => Android.resize(cols, rows));
// `/copy` hands its text over in this sequence.
term.parser.registerOscHandler(52, (data) => {
  const encoded = data.slice(data.indexOf(";") + 1);
  if (encoded === "?") return true; // never hand the clipboard to a program
  try {
    Android.copy(new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
    ui.toast("コピーしました");
  } catch {
    ui.toast("コピーできませんでした");
  }
  return true;
});
new ResizeObserver(() => fit.fit()).observe($("screen"));

// A finger drags the text itself, and lets go of it with some speed.
{
  let y = 0, speed = 0, rest = 0, moving = 0;
  const rowHeight = () => $("screen").clientHeight / term.rows;
  const drag = (pixels) => {
    rest += pixels / rowHeight();
    const lines = Math.trunc(rest);
    rest -= lines;
    if (!lines) return;
    if (term.buffer.active.type === "alternate") {
      // Full-screen views have no history: move their selection instead.
      Android.write((lines > 0 ? "\x1b[B" : "\x1b[A").repeat(Math.abs(lines)));
    } else {
      term.scrollLines(lines);
    }
  };
  const glide = () => {
    speed *= 0.95;
    drag(speed);
    moving = Math.abs(speed) > 0.5 ? requestAnimationFrame(glide) : 0;
  };
  const on = (type, handler) => $("screen").addEventListener(type, (event) => {
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
    handler(event);
  }, { capture: true, passive: false });
  on("touchstart", (event) => {
    cancelAnimationFrame(moving);
    [y, speed, rest] = [event.touches[0].clientY, 0, 0];
    $("text").blur();
  });
  on("touchmove", (event) => {
    const now = event.touches[0].clientY;
    speed = y - now;
    drag(speed);
    y = now;
  });
  on("touchend", () => { if (term.buffer.active.type !== "alternate") glide(); });
}

// ---- Keys and text --------------------------------------------------------

const zoom = (by) => {
  term.options.fontSize = Math.min(24, Math.max(8, term.options.fontSize + by));
  localStorage.fontSize = term.options.fontSize;
  fit.fit();
};
// The keys that mean something without the terminal in sight.
const IN_CHAT = ["■ 止める・閉じる", "🧰 道具", "🐉 絵", "🐉 ゲーム", "↩ 戻す", "🔁 自動改良", "新しい会話"];
// ---- Rounds of checking and fixing ----------------------------------------

const POLISH = "🔁 自動改良";
// Each round on the phone's own model heats it and drains the battery.
const rounds = () => {
  const most = Number(localStorage.getItem("rounds") || 50);
  return state.provider === "local" ? Math.min(most, Number(localStorage.getItem("localRounds") || 3)) : most;
};
let polishing = localStorage.getItem("polish") !== "off";
// The request being polished: rounds sent, and the files before the last one.
let loop = null;
const polishLabel = () => `${POLISH}: ${polishing ? "オン" : "オフ"}`;
const togglePolish = () => {
  polishing = !polishing;
  localStorage.setItem("polish", polishing ? "on" : "off");
  if (!polishing) loop = null;
  $("polish").textContent = polishLabel();
};
const made = () => JSON.stringify(JSON.parse(Android.files())
  .filter((file) => !/^(attachments|export)\//.test(file.path)));
// The request in hand, and the services already tried for it.
let asked = "";
let tried = [];
let planning = false;
// ---- Saving what a reply only showed ---------------------------------------

const kindOf = (name) => (name.split(".").pop() || "txt").toLowerCase();
const whole = (body) => /<(!doctype html|html[\s>])[\s\S]*<\/html>/i.test(body);
const CHANGING = /作|直|修|保存|変|足し|追加|改良|更新|付け|つけ|して/;
// Whether the request in hand asks for the files to change.
let changeWanted = false;

/** The code in a reply: a file call typed out as text, fenced blocks, or a bare page. */
const blocks = (text) => {
  const found = [];
  const call = /<parameter=(?:path|file_path)>\s*([^\n<]+?)\s*<\/parameter>\s*<parameter=content>\n?([\s\S]*?)\n?<\/parameter>/g;
  for (const [, path, body] of text.matchAll(call)) found.push({ path, body, kind: kindOf(path) });
  if (found.length) return found;
  // A block that never closes runs to the end.
  const fence = /^[ \t]*```([\w+-]*)[^\n]*\n([\s\S]*?)(?:^[ \t]*```|(?![\s\S]))/gm;
  for (const [, kind, body] of text.matchAll(fence)) {
    if (body.trim()) found.push({ kind: kind || (whole(body) ? "html" : "txt"), body });
  }
  if (!found.length) {
    const page = text.match(/(<!doctype html|<html[\s>])[\s\S]*<\/html>/i);
    if (page) found.push({ kind: "html", body: `${page[0]}\n` });
  }
  return found;
};

const fileNames = () => JSON.parse(Android.files()).map((file) => file.path);
const unused = (name) => {
  const taken = new Set(fileNames());
  const dot = name.lastIndexOf(".");
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
  return free;
};

/**
 * Saves the newest whole page among `items`, and the style and script files it
 * names. `replace` lets it write over files of the same names. Returns the
 * page's name, "" when it is saved already, or null when there is none.
 */
const savePage = (items, replace) => {
  const code = items.flatMap((item) => (item.role === "assistant" ? blocks(item.text)
    : item.code ? [{ path: item.path, body: item.code, kind: kindOf(item.path) }] : [])).reverse();
  const page = code.find(({ body }) => whole(body));
  if (!page) return null;
  if (Android.findFile(page.body)) return "";
  const base = (path) => (path || "").split("/").pop();
  // A write that worked left its file, which may have been edited since.
  if (!replace && page.path && fileNames().includes(base(page.path))) return "";
  let name = /\.html?$/i.test(base(page.path)) ? base(page.path) : "index.html";
  if (!replace) name = unused(name);
  if (!Android.saveAs(name, page.body)) return null;
  for (const [, part] of page.body.matchAll(/(?:src|href)=["'](?:\.\/)?([\w-]+\.(?:css|js))["']/g)) {
    const kinds = part.endsWith(".css") ? ["css"] : ["js", "javascript"];
    const source = code.find((c) => c !== page && (base(c.path) === part || (!c.path && kinds.includes(c.kind))));
    if (source && (replace || !fileNames().includes(part))) Android.saveAs(part, source.body);
  }
  return name;
};

// A finished turn that changed no file but showed one: save it for the user.
let startFiles = "";
const rescue = () => {
  if (made() !== startFiles) return;
  const items = replies();
  const turn = items.slice(items.map((item) => item.role).lastIndexOf("user") + 1);
  // Writing over a file is undoable, but only a request for a change earns it.
  const name = savePage(turn, changeWanted);
  if (name) ui.toast(`返事のコードを ${name} に保存しました。▶ で開けます`);
  else if (name === null && turn.some(({ role, text }) => role === "assistant"
      && /```html|<!doctype html/i.test(text) && !/<\/html>/i.test(text))) {
    ui.toast("返事のコードが途中で切れていたため、保存していません");
  }
};

/** Does a plain "save it" itself, without asking the model; false when it cannot. */
const saveNow = () => {
  const items = replies();
  // Never over a file: it may be newer than this reply.
  const name = savePage(items, false);
  if (name === "") ui.toast("もう保存されています。▶ の一覧にあります");
  else if (name) ui.toast(`${name} に保存しました。▶ で開けます`);
  if (name !== null) return true;
  const code = replyCode();
  if (!code.length) return false;
  Android.saveCode(code[0].kind, code[0].body);
  return true;
};
// A short "save it", as opposed to asking for a game that saves something.
const justSave = (text) => text.length <= 40 && /保存(して|しろ|お願い|$)/.test(text)
  && !/ように|機能|作っ|作り|作成|直し|直して|追加|付け|つけ|できる/.test(text);

// After a finished turn: play the game, then ask for the next round. A turn
// that changes no file is the last one.
const nextRound = () => {
  if (work !== "done") return;
  if (!planning) rescue();
  if (planning) {
    planning = false;
    $("plan").hidden = false;
    Tool.done("計画ができました");
    return;
  }
  if (!loop) return Tool.done("作業が終わりました");
  if (made() === loop.before || loop.round >= rounds()) {
    if (loop.round) ui.toast(`自動改良が終わりました（${loop.round}回）`);
    loop = null;
    return Tool.done("作業が終わりました");
  }
  if (localStorage.getItem("autotest") === "off") return advance("");
  loop.testing = true;
  ui.toast("試し遊び中…");
  Tool.playtest();
};
const advance = (errors) => {
  loop.before = startFiles = made();
  changeWanted = true;
  loop.round += 1;
  submit(`【自動改良 ${loop.round}/${rounds()}】作ったものを、ファイルを読み直して厳しく確認してください。`
    + (errors ? `自動の試し遊びで次の問題が見つかったので、先に直してください。\n${errors}\n` : "")
    + "不具合（動かない、エラーになる、遊べない）、スマホの指操作と縦画面、見た目、遊びごたえ、音や演出の順に調べ、"
    + "いちばん大事な問題を直して品質を上げてください。"
    + "直す価値のあるものがもうなければ、ファイルを変えずに「改良完了」とだけ答えてください。");
};

// What is added to a request when sub-agents may share the work.
const delegation = () => {
  let most = Number(localStorage.getItem("agents") || 15);
  // More than the phone's model serves at once would only wait in line.
  if (state.provider === "local") most = Math.min(most, Number(localStorage.getItem("localParallel") || 3));
  const roles = JSON.parse(localStorage.getItem("roles") || "[]");
  if (!roles.length) return `分担できる作業は、サブエージェントに任せて進めてください。サブエージェントは最大${most}個までです`;
  return `次の役割のサブエージェントに分担させて進めてください。同時に動かすのは最大${most}個までです。各サブエージェントの system_prompt には担当の仕事を書き、name は半角英数字にしてください。\n`
    + roles.map(({ name, job }) => `- ${name}：${job}`).join("\n");
};

// Sends a request the user made; `text` starting with "/" is a command.
function ask(text, approved) {
  const command = text.startsWith("/");
  const busy = work === "working";
  if (!busy && !picture && justSave(text) && saveNow()) return;
  const plan = !approved && !command && !busy && text !== ""
    && localStorage.getItem("plan") === "on";
  // Words added to running work leave its rounds going.
  if (command) loop = null;
  else if (!busy && (text || picture)) {
    Android.checkpoint();
    startFiles = made();
    changeWanted = CHANGING.test(text);
    Tool.name(text);
    [asked, tried, planning] = [text, [], plan];
    loop = polishing && !plan ? { round: 0, before: made() } : null;
    $("plan").hidden = true;
  }
  const full = command || !picture ? text
    : `${text}\n（添付画像: ${picture} — read_image で見てから対応してください）`;
  const share = !command && !busy && localStorage.getItem("subagent") === "on";
  const sent = share ? `${full}\n（${delegation()}）` : full;
  submit(plan ? `【まず計画】${sent}\n（ファイルはまだ変えず、作る内容の計画を日本語で短く示して、返事を待ってください）` : sent);
  if (!command) attach("");
}

// A service at its limit: carry on with another that has a saved key.
const switchService = () => {
  if (localStorage.getItem("failover") === "off" || !asked) return false;
  const from = state.provider;
  const next = Tool.failover(JSON.stringify(tried));
  if (!next) return false;
  tried.push(from);
  ui.toast(`混み合っているため ${{ groq: "Groq", nvidia: "NVIDIA", local: "スマホの中の AI" }[next]} に切り替えます`);
  return true;
};

const KEYS = [
  ["■ 止める・閉じる", "\x1b"], ["🧰 道具", () => showTools()], ["🐉 絵", () => tonboKey("絵")], ["🐉 ゲーム", () => tonboKey("ゲーム")], ["↩ 戻す", () => askUndo()], ["🔁 自動改良", () => togglePolish()], ["↑", "\x1b[A"], ["↓", "\x1b[B"], ["決定", "\r"],
  ["コピー", () => submit("/copy")], ["←", "\x1b[D"], ["→", "\x1b[C"], ["Tab", "\t"],
  ["モード", "\x1b[Z"], ["新しい会話", () => { forget(); submit("/clear"); }],
  ["会話の履歴", () => submit("/resume")], ["詳細", "\x0f"], ["文字−", () => zoom(-1)],
  ["文字＋", () => zoom(1)],
];
for (const [label, action] of KEYS) {
  const button = document.createElement("button");
  button.textContent = label;
  button.classList.toggle("in-chat", IN_CHAT.includes(label));
  // Keeps the keyboard as it is.
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    // Stopping also ends the rounds of checking.
    if (action === "\x1b") loop = null;
    if (typeof action === "string") press(action);
    else action();
  });
  if (label === POLISH) {
    button.id = "polish";
    button.textContent = polishLabel();
  }
  $("keys").append(button);
}

function press(keys) {
  term.scrollToBottom();
  Android.write(keys);
}

// Sent as a paste: `mushi` takes quick keys for a paste as well, and then the
// Enter behind them for its last line, which would leave the text unsent.
function submit(text) {
  press(text ? `\x1b[200~${text}\x1b[201~\r` : "\r");
}

const grow = () => {
  $("text").style.height = "auto";
  $("text").style.height = `${$("text").scrollHeight + 2}px`;
};
$("text").addEventListener("input", grow);
$("send").addEventListener("pointerdown", (event) => event.preventDefault());
$("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  // トンボ is asked directly, whichever screen is showing and whether or not
  // the chat's own model is awake.
  const forTonbo = askTonbo($("text").value.trim());
  if (forTonbo) {
    if (forTonbo === "started") {
      $("text").value = "";
      grow();
    }
    return;
  }
  // Nothing would hear it yet, so it stays in the box.
  if (waking) return ui.toast("モデルを起こしています。少しお待ちください");
  // Control characters would act as keys.
  const text = $("text").value.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, " ").trim();
  // A command answers in the terminal's own screens.
  if (/^\/(clear|new)$/.test(text)) forget();
  else if (text.startsWith("/")) show(false);
  ask(text);
  $("text").value = "";
  grow();
});

// ---- Pictures and stepping back --------------------------------------------

let picture = "";
const attach = (path) => {
  picture = path;
  $("attachment").hidden = !path;
  // The Groq default reads text only.
  const blind = state.provider === "local" || (state.provider === "groq" && !state.model.includes("qwen"));
  $("attachment-name").textContent = !path ? "" : blind
    ? state.provider === "local"
      ? "📷 添付しました。スマホの中の AI は画像が見えません。画像が見えるサービスに切り替えてください"
      : "📷 添付しました。今のモデルは画像が見えません。設定のモデル名を qwen/qwen3.8-27b にしてください"
    : "📷 画像を添付しました";
};
$("attach").addEventListener("click", () => Android.pickImage());
$("attachment-drop").addEventListener("click", () => attach(""));
function askUndo() {
  if (work === "working") return ui.toast("作業を止めてから戻してください");
  loop = null;
  open("panel-undo");
}
$("undo").addEventListener("click", () => { Android.undo(false); shut(); });
$("redo").addEventListener("click", () => { Android.undo(true); shut(); });

// ---- Errors from playing ---------------------------------------------------

const checkErrors = () => {
  const found = Android.errors() || "";
  $("errors").hidden = !found;
  $("errors-count").textContent = found ? `🐞 ▶でエラーが ${found.split("\n").length} 件ありました` : "";
  return found;
};
const dropErrors = () => { Android.clearErrors(); checkErrors(); };
$("errors-drop").addEventListener("click", dropErrors);
$("errors-fix").addEventListener("click", () => {
  if (work === "working") return ui.toast("作業が終わってから押してください");
  const found = checkErrors();
  if (!found) return;
  Android.checkpoint();
  loop = polishing ? { round: 0, before: made() } : null;
  submit(`【▶のエラー】作ったページを▶で開くと次のエラーが出ました。原因を調べて直してください。\n${found}`);
  dropErrors();
});

// ---- Chat -----------------------------------------------------------------

// The terminal keeps running underneath; this screen shows its conversation
// as messages.
let chatting = localStorage.getItem("view") !== "terminal";
let seen = "";
let cleared = "0";
let messages = [];
// What was asked of トンボ and what came of it. It is not part of `mushi`'s
// conversation, so each entry remembers where in it it belongs.
let notes = [];
// Text with its ``` blocks set apart and web addresses made tappable.
const fill = (bubble, text) => {
  text.replace(/<!--[\s\S]*?-->/g, "").trim().split(/^```.*$\n?/m).forEach((part, i) => {
    if (i % 2) {
      const code = document.createElement("pre");
      code.textContent = part;
      bubble.append(code);
      return;
    }
    part.split(/(https?:\/\/[A-Za-z0-9._~:/?#@!$&'*+,;=%-]+)/).forEach((piece, j) => {
      if (!(j % 2)) return bubble.append(piece);
      const link = document.createElement("button");
      link.className = "link";
      link.textContent = piece;
      link.addEventListener("click", () => Android.browse(piece));
      bubble.append(link);
    });
  });
};
const say = (role, text) => {
  const bubble = document.createElement("div");
  bubble.className = `msg ${role}`;
  fill(bubble, text);
  $("chat").append(bubble);
};
// What `mushi`'s own status line says it is doing, in Japanese.
const progress = () => {
  const { buffer } = term;
  let screen = "";
  for (let i = 0; i < term.rows; i++) {
    const line = buffer.active.getLine(buffer.active.baseY + i);
    if (line) screen += `${line.translateToString(true)}\n`;
  }
  // The newest status line is the lowest one.
  const found = [...screen.matchAll(/^\s*([A-Z][^\n(]*?)…\s+\((?:(\d+)m )?(\d+)s\b/gm)].pop();
  if (!found) return "考え中…";
  const [, what, minutes = 0, seconds] = found;
  const time = `${Number(minutes) * 60 + Number(seconds)}秒`;
  const retry = /Reconnecting (\d+\/\d+)/.exec(what);
  if (retry) return `AIサービスが混み合っています。つなぎ直し中 ${retry[1]}（${time}）`;
  if (/^Running/.test(what)) return `コマンドを実行中…（${time}）`;
  if (/^(Editing|Writing|Applying)/.test(what)) return `ファイルを書いています…（${time}）`;
  if (/^Reading/.test(what)) return `読み込み中…（${time}）`;
  return `考え中…（${time}）`;
};
const pictureParts = (note) => {
  const image = document.createElement("img");
  image.src = note.image;
  image.alt = "できた絵";
  const send = document.createElement("button");
  send.textContent = "この絵を他のアプリに送る";
  send.addEventListener("click", () => Android.share(note.path));
  return [image, send];
};
const sayNote = (note) => {
  say(note.role, note.text);
  if (note.image) $("chat").lastChild.append(...pictureParts(note));
  if (note.stop) {
    const stop = document.createElement("button");
    stop.textContent = "中止する";
    stop.addEventListener("click", () => Tool.tonboStop());
    $("chat").lastChild.append(stop);
  }
};
// The terminal's screen is `mushi`'s own, so what トンボ does sits beside it.
const paintCard = () => {
  const note = notes[notes.length - 1];
  const card = $("tonbo-card");
  card.hidden = chatting || !note || note.role !== "assistant";
  if (card.hidden) return;
  $("tonbo-card-text").textContent = note.text;
  $("tonbo-card-picture").textContent = "";
  if (note.image) $("tonbo-card-picture").append(...pictureParts(note));
  $("tonbo-card-stop").hidden = !note.stop;
};
$("tonbo-card-stop").addEventListener("click", () => Tool.tonboStop());
$("tonbo-card-close").addEventListener("click", () => { $("tonbo-card").hidden = true; });
const draw = () => {
  const chat = $("chat");
  // Stays put when the reader has scrolled up.
  const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  chat.textContent = "";
  if (!messages.length && !notes.length) say("note", "作りたいものや聞きたいことを、下の欄に書いてください。「虫の絵を描いて」と書くと、トンボが描きます。");
  for (const [at, { role, text }] of messages.entries()) {
    notes.filter((note) => note.after === at).forEach(sayNote);
    // `mushi` records a picture it read as a message of its own.
    if (text === "(image from the previous tool call)") continue;
    const shown = text.replace(/\n（分担できる作業は[^）]*）/, "")
      .replace(/（添付画像: [^）]*）/, "📷 添付画像")
      .replace(/^【まず計画】([\s\S]*)\n（ファイルはまだ[^）]*）$/, "📝 $1")
      .replace(/^【▶のエラー】[\s\S]*/, "🐞 エラーの修正を依頼")
      .replace(/^【自動改良 (\d+)\/\d+】[\s\S]*/, "🔁 自動改良 $1回目");
    say(role, role === "tool" ? `🔧 ${shown}` : shown);
  }
  notes.filter((note) => note.after >= messages.length).forEach(sayNote);
  if (work === "working") {
    say("note", progress());
    $("chat").lastChild.id = "progress";
  }
  if (work === "error") say("note", "エラーになりました。上の「端末」で内容を確認してください。");
  if (atEnd) chat.scrollTop = chat.scrollHeight;
};
const refresh = () => {
  if (!chatting || !state.configured) return;
  if (work === "working" && $("progress")) $("progress").textContent = progress();
  const found = Android.chat(cleared, seen);
  if (!found) return;
  const { mark, items } = JSON.parse(found);
  seen = mark;
  messages = items;
  draw();
};
const forget = () => {
  loop = null;
  planning = false;
  cleared = String(Date.now());
  seen = "";
  messages = [];
  notes = [];
  paintCard();
  draw();
};
const show = (chat) => {
  chatting = chat;
  localStorage.setItem("view", chat ? "chat" : "terminal");
  document.body.classList.toggle("chat", chat);
  $("view").textContent = chat ? "端末" : "チャット";
  seen = "";
  paintCard();
  refresh();
  if (chat && notes.length) draw();
};
$("view").addEventListener("click", () => show(!chatting));
$("web").addEventListener("click", () => Android.browse(""));
setInterval(refresh, 1000);

// ---- Panels ---------------------------------------------------------------

const panels = [...document.querySelectorAll(".panel")];
const open = (id) => {
  panels.forEach((panel) => { panel.hidden = panel.id !== id; });
  $("text").blur();
};
const shut = () => {
  // Nothing runs before setup, so its screen stays.
  if (state.configured) panels.forEach((panel) => { panel.hidden = true; });
};
document.querySelectorAll(".close").forEach((button) => button.addEventListener("click", shut));

const row = (list, ...buttons) => {
  const line = document.createElement("div");
  line.className = "row";
  for (const [label, action, now] of buttons) {
    const button = document.createElement("button");
    button.textContent = label;
    button.classList.toggle("now", !!now);
    button.addEventListener("click", action);
    line.append(button);
  }
  list.append(line);
};

$("project").addEventListener("click", () => {
  $("project-list").textContent = "";
  for (const name of state.projects) {
    const now = name === state.project;
    row($("project-list"), [name, () => (now ? shut() : Android.openProject(name)), now]);
  }
  open("panel-projects");
});
$("new-project").addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.projects.includes($("new-name").value.trim())) {
    ui.toast("同じ名前の作品があります");
    return;
  }
  Android.openProject($("new-name").value);
  $("new-name").value = "";
});

// The code blocks of the replies, newest first: a model sometimes writes its
// work into the reply and saves no file.
const replies = () => {
  const found = Android.chat(cleared, "");
  return found ? JSON.parse(found).items : [];
};
const replyCode = () => replies().filter((item) => item.role === "assistant")
  .flatMap(({ text }) => blocks(text)).reverse();
let listed = "";
const listFiles = () => {
  const files = JSON.parse(Android.files());
  const unsaved = replyCode().filter(({ body }) => !Android.findFile(body));
  const now = JSON.stringify([files, unsaved, work]);
  if (now === listed) return;
  listed = now;
  const list = $("file-list");
  list.textContent = "";
  const note = (text) => {
    const line = document.createElement("p");
    line.textContent = text;
    list.append(line);
  };
  if (work === "working") note("いま作っています。ファイルができると、ここに増えます。");
  for (const { kind, body } of unsaved) {
    const lines = body.trimEnd().split("\n").length;
    row(list, [`💾 返事のコードを保存（${kind}・${lines} 行）`,
      () => { Android.saveCode(kind, body); listed = ""; listFiles(); }, true]);
  }
  const isPage = ({ path }) => /\.html?$/i.test(path);
  const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  for (const file of [...files.filter(isPage), ...files.filter((f) => !isPage(f))]) {
    const share = () => Android.share(file.path);
    row(list,
      isPage(file) ? [`▶ ${file.path}`, () => Android.preview(file.path), true]
        : /\.apk$/i.test(file.path) ? [`📦 ${file.path} をインストール`, () => Tool.install(file.path), true]
          : [`${file.path}（${size(file.size)}）`, share],
      ["送る", share]);
  }
  if (!unsaved.length && !files.some((f) => f.path !== "AGENTS.md")) {
    note("まだ作ったファイルはありません。できていないときは「ファイルに保存して」と送ってください。");
  }
};
// Files appear while the list is open.
setInterval(() => { if (!$("panel-files").hidden) listFiles(); }, 1500);
$("works").addEventListener("click", () => {
  listed = "";
  open("panel-files");
  listFiles();
});

const PROVIDERS = {
  local: { model: "ageha" },
  groq: { model: "openai/gpt-oss-120b", keys: "https://console.groq.com/keys" },
  nvidia: { model: "nvidia/nemotron-3.5-super-vl-120b-a12b", keys: "https://build.nvidia.com" },
  sakana: { model: "サービスの標準", keys: "https://console.sakana.ai/api-keys" },
  custom: { model: "必ず入力してください" },
};
const chosen = () => $("settings").elements.provider.value;
const describe = () => {
  const provider = PROVIDERS[chosen()];
  const custom = chosen() === "custom";
  const local = chosen() === "local";
  const saved = state.savedKeys.includes(chosen());
  $("local-row").hidden = !local;
  $("key-row").hidden = $("key-help").hidden = $("model-row").hidden = $("long-row").hidden = local;
  $("url-row").hidden = !custom;
  $("login-row").hidden = chosen() !== "sakana";
  $("url").required = $("model").required = custom;
  $("model").placeholder = provider.model;
  $("key").placeholder = saved ? "保存済み（変えるときだけ入力）" : "サービスのサイトで発行したキー";
  $("key").required = !local && !saved;
  $("key-help").textContent = "";
  if (provider.keys) {
    const link = document.createElement("a");
    link.href = provider.keys;
    link.textContent = "API キーを発行するページを開く";
    $("key-help").append(link);
  }
};
const openSettings = () => {
  $("settings").elements.provider.value = state.provider;
  $("url").value = state.url;
  $("model").value = state.model;
  $("key").value = "";
  $("commands").checked = state.commands;
  $("long").checked = state.long;
  $("think").checked = state.think;
  document.querySelector("#panel-settings .close").hidden = !state.configured;
  describe();
  open("panel-settings");
  // Filled again, so it shows the model in use and not the one last looked at.
  $("local-size").textContent = "";
  showLocal();
};

// ---- Ageha, the model on the phone ----------------------------------------

const gb = (n) => `${n.toFixed(1)}GB`;
let ageha = null;
const HELPERS = ["tento", "tonbo"];
// The download goes on while the panel is closed, so this only reads it.
const showLocal = () => {
  // テントウ and トンボ are listed, but neither is the one that talks.
  const helper = chosen() === "local" && HELPERS.includes($("local-size").value);
  $("settings-save").hidden = helper;
  $("think").closest("label").hidden = helper;
  $("local-tento").hidden = $("local-tonbo").hidden = true;
  if ($("panel-settings").hidden || chosen() !== "local") return;
  ageha = JSON.parse(Tool.local());
  const select = $("local-size");
  if (!select.options.length) {
    for (const size of ageha.models) {
      const best = size.key === ageha.recommended ? "・おすすめ" : "";
      select.add(new Option(`${size.label} ${gb(size.gb)}${best}`, size.key));
    }
    select.add(new Option(`テントウ（ゲーム専用） ${gb(ageha.tento.gb)}`, "tento"));
    select.add(new Option(`トンボ（絵とゲーム） ${gb(ageha.tonbo.gb)}`, "tonbo"));
    select.value = ageha.chosen;
  }
  const tento = select.value === "tento";
  const tonbo = select.value === "tonbo";
  // トンボ draws with its own model and writes games with the one that talks.
  const size = tento ? { ...ageha.tento, name: "テントウ", base: "Qwen3 0.6B（Alibaba）" }
    : tonbo ? {
      name: "トンボ",
      base: "SDXS-512 DreamShaper（IDKiro）",
      downloaded: ageha.tonbo.downloaded && ageha.tonbo.text,
      gb: (ageha.tonbo.downloaded ? 0 : ageha.tonbo.gb) + (ageha.tonbo.text ? 0 : ageha.tonbo.textGb),
    } : ageha.models.find((s) => s.key === select.value);
  $("local-base").textContent = `${size.name}は ${size.base} をもとにしています。`
    + (tento ? "このアプリ用の追加の学習をしています。ゲームを作る専用で、会話やプログラミングはできません。" : "")
    + (tonbo ? "絵はこのモデルで描き、ゲームは会話用のモデル（アゲハなど）が書きます。" : "");
  $("settings-save").hidden = tento || tonbo;
  $("think").closest("label").hidden = tento || tonbo;
  $("local-tento").hidden = !(tento && size.downloaded && state.configured);
  $("local-tonbo").hidden = !(tonbo && size.downloaded);
  // Installing トンボ fetches the talking model too, when that one is missing.
  const busyWith = tonbo && ageha.downloading === ageha.chosen ? "tonbo" : ageha.downloading;
  $("local-progress").hidden = busyWith !== select.value;
  $("local-progress").value = ageha.progress;
  $("local-download").hidden = size.downloaded || !!busyWith;
  $("local-download").textContent = `ダウンロード（${gb(size.gb)}）`;
  $("local-cancel").hidden = busyWith !== select.value;
  $("local-delete").hidden = !size.downloaded;
  // A file of this size wants a phone with 8 GB, which reports somewhat less.
  // And one over 4 GB wants 12.
  const tight = (size.gb > 4 && ageha.memory < 11) || (size.gb > 2 && ageha.memory < 7)
    ? "このモデルは、このスマホには大きすぎる可能性があります。" : "";
  const about = `このスマホのメモリは約${Math.round(ageha.memory)}GBです。${tight}`;
  const ready = state.configured ? "ダウンロード済みです。下のボタンから使えます。"
    : "ダウンロード済みです。使うには、先に会話用の AI を1つ設定してください。";
  $("local-state").textContent = busyWith === select.value
    ? `ダウンロード中 ${Math.floor(ageha.progress * 100)}%。他のアプリを使っていても続きます。`
    : tonbo && size.downloaded ? "入っています。下のボタンから使えます。"
    : tento && size.downloaded ? ready
    : size.downloaded ? `${about}ダウンロード済みです。「保存して起動」で使えます。`
      : ageha.problem || about + (ageha.metered ? "いまはモバイル通信などの従量制の回線です。Wi-Fi でのダウンロードをおすすめします。" : "Wi-Fi でのダウンロードをおすすめします。");
};
setInterval(showLocal, 1000);
// Choosing テントウ leaves the model that talks as it was.
const keepSize = () => { if (!HELPERS.includes($("local-size").value)) Tool.chooseSize($("local-size").value); };
$("local-size").addEventListener("change", () => { keepSize(); showLocal(); });
$("local-tento").addEventListener("click", () => showTento());
$("local-tonbo").addEventListener("click", () => showTonbo());
$("local-download").addEventListener("click", () => {
  keepSize();
  if ($("local-size").value === "tonbo") Tool.installTonbo();
  else Tool.download($("local-size").value);
  setTimeout(showLocal, 200);
});
$("local-cancel").addEventListener("click", () => Tool.cancelDownload());
$("local-delete").addEventListener("click", () => { Tool.deleteModel($("local-size").value); showLocal(); });
$("gear").addEventListener("click", openSettings);
$("settings").addEventListener("change", (event) => {
  if (event.target.name !== "provider") return;
  // Another service has other models.
  $("model").value = chosen() === state.provider ? state.model : "";
  describe();
  showLocal();
});
$("settings").addEventListener("submit", (event) => {
  event.preventDefault();
  if (chosen() === "local") {
    if (HELPERS.includes($("local-size").value)) return;
    showLocal();
    if (!ageha.models.find((s) => s.key === $("local-size").value).downloaded) {
      ui.toast("先にモデルをダウンロードしてください");
      return;
    }
  }
  Android.save(JSON.stringify({
    provider: chosen(), key: $("key").value, url: $("url").value,
    model: $("model").value, commands: $("commands").checked, long: $("long").checked,
    size: $("local-size").value, think: $("think").checked,
  }));
});

$("login").addEventListener("click", () => {
  Android.login(JSON.stringify({
    model: $("model").value, commands: $("commands").checked, long: $("long").checked,
  }));
});

// ---- Called by MainActivity -----------------------------------------------

// `mushi` asks this one question in plain text, before its own screen starts.
function askTrust() {
  const { baseY, cursorY } = term.buffer.active;
  // The question may wrap, and the cursor waits on the line after it.
  const line = [2, 1, 0].map((up) => term.buffer.active.getLine(baseY + cursorY - up))
    .map((row) => (row ? row.translateToString(true) : "")).join("");
  $("trust").hidden = !/\?\s*\[y\/N\]$/.test(line);
}
$("trust-yes").addEventListener("click", () => press("y\r"));
$("trust-no").addEventListener("click", () => press("n\r"));

// `mushi` tells its terminal when work starts and how it ends (OSC 7501).
let work = "idle";
function act(next) {
  if (next === work) return;
  work = next;
  if (chatting) draw();
  if (next === "done") setTimeout(nextRound, 2000);
  if (next === "error" && !switchService()) {
    if (loop) ui.toast("エラーのため自動改良を止めました");
    loop = null;
    Tool.done("エラーで止まりました");
  }
}
term.parser.registerOscHandler(7501, (report) => {
  const state = /(?:^|[:;])state=([a-z]+)/.exec(report);
  if (state) act(state[1]);
  return true;
});

let toastTimer = 0;
let waking = false;
const ui = window.ui = {
  output(base64) {
    term.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), askTrust);
  },
  exited(code) {
    loop = null;
    act("idle");
    $("ended-text").textContent = code === 0 ? "Mushi Code を終了しました。"
      : `Mushi Code が止まりました（コード ${code}）。`;
    $("ended").hidden = false;
  },
  restart() {
    this.waking("");
    loop = null;
    planning = false;
    asked = "";
    $("plan").hidden = true;
    checkErrors();
    state = JSON.parse(Android.state());
    act("idle");
    attach("");
    seen = "";
    cleared = "0";
    messages = [];
    notes = [];
    paintCard();
    term.reset();
    begin();
  },
  attached(path) {
    attach(path);
  },
  played() {
    // A picture taken while playing comes back as an attachment.
    const shot = Tool.shot();
    if (shot) attach(shot);
    if (checkErrors() || shot) shut();
  },
  tested(errors) {
    if (!loop || !loop.testing) return;
    loop.testing = false;
    if (work === "working") return;
    advance(errors);
  },
  heard(words) {
    $("text").value = `${$("text").value}${words}`;
    grow();
  },
  resumed() {
    const rest = asked;
    state = JSON.parse(Android.state());
    act("idle");
    term.reset();
    $("ended").hidden = true;
    Android.start(term.cols, term.rows);
    // `mushi` needs a moment before it takes text, after the model has loaded.
    let due = 6;
    const timer = setInterval(() => {
      due = waking ? 6 : due - 1;
      if (due > 0) return;
      clearInterval(timer);
      submit(`続きをお願いします。直前の依頼: ${rest}`);
    }, 1000);
  },
  failed(reason) {
    $("ended-text").textContent = reason;
    $("ended").hidden = false;
  },
  waking(name) {
    waking = !!name;
    $("waking").textContent = `🐛 ${name}を起こしています…（1分ほどかかることがあります）`;
    $("waking").hidden = !waking;
  },
  loginPage(url) {
    const link = document.createElement("a");
    link.href = url;
    link.textContent = "ブラウザが開かないときは、ここを押してください";
    $("login-help").textContent = "";
    $("login-help").append(link);
  },
  toast(message) {
    $("toast").textContent = message;
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3000);
  },
  back() {
    const shown = panels.some((panel) => !panel.hidden) && state.configured;
    shut();
    return shown;
  },
};

function begin() {
  $("project-name").textContent = state.project;
  $("ended").hidden = $("trust").hidden = true;
  if (!state.configured) return openSettings();
  shut();
  fit.fit();
  Android.start(term.cols, term.rows);
  // The first start creates the first project.
  setTimeout(() => { state = JSON.parse(Android.state()); }, 500);
}
$("again").addEventListener("click", () => ui.restart());
show(chatting);
begin();
