/**
 * "Add your song" form. Audio must be a Google Drive file link (shared as
 * "Anyone with the link"); cover art is optional but checked for real by
 * loading it in the browser. Submissions land in `songRequests` (create-only
 * from here, see firestore.rules) and wait for approval in admin.html.
 */
(function () {
  "use strict";

  const U = window.LIUtil;
  const LI = window.ListenIt || { trackEvent() {}, async submitSongRequest() { return null; } };
  const $ = (id) => document.getElementById(id);
  const COOLDOWN_KEY = "listenit_last_song_submit";
  const COOLDOWN_MS = 60000;

  const form = $("songForm");
  const title = $("sTitle"), artist = $("sArtist"), drive = $("sDrive"), cover = $("sCover"), note = $("sNote"), social = $("sSocial");
  const tagBtns = [...document.querySelectorAll("#sTags .pill-opt")];
  const errEl = $("songError");

  function showError(msg) { errEl.textContent = msg; errEl.classList.toggle("hidden", !msg); }
  function status(el, kind, msg) {
    el.textContent = msg;
    el.className = "field-status " + (kind || "hidden");
  }

  /* ---------------- Live preview ---------------- */
  const pv = { cover: $("pvCover"), ratio: $("pvRatio"), title: $("pvTitle"), artist: $("pvArtist"), tags: $("pvTags"), note: $("pvNote") };

  function selectedTags() { return tagBtns.filter((b) => b.classList.contains("on")).map((b) => b.dataset.tag); }

  function renderPreview() {
    pv.title.textContent = title.value.trim() || "Your track title";
    pv.artist.textContent = artist.value.trim() || "Your name";
    pv.note.textContent = note.value.trim() || "Your note appears here.";
    pv.tags.innerHTML = "";
    const tags = selectedTags();
    if (!tags.length) {
      const g = document.createElement("span"); g.className = "tag tag-ghost"; g.textContent = "Pick up to 3 tags"; pv.tags.appendChild(g);
    }
    tags.forEach((t) => { const s = document.createElement("span"); s.className = "tag"; s.textContent = t; pv.tags.appendChild(s); });
    $("noteCount").textContent = note.value.length + "/250";
  }
  [title, artist, note].forEach((el) => el.addEventListener("input", renderPreview));

  tagBtns.forEach((b) => b.addEventListener("click", () => {
    const on = b.classList.contains("on");
    if (!on && selectedTags().length >= 3) { U.toast("Pick up to 3 tags"); return; }
    b.classList.toggle("on", !on);
    b.setAttribute("aria-pressed", String(!on));
    renderPreview();
  }));

  /* ---------------- Drive link check ---------------- */
  drive.addEventListener("input", () => {
    const v = drive.value.trim();
    if (!v) { status($("driveStatus"), null, ""); return; }
    if (U.driveId(v)) status($("driveStatus"), "ok", "Looks like a Google Drive file — make sure sharing is set to “Anyone with the link”.");
    else status($("driveStatus"), "bad", "That isn't a Google Drive file link. Use Share → Copy link on a file in Drive.");
  });

  /* ---------------- Cover check (does it actually load, and what shape is it?) ---------------- */
  let coverToken = 0;
  let coverTimer = null;
  cover.addEventListener("input", () => {
    clearTimeout(coverTimer);
    coverTimer = setTimeout(checkCover, 450);
  });

  async function checkCover() {
    const v = cover.value.trim();
    const token = ++coverToken;
    pv.ratio.hidden = true;
    pv.cover.innerHTML = "♪";
    pv.cover.className = "song-preview-cover no-art";
    if (!v) { status($("coverStatus"), null, ""); return; }
    if (!/^https:\/\//i.test(v)) { status($("coverStatus"), "bad", "The artwork link needs to start with https://"); return; }
    status($("coverStatus"), "info", "Checking the image…");
    const res = await U.imageOk(v);
    if (token !== coverToken) return;
    if (!res.ok) { status($("coverStatus"), "bad", "That link didn't load as an image. Check it's public and points straight at a JPG / PNG / WebP."); return; }
    const img = document.createElement("img");
    img.alt = ""; img.referrerPolicy = "no-referrer"; img.src = v;
    pv.cover.className = "song-preview-cover";
    pv.cover.innerHTML = "";
    pv.cover.appendChild(img);
    const r = res.w / res.h;
    const label = Math.abs(r - 1) < 0.06 ? "1:1" : Math.abs(r - 16 / 9) < 0.08 ? "16:9" : null;
    if (label) {
      pv.ratio.textContent = label; pv.ratio.hidden = false;
      status($("coverStatus"), "ok", `Artwork loads (${res.w}×${res.h}, ${label}).`);
    } else {
      status($("coverStatus"), "warn", `Artwork loads, but ${res.w}×${res.h} isn't 1:1 or 16:9 — it'll be cropped to fit.`);
    }
  }

  /* ---------------- Submit ---------------- */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const btn = $("songSubmit");
    if (btn.disabled) return;

    const t = title.value.trim(), a = artist.value.trim(), d = drive.value.trim(), c = cover.value.trim();
    if (!t) { showError("Add a track title."); title.focus(); return; }
    if (!a) { showError("Add the artist or producer name."); artist.focus(); return; }
    if (!U.driveId(d)) { showError("The audio link needs to be a Google Drive file link."); drive.focus(); return; }
    if (c && !/^https:\/\//i.test(c)) { showError("The artwork link needs to start with https://"); cover.focus(); return; }
    if (!selectedTags().length) { showError("Pick at least one vibe tag."); return; }
    const left = COOLDOWN_MS - (Date.now() - Number(localStorage.getItem(COOLDOWN_KEY) || 0));
    if (left > 0) { showError(`One song at a time — try again in ${Math.ceil(left / 1000)}s.`); return; }

    btn.disabled = true;
    const label = btn.innerHTML;
    btn.textContent = "Sending…";
    const id = await LI.submitSongRequest({
      title: t, artist: a, url: d, coverUrl: c, tags: selectedTags(), note: note.value, social: social.value
    });
    btn.disabled = false;
    btn.innerHTML = label;
    if (!id) { showError("Couldn't send that — check your connection and try again."); return; }

    localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    LI.trackEvent("submit_song", {});
    $("songFormCard").classList.add("hidden");
    $("songSuccess").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
    U.toast("Sent for review ✓");
  });

  $("songAnother").addEventListener("click", () => {
    form.reset();
    tagBtns.forEach((b) => { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); });
    ["driveStatus", "coverStatus"].forEach((id) => status($(id), null, ""));
    pv.cover.className = "song-preview-cover no-art"; pv.cover.textContent = "♪"; pv.ratio.hidden = true;
    renderPreview();
    $("songSuccess").classList.add("hidden");
    $("songFormCard").classList.remove("hidden");
  });

  renderPreview();
})();
