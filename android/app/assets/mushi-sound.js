// 効果音と BGM。<script src="mushi-sound.js"></script> で読み込む。
//   MushiSound.play("jump" | "coin" | "hit" | "shoot" | "explode" | "win" | "lose" | "click")
//   MushiSound.bgm("happy" | "tense" | "calm")   MushiSound.stop()
// 音は最初の画面タップのあとに鳴る。
(() => {
  let ctx, timer = 0;
  const audio = () => {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  };
  addEventListener("pointerdown", audio, { once: true });
  const tone = (from, to, seconds, type = "square", volume = 0.12, delay = 0) => {
    const c = audio(), o = c.createOscillator(), g = c.createGain(), at = c.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(to, 1), at + seconds);
    g.gain.setValueAtTime(volume, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    o.connect(g).connect(c.destination);
    o.start(at);
    o.stop(at + seconds);
  };
  const effects = {
    jump: () => tone(220, 660, 0.18),
    coin: () => { tone(988, 988, 0.08); tone(1319, 1319, 0.2, "square", 0.12, 0.08); },
    hit: () => tone(200, 60, 0.15, "sawtooth", 0.18),
    shoot: () => tone(900, 150, 0.12),
    explode: () => { tone(160, 30, 0.5, "sawtooth", 0.25); tone(90, 20, 0.6, "square", 0.2); },
    click: () => tone(600, 600, 0.04),
    win: () => [523, 659, 784, 1047].forEach((n, i) => tone(n, n, 0.18, "square", 0.12, i * 0.13)),
    lose: () => [392, 330, 262, 196].forEach((n, i) => tone(n, n, 0.25, "triangle", 0.18, i * 0.18)),
  };
  const songs = {
    happy: [200, [523, 659, 784, 659, 587, 698, 880, 698]],
    tense: [160, [220, 233, 220, 262, 220, 233, 208, 196]],
    calm: [420, [392, 494, 587, 494, 440, 523, 659, 523]],
  };
  window.MushiSound = {
    play: (name) => effects[name] && effects[name](),
    bgm(name) {
      this.stop();
      const [beat, notes] = songs[name] || songs.happy;
      let i = 0;
      timer = setInterval(() => {
        const n = notes[i++ % notes.length];
        tone(n, n, beat / 1000 * 0.9, "triangle", 0.07);
        if (i % 2) tone(n / 4, n / 4, beat / 1000, "square", 0.04);
      }, beat);
    },
    stop() { clearInterval(timer); },
  };
})();
