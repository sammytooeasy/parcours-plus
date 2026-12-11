// Parcours+ : thème clair/sombre, mur de logos qui dérive, étoiles filantes sur tout l'écran.
// Logos : Wikimedia Commons, licence et auteur par fichier dans assets/logos/credits.json.
(function () {
  "use strict";
  const PP = (window.PP = window.PP || {});
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Thème (choix gardé sur l'appareil, aucune donnée envoyée) ---------- */
  const root = document.documentElement;
  const setTheme = t => { root.dataset.theme = t; try { localStorage.setItem("pp-theme", t); } catch (e) { /* stockage indisponible */ } };
  document.addEventListener("click", e => {
    if (!e.target.closest("[data-theme-toggle]")) return;
    setTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  /* ---------- Mur de logos ---------- */
  let LOGOS = [];
  const logos = fetch("assets/logos/credits.json").then(r => r.json()).then(l => (LOGOS = l)).catch(() => []);
  function buildDrift(host) {
    const rowH = innerWidth < 700 ? 84 : 96;
    const rows = Math.max(4, Math.ceil((innerHeight + 80) / rowH));
    const shuffled = LOGOS.slice().sort(() => Math.random() - .5);
    let k = 0, html = "";
    for (let r = 0; r < rows; r++) {
      const n = Math.max(8, Math.ceil(innerWidth / 230));
      const items = Array.from({ length: n }, () => shuffled[k++ % shuffled.length]);
      const tiles = items.map(l => `<span class="tile"><img src="${esc(l.src)}" alt="" loading="lazy" decoding="async"><span>${esc(l.name)}</span></span>`).join("");
      const dur = 70 + (r % 3) * 28 + Math.random() * 20;
      html += `<div class="drift__row" style="--dur:${dur.toFixed(0)}s;--dir:${r % 2 ? "reverse" : "normal"};--o:${(r % 3 === 0 ? .55 : r % 3 === 1 ? 1 : .8)}">${tiles}${tiles}</div>`;
    }
    host.innerHTML = html;
  }

  /* ---------- Étoiles filantes (canvas) ---------- */
  function startStars(cv) {
    const cx = cv.getContext("2d");
    let W = 0, H = 0, dots = [], meteors = [], next = .3, last = 0, raf = 0;
    const rgb = name => getComputedStyle(root).getPropertyValue(name).trim() || "67, 56, 202";
    let star = rgb("--star");
    new MutationObserver(() => { star = rgb("--star"); if (reduce) paint(0, 0); }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    function size() {
      const dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = Array.from({ length: Math.round(W * H / 7000) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.1 + .25, p: Math.random() * 6.3, s: .3 + Math.random() * 1.2 }));
    }
    function spawn() {
      // Départ n'importe où (bords et centre), trajectoire descendante.
      const ang = (195 + Math.random() * 40) * Math.PI / 180, sp = 650 + Math.random() * 600;
      meteors.push({ x: Math.random() * W * 1.15, y: Math.random() * H * .8 - H * .1, vx: Math.cos(ang) * sp, vy: Math.abs(Math.sin(ang)) * sp,
        len: 110 + Math.random() * 200, life: 0, max: .7 + Math.random() * .7, w: 1 + Math.random() * 1.1 });
    }
    function paint(t, dt) {
      cx.clearRect(0, 0, W, H);
      const dark = root.dataset.theme === "dark";
      for (const d of dots) {
        const a = (dark ? .35 : .12) + (dark ? .35 : .12) * Math.sin(t * d.s + d.p);
        cx.fillStyle = `rgba(${star},${a.toFixed(3)})`; cx.beginPath(); cx.arc(d.x, d.y, d.r, 0, 6.283); cx.fill();
      }
      meteors = meteors.filter(m => (m.life += dt) < m.max);
      for (const m of meteors) {
        m.x += m.vx * dt; m.y += m.vy * dt;
        const k = Math.min(1, m.life / .12) * Math.max(0, 1 - Math.max(0, m.life - m.max * .55) / (m.max * .45));
        const n = Math.hypot(m.vx, m.vy), tx = m.x - m.vx / n * m.len, ty = m.y - m.vy / n * m.len;
        const g = cx.createLinearGradient(tx, ty, m.x, m.y);
        g.addColorStop(0, `rgba(${star},0)`); g.addColorStop(1, `rgba(${star},${(.95 * k).toFixed(3)})`);
        cx.strokeStyle = g; cx.lineWidth = m.w; cx.lineCap = "round"; cx.beginPath(); cx.moveTo(tx, ty); cx.lineTo(m.x, m.y); cx.stroke();
        cx.shadowColor = `rgba(${star},.95)`; cx.shadowBlur = 14; cx.fillStyle = `rgba(255,255,255,${k.toFixed(3)})`;
        cx.beginPath(); cx.arc(m.x, m.y, m.w + .6, 0, 6.283); cx.fill(); cx.shadowBlur = 0;
      }
    }
    function frame(now) {
      raf = 0; if (document.hidden) return;
      const t = now / 1000, dt = Math.min(.05, last ? t - last : 0); last = t;
      if ((next -= dt) <= 0) { spawn(); if (Math.random() < .3) spawn(); next = .45 + Math.random() * 1.1; }
      paint(t, dt); raf = requestAnimationFrame(frame);
    }
    size();
    addEventListener("resize", () => { size(); if (reduce) paint(0, 0); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && !raf && !reduce) { last = 0; raf = requestAnimationFrame(frame); } });
    if (reduce) paint(0, 0); else raf = requestAnimationFrame(frame);
  }

  /* Monte le ciel dans <div class="sky" data-logos="1|0"> */
  PP.sky = {
    logos,
    mount(el) {
      const cv = document.createElement("canvas"); cv.setAttribute("aria-hidden", "true");
      if (el.dataset.logos === "1") {
        const drift = document.createElement("div"); drift.className = "drift"; drift.setAttribute("aria-hidden", "true");
        el.appendChild(drift);
        logos.then(() => { if (LOGOS.length) buildDrift(drift); });
        let w = innerWidth; addEventListener("resize", () => { if (Math.abs(innerWidth - w) > 120) { w = innerWidth; buildDrift(drift); } });
      }
      el.appendChild(cv); startStars(cv);
    }
  };
  document.querySelectorAll(".sky").forEach(el => PP.sky.mount(el));
})();
