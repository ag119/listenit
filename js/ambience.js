/**
 * ListenItAudio — a tiny Web Audio engine. Everything is synthesised in the
 * browser (no audio files, nothing uploaded):
 *
 *  - layers: looping soundscape stems (rain, wind, rumble, engine, rattle,
 *    fog) that sit on top of whatever station is playing in the iframe.
 *  - sfx:    one-shot sound effects (honk, chai, rain, breeze, vibe) used by
 *    the chatter reactions and the shared co-listen cabin.
 *
 * The station itself is a cross-origin iframe, so this page can't touch its
 * audio — these layers are a separate, additive mix.
 */
(function () {
  "use strict";

  let ctx = null;
  let master = null;
  const noiseCache = {};
  const layers = {}; // name -> { gain, stop(), level }

  const LAYER_DEFS = {
    rain:   { label: "Rain on Roof",    max: 0.55 },
    wind:   { label: "Midnight Wind",   max: 0.5 },
    rumble: { label: "Highway Rumble",  max: 0.9 },
    engine: { label: "Diesel Engine",   max: 0.7 },
    rattle: { label: "Window Rattle",   max: 0.45 },
    fog:    { label: "Highway Fog",     max: 0.4 }
  };

  function audioCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function noiseBuffer(kind) {
    if (noiseCache[kind]) return noiseCache[kind];
    const seconds = 4;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else {
        data[i] = white;
      }
    }
    noiseCache[kind] = buf;
    return buf;
  }

  function noiseSource(kind) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(kind);
    src.loop = true;
    return src;
  }

  function filter(type, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    if (q != null) f.Q.value = q;
    return f;
  }

  // A slow wobble on an AudioParam — keeps looping noise from sounding static.
  function lfo(param, rateHz, depth, shape) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = shape || "sine";
    o.frequency.value = rateHz;
    g.gain.value = depth;
    o.connect(g).connect(param);
    o.start();
    return o;
  }

  // Each builder wires its sources into `out` and returns every started
  // source so stopLayer() can shut them all down.
  const BUILDERS = {
    rain(out) {
      const n = noiseSource("white");
      const hp = filter("highpass", 1400, 0.4);
      const lp = filter("lowpass", 7000, 0.5);
      const swell = ctx.createGain();
      swell.gain.value = 0.8;
      n.connect(hp).connect(lp).connect(swell).connect(out);
      n.start();
      return [n, lfo(swell.gain, 0.17, 0.15)];
    },
    wind(out) {
      const n = noiseSource("white");
      const bp = filter("bandpass", 500, 0.8);
      const swell = ctx.createGain();
      swell.gain.value = 0.7;
      n.connect(bp).connect(swell).connect(out);
      n.start();
      return [n, lfo(bp.frequency, 0.09, 260), lfo(swell.gain, 0.13, 0.3)];
    },
    rumble(out) {
      const n = noiseSource("brown");
      const lp = filter("lowpass", 160, 0.7);
      n.connect(lp).connect(out);
      n.start();
      return [n, lfo(lp.frequency, 0.21, 30)];
    },
    engine(out) {
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = "sawtooth"; a.frequency.value = 46;
      b.type = "sawtooth"; b.frequency.value = 92.6;
      const lp = filter("lowpass", 230, 1.2);
      const chug = ctx.createGain();
      chug.gain.value = 0.7;
      const mix = ctx.createGain();
      mix.gain.value = 0.6;
      a.connect(lp); b.connect(lp);
      lp.connect(chug).connect(mix).connect(out);
      a.start(); b.start();
      return [a, b, lfo(chug.gain, 13, 0.25), lfo(a.frequency, 0.4, 1.4)];
    },
    rattle(out) {
      const n = noiseSource("white");
      const bp = filter("bandpass", 1300, 3);
      const amp = ctx.createGain();
      amp.gain.value = 0.35;
      n.connect(bp).connect(amp).connect(out);
      n.start();
      // Two incommensurate square-ish wobbles → irregular, rattly bursts.
      return [n, lfo(amp.gain, 7.3, 0.3, "square"), lfo(amp.gain, 2.9, 0.2, "triangle")];
    },
    fog(out) {
      const n = noiseSource("brown");
      const bp = filter("bandpass", 380, 0.5);
      const swell = ctx.createGain();
      swell.gain.value = 0.9;
      n.connect(bp).connect(swell).connect(out);
      n.start();
      return [n, lfo(swell.gain, 0.06, 0.35)];
    }
  };

  function startLayer(name) {
    if (layers[name] || !BUILDERS[name]) return layers[name];
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(master);
    const sources = BUILDERS[name](out);
    layers[name] = { out, sources, level: 0 };
    return layers[name];
  }

  function stopLayer(name) {
    const l = layers[name];
    if (!l) return;
    delete layers[name];
    const t = ctx.currentTime;
    l.out.gain.cancelScheduledValues(t);
    l.out.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(() => {
      l.sources.forEach((s) => { try { s.stop(); } catch (e) { /* already stopped */ } });
      try { l.out.disconnect(); } catch (e) { /* ignore */ }
    }, 400);
  }

  function setLayer(name, level) {
    if (!LAYER_DEFS[name]) return;
    level = Math.max(0, Math.min(1, level));
    if (!audioCtx()) return;
    if (level === 0) { stopLayer(name); return; }
    const l = startLayer(name);
    l.level = level;
    const t = ctx.currentTime;
    l.out.gain.cancelScheduledValues(t);
    l.out.gain.setTargetAtTime(level * LAYER_DEFS[name].max, t, 0.08);
  }

  function stopAll() {
    if (!ctx) return;
    Object.keys(layers).forEach(stopLayer);
  }

  /* ---------------- One-shot sound effects ---------------- */
  function env(gain, t0, attack, hold, release, peak) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.setValueAtTime(peak, t0 + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  function tone(type, freq, t0, attack, hold, release, peak, dest) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    env(g, t0, attack, hold, release, peak);
    o.connect(g).connect(dest || master);
    o.start(t0);
    o.stop(t0 + attack + hold + release + 0.05);
  }

  function noiseBurst(kind, filt, t0, attack, hold, release, peak) {
    const n = noiseSource(kind);
    const g = ctx.createGain();
    env(g, t0, attack, hold, release, peak);
    n.connect(filt).connect(g).connect(master);
    n.start(t0);
    n.stop(t0 + attack + hold + release + 0.05);
  }

  const SFX = {
    honk(t0) {
      // Two-tone air horn, two blasts.
      const lp = filter("lowpass", 1900, 0.7);
      lp.connect(master);
      [[0, 0.32], [0.46, 0.5]].forEach(([off, len]) => {
        tone("sawtooth", 349, t0 + off, 0.03, len, 0.12, 0.16, lp);
        tone("sawtooth", 440, t0 + off, 0.03, len, 0.12, 0.14, lp);
        tone("square", 175, t0 + off, 0.03, len, 0.12, 0.05, lp);
      });
      return 1.2;
    },
    chai(t0) {
      // Steam hiss, then a spoon-on-glass clink.
      noiseBurst("white", filter("bandpass", 5200, 0.8), t0, 0.15, 0.35, 0.5, 0.05);
      tone("sine", 1568, t0 + 0.55, 0.005, 0.02, 0.9, 0.12);
      tone("sine", 2349, t0 + 0.55, 0.005, 0.01, 0.6, 0.06);
      tone("sine", 1318, t0 + 0.82, 0.005, 0.02, 1.1, 0.1);
      return 2.1;
    },
    rain(t0) {
      noiseBurst("white", filter("highpass", 1800, 0.5), t0, 0.8, 2.6, 1.8, 0.09);
      return 5.4;
    },
    breeze(t0) {
      const bp = filter("bandpass", 420, 0.7);
      bp.frequency.setValueAtTime(260, t0);
      bp.frequency.exponentialRampToValueAtTime(900, t0 + 1.8);
      bp.frequency.exponentialRampToValueAtTime(300, t0 + 3.4);
      noiseBurst("white", bp, t0, 0.9, 1.4, 1.4, 0.22);
      return 3.8;
    },
    vibe(t0) {
      [220, 261.63, 329.63, 392].forEach((f, i) => tone("sine", f, t0 + i * 0.05, 0.9, 0.5, 1.6, 0.07));
      return 3.1;
    }
  };

  function sfx(type) {
    if (!SFX[type] || !audioCtx()) return;
    if (ctx.state !== "running") return;
    SFX[type](ctx.currentTime + 0.02);
  }

  // Browsers only allow audio after a gesture — keep nudging the context on
  // any interaction so the first SFX isn't silently swallowed.
  ["pointerdown", "keydown", "touchend"].forEach((evt) =>
    document.addEventListener(evt, () => { if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {}); }, { passive: true })
  );

  /* ---------------- Stem mixer UI (index.html #stemsGrid) ---------------- */
  function renderStems() {
    const grid = document.getElementById("stemsGrid");
    if (!grid) return;
    ["engine", "rattle", "fog", "rain", "wind", "rumble"].forEach((name) => {
      const def = LAYER_DEFS[name];
      const box = document.createElement("div");
      box.className = "stem";
      const head = document.createElement("div");
      head.className = "stem-head";
      const label = document.createElement("span");
      label.textContent = def.label;
      const pct = document.createElement("span");
      pct.textContent = "Off";
      head.append(label, pct);
      const input = document.createElement("input");
      input.type = "range"; input.min = "0"; input.max = "100"; input.step = "1"; input.value = "0";
      input.setAttribute("aria-label", def.label + " level");
      input.addEventListener("input", () => {
        const v = Number(input.value);
        pct.textContent = v === 0 ? "Off" : v + "%";
        setLayer(name, v / 100);
      });
      box.append(head, input);
      grid.appendChild(box);
    });
  }
  renderStems();

  window.ListenItAudio = {
    LAYERS: LAYER_DEFS,
    ctx: audioCtx,
    setLayer,
    stopAll,
    sfx,
    levels() {
      const out = {};
      Object.keys(layers).forEach((k) => { out[k] = layers[k].level; });
      return out;
    }
  };
})();
