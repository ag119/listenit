(function () {
  "use strict";

  const WHATSAPP_NUMBER = "918853487447"; // +91 88534 87447

  // Set up by js/firebase-config.js (always present, no-ops until Firebase
  // is configured and finishes initializing — see js/firebase-app.mjs).
  // Falls back to an inline no-op if that script somehow didn't load (e.g.
  // offline on a first-ever visit, before the service worker has cached
  // it) — every LI.* call below must never throw, or it'd break the whole
  // site, not just the Firebase features.
  const LI = window.ListenIt || {
    trackEvent() {},
    async recordPlay() {},
    async getTrendingCounts() { return {}; },
    async react() {},
    async getReactionCounts() { return {}; },
    subscribeLiveUsers() { return () => {}; },
    async getApps() { return []; }
  };


  /* ---------------- Body scroll lock ----------------
   * Plain `overflow: hidden` on <body> doesn't reliably stop the page from
   * moving on iOS Safari, so body is pinned in place with a negative top
   * offset and the exact scroll position restored afterwards. Reference-
   * counted, because the player overlay and a modal (feedback, ticket, …)
   * can be open at the same time.
   */
  let lockedScrollY = 0;
  let lockCount = 0;
  function lockBodyScroll() {
    if (lockCount++ > 0) return;
    lockedScrollY = window.scrollY;
    document.body.style.position = "fixed";
    document.body.style.top = -lockedScrollY + "px";
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.overflow = "hidden";
  }
  function unlockBodyScroll() {
    if (lockCount === 0) return;
    if (--lockCount > 0) return;
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.left = "";
    document.body.style.right = "";
    document.body.style.overflow = "";
    window.scrollTo(0, lockedScrollY);
  }

  // The directory starts as the apps baked into js/apps-data.js (so the
  // page renders instantly with no network wait), then loadFirebaseApps()
  // merges in anything from Firestore once Firebase is ready — that's how
  // new apps can be added without redeploying the site. A Firestore doc
  // whose id matches a static entry overrides it; anything else is added.
  let appsList = APPS.slice();

  /* ---------------- Tiny event bus (player ⇄ bullets / ticket modules) ---------------- */
  const bus = {};
  function on(evt, fn) { (bus[evt] = bus[evt] || []).push(fn); }
  function emit(evt, payload) { (bus[evt] || []).forEach((fn) => { try { fn(payload); } catch (e) { console.warn("[ListenIt]", evt, e); } }); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  // Only ever render http(s) links/images from data that may have come from a
  // submission form — never javascript:/data: URLs.
  function safeUrl(u) {
    if (!u) return "";
    try { const x = new URL(u, location.href); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch (e) { return ""; }
  }

  /* ---------------- Favorites ---------------- */
  const FAV_KEY = "listenit-favorites";
  function getFavorites() {
    try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; }
  }
  function setFavorites(list) {
    localStorage.setItem(FAV_KEY, JSON.stringify(list));
  }
  function isFavorite(id) { return getFavorites().includes(id); }
  function toggleFavorite(id) {
    const favs = getFavorites();
    const idx = favs.indexOf(id);
    if (idx === -1) favs.push(id); else favs.splice(idx, 1);
    setFavorites(favs);
    return favs.includes(id);
  }

  /* ---------------- Helpers ---------------- */
  function initialsAvatar(name, size = 40) {
    const initial = (name || "?").trim().charAt(0).toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#ec4899"/>
      </linearGradient></defs>
      <rect width="${size}" height="${size}" rx="${size * 0.28}" fill="url(#g)"/>
      <text x="50%" y="54%" font-family="Arial, sans-serif" font-weight="700" font-size="${size * 0.5}" fill="#fff" text-anchor="middle" dominant-baseline="middle">${initial}</text>
    </svg>`;
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }

  function showToast(msg) {
    const toast = document.getElementById("toast");
    toast.textContent = msg;
    toast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.add("hidden"), 2400);
  }

  function getApp(id) { return appsList.find((a) => a.id === id); }

  /* ---------------- Status (up/down) ----------------
   * status.json is written every ~30 min by a GitHub Action that curls each
   * app server-side (js/apps-data.js -> scripts/healthcheck.mjs). We can't
   * reliably do this from the browser: most of these sites don't send CORS
   * headers, so a client-side fetch can't tell "reachable but broken" (e.g. a
   * Vercel deployment returning 402) from "actually fine".
   */
  let STATUS = {};
  function isAppUp(id) {
    const s = STATUS[id];
    return !s || s.up !== false; // unknown/never-checked apps are assumed up
  }
  function loadStatus() {
    fetch("status.json", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.apps) {
          STATUS = data.apps;
          renderGrid();
        }
      })
      .catch(() => { /* no status.json yet (e.g. first deploy) — treat all as up */ });
  }

  /* ---------------- Trending (Firebase-backed play counts) ---------------- */
  let TRENDING = {};
  function loadTrending() {
    LI.getTrendingCounts()
      .then((counts) => {
        if (counts && Object.keys(counts).length) {
          TRENDING = counts;
          invalidateMix();
          renderGrid();
        }
      })
      .catch(() => {});
  }

  function pickRandomApp(excludeId) {
    const upPool = appsList.filter((a) => isAppUp(a.id) && a.id !== excludeId);
    if (upPool.length > 0) return upPool[Math.floor(Math.random() * upPool.length)];
    const anyPool = appsList.filter((a) => a.id !== excludeId);
    const pool = anyPool.length > 0 ? anyPool : appsList;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // Merges Firestore-sourced apps into appsList — see js/firebase-app.mjs
  // getApps() and firestore.rules (public read, client writes disallowed;
  // add entries via the Firebase Console or scripts/add-app.mjs instead).
  function loadFirebaseApps() {
    LI.getApps()
      .then((fetched) => {
        if (!fetched || !fetched.length) return;
        const byId = new Map(appsList.map((a) => [a.id, a]));
        fetched.forEach((a) => { if (a && a.id) byId.set(a.id, a); });
        appsList = [...byId.values()];
        invalidateMix();
        renderChips();
        renderGrid();
      })
      .catch(() => {});
  }


  /* ---------------- Chips / categories ---------------- */
  const chipsEl = document.getElementById("chips");
  let activeCategory = "All";
  let searchTerm = "";
  const PAGE_SIZE = 24;
  let shown = PAGE_SIZE;

  function invalidateMix() { /* directory is a single ranked grid now — nothing cached to reset */ }

  function resetPaging() { shown = PAGE_SIZE; }

  function renderChips() {
    // Recomputed each time, not cached — Firebase-sourced apps (see
    // loadFirebaseApps) can introduce categories the static list didn't have.
    const categories = ["All", ...new Set(appsList.map((a) => a.category)), "★ Favorites"];
    if (!categories.includes(activeCategory)) activeCategory = "All";
    chipsEl.innerHTML = "";
    categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.className = "chip" + (cat === activeCategory ? " active" : "");
      btn.type = "button";
      btn.textContent = cat === "All" ? "All Radios" : cat;
      btn.addEventListener("click", () => {
        activeCategory = cat;
        resetPaging();
        renderChips();
        renderGrid();
        syncTabs();
        LI.trackEvent("filter_category", { category: cat });
      });
      chipsEl.appendChild(btn);
    });
    const corners = new Set(appsList.map((a) => a.category)).size;
    document.getElementById("heroCorners").textContent = `Across ${corners} weird internet corners`;
  }

  /* ---------------- Quick vibe radar ---------------- */
  const RADAR = [
    { icon: "☕", label: "Chai Tapri", q: "chai" },
    { icon: "🚌", label: "Night Bus", q: "bus" },
    { icon: "🛣️", label: "Highway", q: "highway" },
    { icon: "📼", label: "Cassette", q: "cassette" },
    { icon: "🪕", label: "Folk", q: "folk" },
    { icon: "🕺", label: "90s Hits", q: "90s" }
  ];
  const radarEl = document.getElementById("radarChips");
  const searchInputEl = document.getElementById("searchInput");
  function renderRadar() {
    radarEl.innerHTML = "";
    RADAR.forEach((r) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "radar-chip" + (searchTerm.toLowerCase() === r.q ? " active" : "");
      btn.innerHTML = `<span aria-hidden="true">${r.icon}</span>${esc(r.label)}`;
      btn.addEventListener("click", () => {
        const same = searchTerm.toLowerCase() === r.q;
        searchTerm = same ? "" : r.q;
        searchInputEl.value = searchTerm;
        activeCategory = "All";
        resetPaging();
        renderChips();
        renderRadar();
        renderGrid();
        syncTabs();
        if (!same) document.getElementById("directory").scrollIntoView({ behavior: "smooth", block: "start" });
        LI.trackEvent("vibe_radar", { q: r.q });
      });
      radarEl.appendChild(btn);
    });
  }

  /* ---------------- Grid ---------------- */
  const gridEl = document.getElementById("grid");
  const emptyState = document.getElementById("emptyState");
  const dirCount = document.getElementById("dirCount");
  const dirEyebrow = document.getElementById("dirEyebrow");

  // Live screenshot via thum.io — free, no API key, no backend. Renders
  // straight from the app's own URL, so it's always current with no
  // per-app image to maintain. Falls back to the generated card in
  // thumbnails/ (set as the <img>'s initial src, see cardTemplate) if the
  // screenshot service is slow/unavailable, or for apps we already know
  // are down — a live shot of an error page isn't a useful thumbnail.
  function liveThumbUrl(app) {
    return `https://image.thum.io/get/width/640/crop/400/noanimate/${app.url}`;
  }

  // thum.io occasionally rate-limits with a *valid* ~1KB image saying
  // "Image not authorized, please sign-up for a paid account" instead of an
  // HTTP error — a plain <img onerror> never catches that, the request
  // "succeeds", it just isn't a screenshot. Every real screenshot observed
  // has been well over 10KB, so fetching the bytes and checking size is a
  // simple, content-agnostic way to tell them apart (thum.io sends
  // Access-Control-Allow-Origin: *, so this fetch is allowed cross-origin).
  const MIN_LIVE_THUMB_BYTES = 8000;
  function loadLiveThumb(imgEl, app, fallback) {
    fetch(liveThumbUrl(app))
      .then((res) => {
        if (!res.ok) throw new Error("bad status " + res.status);
        return res.blob();
      })
      .then((blob) => {
        if (blob.size < MIN_LIVE_THUMB_BYTES) throw new Error("too small (" + blob.size + "b), likely a placeholder/error image");
        imgEl.src = URL.createObjectURL(blob);
      })
      .catch(() => { imgEl.src = fallback; });
  }

  // Only fetch a live screenshot once a card actually scrolls near the
  // viewport, instead of firing one thum.io request per card the moment the
  // grid renders — a burst of simultaneous requests trips thum.io's rate
  // limit (a valid-but-tiny "pay for an account" image, see above).
  const thumbObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries, obs) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const data = entry.target._thumbLoad;
          obs.unobserve(entry.target);
          if (data) loadLiveThumb(data.imgEl, data.app, data.fallback);
        });
      }, { rootMargin: "400px 0px" })
    : null;

  const HEART_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M12 21s-6.7-4.35-9.3-8.1C1 10.1 1.6 6.6 4.6 5.2c2.2-1 4.6-.2 5.9 1.6l1.5 2 1.5-2c1.3-1.8 3.7-2.6 5.9-1.6 3 1.4 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

  function chipFor(app, now) {
    const plays = TRENDING[app.id] || 0;
    if (now) return `<span class="card-chip card-chip-now"><span class="live-dot"></span>NOW PLAYING</span>`;
    if (!isAppUp(app.id)) return `<span class="card-chip card-chip-down">Down</span>`;
    if (plays > 0) return `<span class="card-chip"><span class="live-dot"></span>${plays} ${plays === 1 ? "play" : "plays"}</span>`;
    return "";
  }

  function cardTemplate(app) {
    const fav = isFavorite(app.id);
    const down = !isAppUp(app.id);
    const rCount = ratingCount(app.id);
    const now = currentApp && currentApp.id === app.id;
    // Apps added via Firestore don't need a thumbnail file shipped with the
    // site — a submitted thumbnail URL, else the generic placeholder.
    const fallbackThumb = safeUrl(app.thumbnail) || "thumbnails/placeholder.jpg";
    const card = document.createElement("article");
    card.className = "card" + (down ? " is-down" : "") + (now ? " is-now" : "");
    card.dataset.id = app.id;
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", "Open " + app.name + (down ? " (currently down)" : ""));

    const chip = chipFor(app, now);

    const meta = down ? "Check ▸"
      : rCount > 0 ? `⭐ ${avgRating(app.id).toFixed(1)} <small>(${rCount})</small>`
      : `<span class="card-live"><span class="live-dot"></span>Live</span>`;

    card.innerHTML = `
      <div class="card-thumb-wrap">
        <img class="card-thumb" src="${esc(fallbackThumb)}" alt="${esc(app.name)}" loading="lazy" />
        ${chip}
        <button class="card-fav ${fav ? "active" : ""}" type="button" aria-label="${fav ? "Remove from" : "Add to"} favorites">${HEART_SVG}</button>
        <span class="card-domain-pill">${esc(app.domain || "")}</span>
        <span class="card-play" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>
      </div>
      <div class="card-body">
        <h3 class="card-title">${esc(app.name)}</h3>
        <p class="card-tagline">${down ? "Looks unreachable right now — tap to check anyway." : esc(app.tagline)}</p>
        <div class="card-footer">
          <span class="tag">${esc(app.category)}</span>
          <span class="card-meta">${meta}</span>
        </div>
      </div>
    `;

    card.addEventListener("click", (e) => {
      if (e.target.closest(".card-fav")) return;
      openViewer(app.id);
    });
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openViewer(app.id); }
    });
    card.querySelector(".card-fav").addEventListener("click", (e) => {
      e.stopPropagation();
      const nowFav = toggleFavorite(app.id);
      e.currentTarget.classList.toggle("active", nowFav);
      e.currentTarget.setAttribute("aria-label", (nowFav ? "Remove from" : "Add to") + " favorites");
      if (activeCategory === "★ Favorites") renderGrid();
      if (currentApp && currentApp.id === app.id) syncFavButtons();
      showToast(nowFav ? "Added to favorites" : "Removed from favorites");
      LI.trackEvent("toggle_favorite", { app_id: app.id, favorited: nowFav });
    });

    // Card paints immediately with the local fallback image, then upgrades
    // to a live screenshot once it's near the viewport (see thumbObserver).
    // Skipped for down apps, and for submissions that brought their own art.
    if (!down && !(app.thumbnail && /^https?:/i.test(app.thumbnail))) {
      const imgEl = card.querySelector(".card-thumb");
      if (thumbObserver) {
        card._thumbLoad = { imgEl, app, fallback: fallbackThumb };
        thumbObserver.observe(card);
      } else {
        loadLiveThumb(imgEl, app, fallbackThumb);
      }
    }

    return card;
  }

  function filteredApps() {
    return appsList.filter((app) => {
      if (activeCategory === "★ Favorites" && !isFavorite(app.id)) return false;
      if (activeCategory !== "All" && activeCategory !== "★ Favorites" && app.category !== activeCategory) return false;
      if (searchTerm) {
        const hay = (app.name + " " + app.tagline + " " + app.category + " " + app.domain).toLowerCase();
        if (!hay.includes(searchTerm.toLowerCase())) return false;
      }
      return true;
    }).sort((a, b) => {
      const downDiff = Number(isAppUp(a.id) === false) - Number(isAppUp(b.id) === false);
      if (downDiff !== 0) return downDiff; // down apps sink to the end
      const ratingDiff = appWeightedScore(b.id) - appWeightedScore(a.id); // IMDb-weighted; unrated apps all tie at the site mean
      if (ratingDiff !== 0) return ratingDiff;
      return (TRENDING[b.id] || 0) - (TRENDING[a.id] || 0); // tiebreak: most-played first; stable (0-0 ties keep original order)
    });
  }

  function renderGrid() {
    const apps = filteredApps();
    gridEl.innerHTML = "";
    dirCount.textContent = apps.length === 1 ? "1 station" : `${apps.length} stations`;
    dirEyebrow.textContent = activeCategory === "★ Favorites" ? "YOUR FAVORITES"
      : searchTerm ? "SEARCH RESULTS"
      : activeCategory !== "All" ? activeCategory.toUpperCase()
      : "01 / LIVE DIRECTORY";
    emptyState.classList.toggle("hidden", apps.length > 0);
    if (activeCategory === "★ Favorites" && apps.length === 0) {
      emptyState.querySelector(".empty-title").textContent = "No favorites yet.";
      emptyState.querySelector("p:last-child").innerHTML = "Tap the ♥ on any station to keep it here.";
    } else {
      emptyState.querySelector(".empty-title").textContent = "No stations match that.";
      emptyState.querySelector("p:last-child").innerHTML = 'Try a different word — or <a href="submit.html">submit your own</a>.';
    }
    if (apps.length === 0) return;

    nowCardId = currentApp ? currentApp.id : null;
    const flat = document.createElement("div");
    flat.className = "grid";
    apps.slice(0, shown).forEach((app) => flat.appendChild(cardTemplate(app)));
    gridEl.appendChild(flat);

    if (apps.length > shown) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "btn btn-soft show-more";
      more.textContent = `Show more stations (${apps.length - shown} left)`;
      more.addEventListener("click", () => { shown += PAGE_SIZE; renderGrid(); });
      gridEl.appendChild(more);
    }
  }

  // Cheap: only the card that just stopped/started being "now playing" is
  // touched, so live thumbnails elsewhere aren't thrown away and refetched.
  let nowCardId = null;
  function markNowPlaying() {
    const id = currentApp ? currentApp.id : null;
    if (id === nowCardId) return;
    [nowCardId, id].forEach((cid) => {
      if (!cid) return;
      const card = gridEl.querySelector(`.card[data-id="${CSS.escape(cid)}"]`);
      const app = getApp(cid);
      if (!card || !app) return;
      const isNow = cid === id;
      card.classList.toggle("is-now", isNow);
      const old = card.querySelector(".card-chip");
      if (old) old.remove();
      const chipHtml = chipFor(app, isNow);
      if (chipHtml) card.querySelector(".card-thumb").insertAdjacentHTML("afterend", chipHtml);
    });
    nowCardId = id;
  }

  searchInputEl.addEventListener("input", (e) => {
    searchTerm = e.target.value;
    resetPaging();
    renderRadar();
    renderGrid();
  });
  searchInputEl.addEventListener("blur", () => {
    if (searchTerm.trim()) LI.trackEvent("search", { term: searchTerm.trim(), results: filteredApps().length });
  });

  document.getElementById("surpriseBtn").addEventListener("click", () => {
    LI.trackEvent("surprise_me");
    openViewer(pickRandomApp().id);
  });

  // Grid / list layout (the mobile design's toggle) — remembered.
  const viewGridBtn = document.getElementById("viewGrid");
  const viewListBtn = document.getElementById("viewList");
  function setView(mode) {
    gridEl.classList.toggle("view-list", mode === "list");
    viewGridBtn.classList.toggle("active", mode !== "list");
    viewListBtn.classList.toggle("active", mode === "list");
    viewGridBtn.setAttribute("aria-pressed", String(mode !== "list"));
    viewListBtn.setAttribute("aria-pressed", String(mode === "list"));
    try { localStorage.setItem("listenit_view", mode); } catch (e) { /* ignore */ }
  }
  viewGridBtn.addEventListener("click", () => setView("grid"));
  viewListBtn.addEventListener("click", () => setView("list"));
  setView((() => { try { return localStorage.getItem("listenit_view") || "grid"; } catch (e) { return "grid"; } })());

  /* ---------------- Mobile tab bar ---------------- */
  const tabDiscover = document.getElementById("tabDiscover");
  const tabFavs = document.getElementById("tabFavs");
  function syncTabs() {
    const favs = activeCategory === "★ Favorites";
    if (tabDiscover) tabDiscover.classList.toggle("active", !favs);
    if (tabFavs) tabFavs.classList.toggle("active", favs);
  }
  if (tabDiscover) tabDiscover.addEventListener("click", () => {
    if (currentApp && viewerVisible()) minimizeViewer();
    activeCategory = "All"; searchTerm = ""; searchInputEl.value = "";
    resetPaging(); renderChips(); renderRadar(); renderGrid(); syncTabs();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  if (tabFavs) tabFavs.addEventListener("click", () => {
    if (currentApp && viewerVisible()) minimizeViewer();
    activeCategory = "★ Favorites"; searchTerm = ""; searchInputEl.value = "";
    resetPaging(); renderChips(); renderRadar(); renderGrid(); syncTabs();
    document.getElementById("directory").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  /* ---------------- Player ---------------- */
  const viewer = document.getElementById("viewer");
  const viewerStage = document.getElementById("viewerStage");
  const viewerFrame = document.getElementById("viewerFrame");
  const bulletLayer = document.getElementById("bulletLayer");
  const viewerName = document.getElementById("viewerName");
  const viewerLoading = document.getElementById("viewerLoading");
  const viewerSlow = document.getElementById("viewerSlow");
  const viewerSlowLink = document.getElementById("viewerSlowLink");
  const viewerSlowRetry = document.getElementById("viewerSlowRetry");
  const viewerBlocked = document.getElementById("viewerBlocked");
  const viewerBlockedLink = document.getElementById("viewerBlockedLink");
  const viewerBlockedName = document.getElementById("viewerBlockedName");
  const viewerDown = document.getElementById("viewerDown");
  const viewerDownName = document.getElementById("viewerDownName");
  const viewerDownLink = document.getElementById("viewerDownLink");
  const viewerDownRetry = document.getElementById("viewerDownRetry");
  const viewerOpenTab = document.getElementById("viewerOpenTab");
  const viewerFav = document.getElementById("viewerFav");
  const mpFav = document.getElementById("mpFav");
  const viewerShare = document.getElementById("viewerShare");
  const viewerPip = document.getElementById("viewerPip");
  const viewerWakeLock = document.getElementById("viewerWakeLock");
  const miniPlayer = document.getElementById("miniPlayer");
  let slowTimer = null;
  let currentApp = null;     // the station that's loaded (playing), whether the player is showing or minimised
  let viewerLocked = false;  // whether the player overlay currently holds a body-scroll lock
  let pipWindow = null;
  const pipSupported = "documentPictureInPicture" in window;

  function viewerVisible() { return !viewer.classList.contains("hidden") && !viewer.classList.contains("minimized"); }
  function shareUrlFor(app) { return location.origin + "/?app=" + encodeURIComponent(app.id); }

  /* ---------------- Keep screen awake (Wake Lock) ----------------
   * The audio plays inside a cross-origin iframe — the embedded app's own
   * page — which this page has zero DOM access to, so we can't register the
   * Media Session API on its behalf and mobile browsers suspend it once the
   * phone auto-locks. The mitigation is to hold a Wake Lock while a station
   * is playing so the phone never auto-locks from inactivity. It's an
   * opt-in toggle (screen stays lit, more battery) and remembers the choice.
   */
  const wakeLockSupported = "wakeLock" in navigator;
  let wakeLockSentinel = null;
  let wakeLockWanted = wakeLockSupported && localStorage.getItem("listenit_wake_lock") === "1";
  async function acquireWakeLock() {
    if (!wakeLockSupported || !wakeLockWanted || wakeLockSentinel) return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => { wakeLockSentinel = null; });
    } catch (e) {
      // Denied, unsupported in this context (e.g. backgrounded tab), etc. — no-op.
    }
  }
  function releaseWakeLock() {
    if (wakeLockSentinel) { wakeLockSentinel.release().catch(() => {}); wakeLockSentinel = null; }
  }
  if (wakeLockSupported) {
    viewerWakeLock.classList.remove("hidden");
    viewerWakeLock.classList.toggle("active", wakeLockWanted);
    viewerWakeLock.addEventListener("click", () => {
      wakeLockWanted = !wakeLockWanted;
      localStorage.setItem("listenit_wake_lock", wakeLockWanted ? "1" : "0");
      viewerWakeLock.classList.toggle("active", wakeLockWanted);
      if (wakeLockWanted) { acquireWakeLock(); LI.trackEvent("wake_lock_on", {}); showToast("Screen will stay awake while you listen"); }
      else { releaseWakeLock(); LI.trackEvent("wake_lock_off", {}); }
    });
    // A wake lock is auto-released whenever the tab is hidden (spec
    // behavior) — re-request it once the visitor comes back.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentApp) acquireWakeLock();
    });
  }

  /* ---------------- Sleep / focus timer ----------------
   * Pure client-side. "sleep" stops playback when it elapses; "focus" is a
   * Pomodoro cycle (25 min work / 5 min break, repeating) that just chimes
   * and toasts at each transition without touching playback. Opened from the
   * header Focus button or the Listening-utilities card in the player.
   */
  const focusBtn = document.getElementById("focusBtn");
  const timerPanel = document.getElementById("timerPanel");
  const timerPanelClose = document.getElementById("timerPanelClose");
  const timerIdle = document.getElementById("timerIdle");
  const timerActive = document.getElementById("timerActive");
  const timerActiveLabel = document.getElementById("timerActiveLabel");
  const timerActiveCountdown = document.getElementById("timerActiveCountdown");
  const utilIdle = document.getElementById("utilIdle");
  const utilActive = document.getElementById("utilActive");
  const utilActiveLabel = document.getElementById("utilActiveLabel");
  const utilActiveCountdown = document.getElementById("utilActiveCountdown");
  const FOCUS_MINUTES = 25;
  const BREAK_MINUTES = 5;
  let timerMode = null; // null | "sleep" | "focus-work" | "focus-break"
  let timerPhaseEndAt = 0;
  let timerTickInterval = null;

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
  }

  function renderTimerPanel() {
    const active = !!timerMode;
    timerIdle.classList.toggle("hidden", active);
    timerActive.classList.toggle("hidden", !active);
    utilIdle.classList.toggle("hidden", active);
    utilActive.classList.toggle("hidden", !active);
    if (!active) return;
    const label = timerMode === "sleep" ? "😴 Stopping playback in"
      : timerMode === "focus-work" ? "🎯 Focus — break in"
      : "☕ Break — back to focus in";
    const left = formatCountdown(timerPhaseEndAt - Date.now());
    timerActiveLabel.textContent = label;
    timerActiveCountdown.textContent = left;
    utilActiveLabel.textContent = label;
    utilActiveCountdown.textContent = left;
  }

  function stopTimer() {
    timerMode = null;
    clearInterval(timerTickInterval);
    timerTickInterval = null;
    focusBtn.classList.remove("active");
    renderTimerPanel();
  }

  function onTimerPhaseEnd() {
    if (timerMode === "sleep") {
      playTone([{ freq: 660, start: 0, dur: 0.2 }, { freq: 440, start: 0.16, dur: 0.3 }]);
      showToast("😴 Sleep timer ended — playback stopped");
      stopTimer();
      stopPlayback();
    } else if (timerMode === "focus-work") {
      playTone([{ freq: 784, start: 0, dur: 0.15 }, { freq: 988, start: 0.12, dur: 0.2 }]);
      showToast(`🎯 Focus session done — take a ${BREAK_MINUTES} min break`);
      timerMode = "focus-break";
      timerPhaseEndAt = Date.now() + BREAK_MINUTES * 60000;
      renderTimerPanel();
    } else {
      playTone([{ freq: 523, start: 0, dur: 0.15 }, { freq: 659, start: 0.12, dur: 0.2 }]);
      showToast("☕ Break's over — back to focus");
      timerMode = "focus-work";
      timerPhaseEndAt = Date.now() + FOCUS_MINUTES * 60000;
      renderTimerPanel();
    }
  }

  function startTimerTicking() {
    clearInterval(timerTickInterval);
    timerTickInterval = setInterval(() => {
      if (timerPhaseEndAt - Date.now() <= 0) onTimerPhaseEnd();
      else renderTimerPanel();
    }, 1000);
  }

  function startSleepTimer(minutes) {
    timerMode = "sleep";
    timerPhaseEndAt = Date.now() + minutes * 60000;
    focusBtn.classList.add("active");
    startTimerTicking();
    renderTimerPanel();
    showToast(`😴 Playback will stop in ${minutes} min`);
    LI.trackEvent("sleep_timer_start", { minutes });
  }
  function startFocusTimer() {
    timerMode = "focus-work";
    timerPhaseEndAt = Date.now() + FOCUS_MINUTES * 60000;
    focusBtn.classList.add("active");
    startTimerTicking();
    renderTimerPanel();
    showToast(`🎯 Focus session started — ${FOCUS_MINUTES} min`);
    LI.trackEvent("focus_timer_start", {});
  }

  function openTimerPanel() {
    renderTimerPanel();
    timerPanel.classList.add("open");
  }
  function closeTimerPanel() {
    timerPanel.classList.remove("open");
  }
  focusBtn.addEventListener("click", () => {
    if (timerPanel.classList.contains("open")) closeTimerPanel();
    else openTimerPanel();
  });
  timerPanelClose.addEventListener("click", closeTimerPanel);
  document.addEventListener("click", (e) => {
    if (!timerPanel.classList.contains("open")) return;
    if (e.target.closest("#timerPanel, #focusBtn, #utilSleep")) return;
    closeTimerPanel();
  });
  document.querySelectorAll(".timer-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => startSleepTimer(Number(btn.dataset.sleep)));
  });
  document.getElementById("timerStartFocus").addEventListener("click", () => { startFocusTimer(); closeTimerPanel(); });
  document.getElementById("timerCancel").addEventListener("click", () => { stopTimer(); showToast("Timer cancelled"); });
  document.getElementById("utilSleep").addEventListener("click", openTimerPanel);
  document.getElementById("utilFocus").addEventListener("click", startFocusTimer);
  document.getElementById("utilCancel").addEventListener("click", () => { stopTimer(); showToast("Timer cancelled"); });

  function hideAllViewerPanels() {
    viewerLoading.classList.add("hidden");
    viewerBlocked.classList.add("hidden");
    viewerDown.classList.add("hidden");
    viewerSlow.classList.add("hidden");
    clearTimeout(slowTimer);
  }

  /* ---------------- Picture-in-Picture ----------------
   * Document Picture-in-Picture (Chrome/Edge 116+ only — the button stays
   * hidden everywhere else) pops the live iframe out into a small
   * always-on-top window. There's only one iframe element to go around, so
   * opening any station while a PiP window is open closes it first.
   */
  function exitPip() {
    if (!pipWindow) return;
    const win = pipWindow;
    pipWindow = null;
    viewerFrame.style.width = "";
    viewerFrame.style.height = "";
    viewerStage.insertBefore(viewerFrame, bulletLayer);
    viewerPip.classList.remove("active");
    if (!win.closed) win.close();
  }

  if (pipSupported) {
    viewerPip.addEventListener("click", async () => {
      if (!currentApp) return;
      if (pipWindow) { exitPip(); return; } // acts as a toggle
      try {
        const win = await documentPictureInPicture.requestWindow({ width: 420, height: 320 });
        pipWindow = win;
        const style = win.document.createElement("style");
        style.textContent = "html,body{margin:0;height:100%;background:#000;overflow:hidden;}";
        win.document.head.appendChild(style);
        viewerFrame.style.width = "100%";
        viewerFrame.style.height = "100%";
        win.document.body.appendChild(viewerFrame);
        viewerPip.classList.add("active");
        win.addEventListener("pagehide", () => exitPip(), { once: true });
        LI.trackEvent("pip_open", { app_id: currentApp.id });
        // The picture now lives in the PiP window — tuck the player away
        // and let the mini-player carry on.
        minimizeViewer(true);
      } catch (e) {
        console.warn("[ListenIt] Picture-in-Picture failed", e);
      }
    });
  }

  /* ---------------- Opening, minimising and stopping ---------------- */
  function stationNo(app) { return String(appsList.findIndex((a) => a.id === app.id) + 1).padStart(2, "0"); }

  function tickClock() {
    const el = document.getElementById("viewerClock");
    if (!el) return;
    el.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase() + " IST";
  }
  let clockTimer = null;

  function syncFavButtons() {
    const on = !!currentApp && isFavorite(currentApp.id);
    viewerFav.classList.toggle("active", on);
    mpFav.classList.toggle("active", on);
  }

  function renderSimilar(app) {
    const wrap = document.getElementById("similarGrid");
    wrap.innerHTML = "";
    const pool = appsList.filter((a) => a.id !== app.id && a.category === app.category && isAppUp(a.id));
    // Stable-ish shuffle seeded by the current station so it varies per station but not per render.
    const seed = [...app.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    pool.sort((a, b) => (((seed ^ [...a.id].reduce((h, c) => (h * 17 + c.charCodeAt(0)) >>> 0, 3)) % 997) - ((seed ^ [...b.id].reduce((h, c) => (h * 17 + c.charCodeAt(0)) >>> 0, 3)) % 997)));
    pool.slice(0, 3).forEach((a) => {
      const el = document.createElement("article");
      el.className = "similar-card";
      el.innerHTML = `
        <img src="${esc(safeUrl(a.thumbnail) || "thumbnails/placeholder.jpg")}" alt="" loading="lazy" />
        <div class="similar-body">
          <div class="similar-top"><h3>${esc(a.name)}</h3><span class="tag">${esc(a.category)}</span></div>
          <p>${esc(a.tagline)}</p>
          <div class="similar-foot"><span>${esc(a.domain)}</span><button type="button" class="btn btn-soft btn-sm">Switch stream</button></div>
        </div>`;
      el.querySelector("button").addEventListener("click", () => openViewer(a.id));
      wrap.appendChild(el);
    });
    document.querySelector(".similar").classList.toggle("hidden", pool.length === 0);
  }

  function populatePlayer(app) {
    viewerName.textContent = app.name;
    document.title = app.name + " — ListenIt";
    document.getElementById("viewerTagline").textContent = app.tagline || "";
    document.getElementById("viewerDesc").textContent = app.tagline || "";
    document.getElementById("viewerCategory").textContent = app.category || "";
    document.getElementById("viewerDomain").textContent = app.domain || "";
    document.getElementById("viewerMetaDomain").textContent = app.domain || "";
    document.getElementById("deckDomain").textContent = app.domain || "";
    document.getElementById("viewerStationTag").textContent = "LIVE • STATION #" + stationNo(app);
    document.getElementById("viewerCreatorDomain").textContent = app.domain || "";
    document.getElementById("viewerCreatorLink").href = safeUrl(app.url) || "#";
    document.getElementById("conductorNote").textContent = `Welcome aboard ${app.name} — keep it chill, share your late-night thoughts.`;
    viewerOpenTab.href = safeUrl(app.url) || "#";
    syncFavButtons();
    renderSimilar(app);
    tickClock();
    clearInterval(clockTimer);
    clockTimer = setInterval(tickClock, 30000);

    const thumb = document.getElementById("miniThumb");
    thumb.src = safeUrl(app.thumbnail) || initialsAvatar(app.name, 80);
    document.getElementById("miniName").textContent = app.name;
    document.getElementById("miniSub").textContent = app.tagline || "";
  }

  function showViewer(fresh) {
    viewer.classList.remove("hidden", "minimized");
    miniPlayer.classList.add("hidden");
    document.body.classList.add("player-open");
    if (!viewerLocked) { lockBodyScroll(); viewerLocked = true; }
    if (fresh) viewer.scrollTop = 0;
    acquireWakeLock(); // no-op unless the visitor previously opted in
  }

  function openViewer(id, pushState = true) {
    const app = getApp(id);
    if (!app) return;

    // Same station already loaded (e.g. coming back from the mini-player) —
    // just bring the player back, don't reload what's playing.
    if (currentApp && currentApp.id === app.id && viewerFrame.getAttribute("src") && viewerFrame.getAttribute("src") !== "about:blank") {
      exitPip();
      showViewer(false);
      if (pushState) history.pushState({ listenitApp: app.id }, "", "?app=" + app.id);
      markNowPlaying();
      emit("viewer:open", { app, resumed: true });
      return;
    }

    exitPip(); // only one iframe — opening any app reclaims it from PiP first
    currentApp = app;

    LI.trackEvent("open_app", { app_id: app.id, app_name: app.name });
    LI.recordPlay(app.id);
    loadReactions(app.id);
    loadRating(app.id);
    populatePlayer(app);
    showViewer(true);

    if (pushState) {
      history.pushState({ listenitApp: app.id }, "", "?app=" + app.id);
    }

    hideAllViewerPanels();
    viewerFrame.src = "about:blank";
    viewerFrame.classList.add("hidden");
    if (pipSupported) viewerPip.classList.add("hidden"); // nothing to pop out until an iframe actually loads
    markNowPlaying();
    emit("viewer:open", { app, resumed: false });

    // Known-down (per the last health check) — don't even try to load it,
    // just offer another pick straight away instead of a stuck spinner.
    if (!isAppUp(app.id)) {
      viewerDownName.textContent = app.name;
      viewerDownLink.href = safeUrl(app.url) || "#";
      viewerDown.classList.remove("hidden");
      return;
    }

    if (app.embeddable === false) {
      viewerBlocked.classList.remove("hidden");
      viewerBlockedLink.href = safeUrl(app.url) || "#";
      viewerBlockedName.textContent = app.name;
      window.open(safeUrl(app.url), "_blank", "noopener");
      return;
    }

    viewerFrame.classList.remove("hidden");
    viewerLoading.classList.remove("hidden");
    viewerSlowLink.href = safeUrl(app.url) || "#";
    if (pipSupported) viewerPip.classList.remove("hidden");

    viewerFrame.src = safeUrl(app.url) || "about:blank";
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (!viewerLoading.classList.contains("hidden")) {
        viewerSlow.classList.remove("hidden");
      }
    }, 4500);
  }

  viewerFrame.addEventListener("load", () => {
    viewerLoading.classList.add("hidden");
    clearTimeout(slowTimer);
  });

  // Back / "keep playing": hide the player but leave the station running
  // underneath, surfaced as the mini-player.
  function minimizeViewer(pushState = true) {
    if (!currentApp || !viewerVisible()) return;
    viewer.classList.add("minimized");
    document.body.classList.remove("player-open");
    if (viewerLocked) { unlockBodyScroll(); viewerLocked = false; }
    closeTimerPanel();
    document.title = "ListenIt — one stop for India's weirdest ambient radios";
    miniPlayer.classList.remove("hidden");
    if (pushState && location.search.includes("app=")) {
      history.pushState({}, "", location.pathname);
    }
    emit("viewer:minimize", { app: currentApp });
  }

  // Full stop: unload the station, drop the mini-player, silence the layers.
  function stopPlayback(pushState = true) {
    const hadApp = !!currentApp;
    if (timerMode === "sleep") stopTimer(); // nothing left to stop
    exitPip();
    viewerFrame.src = "about:blank";
    clearTimeout(slowTimer);
    clearInterval(clockTimer);
    hideAllViewerPanels();
    viewer.classList.add("hidden");
    viewer.classList.remove("minimized");
    miniPlayer.classList.add("hidden");
    document.body.classList.remove("player-open");
    if (viewerLocked) { unlockBodyScroll(); viewerLocked = false; }
    releaseWakeLock();
    closeTimerPanel();
    document.title = "ListenIt — one stop for India's weirdest ambient radios";
    if (window.ListenItAudio) window.ListenItAudio.stopAll();
    currentApp = null;
    if (pushState && location.search.includes("app=")) history.pushState({}, "", location.pathname);
    if (hadApp) { emit("viewer:stop", {}); markNowPlaying(); }
  }

  function switchToAnother() {
    if (!currentApp) return;
    LI.trackEvent("try_another", { from_app_id: currentApp.id });
    openViewer(pickRandomApp(currentApp.id).id);
  }

  // Next / previous in the order the directory is currently showing.
  function stepStation(dir) {
    if (!currentApp) return;
    const list = filteredApps().filter((a) => isAppUp(a.id));
    if (!list.length) return;
    const i = list.findIndex((a) => a.id === currentApp.id);
    const next = list[(i + dir + list.length) % list.length];
    if (next && next.id !== currentApp.id) openViewer(next.id);
  }

  viewerSlowRetry.addEventListener("click", switchToAnother);
  viewerDownRetry.addEventListener("click", switchToAnother);
  viewerOpenTab.addEventListener("click", () => {
    if (currentApp) LI.trackEvent("open_in_new_tab", { app_id: currentApp.id });
  });
  document.getElementById("viewerBack").addEventListener("click", () => minimizeViewer());
  document.getElementById("viewerMinimize").addEventListener("click", () => minimizeViewer());
  document.getElementById("mpBack").addEventListener("click", () => minimizeViewer());
  document.getElementById("viewerPrev").addEventListener("click", () => stepStation(-1));
  document.getElementById("viewerNext").addEventListener("click", () => stepStation(1));
  document.getElementById("miniOpen").addEventListener("click", () => { if (currentApp) openViewer(currentApp.id); });
  document.getElementById("miniNext").addEventListener("click", switchToAnother);
  document.getElementById("miniStop").addEventListener("click", () => { stopPlayback(); showToast("Stopped"); });

  // Brand / "Discover" links shouldn't reload the page while something plays —
  // they tuck the player away instead.
  document.addEventListener("click", (e) => {
    const a = e.target.closest('.site-header a[href="/"]');
    if (!a || !currentApp || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (viewerVisible()) minimizeViewer();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  const fsSupported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fsBtn = document.getElementById("viewerFullscreen");
  if (!fsSupported) fsBtn.classList.add("hidden");
  fsBtn.addEventListener("click", () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    (viewerStage.requestFullscreen || viewerStage.webkitRequestFullscreen).call(viewerStage);
  });

  function toggleCurrentFav() {
    if (!currentApp) return;
    const nowFav = toggleFavorite(currentApp.id);
    syncFavButtons();
    showToast(nowFav ? "Added to favorites" : "Removed from favorites");
    if (activeCategory === "★ Favorites") renderGrid();
    else markNowPlaying();
    LI.trackEvent("toggle_favorite", { app_id: currentApp.id, favorited: nowFav });
  }
  viewerFav.addEventListener("click", toggleCurrentFav);
  mpFav.addEventListener("click", toggleCurrentFav);

  async function shareCurrent() {
    if (!currentApp) return;
    LI.trackEvent("share_app", { app_id: currentApp.id });
    const shareData = { title: currentApp.name + " on ListenIt", text: currentApp.tagline, url: shareUrlFor(currentApp) };
    if (navigator.share) {
      try { await navigator.share(shareData); } catch (e) { /* user cancelled */ }
    } else {
      try {
        await navigator.clipboard.writeText(shareData.url);
        showToast("Link copied to clipboard");
      } catch {
        showToast(shareData.url);
      }
    }
  }
  viewerShare.addEventListener("click", shareCurrent);
  document.getElementById("mpShare").addEventListener("click", shareCurrent);

  /* ---------------- Reactions ---------------- */
  const REACTIONS_KEY = "listenit-reactions"; // { [appId]: [key, ...] } — which reactions this browser has already sent
  const viewerReactions = document.getElementById("viewerReactions");
  const reactionBtns = [...viewerReactions.querySelectorAll(".reaction-btn")];

  function getMyReactions(appId) {
    try {
      const all = JSON.parse(localStorage.getItem(REACTIONS_KEY)) || {};
      return all[appId] || [];
    } catch { return []; }
  }
  function addMyReaction(appId, key) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(REACTIONS_KEY)) || {}; } catch { /* ignore */ }
    all[appId] = [...(all[appId] || []), key];
    localStorage.setItem(REACTIONS_KEY, JSON.stringify(all));
  }

  function loadReactions(appId) {
    viewerReactions.classList.remove("hidden");
    const mine = getMyReactions(appId);
    reactionBtns.forEach((btn) => {
      btn.classList.toggle("reacted", mine.includes(btn.dataset.key));
      btn.querySelector(".reaction-count").textContent = "0";
    });
    LI.getReactionCounts(appId).then((counts) => {
      if (!currentApp || currentApp.id !== appId) return; // viewer moved on already
      reactionBtns.forEach((btn) => {
        btn.querySelector(".reaction-count").textContent = String(counts[btn.dataset.key] || 0);
      });
    });
  }

  reactionBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!currentApp || btn.classList.contains("reacted")) return;
      const key = btn.dataset.key;
      const countEl = btn.querySelector(".reaction-count");
      countEl.textContent = String(Number(countEl.textContent || 0) + 1); // optimistic
      btn.classList.add("reacted");
      addMyReaction(currentApp.id, key);
      LI.react(currentApp.id, key);
      LI.trackEvent("react", { app_id: currentApp.id, reaction: key });
    });
  });

  /* ---------------- Ratings ----------------
   * One 5-star rating per app per browser (not per-emoji like reactions —
   * a single running sum+count in Firestore, see firebase-app.mjs). Once
   * cast it's locked (matches the increment-only Firestore rules, which
   * don't allow changing a submitted rating). Before rating, the stars
   * preview the current community average instead of sitting empty.
   */
  let RATINGS = {}; // { [appId]: { sum, count } }, populated by loadRatings()
  function avgRating(id) {
    const r = RATINGS[id];
    return r && r.count > 0 ? r.sum / r.count : 0;
  }
  function ratingCount(id) {
    return (RATINGS[id] && RATINGS[id].count) || 0;
  }

  /* ---------------- IMDb-style weighted ranking ----------------
   * Plain averages let a single 5-star rating outrank an app with 50
   * ratings averaging 4.5 — not what "prioritize by rating" should mean.
   * IMDb's classic fix (a Bayesian average against the site-wide mean):
   *   WR = (v / (v+m)) * R + (m / (v+m)) * C
   * R = the item's own average, v = its vote count, C = the mean rating
   * across the WHOLE site (the "prior" a low-vote item gets pulled toward),
   * m = how many votes it takes before an item's own average starts to
   * dominate C. IMDb uses a huge m (~25,000) at their scale; this is a
   * small hobby directory where ratings will be sparse, so a small m makes
   * an app's own rating matter fast while still damping single-vote flukes.
   *
   * Used at three levels, per the brief:
   *  - appWeightedScore(id): that app's own sum/count only — ranks apps
   *    within a category, and picks a category's Mix winner.
   *  - categoryWeightedScore(cat): every app in the category pooled into
   *    one sum/count — ranks which category SECTION shows first in "All".
   * Both share the same GLOBAL_RATING_MEAN (C) and IMDB_M — C is just "the
   * site's overall baseline", the same prior regardless of what's being
   * scored.
   */
  const IMDB_M = 5;
  let GLOBAL_RATING_MEAN = 0; // C — recomputed whenever RATINGS changes
  function computeGlobalRatingMean() {
    let totalSum = 0, totalCount = 0;
    Object.values(RATINGS).forEach((r) => {
      totalSum += r.sum || 0;
      totalCount += r.count || 0;
    });
    return totalCount > 0 ? totalSum / totalCount : 0;
  }
  function weightedRating(sum, count) {
    if (count === 0) return GLOBAL_RATING_MEAN;
    const R = sum / count;
    return (count / (count + IMDB_M)) * R + (IMDB_M / (count + IMDB_M)) * GLOBAL_RATING_MEAN;
  }
  function appWeightedScore(id) {
    const r = RATINGS[id];
    return weightedRating(r ? r.sum || 0 : 0, r ? r.count || 0 : 0);
  }
  function categoryWeightedScore(category) {
    let sum = 0, count = 0;
    appsList.forEach((a) => {
      if (a.category !== category) return;
      const r = RATINGS[a.id];
      if (r) { sum += r.sum || 0; count += r.count || 0; }
    });
    return weightedRating(sum, count);
  }

  function loadRatings() {
    LI.getAllRatings()
      .then((data) => {
        if (data && Object.keys(data).length) {
          RATINGS = data;
          GLOBAL_RATING_MEAN = computeGlobalRatingMean();
          invalidateMix();
          renderGrid();
        }
      })
      .catch(() => {});
  }

  const MY_RATING_KEY = "listenit-ratings"; // { [appId]: stars } — this browser's own submitted ratings
  function getMyRating(appId) {
    try {
      const all = JSON.parse(localStorage.getItem(MY_RATING_KEY)) || {};
      return all[appId] || 0;
    } catch { return 0; }
  }
  function setMyRating(appId, stars) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(MY_RATING_KEY)) || {}; } catch { /* ignore */ }
    all[appId] = stars;
    localStorage.setItem(MY_RATING_KEY, JSON.stringify(all));
  }

  const viewerRating = document.getElementById("viewerRating");
  const ratingStars = [...viewerRating.querySelectorAll(".rating-star")];
  const viewerRatingAvg = document.getElementById("viewerRatingAvg");

  function fillStars(value) {
    ratingStars.forEach((btn) => btn.classList.toggle("filled", Number(btn.dataset.star) <= value));
  }

  function loadRating(appId) {
    viewerRating.classList.remove("hidden");
    const mine = getMyRating(appId);
    if (mine > 0) {
      viewerRating.classList.add("rated");
      fillStars(mine);
      viewerRatingAvg.textContent = "You: " + mine + "★";
    } else {
      viewerRating.classList.remove("rated");
      const avg = avgRating(appId);
      const count = ratingCount(appId);
      fillStars(Math.round(avg));
      viewerRatingAvg.textContent = count > 0 ? avg.toFixed(1) + " (" + count + ")" : "Rate it";
    }
  }

  ratingStars.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!currentApp || viewerRating.classList.contains("rated")) return;
      const stars = Number(btn.dataset.star);
      viewerRating.classList.add("rated");
      fillStars(stars);
      viewerRatingAvg.textContent = "You: " + stars + "★";
      setMyRating(currentApp.id, stars);
      // Optimistic local update so sort/Mix/card badges reflect it immediately
      // rather than waiting on a full refetch of the ratings collection.
      const prev = RATINGS[currentApp.id] || { sum: 0, count: 0 };
      RATINGS[currentApp.id] = { sum: prev.sum + stars, count: prev.count + 1 };
      GLOBAL_RATING_MEAN = computeGlobalRatingMean();
      LI.rate(currentApp.id, stars);
      LI.trackEvent("rate", { app_id: currentApp.id, stars });
    });
  });

  /* ---------------- Live user count ---------------- */
  const liveUsersEl = document.getElementById("liveUsers");
  const liveUsersCountEl = document.getElementById("liveUsersCount");
  let latestLiveUserCount = 0;
  function startLiveUserCount() {
    LI.subscribeLiveUsers((count) => {
      latestLiveUserCount = count || 0;
      document.getElementById("heroTuned").textContent = count > 0 ? `${count} tuned in` : "Live now";
      document.getElementById("viewerListeners").textContent = count > 0 ? `${count} tuned in` : "Live";
      document.getElementById("chatterCount").textContent = count > 0 ? `${count} listening` : "Live chat";
      document.getElementById("ticketLive").textContent = count > 0 ? `${count} tuned in` : "Live";
      if (!count || count < 1) { liveUsersEl.classList.add("hidden"); return; }
      liveUsersCountEl.textContent = count === 1 ? "1 listener tuned in now" : `${count} listeners tuned in now`;
      liveUsersEl.classList.remove("hidden");
      emit("listeners", count);
    });
  }

  /* ---------------- Feedback & feature-request board ----------------
   * A public board (Firestore `featureRequests` + a singleton `siteRating/
   * overall` doc) — anyone can rate the site, post an idea, or upvote/
   * downvote one someone else posted. Loaded lazily when the modal opens
   * rather than on every page load, since — unlike ratings/reactions —
   * nothing on the homepage depends on this data. Same "no take-backs"
   * philosophy as app ratings: once you vote up or down on a request, or
   * rate the site, that choice is locked in (see firestore.rules) — the
   * localStorage checks below are what surface that in the UI, not what
   * enforces it.
   */
  const feedbackModal = document.getElementById("feedbackModal");
  const feedbackBackdrop = document.getElementById("feedbackBackdrop");
  const feedbackClose = document.getElementById("feedbackClose");
  const feedbackForm = document.getElementById("feedbackForm");
  const ffTitle = document.getElementById("ffTitle");
  const ffDescription = document.getElementById("ffDescription");
  const ffName = document.getElementById("ffName");
  const feedbackList = document.getElementById("feedbackList");
  const siteRatingStarsEl = document.getElementById("siteRatingStars");
  const siteRatingStars = [...siteRatingStarsEl.querySelectorAll(".site-rating-star")];
  const siteRatingAvgEl = document.getElementById("siteRatingAvg");

  const FEEDBACK_POST_COOLDOWN_MS = 30000;
  const STATUS_LABELS = { planned: "🚧 Planned", shipped: "✅ Shipped", declined: "Declined" };

  function myFeedbackVotes() {
    try { return JSON.parse(localStorage.getItem("listenit_fr_votes")) || {}; } catch { return {}; }
  }
  function setMyFeedbackVote(id, direction) {
    const all = myFeedbackVotes();
    all[id] = direction;
    localStorage.setItem("listenit_fr_votes", JSON.stringify(all));
  }

  function fillSiteRatingStars(value) {
    siteRatingStars.forEach((btn) => btn.classList.toggle("filled", Number(btn.dataset.star) <= value));
  }

  async function loadSiteRating() {
    const mine = Number(localStorage.getItem("listenit_site_rating") || 0);
    if (mine > 0) {
      siteRatingStarsEl.classList.add("rated");
      fillSiteRatingStars(mine);
      siteRatingAvgEl.textContent = "You: " + mine + "★";
      return;
    }
    siteRatingStarsEl.classList.remove("rated");
    const { sum = 0, count = 0 } = await LI.getSiteRating();
    fillSiteRatingStars(count > 0 ? Math.round(sum / count) : 0);
    siteRatingAvgEl.textContent = count > 0 ? (sum / count).toFixed(1) + " (" + count + ")" : "Rate it";
  }

  siteRatingStars.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (siteRatingStarsEl.classList.contains("rated")) return;
      const stars = Number(btn.dataset.star);
      siteRatingStarsEl.classList.add("rated");
      fillSiteRatingStars(stars);
      siteRatingAvgEl.textContent = "You: " + stars + "★";
      localStorage.setItem("listenit_site_rating", String(stars));
      LI.rateSite(stars);
      LI.trackEvent("rate_site", { stars });
    });
  });

  function timeAgo(ms) {
    const diff = Date.now() - ms;
    const min = Math.floor(diff / 60000);
    if (min < 1) return "just now";
    if (min < 60) return min + "m ago";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + "h ago";
    return Math.floor(hr / 24) + "d ago";
  }

  function renderFeedbackList(items) {
    feedbackList.innerHTML = "";
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "feedback-empty";
      empty.textContent = "No ideas posted yet — be the first.";
      feedbackList.appendChild(empty);
      return;
    }

    const votes = myFeedbackVotes();
    const sorted = [...items].sort((a, b) => {
      const scoreDiff = ((b.upvotes || 0) - (b.downvotes || 0)) - ((a.upvotes || 0) - (a.downvotes || 0));
      if (scoreDiff !== 0) return scoreDiff;
      return (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
    });

    sorted.forEach((item) => {
      const el = document.createElement("div");
      el.className = "feedback-item";

      const votesCol = document.createElement("div");
      votesCol.className = "feedback-votes";
      const myVote = votes[item.id];

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "feedback-vote-btn feedback-vote-up";
      upBtn.textContent = "▲";
      upBtn.setAttribute("aria-label", "Upvote");
      if (myVote) upBtn.disabled = true;
      if (myVote === "up") upBtn.classList.add("voted");

      const score = document.createElement("span");
      score.className = "feedback-score";
      score.textContent = String((item.upvotes || 0) - (item.downvotes || 0));

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "feedback-vote-btn feedback-vote-down";
      downBtn.textContent = "▼";
      downBtn.setAttribute("aria-label", "Downvote");
      if (myVote) downBtn.disabled = true;
      if (myVote === "down") downBtn.classList.add("voted");

      [upBtn, downBtn].forEach((btn) => {
        btn.addEventListener("click", () => {
          if (myFeedbackVotes()[item.id]) return; // one vote per browser, no take-backs — see rules
          const direction = btn === upBtn ? "up" : "down";
          setMyFeedbackVote(item.id, direction);
          if (direction === "up") item.upvotes = (item.upvotes || 0) + 1;
          else item.downvotes = (item.downvotes || 0) + 1;
          LI.voteFeedback(item.id, direction);
          LI.trackEvent("vote_feedback", { id: item.id, direction });
          renderFeedbackList(items); // re-render from the same in-memory list, optimistically updated
        });
      });

      votesCol.append(upBtn, score, downBtn);

      const body = document.createElement("div");
      body.className = "feedback-body";

      const title = document.createElement("p");
      title.className = "feedback-item-title";
      title.textContent = item.title || "";
      body.appendChild(title);

      if (item.description) {
        const desc = document.createElement("p");
        desc.className = "feedback-item-desc";
        desc.textContent = item.description;
        body.appendChild(desc);
      }

      const meta = document.createElement("p");
      meta.className = "feedback-item-meta";
      const authorSpan = document.createElement("span");
      authorSpan.textContent = "— " + (item.authorName || "Anon") +
        (item.createdAt?.seconds ? " · " + timeAgo(item.createdAt.seconds * 1000) : "");
      meta.appendChild(authorSpan);
      if (item.status && item.status !== "open") {
        const badge = document.createElement("span");
        badge.className = "feedback-status-badge status-" + item.status;
        badge.textContent = STATUS_LABELS[item.status] || item.status;
        meta.appendChild(badge);
      }
      body.appendChild(meta);

      el.append(votesCol, body);
      feedbackList.appendChild(el);
    });
  }

  async function loadFeedbackList() {
    feedbackList.innerHTML = '<p class="feedback-empty">Loading…</p>';
    const items = await LI.getFeedback();
    renderFeedbackList(items);
  }

  function openFeedbackModal() {
    feedbackModal.classList.remove("hidden");
    lockBodyScroll();
    loadSiteRating();
    loadFeedbackList();
    feedbackHeaderBtn.classList.remove("has-unread");
    localStorage.setItem("listenit_feedback_seen", "1");
    LI.trackEvent("feedback_modal_open", {});
  }
  function closeFeedbackModal() {
    feedbackModal.classList.add("hidden");
    unlockBodyScroll();
  }
  // Footer link is the low-key entry point; the header button (sticky —
  // visible at any scroll position, unlike the footer) is the one meant to
  // actually get noticed, so it carries a one-time attention dot until
  // someone opens the modal for the first time from either place.
  const feedbackHeaderBtn = document.getElementById("feedbackHeaderBtn");
  if (!localStorage.getItem("listenit_feedback_seen")) feedbackHeaderBtn.classList.add("has-unread");
  feedbackHeaderBtn.addEventListener("click", openFeedbackModal);
  document.getElementById("footerFeedbackBtn").addEventListener("click", openFeedbackModal);
  feedbackClose.addEventListener("click", closeFeedbackModal);
  feedbackBackdrop.addEventListener("click", closeFeedbackModal);

  feedbackForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = ffTitle.value.trim();
    if (!title) return;
    const last = Number(localStorage.getItem("listenit_last_feedback_post") || 0);
    const left = FEEDBACK_POST_COOLDOWN_MS - (Date.now() - last);
    if (left > 0) { showToast(`Give it ${Math.ceil(left / 1000)}s before posting another idea`); return; }
    localStorage.setItem("listenit_last_feedback_post", String(Date.now()));
    const description = ffDescription.value.trim();
    const name = ffName.value.trim();
    const id = await LI.submitFeedback(title, description, name);
    if (!id) { showToast("Couldn't post that — try again in a bit"); return; }
    ffTitle.value = "";
    ffDescription.value = "";
    LI.trackEvent("submit_feedback", {});
    showToast("💡 Idea posted — thanks!");
    loadFeedbackList();
  });

  /* ---------------- Radio chatter (live chat) ----------------
   * Floating, self-expiring public messages (Realtime Database — see
   * js/firebase-app.mjs and database.rules.json). The same stream feeds two
   * views: the chatter list in the player's side panel, and the bullet
   * comments that drift across the stage (js/bullets.js listens for the
   * "chat:new" event below).
   *
   * Every user string is written via textContent, never innerHTML, so a
   * message can't inject markup.
   */
  const chatterFeed = document.getElementById("chatterFeed");
  const chatterForm = document.getElementById("chatterForm");
  const chatterText = document.getElementById("chatterText");
  const chatterNameInput = document.getElementById("chatterName");
  const chatterSoundBtn = document.getElementById("chatterSound");
  const cloudModal = document.getElementById("cloudModal");
  const cloudBackdrop = document.getElementById("cloudBackdrop");
  const cloudModalClose = document.getElementById("cloudModalClose");
  const cloudModalOriginal = document.getElementById("cloudModalOriginal");
  const cloudModalReplies = document.getElementById("cloudModalReplies");
  const cloudReplyForm = document.getElementById("cloudReplyForm");
  const cloudReplyText = document.getElementById("cloudReplyText");

  const CHAT_MAX_RENDERED = 30;
  const CLOUD_POST_COOLDOWN_MS = 15000;
  const CLOUD_REPLY_COOLDOWN_MS = 8000;
  let clouds = {};
  let cloudRenderTimer = null;
  let activeCloudId = null;
  let cloudSkyFirstLoad = true;
  let lastLocalCloudActionAt = 0;
  let chatConnected = false;

  chatterNameInput.value = localStorage.getItem("listenit_cloud_name") || "";
  chatterNameInput.addEventListener("change", () => myCloudName());

  /* ---------------- Notification chime ----------------
   * A tiny synthesized bell (Web Audio, no audio file) plays when a new
   * message arrives — not on the initial snapshot and not for your own
   * just-sent message. Browsers block audio before any user gesture, so the
   * context is created/resumed lazily on first interaction.
   */
  let cloudSoundEnabled = localStorage.getItem("listenit_cloud_sound") !== "off";
  let audioCtx = null;
  function ensureAudioCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  ["click", "touchend", "keydown"].forEach((evt) => document.addEventListener(evt, ensureAudioCtx));

  function playTone(notes) {
    const ctx = ensureAudioCtx();
    if (!ctx || ctx.state !== "running") return;
    const t0 = ctx.currentTime;
    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + start);
      gain.gain.linearRampToValueAtTime(0.15, t0 + start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.03);
    });
  }
  function playCloudChime() {
    if (cloudSoundEnabled) playTone([{ freq: 880, start: 0, dur: 0.14 }, { freq: 1318.5, start: 0.09, dur: 0.2 }]);
  }
  function playReplyChime() {
    if (cloudSoundEnabled) playTone([{ freq: 1046.5, start: 0, dur: 0.13 }]);
  }
  function setCloudSoundEnabled(on) {
    cloudSoundEnabled = on;
    localStorage.setItem("listenit_cloud_sound", on ? "on" : "off");
    chatterSoundBtn.textContent = on ? "🔔" : "🔕";
    chatterSoundBtn.setAttribute("aria-label", on ? "Mute chat sounds" : "Unmute chat sounds");
    chatterSoundBtn.title = on ? "Mute chat sounds" : "Unmute chat sounds";
  }
  setCloudSoundEnabled(cloudSoundEnabled);
  chatterSoundBtn.addEventListener("click", () => setCloudSoundEnabled(!cloudSoundEnabled));

  function myCloudName() {
    const name = chatterNameInput.value.trim().slice(0, 24) || "Anon";
    localStorage.setItem("listenit_cloud_name", name);
    return name;
  }

  function cloudCooldownLeft(key, ms) {
    const last = Number(localStorage.getItem(key) || 0);
    return Math.max(0, ms - (Date.now() - last));
  }

  // Playful, stable per-name flavour: a "seat" and avatar colour derived from
  // the name, and a Night Owl badge for anyone posting between 10pm and 5am.
  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function seatFor(name) {
    const h = hashStr(name || "Anon");
    return String((h % 40) + 1).padStart(2, "0") + "ABCD"[(h >>> 3) % 4];
  }
  const AVATAR_TINTS = [["#ede0ff", "#630ed4"], ["#ffd9e4", "#b4136d"], ["#ffe0cd", "#7d3d00"], ["#d6f5e8", "#0b7a55"], ["#e1e8fd", "#2a3f8f"]];
  function initialsOf(name) {
    const parts = String(name || "Anon").trim().split(/\s+/);
    return ((parts[0] || "?")[0] + (parts[1] ? parts[1][0] : (parts[0][1] || ""))).toUpperCase();
  }
  function clockOf(ms) {
    return new Date(ms || Date.now()).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
  }
  function isNightOwl(ms) {
    const h = new Date(ms || Date.now()).getHours();
    return h >= 22 || h < 5;
  }

  function activeClouds() {
    const now = Date.now();
    return Object.values(clouds).filter((c) => c.expiresAt > now);
  }

  function renderChatter() {
    const active = activeClouds()
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .slice(-CHAT_MAX_RENDERED);

    const nearBottom = chatterFeed.scrollHeight - chatterFeed.scrollTop - chatterFeed.clientHeight < 60;
    chatterFeed.innerHTML = "";
    if (!active.length) {
      const empty = document.createElement("p");
      empty.className = "chatter-empty";
      empty.textContent = chatConnected ? "Quiet in the cabin — float the first bullet below." : "Connecting to the cabin…";
      chatterFeed.appendChild(empty);
      return;
    }

    active.forEach((c) => {
      const tint = AVATAR_TINTS[hashStr(c.name || "Anon") % AVATAR_TINTS.length];
      const el = document.createElement("button");
      el.type = "button";
      el.className = "chat-msg";
      if (c.expiresAt - Date.now() < 20000) el.classList.add("fading");

      const av = document.createElement("span");
      av.className = "chat-avatar";
      av.textContent = initialsOf(c.name);
      av.style.background = tint[0];
      av.style.color = tint[1];

      const body = document.createElement("span");
      body.className = "chat-body";

      const head = document.createElement("span");
      head.className = "chat-head";
      const nm = document.createElement("strong");
      nm.textContent = c.name || "Anon";
      const seat = document.createElement("span");
      seat.className = "chat-badge";
      seat.textContent = "Seat " + seatFor(c.name);
      head.append(nm, seat);
      if (isNightOwl(c.createdAt)) {
        const owl = document.createElement("span");
        owl.className = "chat-badge chat-badge-owl";
        owl.textContent = "Night Owl";
        head.appendChild(owl);
      }
      const time = document.createElement("time");
      time.className = "chat-time";
      time.textContent = clockOf(c.createdAt);
      head.appendChild(time);

      const text = document.createElement("span");
      text.className = "chat-text";
      text.textContent = c.text || "";
      body.append(head, text);

      if (c.replyCount > 0) {
        const replies = document.createElement("span");
        replies.className = "chat-replies";
        replies.textContent = `${c.replyCount} ${c.replyCount === 1 ? "reply" : "replies"}`;
        body.appendChild(replies);
      }

      el.append(av, body);
      el.addEventListener("click", () => openCloudModal(c.id));
      chatterFeed.appendChild(el);
    });
    if (nearBottom) chatterFeed.scrollTop = chatterFeed.scrollHeight;
  }

  function renderCloudReplies(c) {
    cloudModalReplies.innerHTML = "";
    const replies = Object.values(c.replies || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    replies.forEach((r) => {
      const item = document.createElement("div");
      item.className = "cloud-reply-item";
      const nameSpan = document.createElement("strong");
      nameSpan.textContent = (r.name || "Anon") + ": ";
      item.appendChild(nameSpan);
      item.appendChild(document.createTextNode(r.text || ""));
      cloudModalReplies.appendChild(item);
    });
  }

  function openCloudModal(id) {
    const c = clouds[id];
    if (!c) return;
    activeCloudId = id;

    cloudModalOriginal.innerHTML = "";
    const nameSpan = document.createElement("strong");
    nameSpan.textContent = (c.name || "Anon") + ": ";
    cloudModalOriginal.appendChild(nameSpan);
    cloudModalOriginal.appendChild(document.createTextNode(c.text || ""));
    renderCloudReplies(c);

    cloudModal.classList.remove("hidden");
    lockBodyScroll();
    cloudReplyText.value = "";
    cloudReplyText.focus();
  }

  function closeCloudModal() {
    if (cloudModal.classList.contains("hidden")) return;
    cloudModal.classList.add("hidden");
    unlockBodyScroll();
    activeCloudId = null;
  }
  cloudModalClose.addEventListener("click", closeCloudModal);
  cloudBackdrop.addEventListener("click", closeCloudModal);

  // One path for everything that posts to the chat: the composer, the
  // ambient-reaction buttons, and the "Float message" shortcut.
  async function postChat(text, opts = {}) {
    text = String(text || "").trim();
    if (!text) return false;
    const left = cloudCooldownLeft("listenit_last_cloud_post", CLOUD_POST_COOLDOWN_MS);
    if (left > 0) {
      if (!opts.quiet) showToast(`Give it ${Math.ceil(left / 1000)}s before floating another one`);
      return false;
    }
    localStorage.setItem("listenit_last_cloud_post", String(Date.now()));
    lastLocalCloudActionAt = Date.now();
    const id = await LI.postCloud(myCloudName(), text);
    if (!id) {
      if (!opts.quiet) showToast("Couldn't send that — try again in a bit");
      return false;
    }
    LI.trackEvent("post_cloud", {});
    return true;
  }

  chatterForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = chatterText.value.trim();
    if (!text) return;
    chatterText.value = "";
    const ok = await postChat(text);
    if (!ok) chatterText.value = text; // keep what they typed if it didn't go through
  });
  document.getElementById("floatBtn").addEventListener("click", () => {
    document.getElementById("chatterCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
    chatterText.focus({ preventScroll: true });
  });

  // Ambient reactions: always play locally; also drop a line into the chat
  // (skipped quietly if you're inside the post cooldown).
  const SFX_LINES = { honk: "🎺 Honk honk!", chai: "☕ Chai break?", rain: "🌧️ Add some rain…", vibe: "🎧 Immaculate vibes" };
  document.querySelectorAll(".sfx-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.dataset.sfx;
      if (window.ListenItAudio) window.ListenItAudio.sfx(type);
      emit("sfx:local", type);
      postChat(SFX_LINES[type], { quiet: true });
      LI.trackEvent("chat_sfx", { type });
    });
  });

  cloudReplyForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeCloudId) return;
    const text = cloudReplyText.value.trim();
    if (!text) return;
    const left = cloudCooldownLeft("listenit_last_cloud_reply", CLOUD_REPLY_COOLDOWN_MS);
    if (left > 0) { showToast(`Give it ${Math.ceil(left / 1000)}s before replying again`); return; }
    localStorage.setItem("listenit_last_cloud_reply", String(Date.now()));
    cloudReplyText.value = "";
    lastLocalCloudActionAt = Date.now();
    const ok = await LI.replyToCloud(activeCloudId, myCloudName(), text);
    if (!ok) showToast("Couldn't send that reply — try again in a bit");
    else LI.trackEvent("reply_cloud", {});
  });

  function startChat() {
    LI.subscribeClouds((list) => {
      chatConnected = true;
      // Diff against the previous snapshot to decide whether to chime —
      // skip on the very first snapshot (that's every pre-existing message
      // at once, not "new" arrivals) and skip right after our own post.
      const isFirstLoad = cloudSkyFirstLoad;
      cloudSkyFirstLoad = false;
      const echoingOwnAction = Date.now() - lastLocalCloudActionAt < 4000;
      let heardNewReply = false;
      const fresh = [];
      if (!isFirstLoad) {
        list.forEach((c) => {
          const prev = clouds[c.id];
          if (!prev) fresh.push(c);
          else if ((c.replyCount || 0) > (prev.replyCount || 0)) heardNewReply = true;
        });
      }

      clouds = {};
      list.forEach((c) => { clouds[c.id] = c; });
      renderChatter();
      if (activeCloudId && clouds[activeCloudId]) renderCloudReplies(clouds[activeCloudId]);
      else if (activeCloudId && !clouds[activeCloudId]) closeCloudModal(); // vanished (expired/pruned) while open
      if (!cloudRenderTimer) cloudRenderTimer = setInterval(renderChatter, 5000);

      fresh.forEach((c) => emit("chat:new", c));
      if (fresh.length && !echoingOwnAction) playCloudChime();
      else if (heardNewReply && !echoingOwnAction) playReplyChime();
    });
    // If the realtime connection never answers, say so rather than spin forever.
    setTimeout(() => {
      if (!chatConnected) {
        chatterFeed.innerHTML = "";
        const p = document.createElement("p");
        p.className = "chatter-empty";
        p.textContent = "Chat is offline right now.";
        chatterFeed.appendChild(p);
      }
    }, 8000);
  }

  function recentChat(n) {
    return activeClouds().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).slice(-n);
  }

  // Surface for the other player modules (bullets.js, ticket.js).
  window.ListenItCore = {
    on, emit, esc, safeUrl,
    LI,
    showToast,
    getApp,
    getCurrentApp: () => currentApp,
    getApps: () => appsList,
    isViewerVisible: viewerVisible,
    openViewer,
    stationNo,
    shareUrlFor,
    myName: myCloudName,
    postChat,
    recentChat,
    getListeners: () => latestLiveUserCount,
    lockBodyScroll,
    unlockBodyScroll,
    playTone
  };

  window.addEventListener("listenit-firebase-ready", (e) => {
    if (!e.detail || !e.detail.ok) {
      if (!chatConnected) renderChatter();
      return;
    }
    loadFirebaseApps();
    loadTrending();
    loadRatings();
    startLiveUserCount();
    startChat();
  });

  window.addEventListener("popstate", () => {
    const params = new URLSearchParams(location.search);
    const appId = params.get("app");
    if (appId && getApp(appId)) {
      openViewer(appId, false);
    } else if (currentApp && viewerVisible()) {
      minimizeViewer(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    // Innermost thing first — one Escape shouldn't also tear down what's
    // underneath it. (The ticket modal and bullet-style panel handle their
    // own Escape and stop it here by marking the event.)
    if (e.defaultPrevented) return;
    if (!cloudModal.classList.contains("hidden")) { closeCloudModal(); return; }
    if (!feedbackModal.classList.contains("hidden")) { closeFeedbackModal(); return; }
    if (timerPanel.classList.contains("open")) { closeTimerPanel(); return; }
    if (viewerVisible()) minimizeViewer();
  });

  /* ---------------- Install prompt ---------------- */
  const installBtn = document.getElementById("installBtn"); // small header button
  const installBanner = document.getElementById("installBanner"); // prominent bottom banner
  const installBannerSub = document.getElementById("installBannerSub");
  const installBannerAction = document.getElementById("installBannerAction");
  const BANNER_DISMISSED_KEY = "listenit-install-banner-dismissed";
  let deferredPrompt = null;

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function hideInstallUI() {
    installBtn.classList.add("hidden");
    installBanner.classList.add("hidden");
  }

  function dismissBanner() {
    installBanner.classList.add("hidden");
    localStorage.setItem(BANNER_DISMISSED_KEY, "1");
  }

  async function triggerInstall() {
    if (!deferredPrompt) return;
    LI.trackEvent("install_prompt_click");
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    hideInstallUI();
  }

  installBtn.addEventListener("click", triggerInstall);
  installBannerAction.addEventListener("click", triggerInstall);
  document.getElementById("installBannerClose").addEventListener("click", dismissBanner);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.classList.remove("hidden");
    if (isStandalone() || localStorage.getItem(BANNER_DISMISSED_KEY)) return;
    installBannerSub.textContent = "Add it to your home screen for one-tap access, even offline.";
    installBannerAction.classList.remove("hidden");
    setTimeout(() => installBanner.classList.remove("hidden"), 1500);
  });

  window.addEventListener("appinstalled", () => {
    hideInstallUI();
    showToast("ListenIt installed 🎉");
    LI.trackEvent("app_installed");
  });

  // iOS has no beforeinstallprompt API — show the same banner with
  // instructions instead of an Install button.
  if (isIOS() && !isStandalone() && !localStorage.getItem(BANNER_DISMISSED_KEY)) {
    installBannerSub.innerHTML = 'Tap <strong>Share</strong> <svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="vertical-align:-2px"><path d="M12 16V4M8 8l4-4 4 4M5 13v6a1 1 0 001 1h12a1 1 0 001-1v-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> then <strong>Add to Home Screen</strong>.';
    setTimeout(() => installBanner.classList.remove("hidden"), 1500);
  }

  /* ---------------- Service worker ---------------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("service-worker.js").catch(() => {});
    });
  }

  /* ---------------- Init ---------------- */
  renderChips();
  renderRadar();
  renderGrid();
  loadStatus();
  syncTabs();

  const initialParams = new URLSearchParams(location.search);
  const initialApp = initialParams.get("app");
  if (initialApp && getApp(initialApp)) {
    openViewer(initialApp, false);
  }
  // Arriving from another page's header buttons.
  if (initialParams.get("feedback") === "1") openFeedbackModal();
  if (initialParams.get("focus") === "1") openTimerPanel();
  if (initialParams.has("feedback") || initialParams.has("focus")) {
    initialParams.delete("feedback"); initialParams.delete("focus");
    const qs = initialParams.toString();
    history.replaceState({}, "", location.pathname + (qs ? "?" + qs : ""));
  }
})();
