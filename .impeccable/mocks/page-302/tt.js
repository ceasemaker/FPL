// Shared behaviour for the Page 302 mock: clock, page-number jump, pixel photos.
(function () {
  const D = window.AERO;
  const loaded = Date.now();
  const start = new Date(D.now).getTime();
  const nowMs = () => start + (Date.now() - loaded);
  window.TT = { nowMs };

  const pad = (n) => String(n).padStart(2, "0");
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function tickClock() {
    const d = new Date(nowMs());
    const c = document.querySelector("[data-clock]");
    const dt = document.querySelector("[data-date]");
    if (c) c.textContent = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    if (dt) dt.textContent = `${days[d.getUTCDay()]} ${pad(d.getUTCDate())} ${months[d.getUTCMonth()]}`;
    const cd = document.querySelector("[data-countdown]");
    if (cd) {
      const left = Math.max(0, Math.floor((new Date(D.landing.deadline.time).getTime() - nowMs()) / 1000));
      const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
      cd.innerHTML = (h ? `${h}:${pad(m)}` : `${m}`) + `<small>min</small> ${pad(s)}<small>s</small>`;
      const sr = document.querySelector("[data-countdown-sr]");
      if (sr && s % 60 === 0) sr.textContent = `${h ? h + " hours " : ""}${m} minutes left`;
    }
  }
  tickClock();
  setInterval(tickClock, 1000);

  // Page numbers: type three digits anywhere, or use the box.
  const pages = { "100": "home.html", "400": "player.html", "430": "player.html" };
  const names = { "300": "Matches", "500": "Stats Explorer", "600": "Teams", "700": "My team", "800": "Labs" };
  const input = document.querySelector("[data-jump]");
  const msg = document.querySelector("[data-jump-msg]");
  let buffer = "";
  function go(num) {
    if (pages[num]) { location.href = pages[num]; return; }
    if (msg) msg.textContent = names[num] ? `Page ${num} (${names[num]}) is not in this mock` : `Page ${num} not found`;
    if (input) input.value = "";
  }
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA") && t !== input) return;
    if (t === input) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) {
      buffer = (buffer + e.key).slice(-3);
      if (input) input.value = buffer;
      if (buffer.length === 3) { const b = buffer; buffer = ""; go(b); }
    }
  });
  if (input) {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(0, 3);
      if (input.value.length === 3) go(input.value);
    });
  }

  // Pixelated photo: draw the real photo onto a tiny canvas and scale it up.
  document.querySelectorAll("canvas[data-pix]").forEach((cv) => {
    const img = new Image();
    img.onload = () => {
      const ctx = cv.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
    };
    img.src = cv.dataset.pix;
  });
})();
