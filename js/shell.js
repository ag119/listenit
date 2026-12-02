/**
 * Shared page chrome — header (desktop top nav + mobile app bars), footer,
 * the mobile bottom tab bar and the toast element — injected once here so
 * the homepage, Community Songs and Submit pages can't drift apart.
 *
 * Each page opts in with <body data-page="home|songs|songs-submit|submit">
 * and, for the "stack" pages that get a Back button on mobile, optional
 * data-title / data-back attributes.
 */
(function () {
  "use strict";

  const page = document.body.dataset.page || "home";
  const isHome = page === "home";
  const stackTitle = document.body.dataset.title || "";
  const backHref = document.body.dataset.back || "/";
  const navKey = page === "songs-submit" ? "songs" : page; // submit-a-song sits under Community Songs

  const BARS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">' +
    '<rect x="2" y="9" width="2.6" height="6" rx="1.3" fill="currentColor"/>' +
    '<rect x="6.4" y="6" width="2.6" height="12" rx="1.3" fill="currentColor"/>' +
    '<rect x="10.8" y="2.5" width="2.6" height="19" rx="1.3" fill="currentColor"/>' +
    '<rect x="15.2" y="6" width="2.6" height="12" rx="1.3" fill="currentColor"/>' +
    '<rect x="19.6" y="9" width="2.6" height="6" rx="1.3" fill="currentColor"/></svg>';
  const TIMER = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="8" stroke="currentColor" stroke-width="2"/><path d="M12 9v4l3 2M9 2h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BULB = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0012 3z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BACK = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SHARE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="18" cy="5" r="2.5" stroke="currentColor" stroke-width="2"/><circle cx="6" cy="12" r="2.5" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="19" r="2.5" stroke="currentColor" stroke-width="2"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" stroke="currentColor" stroke-width="2"/></svg>';
  const HEART = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21s-6.7-4.35-9.3-8.1C1 10.1 1.6 6.6 4.6 5.2c2.2-1 4.6-.2 5.9 1.6l1.5 2 1.5-2c1.3-1.8 3.7-2.6 5.9-1.6 3 1.4 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

  function link(href, key, label) {
    return `<a href="${href}" data-nav="${key}"${navKey === key ? ' class="active" aria-current="page"' : ""}>${label}</a>`;
  }

  const header = document.createElement("header");
  header.className = "site-header";
  header.innerHTML = `
    <div class="header-inner">
      <a class="stack-back" href="${backHref}" aria-label="Back">${BACK}</a>
      <a href="/" class="brand" aria-label="ListenIt home">
        <span class="brand-mark" aria-hidden="true">${BARS}</span>
        <span class="brand-name">Listen<span class="brand-name-it">It</span></span>
      </a>
      <span class="stack-title">${stackTitle}</span>
      <nav class="main-nav" aria-label="Primary">
        ${link("/", "home", "Discover")}
        ${link("songs.html", "songs", "Community Songs")}
        ${link("submit.html", "submit", "Submit App")}
      </nav>
      <div class="header-actions">
        <button id="focusBtn" class="pill-btn" type="button" aria-label="Focus and sleep timer">${TIMER}<span>Focus</span></button>
        <a href="submit.html" class="pill-btn pill-strong head-submit"><span aria-hidden="true">+</span> Submit</a>
        <button id="installBtn" class="btn btn-primary hidden" type="button">Install app</button>
        <button id="feedbackHeaderBtn" class="avatar-btn" type="button" aria-label="Feedback and feature ideas" title="Feedback &amp; ideas">${BULB}<span class="feedback-unread-dot" aria-hidden="true"></span></button>
      </div>
      <div class="player-mobile-bar">
        <button id="mpBack" class="mp-btn" type="button" aria-label="Back to stations">${BACK}</button>
        <div class="mp-title"><span class="mp-eyebrow"><span class="live-dot"></span>NOW PLAYING</span><strong>Station Player</strong></div>
        <button id="mpShare" class="mp-btn" type="button" aria-label="Share">${SHARE}</button>
        <button id="mpFav" class="mp-btn" type="button" aria-label="Favorite">${HEART}</button>
      </div>
    </div>`;
  const skip = document.querySelector(".skip-link");
  if (skip) skip.after(header); else document.body.prepend(header);

  // Pages without the homepage's timer / feedback modals send those buttons
  // back to the homepage, which opens them on arrival.
  if (!isHome) {
    document.getElementById("focusBtn").addEventListener("click", () => { location.href = "/?focus=1"; });
    document.getElementById("feedbackHeaderBtn").addEventListener("click", () => { location.href = "/?feedback=1"; });
  }

  const footer = document.createElement("footer");
  footer.className = "site-footer";
  footer.innerHTML = `
    <div class="wrap footer-inner">
      <p class="footer-copy">© ${new Date().getFullYear()} ListenIt. Curated ambient radio directory.</p>
      <nav class="footer-nav" aria-label="Footer">
        <a href="/">Discover</a>
        <a href="songs.html">Community Songs</a>
        <a href="submit.html">Submit App</a>
        <button id="footerFeedbackBtn" class="footer-link" type="button">💡 Feedback</button>
        <a href="https://wa.me/918853487447" target="_blank" rel="noopener">WhatsApp</a>
      </nav>
    </div>`;
  document.body.appendChild(footer);
  if (!isHome) document.getElementById("footerFeedbackBtn").addEventListener("click", () => { location.href = "/?feedback=1"; });

  if (isHome) {
    const tabs = document.createElement("nav");
    tabs.className = "tab-bar";
    tabs.setAttribute("aria-label", "Main");
    tabs.innerHTML = `
      <button id="tabDiscover" class="tab active" type="button">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
        <span>Discover</span>
      </button>
      <a id="tabSongs" class="tab" href="songs.html">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" stroke="currentColor" stroke-width="2"/><circle cx="16.5" cy="16" r="2.5" stroke="currentColor" stroke-width="2"/></svg>
        <span>Songs</span>
      </a>
      <button id="tabFavs" class="tab" type="button">
        ${HEART}
        <span>Favorites</span>
      </button>`;
    document.body.appendChild(tabs);
  }

  const toast = document.createElement("div");
  toast.id = "toast";
  toast.className = "toast hidden";
  toast.setAttribute("role", "status");
  document.body.appendChild(toast);

  /* ---------------- Small helpers shared by the page scripts ---------------- */
  window.LIUtil = {
    toast(msg) {
      const t = document.getElementById("toast");
      if (!t) return;
      t.textContent = msg;
      t.classList.remove("hidden");
      clearTimeout(window.LIUtil._t);
      window.LIUtil._t = setTimeout(() => t.classList.add("hidden"), 2800);
    },
    // Only ever render http(s) URLs that came from user data.
    safeUrl(u) {
      if (!u) return "";
      try { const x = new URL(u, location.href); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch (e) { return ""; }
    },
    // Accepts the usual Google Drive share shapes and returns the file id.
    driveId(url) {
      let u;
      try { u = new URL(String(url).trim()); } catch (e) { return null; }
      if (u.protocol !== "https:" || u.hostname !== "drive.google.com") return null;
      const m = u.pathname.match(/\/file\/d\/([\w-]{10,})/);
      const id = m ? m[1] : u.searchParams.get("id");
      return id && /^[\w-]{10,}$/.test(id) ? id : null;
    },
    driveAudioSrc(id) { return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download`; },
    drivePreviewSrc(id) { return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`; },
    // Ask the browser (not just the markup) whether a cover image URL loads.
    imageOk(url) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ ok: true, w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ ok: false });
        img.src = url;
      });
    }
  };
})();
