/**
 * "Submit an app or station" form. Submissions land in `appRequests`
 * (create-only from here, see firestore.rules) and wait for approval in
 * admin.html, which copies an approved one into the `apps` directory.
 */
(function () {
  "use strict";

  const U = window.LIUtil;
  const LI = window.ListenIt || { trackEvent() {}, async submitAppRequest() { return null; } };
  const $ = (id) => document.getElementById(id);
  const COOLDOWN_KEY = "listenit_last_app_submit";
  const COOLDOWN_MS = 60000;
  const EXISTING = (typeof APPS !== "undefined" ? APPS : []);

  const name = $("aName"), url = $("aUrl"), tagline = $("aTagline"), thumb = $("aThumb"), creator = $("aCreator"), email = $("aEmail");
  const errEl = $("appError");
  let category = "";

  function showError(msg) { errEl.textContent = msg; errEl.classList.toggle("hidden", !msg); }
  function status(el, kind, msg) { el.textContent = msg; el.className = "field-status " + (kind || "hidden"); }

  // Same categories the directory uses, so an approved app lands in a real filter.
  const cats = [...new Set(EXISTING.map((a) => a.category))];
  const catsEl = $("aCats");
  cats.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pill-opt"; b.textContent = c; b.setAttribute("role", "radio");
    b.addEventListener("click", () => setCategory(c));
    catsEl.appendChild(b);
    if (i === 0) setCategory(c);
  });
  function setCategory(c) {
    category = c;
    catsEl.querySelectorAll(".pill-opt").forEach((b) => {
      const on = b.textContent === c;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
    });
    $("pvCat").textContent = c;
  }

  function normalisedUrl() {
    let v = url.value.trim().replace(/^https?:\/\//i, "").replace(/\s+/g, "");
    return v ? "https://" + v : "";
  }
  function domainOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }

  function renderPreview() {
    $("pvName").textContent = name.value.trim() || "Your station name";
    $("pvTagline").textContent = tagline.value.trim() || "Describe the vibe, audio stems, or story behind your station…";
    $("pvDomain").textContent = domainOf(normalisedUrl()) || "your-app.in";
    $("taglineCount").textContent = tagline.value.length + " / 160";
  }
  [name, tagline].forEach((el) => el.addEventListener("input", renderPreview));

  url.addEventListener("input", () => {
    renderPreview();
    const u = normalisedUrl();
    if (!u) { status($("urlStatus"), null, ""); return; }
    let valid = false;
    try { valid = /^[\w-]+(\.[\w-]+)+/.test(new URL(u).hostname); } catch (e) { /* invalid */ }
    if (!valid) { status($("urlStatus"), "bad", "That doesn't look like a web address."); return; }
    const dup = EXISTING.find((a) => domainOf(a.url) === domainOf(u));
    if (dup) status($("urlStatus"), "warn", `${dup.name} is already listed from that site.`);
    else status($("urlStatus"), "ok", "Looks good.");
  });

  let thumbToken = 0, thumbTimer = null;
  thumb.addEventListener("input", () => { clearTimeout(thumbTimer); thumbTimer = setTimeout(checkThumb, 450); });
  async function checkThumb() {
    const v = thumb.value.trim();
    const token = ++thumbToken;
    const imgEl = $("pvImg");
    if (!v) { status($("thumbStatus"), null, ""); imgEl.src = "thumbnails/placeholder.jpg"; $("gThumb").style.backgroundImage = ""; return; }
    if (!/^https:\/\//i.test(v)) { status($("thumbStatus"), "bad", "The image link needs to start with https://"); return; }
    status($("thumbStatus"), "info", "Checking the image…");
    const res = await U.imageOk(v);
    if (token !== thumbToken) return;
    if (!res.ok) { status($("thumbStatus"), "bad", "That link didn't load as an image."); return; }
    imgEl.src = v;
    $("gThumb").style.backgroundImage = `url("${v.replace(/"/g, "%22")}")`;
    const r = res.w / res.h;
    const ok = Math.abs(r - 1) < 0.06 || Math.abs(r - 16 / 9) < 0.08;
    status($("thumbStatus"), ok ? "ok" : "warn", ok ? `Artwork loads (${res.w}×${res.h}).` : `Artwork loads, but ${res.w}×${res.h} isn't 16:9 or 1:1 — it'll be cropped to fit.`);
  }

  $("appForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const btn = $("appSubmit");
    if (btn.disabled) return;

    const n = name.value.trim(), u = normalisedUrl(), t = tagline.value.trim(), th = thumb.value.trim(), em = email.value.trim();
    if (!n) { showError("Add your app or station's name."); name.focus(); return; }
    if (!u || !/^[\w-]+(\.[\w-]+)+/.test(domainOf(u))) { showError("Add a valid web address for it."); url.focus(); return; }
    if (!category) { showError("Pick a category."); return; }
    if (!t) { showError("Add a short tagline."); tagline.focus(); return; }
    if (th && !/^https:\/\//i.test(th)) { showError("The thumbnail link needs to start with https://"); thumb.focus(); return; }
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { showError("That email doesn't look right."); email.focus(); return; }
    const dup = EXISTING.find((a) => domainOf(a.url) === domainOf(u));
    if (dup) { showError(`${dup.name} is already listed from that site.`); return; }
    const left = COOLDOWN_MS - (Date.now() - Number(localStorage.getItem(COOLDOWN_KEY) || 0));
    if (left > 0) { showError(`One submission at a time — try again in ${Math.ceil(left / 1000)}s.`); return; }

    btn.disabled = true;
    const label = btn.innerHTML;
    btn.textContent = "Sending…";
    const id = await LI.submitAppRequest({ name: n, url: u, category, tagline: t, thumbnail: th, creator: creator.value, email: em });
    btn.disabled = false;
    btn.innerHTML = label;
    if (!id) { showError("Couldn't send that — check your connection and try again."); return; }

    localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    LI.trackEvent("submit_app", {});
    $("appFormCard").classList.add("hidden");
    $("appSuccess").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
    U.toast("Submitted for review ✓");
  });

  $("appAnother").addEventListener("click", () => {
    $("appForm").reset();
    ["urlStatus", "thumbStatus"].forEach((id) => status($(id), null, ""));
    $("pvImg").src = "thumbnails/placeholder.jpg"; $("gThumb").style.backgroundImage = "";
    if (cats[0]) setCategory(cats[0]);
    renderPreview();
    $("appSuccess").classList.add("hidden");
    $("appFormCard").classList.remove("hidden");
  });

  renderPreview();
})();
