/**
 * Bullet chat — danmaku-style comments that drift across the player stage.
 * Fed by the same live chat as the Radio Chatter panel (app.js emits
 * "chat:new" for every new message). The overlay never takes pointer events,
 * so it can't get in the way of the station underneath.
 *
 * Settings (on/off, accent colour, speed, opacity) are remembered per browser.
 */
(function () {
  "use strict";

  const core = window.ListenItCore;
  if (!core) return;

  const layer = document.getElementById("bulletLayer");
  const toggleBtn = document.getElementById("bulletToggle");
  const toggleLabel = document.getElementById("bulletToggleLabel");
  const styleBtn = document.getElementById("bulletStyleBtn");
  const panel = document.getElementById("bulletStyle");
  const closeBtn = document.getElementById("bulletStyleClose");
  const colorsEl = document.getElementById("bulletColors");
  const speedEl = document.getElementById("bulletSpeed");
  const opacityEl = document.getElementById("bulletOpacity");
  const opacityVal = document.getElementById("bulletOpacityVal");

  const KEY = "listenit_bullets";
  const SPEEDS = { slow: 14, normal: 9, fast: 5.5 }; // seconds to cross the stage
  const LANES = 5;
  const MAX_ON_SCREEN = 14;

  let settings = { on: true, color: "#ffffff", speed: "normal", opacity: 85 };
  try { settings = Object.assign(settings, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* defaults */ }
  if (!SPEEDS[settings.speed]) settings.speed = "normal";

  function save() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  function apply() {
    toggleBtn.classList.toggle("on", settings.on);
    toggleBtn.setAttribute("aria-pressed", String(settings.on));
    toggleLabel.textContent = "Bullet chat: " + (settings.on ? "ON" : "OFF");
    layer.classList.toggle("off", !settings.on);
    layer.style.setProperty("--bullet-opacity", String(settings.opacity / 100));
    layer.style.setProperty("--bullet-color", settings.color);
    opacityEl.value = String(settings.opacity);
    opacityVal.textContent = settings.opacity + "%";
    colorsEl.querySelectorAll(".swatch").forEach((s) => {
      const on = s.dataset.color === settings.color;
      s.classList.toggle("active", on);
      s.setAttribute("aria-checked", String(on));
    });
    speedEl.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.speed === settings.speed;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
    if (!settings.on) layer.innerHTML = "";
  }

  /* ---------------- Spawning ---------------- */
  const laneBusyUntil = new Array(LANES).fill(0);
  let queue = [];
  let pumpTimer = null;

  function pickLane() {
    const now = performance.now();
    // First lane that's clear of the previous bullet's tail, else the one that clears soonest.
    let best = 0;
    for (let i = 0; i < LANES; i++) {
      if (laneBusyUntil[i] <= now) return i;
      if (laneBusyUntil[i] < laneBusyUntil[best]) best = i;
    }
    return best;
  }

  function spawn(c) {
    if (!settings.on || !core.isViewerVisible()) return;
    if (layer.childElementCount >= MAX_ON_SCREEN) return;
    const dur = SPEEDS[settings.speed];
    const lane = pickLane();
    const el = document.createElement("span");
    el.className = "bullet" + (c.mine ? " mine" : "");
    el.textContent = c.text; // textContent — never innerHTML
    el.style.top = (6 + lane * (88 / LANES)) + "%";
    el.style.animationDuration = dur + "s";
    layer.appendChild(el);
    // How long until the bullet has fully entered (so the next one in this
    // lane doesn't overlap its tail): width / travel-speed.
    const stageW = layer.clientWidth || 600;
    const w = el.offsetWidth || 160;
    const entersIn = ((w + 24) / (stageW + w)) * dur * 1000;
    laneBusyUntil[lane] = performance.now() + entersIn;
    el.addEventListener("animationend", () => el.remove(), { once: true });
  }

  function pump() {
    pumpTimer = null;
    const next = queue.shift();
    if (next) spawn(next);
    if (queue.length) pumpTimer = setTimeout(pump, 650);
  }

  function enqueue(c) {
    if (!c || !c.text) return;
    queue.push({ text: c.text, mine: !!c.mine });
    if (queue.length > 12) queue.shift();
    if (!pumpTimer) pumpTimer = setTimeout(pump, 0);
  }

  core.on("chat:new", (c) => enqueue({ text: c.text, mine: c.name === core.myName() }));

  // Opening a station replays the last few messages so the stage isn't empty.
  core.on("viewer:open", ({ resumed }) => {
    if (resumed) return;
    layer.innerHTML = "";
    queue = [];
    laneBusyUntil.fill(0);
    core.recentChat(5).forEach((c, i) => setTimeout(() => enqueue({ text: c.text }), 900 + i * 700));
  });
  core.on("viewer:stop", () => { layer.innerHTML = ""; queue = []; });

  /* ---------------- Controls ---------------- */
  toggleBtn.addEventListener("click", () => { settings.on = !settings.on; save(); apply(); });

  function setPanel(open) {
    panel.classList.toggle("hidden", !open);
    styleBtn.setAttribute("aria-expanded", String(open));
    styleBtn.classList.toggle("active", open);
  }
  styleBtn.addEventListener("click", () => setPanel(panel.classList.contains("hidden")));
  closeBtn.addEventListener("click", () => setPanel(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.classList.contains("hidden")) { setPanel(false); e.preventDefault(); }
  }, true);

  colorsEl.addEventListener("click", (e) => {
    const s = e.target.closest(".swatch");
    if (!s) return;
    settings.color = s.dataset.color; save(); apply();
  });
  speedEl.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-speed]");
    if (!b) return;
    settings.speed = b.dataset.speed; save(); apply();
  });
  opacityEl.addEventListener("input", () => {
    settings.opacity = Number(opacityEl.value); save(); apply();
  });

  apply();
})();
