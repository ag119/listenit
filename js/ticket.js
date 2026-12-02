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

  function drawStory(canvas, d) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const sans = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";
    const mono = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

    // Night-road backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1b1446"); bg.addColorStop(0.55, "#2a1d63"); bg.addColorStop(1, "#120d30");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Streetlamp glows
    [[W * 0.82, H * 0.2, 260, "rgba(255,196,120,0.55)"], [W * 0.18, H * 0.62, 180, "rgba(255,170,110,0.28)"], [W * 0.74, H * 0.7, 140, "rgba(255,120,120,0.2)"]].forEach(([x, y, r, c]) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
    // Drifting dust
    let seed = hashStr(d.no);
    for (let i = 0; i < 60; i++) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822519) >>> 0;
      const x = seed % W, y = (seed >>> 8) % H;
      ctx.fillStyle = `rgba(255,225,190,${0.08 + ((seed >>> 4) % 30) / 200})`;
      ctx.beginPath(); ctx.arc(x, y, 1.5 + ((seed >>> 12) % 4), 0, Math.PI * 2); ctx.fill();
    }

    // Live pill
    const listeners = core.getListeners();
    const pillText = listeners > 0 ? `LIVE NOW • ${listeners} tuned in` : "LIVE NOW on ListenIt";
    ctx.font = `700 40px ${sans}`;
    const pw = ctx.measureText(pillText).width + 110;
    rr(ctx, (W - pw) / 2, 250, pw, 84, 42);
    ctx.fillStyle = "rgba(16,185,129,0.14)"; ctx.fill();
    ctx.strokeStyle = "rgba(110,231,183,0.45)"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#34d399"; ctx.beginPath(); ctx.arc((W - pw) / 2 + 42, 292, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#a7f3d0"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(pillText, (W - pw) / 2 + 70, 293);

    // Paper ticket
    const tx = 120, ty = 420, tw = W - 240, th = 800, r = 28;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24;
    rr(ctx, tx, ty, tw, th, r); ctx.fillStyle = "#fbf3df"; ctx.fill();
    ctx.restore();
    const paper = ctx.createLinearGradient(tx, ty, tx + tw, ty + th);
    paper.addColorStop(0, "rgba(255,255,255,0.5)"); paper.addColorStop(1, "rgba(214,190,140,0.25)");
    rr(ctx, tx, ty, tw, th, r); ctx.fillStyle = paper; ctx.fill();
    // Side notches
    ctx.fillStyle = "#241a58";
    [ty + 520].forEach((ny) => {
      ctx.beginPath(); ctx.arc(tx, ny, 28, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(tx + tw, ny, 28, 0, Math.PI * 2); ctx.fill();
    });

    const ink = "#3b2410", dim = "#7a5a34";
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = ink; ctx.font = `800 32px ${mono}`;
    ctx.fillText(d.division.length > 36 ? d.division.slice(0, 35) + "…" : d.division, W / 2, ty + 80);
    ctx.font = `700 40px ${mono}`;
    const stationTxt = d.station.toUpperCase();
    ctx.fillText(stationTxt.length > 24 ? stationTxt.slice(0, 23) + "…" : stationTxt, W / 2, ty + 138);
    ctx.fillStyle = dim; ctx.font = `600 28px ${mono}`;
    ctx.fillText("ACOUSTIC SLIP", W / 2, ty + 184);

    ctx.strokeStyle = "rgba(59,36,16,0.35)"; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.moveTo(tx + 50, ty + 214); ctx.lineTo(tx + tw - 50, ty + 214); ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = "left";
    ctx.fillStyle = dim; ctx.font = `700 26px ${mono}`; ctx.fillText("ORIGIN", tx + 56, ty + 268);
    ctx.fillStyle = ink; ctx.font = `800 54px ${mono}`; ctx.fillText(d.from.toUpperCase(), tx + 56, ty + 332);
    ctx.fillStyle = dim; ctx.font = `500 28px ${mono}`; ctx.fillText(d.fromSub, tx + 56, ty + 374);

    ctx.fillStyle = "#5b21b6"; ctx.font = `800 44px ${mono}`;
    ctx.fillText(`${d.km} KM  →  ${d.run.split(" ")[0].toUpperCase()} RUN`, tx + 56, ty + 448);

    ctx.fillStyle = dim; ctx.font = `700 26px ${mono}`; ctx.fillText("DESTINATION", tx + 56, ty + 516);
    ctx.fillStyle = ink; ctx.font = `800 54px ${mono}`; ctx.fillText(d.to.toUpperCase(), tx + 56, ty + 580);
    ctx.fillStyle = dim; ctx.font = `500 28px ${mono}`; ctx.fillText(d.toSub, tx + 56, ty + 622);

    ctx.fillStyle = dim; ctx.font = `700 26px ${mono}`; ctx.fillText("DEPARTURE", tx + 56, ty + 686);
    ctx.fillStyle = ink; ctx.font = `800 40px ${mono}`; ctx.fillText(d.time, tx + 56, ty + 734);
    ctx.fillStyle = dim; ctx.font = `700 26px ${mono}`; ctx.fillText("SEAT", tx + tw / 2 + 20, ty + 686);
    ctx.fillStyle = ink; ctx.font = `800 40px ${mono}`; ctx.fillText(d.seat, tx + tw / 2 + 20, ty + 734);

    // Barcode + number
    const bc = document.createElement("canvas"); bc.width = 300; bc.height = 60;
    drawBarcode(bc, d.no, "#2a1a08");
    ctx.drawImage(bc, tx + 56, ty + th - 118, 300, 60);
    ctx.fillStyle = ink; ctx.font = `700 24px ${mono}`; ctx.fillText(d.no, tx + 56, ty + th - 76 + 52);

    // Stamp
    ctx.save();
    ctx.translate(tx + tw - 230, ty + th - 100); ctx.rotate(-0.16);
    ctx.strokeStyle = "rgba(190,24,93,0.7)"; ctx.fillStyle = "rgba(244,114,182,0.2)"; ctx.lineWidth = 4;
    rr(ctx, -150, -52, 300, 104, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(157,23,77,0.9)"; ctx.textAlign = "center"; ctx.font = `800 28px ${mono}`;
    ctx.fillText("AUDIO VALIDATED", 0, -6);
    ctx.font = `600 22px ${mono}`; ctx.fillText(d.time.replace(" IST", ""), 0, 30);
    ctx.restore();

    // Caption + link + brand
    ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.font = `600 64px ${sans}`;
    const cap1 = "Bhai, baith mere sath";
    const cap2 = `${d.station.length > 20 ? d.station.slice(0, 19) + "…" : d.station} me 🎧`;
    ctx.fillText(cap1, W / 2, 1400);
    ctx.fillText(cap2, W / 2, 1486);
    ctx.fillStyle = "#e9e1ff"; ctx.font = `700 44px ${sans}`;
    ctx.fillText(d.link, W / 2, 1600);
    ctx.fillStyle = "rgba(210,187,255,0.75)"; ctx.font = `800 52px ${sans}`;
    ctx.fillText("ListenIt", W / 2, 1750);
  }

  async function renderStory(d) {
    try {
      await Promise.all([
        document.fonts.load("800 40px 'Plus Jakarta Sans'"),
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
