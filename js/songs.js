/**
 * Community songs on the homepage: the "Made a song?" banner + submit
 * modal, and the strip of approved songs. Submissions land in the
 * `songRequests` Firestore collection (create-only from the browser, see
 * firestore.rules); nothing appears publicly until the site owner approves
 * it from admin.html, which copies it into `songs`.
 */
(function () {
  "use strict";

  const LI = window.ListenIt || { trackEvent() {}, async getSongs() { return []; }, async submitSongRequest() { return null; } };
  const COOLDOWN_KEY = "listenit_last_song_submit";
  const COOLDOWN_MS = 60000;

  function platformOf(url) {
    let host = "";
    try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch (e) { return "Link"; }
    if (host === "youtu.be" || host.endsWith("youtube.com")) return "YouTube";
    if (host.endsWith("spotify.com")) return "Spotify";
    if (host.endsWith("soundcloud.com")) return "SoundCloud";
    if (host.endsWith("jiosaavn.com")) return "JioSaavn";
    if (host.endsWith("gaana.com")) return "Gaana";
    if (host.endsWith("instagram.com")) return "Instagram";
    if (host.endsWith("wynk.in") || host.endsWith("wynkmusic.co")) return "Wynk";
    return "Link";
  }
  function youtubeId(url) {
    try {
      const u = new URL(url);
      if (u.hostname === "youtu.be") return u.pathname.slice(1);
      if (u.hostname.endsWith("youtube.com")) return u.searchParams.get("v") || (u.pathname.match(/\/(?:embed|shorts)\/([\w-]{6,})/) || [])[1] || null;
    } catch (e) { /* not a URL */ }
    return null;
  }

  function toast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add("hidden"), 2600);
  }

  /* ---------------- Modal ---------------- */
  const modal = document.getElementById("songModal");
  const form = document.getElementById("songForm");
  const thanks = document.getElementById("songThanks");
  let lockedY = 0;
  function openModal(e) {
    if (e) e.preventDefault();
    thanks.classList.add("hidden");
    form.classList.remove("hidden");
    modal.classList.remove("hidden");
    lockedY = window.scrollY;
    document.body.style.cssText += `position:fixed;top:${-lockedY}px;left:0;right:0;overflow:hidden;`;
    document.getElementById("sTitle").focus();
    LI.trackEvent("song_form_open", {});
  }
  function closeModal() {
    modal.classList.add("hidden");
    document.body.style.position = document.body.style.top = document.body.style.left = document.body.style.right = document.body.style.overflow = "";
    window.scrollTo(0, lockedY);
  }
  document.getElementById("songBanner").addEventListener("click", openModal);
  document.getElementById("songsAddBtn").addEventListener("click", openModal);
  document.getElementById("songClose").addEventListener("click", closeModal);
  document.getElementById("songBackdrop").addEventListener("click", closeModal);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal(); });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    if (btn.disabled) return;
    const left = COOLDOWN_MS - (Date.now() - Number(localStorage.getItem(COOLDOWN_KEY) || 0));
    if (left > 0) { toast(`One song at a time — try again in ${Math.ceil(left / 1000)}s`); return; }
    const url = document.getElementById("sUrl").value.trim();
    if (!/^https:\/\/.+/i.test(url)) { toast("The song link needs to start with https://"); return; }

    btn.disabled = true;
    btn.textContent = "Sending…";
    const id = await LI.submitSongRequest({
      title: document.getElementById("sTitle").value,
      artist: document.getElementById("sArtist").value,
      url,
      note: document.getElementById("sNote").value
    });
    btn.disabled = false;
    btn.textContent = "Send for review";
    if (!id) { toast("Couldn't send that — check your connection and try again"); return; }

    localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    LI.trackEvent("submit_song", { platform: platformOf(url) });
    form.reset();
    form.classList.add("hidden");
    thanks.classList.remove("hidden");
  });

  /* ---------------- Live songs strip ---------------- */
  function renderSongs(songs) {
    const section = document.getElementById("songsSection");
    const list = document.getElementById("songsList");
    list.innerHTML = "";
    if (!songs.length) { section.classList.add("hidden"); return; }
    songs
      .sort((a, b) => ((b.approvedAt && b.approvedAt.seconds) || 0) - ((a.approvedAt && a.approvedAt.seconds) || 0))
      .forEach((s) => {
        const card = document.createElement("a");
        card.className = "song-card";
        card.href = s.url;
        card.target = "_blank";
        card.rel = "noopener noreferrer";

        const thumb = document.createElement("div");
        thumb.className = "song-thumb";
        const yt = youtubeId(s.url);
        if (yt) thumb.style.backgroundImage = `url(https://i.ytimg.com/vi/${encodeURIComponent(yt)}/mqdefault.jpg)`;
        else thumb.textContent = "🎵";
        card.appendChild(thumb);

        const info = document.createElement("div");
        info.className = "song-info";
        const title = document.createElement("span"); title.className = "song-title"; title.textContent = s.title;
        const artist = document.createElement("span"); artist.className = "song-artist"; artist.textContent = s.artist;
        const plat = document.createElement("span"); plat.className = "song-platform"; plat.textContent = "▶ " + platformOf(s.url);
        info.append(title, artist, plat);
        card.appendChild(info);
        list.appendChild(card);
      });
    section.classList.remove("hidden");
  }

  window.addEventListener("listenit-firebase-ready", async (e) => {
    if (!e.detail || !e.detail.ok) return;
    renderSongs(await LI.getSongs());
  });
})();
