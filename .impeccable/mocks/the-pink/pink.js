// Shared bits for The Pink mocks: masthead, section index, live countdown, pinned strip.
(function () {
  const A = window.AERO;
  const L = A.landing;
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  const fmtDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });
  window.PINK = { fmtTime, fmtDay };

  const nav = [
    ["Home", "home.html"], ["Matches", "#"], ["Players", "player.html"], ["Stats Explorer", "#"],
    ["Teams", "#"], ["My team", "#"], ["Labs", "#"],
  ];
  const current = document.body.dataset.page;
  const head = document.getElementById("masthead");
  if (head) {
    head.innerHTML = `
      <div class="edition">
        <p><span><strong>Gameweek ${L.deadline.gameweek} edition</strong></span>
           <span>${fmtDay(A.now)}</span>
           <span class="fresh">Data through GW${L.current_gameweek} · updated ${fmtTime(L.pulse.last_updated)}</span></p>
        <form class="search" role="search" onsubmit="return false"><label for="q">Search</label><input id="q" placeholder="Player name" autocomplete="off"></form>
      </div>
      <a class="masthead" href="home.html">AeroFPL</a>
      <nav class="index" aria-label="Sections">${nav.map(([n, h]) =>
        `<a href="${h}"${n === current ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav>`;
  }

  // Live countdown, starting from the mock's frozen "now".
  const deadline = new Date(L.deadline.time).getTime();
  const start = new Date(A.now).getTime();
  const loaded = Date.now();
  const pad = (n) => String(n).padStart(2, "0");
  function tick() {
    const left = Math.max(0, deadline - (start + (Date.now() - loaded)));
    const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000), s = Math.floor((left % 60000) / 1000);
    const totalMin = Math.floor(left / 60000);
    document.querySelectorAll("[data-count-min]").forEach((el) => (el.textContent = h ? `${h} hr ${m}` : `${totalMin}`));
    document.querySelectorAll("[data-count-unit]").forEach((el) => (el.textContent = totalMin === 1 ? "minute" : "minutes"));
    document.querySelectorAll("[data-count-clock]").forEach((el) => (el.textContent = `${h ? h + ":" : ""}${pad(m)}:${pad(s)}`));
  }
  tick();
  setInterval(tick, 1000);

  // Pinned strip appears once the lead headline scrolls away.
  const strip = document.querySelector(".strip");
  const lead = document.querySelector("[data-lead]");
  if (strip && lead && "IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => strip.classList.toggle("show", !e.isIntersecting), { threshold: 0 }).observe(lead);
  } else if (strip) {
    strip.classList.add("show");
  }
})();
