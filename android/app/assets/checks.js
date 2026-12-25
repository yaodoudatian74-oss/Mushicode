// Run in the unseen test page: presses start, watches, taps around, and leaves
// what looks wrong in `window.__mushi`. Playtest.java collects it.
"use strict";
(() => {
  const problems = window.__mushi = [];
  const shown = (e) => {
    const box = e.getBoundingClientRect();
    const style = getComputedStyle(e);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.opacity !== "0";
  };
  const text = () => (document.body ? document.body.innerText : "");
  const OVER = /ゲーム\s?オーバー|タイムアップ|時間切れ|game\s?over|time\s?up|もう一度|もういちど|リトライ|retry|play again/i;
  const seconds = () => {
    const found = text().match(/(?:残り時間|のこり時間|残り|のこり|制限時間|タイム|time)\s*[:：]?\s*(\d+(?:\.\d+)?)/i);
    return found ? Number(found[1]) : null;
  };
  // Everything a player could see change.
  const picture = () => [...document.querySelectorAll("body *")].filter(shown).map((e) => {
    const box = e.getBoundingClientRect();
    let drawn = "";
    if (e.tagName === "CANVAS") {
      try { drawn = e.toDataURL(); } catch (sealed) { drawn = String(Math.random()); }
    }
    return `${Math.round(box.x)},${Math.round(box.y)},${getComputedStyle(e).backgroundColor},${drawn}`;
  }).join(";") + text();

  const blank = () => !text().trim() && ![...document.querySelectorAll("canvas, img, svg, video")].some(shown)
    && ![...document.querySelectorAll("body *")].some((e) => shown(e) && getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)");

  const overAtFirst = OVER.test(text());
  const buttons = [...document.querySelectorAll("button, [onclick], input[type=button]")].filter(shown);
  const start = buttons.find((b) => /スタート|開始|はじめ|始め|start|play/i.test(b.innerText || b.value || ""))
    || (buttons.length === 1 ? buttons[0] : null);
  if (start && !overAtFirst) start.click();
  let before = null;
  setTimeout(() => { before = seconds(); }, 300);
  setTimeout(() => {
    const now = seconds();
    if (blank()) problems.push("画面に何も表示されていません");
    if (!overAtFirst && OVER.test(text())) problems.push("始めてから3秒もたたずに、ゲームが終わりました");
    if (now === 0) problems.push("残り時間が、始まってすぐ0になりました");
    else if (before !== null && now !== null && before - now >= 6) {
      problems.push(`残り時間の減り方が速すぎます（約2秒で ${before} が ${now} に）`);
    }
  }, 2800);

  let still = null;
  setTimeout(() => {
    still = picture();
    let i = 0;
    const tap = setInterval(() => {
      const all = document.querySelectorAll('button,[onclick],a[href^="#"]');
      const x = innerWidth * [0.5, 0.2, 0.8, 0.5, 0.5][i % 5];
      const y = innerHeight * [0.5, 0.7, 0.7, 0.85, 0.3][i % 5];
      const at = all.length && i % 2 ? all[(i >> 1) % all.length] : document.elementFromPoint(x, y);
      if (at) {
        const where = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 };
        try {
          at.dispatchEvent(new PointerEvent("pointerdown", where));
          at.dispatchEvent(new PointerEvent("pointerup", where));
          if (at.click) at.click();
        } catch (broken) { console.error(String(broken)); }
      }
      dispatchEvent(new KeyboardEvent("keydown", { key: [" ", "ArrowLeft", "ArrowRight"][i % 3] }));
      // Looked at between taps: a later tap may undo an earlier one.
      if (still !== null && picture() !== still) still = null;
      if (++i > 8) {
        clearInterval(tap);
        if (still !== null) problems.push("タップしても画面が何も変わりません（意図どおりでなければ直してください）");
      }
    }, 300);
  }, 3000);
})();
