/**
 * Community songs — the homepage strip and the Community Songs page.
 *
 * Songs are approved by the site owner in admin.html, which copies a
 * submission from `songRequests` into `songs` (public read). Audio is always
 * a Google Drive file the submitter shared as "Anyone with the link": the
 * player streams it straight from Drive, falling back to Drive's own preview
 * player if the browser can't stream it directly.
 */
(function () {
  "use strict";

  const U = window.LIUtil;
  const LI = window.ListenIt || { trackEvent() {}, async getSongs() { return []; } };
  const isSongsPage = !!document.getElementById("songsGrid");
  const homeList = document.getElementById("songsList");
  if (!isSongsPage && !homeList) return;

  let songs = [];

  function sortSongs(list) {
    return list.slice().sort((a, b) => ((b.approvedAt && b.approvedAt.seconds) || 0) - ((a.approvedAt && a.approvedAt.seconds) || 0));
  }

  function coverEl(s, cls) {
    const el = document.createElement("div");
    el.className = cls;
    const url = U.safeUrl(s.coverUrl);
    if (url) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.src = url;
      img.addEventListener("error", () => { img.remove(); el.classList.add("no-art"); el.textContent = "♪"; });
      el.appendChild(img);
    } else {
      el.classList.add("no-art");
      el.textContent = "♪";
    }
    return el;
  }

  /* ---------------- Homepage strip ---------------- */
  function renderHome() {
    homeList.innerHTML = "";
    if (!songs.length) {
      const empty = document.createElement("div");
      empty.className = "empty-card empty-card-inline";
      const p = document.createElement("p");
      p.textContent = "No community loops yet — be the first to drop one.";
      const a = document.createElement("a");
      a.href = "songs-submit.html"; a.className = "btn btn-soft"; a.textContent = "Submit a loop";
      empty.append(p, a);
      homeList.appendChild(empty);
      return;
    }
    sortSongs(songs).slice(0, 3).forEach((s) => {
      const card = document.createElement("a");
      card.className = "song-row";
      card.href = "songs.html?play=" + encodeURIComponent(s.id);
      card.appendChild(coverEl(s, "song-cover"));
      const info = document.createElement("span");
      info.className = "song-row-info";
      const t = document.createElement("strong"); t.textContent = s.title;
      const meta = document.createElement("span");
      meta.className = "song-row-meta";
      meta.append(document.createTextNode(s.artist + " · "));
      const src = document.createElement("em"); src.textContent = "Google Drive";
      meta.appendChild(src);
      info.append(t, meta);
      const play = document.createElement("span");
      play.className = "song-play";
      play.setAttribute("aria-hidden", "true");
      play.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
      card.append(info, play);
      homeList.appendChild(card);
    });
  }

  /* ---------------- Songs page ---------------- */
  if (isSongsPage) {
    const grid = document.getElementById("songsGrid");
    const tagBar = document.getElementById("songTags");
    const emptyEl = document.getElementById("songsEmpty");
    const audio = document.getElementById("songAudio");
    const bar = document.getElementById("songPlayer");
    const barTitle = document.getElementById("spTitle");
    const barArtist = document.getElementById("spArtist");
    const barCover = document.getElementById("spCover");
    const barToggle = document.getElementById("spToggle");
    const barClose = document.getElementById("spClose");
    const barProgress = document.getElementById("spProgress");
    const barTime = document.getElementById("spTime");
    const driveModal = document.getElementById("driveModal");
    const driveFrame = document.getElementById("driveFrame");
    let activeTag = "All";
    let current = null;

    const PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    const PAUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';

    function fmt(t) {
      if (!isFinite(t)) return "0:00";
      return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
    }

    function renderTags() {
      const all = ["All", ...new Set(songs.flatMap((s) => s.tags || []))];
      tagBar.innerHTML = "";
      if (all.length < 3) return; // nothing worth filtering
      all.forEach((t) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip" + (t === activeTag ? " active" : "");
        b.textContent = t;
        b.addEventListener("click", () => { activeTag = t; renderTags(); renderGrid(); });
        tagBar.appendChild(b);
      });
    }

    function renderGrid() {
      grid.innerHTML = "";
      const list = sortSongs(songs).filter((s) => activeTag === "All" || (s.tags || []).includes(activeTag));
      emptyEl.classList.toggle("hidden", list.length > 0);
      list.forEach((s) => {
        const card = document.createElement("article");
        card.className = "song-card" + (current && current.id === s.id ? " playing" : "");
        card.dataset.id = s.id;

        const art = coverEl(s, "song-card-art");
        const play = document.createElement("button");
        play.type = "button";
        play.className = "song-card-play";
        play.setAttribute("aria-label", "Play " + s.title);
        play.innerHTML = PLAY;
        art.appendChild(play);

        const body = document.createElement("div");
        body.className = "song-card-body";
        const top = document.createElement("div");
        top.className = "song-card-top";
        const t = document.createElement("h3"); t.textContent = s.title;
        const src = document.createElement("span"); src.className = "badge-drive"; src.textContent = "Google Drive";
        top.append(t, src);
        const by = document.createElement("p");
        by.className = "song-card-artist";
        by.textContent = "by " + s.artist;
        body.append(top, by);
        if (s.tags && s.tags.length) {
          const tags = document.createElement("div");
          tags.className = "song-card-tags";
          s.tags.forEach((x) => { const c = document.createElement("span"); c.className = "tag"; c.textContent = x; tags.appendChild(c); });
          body.appendChild(tags);
        }
        if (s.note) {
          const n = document.createElement("p"); n.className = "song-card-note"; n.textContent = s.note;
          body.appendChild(n);
        }
        const social = U.safeUrl(/^https?:/i.test(s.social || "") ? s.social : s.social ? "https://" + s.social : "");
        if (social) {
          const a = document.createElement("a");
          a.className = "song-card-social"; a.href = social; a.target = "_blank"; a.rel = "noopener noreferrer";
          a.textContent = "Artist profile ↗";
          body.appendChild(a);
        }

        card.append(art, body);
        play.addEventListener("click", () => playSong(s));
        grid.appendChild(card);
      });
    }

    function syncPlayState() {
      const playing = !audio.paused && !audio.ended;
      barToggle.innerHTML = playing ? PAUSE : PLAY;
      barToggle.setAttribute("aria-label", playing ? "Pause" : "Play");
      grid.querySelectorAll(".song-card").forEach((c) => {
        c.classList.toggle("playing", !!current && c.dataset.id === current.id);
        const b = c.querySelector(".song-card-play");
        if (b) b.innerHTML = current && c.dataset.id === current.id && playing ? PAUSE : PLAY;
      });
    }

    function openDriveFallback(id) {
      driveFrame.src = U.drivePreviewSrc(id);
      driveModal.classList.remove("hidden");
    }
    function closeDriveFallback() {
      driveModal.classList.add("hidden");
      driveFrame.src = "about:blank";
    }
    document.getElementById("driveClose").addEventListener("click", closeDriveFallback);
    document.getElementById("driveBackdrop").addEventListener("click", closeDriveFallback);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDriveFallback(); });

    function playSong(s) {
      if (current && current.id === s.id) {
        if (audio.paused) audio.play().catch(() => {}); else audio.pause();
        return;
      }
      const id = U.driveId(s.url);
      if (!id) { U.toast("That link isn't a Google Drive file"); return; }
      current = s;
      audio.src = U.driveAudioSrc(id);
      barTitle.textContent = s.title;
      barArtist.textContent = s.artist;
      barCover.innerHTML = "";
      barCover.appendChild(coverEl(s, "sp-cover-art"));
      bar.classList.remove("hidden");
      document.body.classList.add("has-song-player");
      audio.play().catch(() => { /* needs a tap (autoplay policy) — the bar shows Play */ });
      LI.trackEvent("play_song", { song_id: s.id });
      syncPlayState();
    }

    audio.addEventListener("play", syncPlayState);
    audio.addEventListener("pause", syncPlayState);
    audio.addEventListener("ended", syncPlayState);
    audio.addEventListener("loadedmetadata", () => { barTime.textContent = "0:00 / " + fmt(audio.duration); });
    audio.addEventListener("timeupdate", () => {
      if (audio.duration) barProgress.value = String((audio.currentTime / audio.duration) * 1000);
      barTime.textContent = fmt(audio.currentTime) + " / " + fmt(audio.duration);
    });
    audio.addEventListener("error", () => {
      if (!current) return;
      const id = U.driveId(current.url);
      U.toast("Drive wouldn't stream that directly — opening Drive's player");
      if (id) openDriveFallback(id);
    });
    barProgress.addEventListener("input", () => { if (audio.duration) audio.currentTime = (Number(barProgress.value) / 1000) * audio.duration; });
    barToggle.addEventListener("click", () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); });
    barClose.addEventListener("click", () => {
      audio.pause(); audio.removeAttribute("src"); audio.load();
      current = null;
      bar.classList.add("hidden");
      document.body.classList.remove("has-song-player");
      syncPlayState();
    });

    function renderAll() {
      renderTags();
      renderGrid();
      const want = new URLSearchParams(location.search).get("play");
      if (want && !current) {
        const s = songs.find((x) => x.id === want);
        if (s) {
          const card = grid.querySelector(`.song-card[data-id="${CSS.escape(s.id)}"]`);
          if (card) card.scrollIntoView({ block: "center" });
          playSong(s);
        }
      }
    }

    window.addEventListener("listenit-firebase-ready", async (e) => {
      if (!e.detail || !e.detail.ok) { emptyEl.classList.remove("hidden"); return; }
      songs = await LI.getSongs();
      document.getElementById("songsCount").textContent = songs.length === 1 ? "1 loop" : `${songs.length} loops`;
      renderAll();
    });
    return;
  }

  window.addEventListener("listenit-firebase-ready", async (e) => {
    if (!e.detail || !e.detail.ok) { renderHome(); return; }
    songs = await LI.getSongs();
    renderHome();
  });
})();
