// ゲームの土台。<script src="mushi-game.js"></script> のあとで MushiGame.start(game) を呼ぶと、
// 開始画面・終了画面・最高記録・操作・音・演出がそろう。ゲームは中身だけを書けばよい。
//
// game = { title, help, lives, colors: [上の色, 下の色], scenery: ["☁️", ...],
//          init(g), update(g, dt), draw(g) }
//
// g.w g.h 画面の大きさ / g.time 経過秒 / g.score g.lives g.level
// g.pointer { x, y, dx, down, tapped }
// g.add(点, x, y)  g.hurt(x, y)  g.heal()  g.clear(言葉)  g.over()
// g.emoji(文字, x, y, 大きさ, 角度)  g.rect(x, y, w, h, 色)  g.circle(x, y, r, 色)  g.text(文字, x, y, 大きさ, 色)
// g.image(ファイル, x, y, 大きさ, 角度)
// g.burst(x, y, 色, 数)  g.say(言葉)  g.sound(名前)  g.near(a, b, 距離)  g.rand(a, b)  g.pick(配列)
// g.every(秒, 名前)  その間隔ごとに一度だけ true
(() => {
  const style = document.createElement("style");
  style.textContent = "html,body{margin:0;height:100%;overflow:hidden;background:#000}"
    + "canvas{display:block;touch-action:none;user-select:none;-webkit-user-select:none}";

  // ---- Sound ----------------------------------------------------------------

  let audio;
  const tone = (from, to, seconds, type = "square", volume = 0.1, delay = 0) => {
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + delay;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(to, 1), at + seconds);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + seconds);
  };
  const run = (notes, type) => notes.forEach((n, i) => tone(n, n, 0.16, type, 0.1, i * 0.09));
  const SOUNDS = {
    coin: () => run([988, 1319], "square"),
    jump: () => tone(220, 660, 0.18),
    shoot: () => tone(900, 150, 0.12),
    hit: () => tone(200, 50, 0.3, "sawtooth", 0.18),
    bounce: () => tone(420, 520, 0.06, "triangle", 0.16),
    level: () => run([523, 659, 784, 1047], "triangle"),
    over: () => run([392, 311, 262, 196], "triangle"),
  };

  const start = (game) => {
    document.head.append(style);
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    const key = `mushi-best:${game.title}`;
    const pictures = new Map();
    const colors = game.colors || ["#14213d", "#1f6f5c"];
    const scenery = game.scenery && game.scenery.length ? game.scenery : ["✨"];
    let state = "title", best = 0, bits = [], words = [], far = [], banner = "", bannerFor = 0;
    let shake = 0, flash = 0, safe = 0, combo = 0, comboFor = 0, ended = 0, last = 0, clock = {};
    try { best = Number(localStorage.getItem(key)) || 0; } catch (none) { /* 保存できない所 */ }

    const g = {
      w: 0, h: 0, time: 0, score: 0, lives: 0, level: 1,
      pointer: { x: 0, y: 0, dx: 0, down: false, tapped: false },
      ctx,
      rand: (a, b) => a + Math.random() * (b - a),
      pick: (list) => list[Math.floor(Math.random() * list.length)],
      near: (a, b, distance) => Math.hypot(a.x - b.x, a.y - b.y) < distance,
      every(seconds, name = "") {
        const id = `${name}:${seconds}`;
        if (g.time < (clock[id] || 0)) return false;
        clock[id] = g.time + seconds;
        return true;
      },
      sound(name) { (SOUNDS[name] || SOUNDS.coin)(); },
      burst(x, y, color = "#ffe066", count = 14) {
        for (let i = 0; i < count; i++) {
          const angle = g.rand(0, Math.PI * 2), speed = g.rand(60, 320);
          bits.push({ x, y, color, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: g.rand(0.3, 0.8), r: g.rand(2, 6) });
        }
      },
      say(text) { banner = String(text); bannerFor = 1.4; },
      add(points = 1, x = g.w / 2, y = g.h / 2) {
        combo = comboFor > 0 ? combo + 1 : 1;
        comboFor = 1.6;
        const times = 1 + Math.floor(Math.min(combo, 20) / 5);
        g.score += points * times;
        words.push({ x, y, life: 0.9, text: times > 1 ? `+${points * times}  ×${times}` : `+${points}` });
        g.burst(x, y);
        g.sound("coin");
      },
      hurt(x = g.w / 2, y = g.h / 2) {
        if (safe > 0 || state !== "play") return;
        safe = 1.2;
        combo = 0;
        shake = 14;
        flash = 0.35;
        g.lives -= 1;
        g.burst(x, y, "#ff5964", 24);
        g.sound("hit");
        if (g.lives <= 0) g.over();
      },
      heal() { g.lives = Math.min(g.lives + 1, 5); g.sound("level"); },
      clear(text = "クリア！") { g.say(text); g.sound("level"); g.burst(g.w / 2, g.h / 2, "#8affc1", 60); },
      over() {
        if (state !== "play") return;
        state = "over";
        ended = performance.now();
        g.sound("over");
        best = Math.max(best, g.score);
        try { localStorage.setItem(key, best); } catch (none) { /* 保存できない所 */ }
      },
      emoji(char, x, y, size = 40, angle = 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.font = `${size}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,0,0,.45)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = "#fff";
        ctx.fillText(char, 0, 0);
        ctx.restore();
      },
      image(path, x, y, size = 64, angle = 0) {
        let picture = pictures.get(path);
        if (!picture) {
          picture = new Image();
          picture.src = path;
          pictures.set(path, picture);
        }
        if (!picture.complete || !picture.naturalWidth) return;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.drawImage(picture, -size / 2, -size / 2, size, size);
        ctx.restore();
      },
      rect(x, y, w, h, color = "#fff") {
        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.max(0, Math.min(8, w / 2, h / 2)));
        else ctx.rect(x, y, w, h);
        ctx.fill();
        ctx.restore();
      },
      circle(x, y, r, color = "#fff") {
        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(r, 0), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
      text(text, x, y, size = 20, color = "#fff") {
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `bold ${size}px sans-serif`;
        // Long lines are squeezed to fit.
        ctx.lineWidth = size / 6;
        ctx.strokeStyle = "rgba(0,0,0,.6)";
        ctx.strokeText(text, x, y, g.w - 24);
        ctx.fillStyle = color;
        ctx.fillText(text, x, y, g.w - 24);
        ctx.restore();
      },
    };

    const resize = () => {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      g.w = innerWidth;
      g.h = innerHeight;
      canvas.width = g.w * ratio;
      canvas.height = g.h * ratio;
      canvas.style.width = `${g.w}px`;
      canvas.style.height = `${g.h}px`;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      far = Array.from({ length: 24 }, (_, i) => ({
        x: g.rand(0, g.w), y: g.rand(0, g.h), size: i < 16 ? g.rand(10, 18) : g.rand(22, 36),
        speed: i < 16 ? 14 : 34, char: scenery[i % scenery.length],
      }));
    };

    const begin = () => {
      Object.assign(g, { time: 0, score: 0, level: 1, lives: game.lives || 3 });
      bits = [];
      words = [];
      clock = {};
      safe = 1;
      combo = comboFor = 0;
      state = "play";
      game.init?.(g);
    };

    const point = (event) => {
      g.pointer.dx += event.clientX - g.pointer.x;
      g.pointer.x = event.clientX;
      g.pointer.y = event.clientY;
    };
    canvas.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      try {
        audio = audio || new (window.AudioContext || window.webkitAudioContext)();
        audio.resume();
      } catch (silent) { /* 音の出ない所 */ }
      point(event);
      g.pointer.dx = 0;
      // A moment's wait, so that a finger still down does not skip the result.
      if (state === "title" || (state === "over" && performance.now() - ended > 700)) {
        begin();
        return;
      }
      g.pointer.down = g.pointer.tapped = true;
    });
    canvas.addEventListener("pointermove", point);
    addEventListener("pointerup", () => { g.pointer.down = false; });
    addEventListener("pointercancel", () => { g.pointer.down = false; });
    addEventListener("resize", resize);

    const update = (dt) => {
      g.time += dt;
      safe -= dt;
      comboFor -= dt;
      const level = 1 + Math.floor(g.time / 20);
      if (level > g.level) {
        g.level = level;
        g.say(`レベル ${level}`);
        g.sound("level");
      }
      game.update?.(g, dt);
    };

    const paint = (dt) => {
      const sky = ctx.createLinearGradient(0, 0, 0, g.h);
      sky.addColorStop(0, colors[0]);
      sky.addColorStop(1, colors[1] || colors[0]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, g.w, g.h);
      ctx.globalAlpha = 0.28;
      for (const thing of far) {
        thing.y += thing.speed * dt;
        if (thing.y > g.h + 40) Object.assign(thing, { y: -40, x: g.rand(0, g.w) });
        ctx.font = `${thing.size}px sans-serif`;
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(thing.char, thing.x, thing.y);
      }
      ctx.globalAlpha = 1;
      ctx.save();
      if (shake > 0.5) ctx.translate(g.rand(-shake, shake), g.rand(-shake, shake));
      shake *= 0.86;
      if (state !== "title") game.draw?.(g);
      for (const bit of bits) {
        bit.x += bit.vx * dt;
        bit.y += bit.vy * dt;
        bit.vy += 300 * dt;
        bit.life -= dt;
        g.circle(bit.x, bit.y, bit.r * Math.min(1, bit.life * 2), bit.color);
      }
      bits = bits.filter((bit) => bit.life > 0).slice(-300);
      for (const word of words) {
        word.y -= 60 * dt;
        word.life -= dt;
        g.text(word.text, word.x, word.y, 22, "#ffe066");
      }
      words = words.filter((word) => word.life > 0);
      ctx.restore();
      if (flash > 0) {
        ctx.fillStyle = `rgba(255,60,80,${flash})`;
        ctx.fillRect(0, 0, g.w, g.h);
        flash -= dt;
      }
      if (state !== "title") {
        // Solid, so that nothing the game draws up there shows through.
        ctx.fillStyle = "#10151f";
        ctx.fillRect(0, 0, g.w, 44);
        g.text(`${g.score} 点`, g.w / 2, 23, 22);
        g.text("❤️".repeat(Math.max(g.lives, 0)), 52, 23, 16);
        g.text(`Lv.${g.level}`, g.w - 34, 23, 16);
      }
      if (bannerFor > 0) {
        bannerFor -= dt;
        g.text(banner, g.w / 2, g.h * 0.28, 34, "#8affc1");
      }
      if (state === "play") return;
      ctx.fillStyle = "rgba(0,0,0,.55)";
      ctx.fillRect(0, 0, g.w, g.h);
      const bounce = Math.sin(performance.now() / 300) * 6;
      if (state === "title") {
        g.text(game.title || "ゲーム", g.w / 2, g.h * 0.32 + bounce, 36, "#ffe066");
        // About eighteen characters of this size fit across a narrow phone.
        String(game.help || "").split("\n").flatMap((line) => line.match(/.{1,18}/gu) || [])
          .forEach((line, i) => g.text(line, g.w / 2, g.h * 0.45 + i * 30, 18));
        g.text("▶ タップで開始", g.w / 2, g.h * 0.7, 26, "#8affc1");
      } else {
        g.text("ゲームオーバー", g.w / 2, g.h * 0.32, 36, "#ff8a94");
        g.text(`${g.score} 点`, g.w / 2, g.h * 0.45 + bounce, 48, "#ffe066");
        g.text(`最高記録 ${best} 点`, g.w / 2, g.h * 0.55, 20);
        g.text("▶ タップでもう一度", g.w / 2, g.h * 0.7, 24, "#8affc1");
      }
    };

    const frame = (now) => {
      // Asked first, so that an error in the game is told once a frame
      // at worst and does not freeze the screen.
      requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000 || 0, 0.05);
      last = now;
      if (state === "play") update(dt);
      paint(dt);
      g.pointer.tapped = false;
      g.pointer.dx = 0;
    };

    resize();
    Object.assign(g.pointer, { x: g.w / 2, y: g.h * 0.8 });
    game.init?.(g);
    g.lives = game.lives || 3;
    requestAnimationFrame(frame);
  };

  window.MushiGame = {
    // A game written in the page's head starts once there is a page to draw on.
    start(game) {
      if (document.body) start(game);
      else addEventListener("DOMContentLoaded", () => start(game));
    },
  };
})();
