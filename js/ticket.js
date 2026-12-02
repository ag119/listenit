/**
 * Midnight Passenger Ticket + Co-Listen ("Dost ko bithao").
 *
 *  - Ticket: a collectible boarding slip for the current station, rendered in
 *    HTML for the modal and drawn on a canvas as a 9:16 story card that can be
 *    saved (Instagram Story / WhatsApp Status) or shared.
 *  - Cabin:  a realtime room (Firebase RTDB, see database.rules.json). Everyone
 *    seated sees who's aboard and hears the same sound-effect triggers. The
 *    station audio itself is each person's own iframe — only seats and sound
 *    effects are shared.
 */
(function () {
  "use strict";

  const core = window.ListenItCore;
  if (!core) return;
  const LI = core.LI;
  const $ = (id) => document.getElementById(id);

  const modal = $("ticketModal");
  const body = $("ticketBody");
  const tabs = $("ticketTabs");
  const nameInput = $("ticketName");
  const storyCanvas = $("storyCanvas");

  /* ---------------- Deterministic flavour ---------------- */
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  const ROUTES = [
    ["Lucknow", "Charbagh Platform 4", "Bareilly", "Junction Bypass", 252],
    ["Delhi", "Kashmere Gate", "Jaipur", "Sindhi Camp", 281],
    ["Pune", "Swargate Stand", "Mumbai", "Dadar TT", 149],
    ["Kolkata", "Esplanade", "Siliguri", "Matigara Depot", 569],
    ["Chennai", "Koyambedu", "Madurai", "Mattuthavani", 462],
    ["Bengaluru", "Majestic", "Mysuru", "Suburban Stand", 143],
    ["Hyderabad", "MGBS", "Vijayawada", "PNBS Stand", 274],
    ["Ahmedabad", "Geeta Mandir", "Udaipur", "City Depot", 262],
    ["Patna", "Mithapur", "Gaya", "Gandhi Maidan", 117],
    ["Bhopal", "ISBT", "Indore", "Sarwate Stand", 194]
  ];
  const BERTH = { A: "Window bay", B: "Upper window", C: "Aisle seat", D: "Lower berth" };

  function seatFor(name) {
    const h = hashStr(name || "Anon");
    return String((h % 40) + 1).padStart(2, "0") + "ABCD"[(h >>> 3) % 4];
  }

  function currentName() {
    return (nameInput.value || "").trim().slice(0, 24) || "Anon";
  }

  function ticketData() {
    const app = core.getCurrentApp();
    if (!app) return null;
    const route = ROUTES[hashStr(app.id) % ROUTES.length];
    const name = currentName();
    const seat = seatFor(name);
    const km = route[4];
    const mins = Math.round((km / 58) * 60);
    const now = new Date();
    return {
      app,
      division: `${String(app.category || "Ambient").toUpperCase()} • AMBIENT NIGHT DIVISION`,
      station: app.name,
      from: route[0], fromSub: route[1], to: route[2], toSub: route[3],
      km,
      run: `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m run`,
      time: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase() + " IST",
      seat, berth: BERTH[seat.slice(-1)],
      no: `#LSTN-${String(hashStr(app.id + name) % 9000 + 1000)}-${(app.id.replace(/[^a-z]/gi, "") + "XX").slice(0, 2).toUpperCase()}`,
      passenger: name,
      link: core.shareUrlFor(app).replace(/^https?:\/\//, "")
    };
  }

  function drawBarcode(canvas, seedStr, color) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    let h = hashStr(seedStr);
    let x = 0;
    while (x < canvas.width - 4) {
      h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
      const w = 1 + (h % 4);
      if ((h >>> 5) % 3 !== 0) ctx.fillRect(x, 0, w, canvas.height);
      x += w + 1 + ((h >>> 9) % 3);
    }
  }

  function renderTicket() {
    const d = ticketData();
    if (!d) return null;
    $("ptDivision").textContent = d.division;
    $("ptStation").textContent = d.station;
    $("ptKm").textContent = `${d.km} km night run`;
    $("ptFrom").textContent = d.from.toUpperCase();
    $("ptFromSub").textContent = d.fromSub;
    $("ptTo").textContent = d.to.toUpperCase();
    $("ptToSub").textContent = d.toSub;
    $("ptRun").textContent = d.run;
    $("ptTime").textContent = d.time.replace(" IST", " IST");
    $("ptTimeSub").textContent = "Night schedule";
    $("ptSeat").textContent = "SEAT " + d.seat;
    $("ptSeatSub").textContent = d.berth;
    $("ptNo").textContent = d.no;
    $("ptPassenger").textContent = d.passenger;
    $("ptLink").textContent = d.link;
    drawBarcode($("ptBarcode"), d.no, "#2a1a08");
    return d;
  }

  /* ---------------- 9:16 story card ---------------- */
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Wrap `text` to `maxW`, returning the lines (uses the ctx's current font).
  function wrapLines(ctx, text, maxW, maxLines) {
    const words = String(text).split(/ +/); // regular spaces only — NBSP keeps words together
    const lines = [];
    let line = "";
    words.forEach((w) => {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
      else line = test;
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      let last = kept[maxLines - 1];
      while (ctx.measureText(last + "…").width > maxW && last.length > 1) last = last.slice(0, -1);
      kept[maxLines - 1] = last + "…";
      return kept;
    }
    return lines;
  }
  function fitText(ctx, text, maxW) {
    let t = String(text);
    if (ctx.measureText(t).width <= maxW) return t;
    while (ctx.measureText(t + "…").width > maxW && t.length > 1) t = t.slice(0, -1);
    return t + "…";
  }

  /*
   * Draws the paper ticket exactly like the one in the modal (.paper-ticket in
   * css/style.css): same sections, colours, fonts and proportions — just at
   * scale `k` (CSS px → canvas px). Returns the drawn height.
   */
  function drawPaperTicket(ctx, x, y, w, d, k, notchFill) {
    const sans = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";
    const mono = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
    const P = (v) => v * k;
    const padX = P(24), padY = P(22);
    const innerW = w - padX * 2;
    const ix = x + padX;

    // Measure the station name first so the ticket height fits it.
    ctx.font = `800 ${P(19)}px ${sans}`;
    const titleX = ix + P(40) + P(12);
    const stampW = P(84);
    const nameLines = wrapLines(ctx, d.station, innerW - P(52) - stampW - P(8), 2);
    const titleBlockH = Math.max(P(40), P(14) + nameLines.length * P(22));

    const h = padY + P(14) + P(10) + titleBlockH + P(28) + P(16) + P(10) + P(70) + P(14) + P(64) + P(28) + P(70) + padY;

    // Paper
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = P(30); ctx.shadowOffsetY = P(12);
    rr(ctx, x, y, w, h, P(14));
    const paper = ctx.createLinearGradient(x, y, x + w, y + h);
    paper.addColorStop(0, "#fffaf0"); paper.addColorStop(1, "#fbf0d8");
    ctx.fillStyle = paper; ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx, x + 1, y + 1, w - 2, h - 2, P(14));
    ctx.setLineDash([P(4), P(3)]); ctx.lineWidth = Math.max(1, P(1)); ctx.strokeStyle = "rgba(120,80,30,0.35)"; ctx.stroke();
    ctx.restore();
    // Notches at 62% height, punched through to the background
    ctx.save();
    ctx.fillStyle = notchFill || "#faf7ff";
    [x, x + w].forEach((cx) => { ctx.beginPath(); ctx.arc(cx, y + h * 0.62, P(11), 0, Math.PI * 2); ctx.fill(); });
    ctx.restore();

    let cy = y + padY;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";

    // Division
    ctx.fillStyle = "#7d3d00"; ctx.font = `800 ${P(10.5)}px ${mono}`;
    ctx.fillText(fitText(ctx, d.division, innerW), ix, cy);
    cy += P(14) + P(10);

    // Title row: bus icon, DECK + station, stamp
    rr(ctx, ix, cy, P(40), P(40), P(10)); ctx.fillStyle = "#7d3d00"; ctx.fill();
    ctx.strokeStyle = "#fff3d6"; ctx.lineWidth = P(2); ctx.lineCap = "round";
    rr(ctx, ix + P(11), cy + P(9), P(18), P(17), P(3.5)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ix + P(11), cy + P(19)); ctx.lineTo(ix + P(29), cy + P(19));
    ctx.moveTo(ix + P(15), cy + P(30)); ctx.lineTo(ix + P(15), cy + P(27));
    ctx.moveTo(ix + P(25), cy + P(30)); ctx.lineTo(ix + P(25), cy + P(27)); ctx.stroke();
    ctx.fillStyle = "#7a5a34"; ctx.font = `700 ${P(10)}px ${mono}`;
    ctx.fillText("DECK", titleX, cy);
    ctx.fillStyle = "#2a1a08"; ctx.font = `800 ${P(19)}px ${sans}`;
    nameLines.forEach((ln, i) => ctx.fillText(ln, titleX, cy + P(14) + i * P(22)));
    // Stamp
    ctx.save();
    ctx.translate(ix + innerW - stampW / 2, cy + P(18)); ctx.rotate(-4 * Math.PI / 180);
    rr(ctx, -stampW / 2, -P(16), stampW, P(32), P(6));
    ctx.strokeStyle = "rgba(190,24,93,0.6)"; ctx.lineWidth = P(2); ctx.stroke();
    ctx.fillStyle = "rgba(157,23,77,0.85)"; ctx.font = `800 ${P(10)}px ${mono}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("AUDIO", 0, -P(6)); ctx.fillText("VERIFIED", 0, P(7));
    ctx.restore();
    ctx.textBaseline = "top"; ctx.textAlign = "left";
    cy += titleBlockH;

    // Rule
    cy += P(14);
    ctx.fillStyle = "rgba(59,36,16,0.2)"; ctx.fillRect(ix, cy, innerW, Math.max(1, P(1)));
    cy += P(14);

    // Corridor + km pill
    ctx.fillStyle = "#7a5a34"; ctx.font = `700 ${P(10)}px ${mono}`;
    ctx.fillText("JOURNEY CORRIDOR", ix, cy + P(3));
    const kmTxt = `${d.km} km night run`;
    const kmW = ctx.measureText(kmTxt).width + P(16);
    rr(ctx, ix + innerW - kmW, cy, kmW, P(16), P(8)); ctx.fillStyle = "#ede0ff"; ctx.fill();
    ctx.fillStyle = "#5b21b6"; ctx.fillText(kmTxt, ix + innerW - kmW + P(8), cy + P(3));
    cy += P(16) + P(10);

    // Route
    const label = (t, lx, ly, align) => { ctx.textAlign = align; ctx.fillStyle = "#7a5a34"; ctx.font = `700 ${P(9.5)}px ${mono}`; ctx.fillText(t, lx, ly); };
    const city = (t, lx, ly, align) => { ctx.textAlign = align; ctx.fillStyle = "#2a1a08"; ctx.font = `800 ${P(22)}px ${sans}`; ctx.fillText(t, lx, ly); };
    const small = (t, lx, ly, align, color) => { ctx.textAlign = align; ctx.fillStyle = color || "#7a5a34"; ctx.font = `500 ${P(11)}px ${mono}`; ctx.fillText(t, lx, ly); };
    label("ORIGIN", ix, cy, "left"); city(d.from.toUpperCase(), ix, cy + P(14), "left"); small(d.fromSub, ix, cy + P(44), "left");
    label("DESTINATION", ix + innerW, cy, "right"); city(d.to.toUpperCase(), ix + innerW, cy + P(14), "right"); small(d.toSub, ix + innerW, cy + P(44), "right");
    ctx.textAlign = "center"; ctx.fillStyle = "#7a5a34"; ctx.font = `600 ${P(18)}px ${sans}`;
    ctx.fillText("→", ix + innerW / 2, cy + P(14));
    ctx.font = `500 ${P(10)}px ${mono}`; ctx.fillText(d.run, ix + innerW / 2, cy + P(38));
    ctx.textAlign = "left";
    cy += P(70) + P(14);

    // Three boxes
    const gap = P(10), bw = (innerW - gap * 2) / 3, bh = P(64);
    const boxes = [
      ["DEPARTURE", d.time, "#5b21b6", "Night schedule", "#7a5a34"],
      ["SEAT / BERTH", "SEAT " + d.seat, "#b4136d", d.berth, "#7a5a34"],
      ["TICKET SLIP #", d.no, "#2a1a08", "Passenger: " + d.passenger, "#0b7a55"]
    ];
    boxes.forEach(([lab, val, valColor, sub, subColor], i) => {
      const bx = ix + i * (bw + gap);
      rr(ctx, bx, cy, bw, bh, P(8)); ctx.fillStyle = "rgba(125,61,0,0.07)"; ctx.fill();
      ctx.fillStyle = "#7a5a34"; ctx.font = `700 ${P(9.5)}px ${mono}`; ctx.fillText(lab, bx + P(12), cy + P(10));
      ctx.fillStyle = valColor; ctx.font = `800 ${P(13)}px ${mono}`; ctx.fillText(fitText(ctx, val, bw - P(24)), bx + P(12), cy + P(25));
      ctx.fillStyle = subColor; ctx.font = `500 ${P(11)}px ${mono}`; ctx.fillText(fitText(ctx, sub, bw - P(24)), bx + P(12), cy + P(44));
    });
    cy += bh + P(14);

    // Dashed rule
    ctx.save();
    ctx.strokeStyle = "rgba(59,36,16,0.25)"; ctx.lineWidth = Math.max(1, P(1)); ctx.setLineDash([P(5), P(4)]);
    ctx.beginPath(); ctx.moveTo(ix, cy); ctx.lineTo(ix + innerW, cy); ctx.stroke();
    ctx.restore();
    cy += P(14);

    // Punch pass + barcode + link
    ctx.fillStyle = "#7a5a34"; ctx.font = `700 ${P(9.5)}px ${mono}`; ctx.fillText("DIGITAL AUDIO PUNCH PASS", ix, cy);
    const bc = document.createElement("canvas"); bc.width = 260; bc.height = 38;
    drawBarcode(bc, d.no, "#2a1a08");
    ctx.drawImage(bc, ix, cy + P(16), P(200), P(30));
    ctx.fillStyle = "#7a5a34"; ctx.font = `500 ${P(11)}px ${mono}`;
    ctx.fillText(fitText(ctx, d.link, innerW), ix, cy + P(54));
    ctx.textAlign = "left";

    return h;
  }

  function drawStory(canvas, d) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const sans = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";
    ctx.clearRect(0, 0, W, H);

    // Night-road backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1b1446"); bg.addColorStop(0.55, "#2a1d63"); bg.addColorStop(1, "#120d30");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    [[W * 0.82, H * 0.16, 300, "rgba(255,196,120,0.5)"], [W * 0.14, H * 0.78, 220, "rgba(255,170,110,0.22)"], [W * 0.78, H * 0.86, 160, "rgba(236,72,153,0.18)"]].forEach(([x, y, r, c]) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
    let seed = hashStr(d.no);
    for (let i = 0; i < 70; i++) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822519) >>> 0;
      ctx.fillStyle = `rgba(255,225,190,${0.08 + ((seed >>> 4) % 30) / 200})`;
      ctx.beginPath(); ctx.arc(seed % W, (seed >>> 8) % H, 1.5 + ((seed >>> 12) % 4), 0, Math.PI * 2); ctx.fill();
    }

    // Live pill
    const listeners = core.getListeners();
    const pillText = listeners > 0 ? `LIVE NOW • ${listeners} tuned in` : "LIVE NOW on ListenIt";
    ctx.font = `700 40px ${sans}`;
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    const pw = ctx.measureText(pillText).width + 110;
    rr(ctx, (W - pw) / 2, 170, pw, 84, 42);
    ctx.fillStyle = "rgba(16,185,129,0.14)"; ctx.fill();
    ctx.strokeStyle = "rgba(110,231,183,0.45)"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#34d399"; ctx.beginPath(); ctx.arc((W - pw) / 2 + 42, 212, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#a7f3d0"; ctx.fillText(pillText, (W - pw) / 2 + 70, 213);

    // The ticket — same design as the one on screen, ~2x
    const tw = 980, k = tw / 480;
    // Measure first (draw off-screen), then centre ticket + caption in the space under the pill.
    const th = drawPaperTicket(document.createElement("canvas").getContext("2d"), 0, 0, tw, d, k);
    const blockH = th + 120 + 80 + 76 + 70;
    const ty = Math.max(320, Math.round(300 + (H - 300 - 180 - blockH) / 2));
    drawPaperTicket(ctx, (W - tw) / 2, ty, tw, d, k, bg);

    // Caption, link, brand
    const capY = ty + th + 120;
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#fff";
    ctx.font = `600 62px ${sans}`;
    ctx.fillText("Bhai, baith mere sath", W / 2, capY);
    const cap2 = wrapLines(ctx, `${d.station}\u00a0me\u00a0🎧`, W - 160, 2);
    cap2.forEach((ln, i) => ctx.fillText(ln, W / 2, capY + 80 + i * 76));
    ctx.fillStyle = "#e9e1ff"; ctx.font = `700 42px ${sans}`;
    ctx.fillText(d.link, W / 2, Math.min(H - 220, capY + 80 + cap2.length * 76 + 70));
    ctx.fillStyle = "rgba(210,187,255,0.75)"; ctx.font = `800 52px ${sans}`;
    ctx.fillText("ListenIt", W / 2, H - 110);
  }

  async function renderStory(d) {
    try {
      await Promise.all([
        document.fonts.load("800 40px 'Plus Jakarta Sans'"),
        document.fonts.load("700 40px 'Plus Jakarta Sans'"),
        document.fonts.load("600 40px 'Plus Jakarta Sans'")
      ]);
    } catch (e) { /* fall back to system fonts */ }
    drawStory(storyCanvas, d);
  }

  function refreshTicket() {
    const d = renderTicket();
    if (d) renderStory(d);
    return d;
  }

  /* ---------------- Modal ---------------- */
  function setTab(tab) {
    body.dataset.tab = tab;
    tabs.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
  }

  function openModal(tab) {
    const app = core.getCurrentApp();
    if (!app) { core.showToast("Open a station first"); return; }
    nameInput.value = nameInput.value || localStorage.getItem("listenit_cloud_name") || "";
    refreshTicket();
    renderCabin();
    setTab(tab);
    if (modal.classList.contains("hidden")) { modal.classList.remove("hidden"); core.lockBodyScroll(); }
    LI.trackEvent("ticket_open", { tab });
  }
  function closeModal() {
    if (modal.classList.contains("hidden")) return;
    modal.classList.add("hidden");
    core.unlockBodyScroll();
  }

  $("openTicket").addEventListener("click", () => openModal(window.matchMedia("(min-width: 900px)").matches ? "dual" : "ticket"));
  $("openCoListen").addEventListener("click", () => openModal("cabin"));
  $("ticketClose").addEventListener("click", closeModal);
  $("ticketBackdrop").addEventListener("click", closeModal);
  $("ticketReturn").addEventListener("click", closeModal);
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) setTab(b.dataset.tab); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) { closeModal(); e.preventDefault(); }
  }, true);

  nameInput.addEventListener("input", () => {
    try { localStorage.setItem("listenit_cloud_name", currentName() === "Anon" ? "" : currentName()); } catch (e) { /* ignore */ }
    const n = $("chatterName"); if (n) n.value = nameInput.value;
    refreshTicket();
  });

  // Station changed or player closed while the modal is up.
  core.on("viewer:open", () => { if (!modal.classList.contains("hidden")) { renderCabin(); refreshTicket(); } });
  core.on("viewer:stop", closeModal);

  /* ---------------- Ticket actions ---------------- */
  function storyBlob() {
    return new Promise((resolve) => storyCanvas.toBlob((b) => resolve(b), "image/png"));
  }

  $("ticketSave").addEventListener("click", async () => {
    const d = refreshTicket();
    if (!d) return;
    await renderStory(d);
    const blob = await storyBlob();
    if (!blob) { core.showToast("Couldn't build the image on this browser"); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `listenit-ticket-${d.app.id}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    core.showToast("Story card saved — 1080×1920");
    LI.trackEvent("ticket_save", { app_id: d.app.id });
  });

  $("ticketWhatsApp").addEventListener("click", async () => {
    const d = refreshTicket();
    if (!d) return;
    const text = `Bhai, baith mere sath ${d.station} me 🎧\nhttps://${d.link}`;
    LI.trackEvent("ticket_whatsapp", { app_id: d.app.id });
    // Native share sheet with the image attached where the browser allows it
    // (that's what lets you drop it straight into a WhatsApp Status)…
    try {
      await renderStory(d);
      const blob = await storyBlob();
      const file = blob && new File([blob], `listenit-ticket-${d.app.id}.png`, { type: "image/png" });
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    // …otherwise a text-only WhatsApp message with the link.
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
  });

  $("ticketCopy").addEventListener("click", async () => {
    const app = core.getCurrentApp();
    if (!app) return;
    try { await navigator.clipboard.writeText(core.shareUrlFor(app)); core.showToast("Ticket link copied"); }
    catch (e) { core.showToast(core.shareUrlFor(app)); }
  });

  /* ---------------- Cabin (co-listen room) ---------------- */
  const cabin = { id: null, unsub: null, members: [], lastSent: 0 };
  let pendingRoom = null; // a room id from an invite link we haven't taken a seat in yet

  const SFX_LABEL = { honk: "Honk horn", chai: "Chai break", rain: "Rain", breeze: "Window breeze", vibe: "Vibe" };

  function inviteLink() {
    const app = core.getCurrentApp();
    return `${location.origin}/?app=${encodeURIComponent(app.id)}&room=${encodeURIComponent(cabin.id)}`;
  }

  function renderCabin() {
    const inRoom = !!cabin.id;
    $("cabinIdle").classList.toggle("hidden", inRoom);
    $("cabinLive").classList.toggle("hidden", !inRoom);
    const state = $("cabinState");
    state.textContent = inRoom ? "Live room" : pendingRoom ? "Invite waiting" : "Not started";
    state.classList.toggle("on", inRoom);
    const startBtn = $("cabinStart");
    if (pendingRoom && !inRoom) {
      $("cabinIdle").querySelector("p").innerHTML = "You've been invited to a cabin on <strong></strong>. Take a seat to ride along — you'll see who's aboard and hear the same sound effects.";
      $("cabinIdle").querySelector("strong").textContent = core.getCurrentApp() ? core.getCurrentApp().name : "this station";
      startBtn.textContent = "Take a seat";
    } else if (!inRoom) {
      $("cabinIdle").querySelector("p").innerHTML = "Start a cabin on <strong></strong>, then send the invite link to a friend. When they open it they land on the same station, seated beside you.";
      $("cabinIdle").querySelector("strong").textContent = core.getCurrentApp() ? core.getCurrentApp().name : "this station";
      startBtn.textContent = "Start a cabin";
    }
    if (!inRoom) return;

    $("cabinLink").value = inviteLink();
    const list = $("seatList");
    list.innerHTML = "";
    cabin.members.forEach((m, i) => {
      const li = document.createElement("li");
      li.className = "seat-item";
      const av = document.createElement("span");
      av.className = "seat-avatar"; av.textContent = (m.name || "?")[0].toUpperCase();
      const info = document.createElement("span");
      info.className = "seat-info";
      const nm = document.createElement("strong"); nm.textContent = m.name || "Anon";
      if (m.mine) { const you = document.createElement("em"); you.textContent = i === 0 ? "You (host)" : "You"; nm.append(" ", you); }
      else if (i === 0) { const h = document.createElement("em"); h.textContent = "Host"; nm.append(" ", h); }
      const seat = document.createElement("small"); seat.textContent = "Seat " + (m.seat || "—");
      info.append(nm, seat);
      li.append(av, info);
      list.appendChild(li);
    });
    $("seatsCount").textContent = cabin.members.length === 1 ? "1 seat occupied" : `${cabin.members.length} seats occupied`;
  }

  function onRoomEvent(ev) {
    if (!ev || !SFX_LABEL[ev.type]) return;
    // Our own trigger already played locally the moment it was pressed.
    if (ev.name === core.myName() && Date.now() - cabin.lastSent < 4000) return;
    if (window.ListenItAudio) window.ListenItAudio.sfx(ev.type === "breeze" ? "breeze" : ev.type);
    core.showToast(`${ev.name || "A buddy"} played ${SFX_LABEL[ev.type]}`);
  }

  async function enterRoom(roomId) {
    const name = currentName();
    const ok = await LI.joinRoom(roomId, name, seatFor(name));
    if (!ok) { core.showToast("Couldn't take a seat — check your connection"); return false; }
    cabin.id = roomId;
    pendingRoom = null;
    if (cabin.unsub) cabin.unsub();
    cabin.unsub = LI.subscribeRoom(roomId, (members) => { cabin.members = members; renderCabin(); }, onRoomEvent);
    renderCabin();
    LI.trackEvent("cabin_join", {});
    return true;
  }

  $("cabinStart").addEventListener("click", async () => {
    const btn = $("cabinStart");
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      if (pendingRoom) { await enterRoom(pendingRoom); return; }
      const app = core.getCurrentApp();
      if (!app) return;
      const roomId = await LI.createRoom(app.id);
      if (!roomId) { core.showToast("Couldn't start a cabin — check your connection"); return; }
      await enterRoom(roomId);
      core.showToast("Cabin started — send the invite to a friend");
    } finally { btn.disabled = false; }
  });

  $("cabinLeave").addEventListener("click", async () => {
    if (cabin.unsub) { cabin.unsub(); cabin.unsub = null; }
    await LI.leaveRoom();
    cabin.id = null; cabin.members = [];
    renderCabin();
    core.showToast("You left the cabin");
  });

  $("cabinCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(inviteLink()); core.showToast("Invite link copied"); }
    catch (e) { $("cabinLink").select(); core.showToast("Press ⌘/Ctrl+C to copy"); }
  });
  $("cabinWhatsApp").addEventListener("click", () => {
    const app = core.getCurrentApp();
    const text = `Bhai, baith mere sath ${app.name} me 🎧 — I've saved you a seat:\n${inviteLink()}`;
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    LI.trackEvent("cabin_invite_whatsapp", {});
  });

  function sendRoomSfx(type) {
    if (window.ListenItAudio) window.ListenItAudio.sfx(type);
    if (!cabin.id) return;
    cabin.lastSent = Date.now();
    LI.sendRoomEvent(cabin.id, type, core.myName());
  }
  document.querySelectorAll("[data-room-sfx]").forEach((b) => b.addEventListener("click", () => sendRoomSfx(b.dataset.roomSfx)));
  // The chatter panel's quick reactions travel to the room too.
  core.on("sfx:local", (type) => { if (cabin.id) { cabin.lastSent = Date.now(); LI.sendRoomEvent(cabin.id, type, core.myName()); } });

  // Leaving the station entirely ends the cabin visit.
  core.on("viewer:stop", async () => {
    if (!cabin.id) return;
    if (cabin.unsub) { cabin.unsub(); cabin.unsub = null; }
    await LI.leaveRoom();
    cabin.id = null; cabin.members = [];
    renderCabin();
  });

  /* ---------------- Arriving from an invite link (?app=…&room=…) ---------------- */
  window.addEventListener("listenit-firebase-ready", async (e) => {
    if (!e.detail || !e.detail.ok) return;
    const params = new URLSearchParams(location.search);
    const room = params.get("room");
    if (!room || !/^[a-z0-9]{4,12}$/i.test(room)) return;
    const info = await LI.getRoom(room);
    if (!info || !info.appId || !core.getApp(info.appId)) { core.showToast("That cabin has ended"); return; }
    pendingRoom = room;
    if (!core.getCurrentApp() || core.getCurrentApp().id !== info.appId) core.openViewer(info.appId, false);
    setTimeout(() => openModal("cabin"), 900);
    renderCabin();
  });
})();
