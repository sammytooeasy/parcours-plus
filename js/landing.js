// Parcours+ landing: academic constellation, comparison reveal, report-to-strategy animation,
// HEC route map with rejection simulation, collaboration illustration.
// Facts come from PP.engine (documented routes, official 2025 open data). Institution names are typographic
// name marks only (no logos), shown for illustration with no implied affiliation.
(function () {
  const PP = window.PP || {}, E = PP.engine;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (!E) return;

  const onceVisible = (el, fn, threshold = .2) => {
    if (!el) return;
    if (reduce || !("IntersectionObserver" in window)) { fn(); return; }
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); fn(); } }, { threshold });
    io.observe(el);
  };

  /* ---------- Selecting a dream school from the hero ---------- */
  function chooseSchool(domain, school) {
    const domLabel = domain === "ing" ? "Engineering school" : "Business school";
    const btnByText = (t) => [...document.querySelectorAll("#roadmap button")].find(b => b.textContent.trim() === t);
    const d = btnByText(domLabel); if (d) d.click();
    setTimeout(() => { const s = btnByText(school); if (s) s.click(); $("cta").click(); }, 60);
  }

  /* ---------- 1. Academic constellation ---------- */
  const INST = [
    ["HEC Paris", "HEC Paris", "com", "HEC Paris", 1], ["ESSEC", "ESSEC Business School", "com", "ESSEC", 1],
    ["ESCP", "ESCP Business School", "com", "ESCP", 0], ["EDHEC", "EDHEC Business School", "com", "EDHEC", 0],
    ["emlyon", "emlyon business school", "com", "emlyon", 0], ["École polytechnique", "École polytechnique", "ing", "École polytechnique", 1],
    ["École des Ponts", "École des Ponts ParisTech", "ing", "École des Ponts", 0], ["MINES Paris", "MINES Paris – PSL", "ing", "MINES Paris", 0],
    ["ENSAE Paris", "ENSAE Paris", "ing", "ENSAE Paris", 0], ["Imperial", "Imperial College London", null, null, 1],
    ["Oxford", "University of Oxford", null, null, 1], ["Cambridge", "University of Cambridge", null, null, 1],
    ["LSE", "London School of Economics and Political Science", null, null, 0], ["EPFL", "École polytechnique fédérale de Lausanne", null, null, 0],
    ["Bocconi", "Bocconi University", null, null, 0], ["HEC Lausanne", "HEC Lausanne, University of Lausanne", null, null, 0],
    ["Université de Montréal", "Université de Montréal", null, null, 0]
  ];
  const supported = (dom, sc) => dom && E.SCHOOLS && (E.SCHOOLS[dom] || []).includes(sc);
  const host = $("marks"), hero = document.querySelector(".l-hero"), center = $("hero-center"), sky = $("sky");
  if (host && hero && center) {
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    const list = mobile ? INST.filter(x => x[4]).slice(0, 6) : window.innerWidth < 1100 ? INST.slice(0, 12) : INST;
    const rand = (a, b) => a + Math.random() * (b - a);
    const marks = list.map((x, i) => {
      const [label, full, dom, sc, serif] = x, ok = supported(dom, sc);
      const el = document.createElement("button");
      el.type = "button"; el.tabIndex = -1;
      el.className = "mark-i" + (serif ? " mark-i--serif" : "");
      if (ok) el.dataset.school = sc;
      const z = rand(.55, 1);                       // depth: size, opacity and speed
      el.style.setProperty("--fs", `${Math.round(11 + z * 8)}px`);
      el.innerHTML = `<span class="mark-i__name">${esc(label)}</span><span class="mark-i__tip">${esc(full)} · ${ok ? "Plan a route here" : "For inspiration, not yet in Parcours+"}</span>`;
      if (ok) el.addEventListener("click", () => chooseSchool(dom, sc));
      host.appendChild(el);
      return { el, z, zone: i % 2, rf: rand(.55, 1), orbit: 0, th: (i / list.length) * Math.PI * 2 + rand(-.2, .2), dir: i % 2 ? 1 : -1,
        speed: rand(.12, .22) * (0.6 + z * .6), bob: rand(0, 6.28), life: rand(9, 20), age: rand(0, 6), shoot: 0, hover: false, w: 0, h: 0 };
    });
    marks.forEach(m => { m.el.addEventListener("mouseenter", () => m.hover = true); m.el.addEventListener("mouseleave", () => m.hover = false); });

    let W = 0, H = 0, protect = null, zones = [];
    // Orbits live only in the free space around the text: two tall side orbits on wide screens,
    // bands above and below the text on narrower ones.
    function measure() {
      const r = host.getBoundingClientRect(), c = center.getBoundingClientRect();
      W = r.width; H = r.height;
      protect = { l: c.left - r.left - 28, r: c.right - r.left + 28, t: c.top - r.top - 18, b: c.bottom - r.top + 18 };
      marks.forEach(m => { m.w = m.el.offsetWidth; m.h = m.el.offsetHeight; });
      const side = protect.l;
      if (side >= 190) {
        zones = [{ cx: side / 2, cy: H / 2, rx: Math.max(16, side / 2 - 60), ry: H * .38 },
                 { cx: W - side / 2, cy: H / 2, rx: Math.max(16, side / 2 - 60), ry: H * .38 }];
      } else {
        const top = protect.t, bot = H - protect.b;
        zones = [{ cx: W / 2, cy: top / 2 + 14, rx: W * .36, ry: Math.max(6, top / 2 - 36) },
                 { cx: W / 2, cy: protect.b + bot / 2, rx: W * .36, ry: Math.max(6, bot / 2 - 22) }];
      }
    }
    function pos(m) {
      const z = zones[m.zone % zones.length];
      const x = z.cx + Math.cos(m.th) * z.rx * m.rf, y = z.cy + Math.sin(m.th) * z.ry * m.rf + Math.sin(m.bob) * 5;
      const pad = 10;
      return [Math.min(W - m.w / 2 - pad, Math.max(m.w / 2 + pad, x)), y];
    }
    // Gentle separation: when two name marks overlap, the one further back slides along its orbit.
    function separate() {
      for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
        const a = marks[i], b = marks[j];
        if (!a.p || !b.p) continue;
        if (Math.abs(a.p[0] - b.p[0]) < (a.w + b.w) / 2 + 6 && Math.abs(a.p[1] - b.p[1]) < (a.h + b.h) / 2 + 4) {
          const back = a.z < b.z ? a : b;
          if (!back.hover) back.th += 0.012 * back.dir;
        }
      }
    }
    function clear(x, y, m) {   // 0 inside the text's protected area, 1 well outside, soft edge between
      const hw = m.w / 2, hh = m.h / 2;
      const dx = Math.max(protect.l - (x + hw), (x - hw) - protect.r, 0), dy = Math.max(protect.t - (y + hh), (y - hh) - protect.b, 0);
      return Math.min(1, Math.max(dx, dy) / 40);
    }
    function place(m, alpha) {
      const [x, y] = pos(m);
      m.p = [x, y];
      const vis = clear(x, y, m);
      m.el.style.transform = `translate3d(${(x - m.w / 2).toFixed(1)}px, ${(y - m.h / 2).toFixed(1)}px, 0)`;
      m.el.style.opacity = (alpha * vis * (0.45 + m.z * 0.55)).toFixed(3);
      m.el.style.pointerEvents = vis > .5 && alpha > .5 ? "auto" : "none";
    }
    measure();
    window.addEventListener("resize", () => { measure(); if (reduce) marks.forEach(m => place(m, 1)); });
    // Staggered spring entrance.
    marks.forEach((m, i) => setTimeout(() => m.el.classList.add("is-on"), reduce ? 0 : 500 + i * 110));
    if (reduce) { marks.forEach(m => place(m, 1)); }
    else {
      let running = true, last = performance.now(), nextShoot = 3, nextMeteor = 1.5;
      new IntersectionObserver(es => { running = es[0].isIntersecting; if (running) { last = performance.now(); requestAnimationFrame(tick); } }).observe(hero);
      document.addEventListener("visibilitychange", () => { if (!document.hidden && running) { last = performance.now(); requestAnimationFrame(tick); } });
      function meteor() {
        if (!sky || mobile) return;
        const m = document.createElement("span");
        m.className = "meteor";
        m.style.left = `${rand(35, 105)}%`; m.style.top = `${rand(-5, 35)}%`;
        m.style.setProperty("--d", `${rand(3.5, 6).toFixed(1)}s`);
        sky.appendChild(m);
        m.addEventListener("animationend", () => m.remove());
      }
      function tick(now) {
        if (!running || document.hidden) return;
        const dt = Math.min(.05, (now - last) / 1000); last = now;
        nextShoot -= dt; nextMeteor -= dt;
        if (nextShoot <= 0) {             // one name mark travels quickly along its orbit with a short trail
          const c = marks.filter(m => !m.hover && !m.shoot);
          const m = c[Math.floor(Math.random() * c.length)];
          if (m) { m.shoot = 1.3; m.el.classList.add("is-shooting"); }
          nextShoot = rand(4.5, 8);
        }
        if (nextMeteor <= 0) { meteor(); nextMeteor = rand(4.2, 8.7); }
        separate();
        for (const m of marks) {
          if (!m.hover) {
            let v = m.speed * m.dir;
            if (m.shoot > 0) {
              m.shoot -= dt; v *= 14;
              const zz = zones[m.zone % zones.length];
              const vx = -Math.sin(m.th) * zz.rx * m.dir, vy = Math.cos(m.th) * zz.ry * m.dir;
              m.el.style.setProperty("--trail", `${(Math.atan2(vy, vx) * 180 / Math.PI).toFixed(0)}deg`);
              if (m.shoot <= 0) { m.shoot = 0; m.el.classList.remove("is-shooting"); }
            }
            m.th += v * dt; m.bob += dt * .9; m.age += dt;
          }
          // Lifecycle: fade out at end of life, reappear elsewhere on a new orbit.
          let a = 1;
          if (m.age > m.life) { a = Math.max(0, 1 - (m.age - m.life) / .9); if (a === 0) { m.age = 0; m.life = rand(10, 22); m.th = rand(0, 6.28); m.zone = Math.random() < .5 ? 0 : 1; m.rf = rand(.55, 1); } }
          else if (m.age < .9) a = m.age / .9;
          if (m.hover) a = 1;
          place(m, a);
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }
  }

  /* ---------- 2. Comparison reveal ---------- */
  const cmp = $("cmp");
  onceVisible(cmp, () => cmp.classList.add("is-in"), .15);

  /* ---------- 3. Report to strategy ---------- */
  const fmt = s => String(s).replace(/(\d) %/g, "$1%");
  const rep = E.analyseReport(E.SYNTHETIC_REPORT || "");
  const tb = document.querySelector("#l-report tbody");
  if (tb) tb.innerHTML = rep.subjects.map(s => `<tr><td>${esc(s.subject)}</td><td>${s.grade.toFixed(1)}</td></tr>`).join("");
  if ($("l-avg") && rep.average != null) $("l-avg").textContent = `Average ${rep.average.toFixed(1)} / 20 · Mathematics ${rep.maths ?? "not found"}`;
  const recs = $("l-recs"), box = $("analysis");
  let picks = null, seen = false;
  function showRecs() {
    if (!picks || !seen) return;
    recs.innerHTML = picks.length ? picks.map(c => `<li class="is-rec"><span class="recs__tier">${esc(E.TIERS[c.tier].label)}</span><span class="recs__name">${esc(c.name)}</span><span class="recs__why">${esc(c.city)} · ${esc(fmt(c.reasons[0] || ""))}</span></li>`).join("")
      : '<li class="recs__loading">No programmes match yet. Try the full roadmap below.</li>';
    [...recs.querySelectorAll(".is-rec")].forEach((li, i) => setTimeout(() => li.classList.add("is-on"), reduce ? 0 : 120 + i * 160));
  }
  onceVisible(box, async () => {
    box.classList.add("is-scanning");
    const rows = [...tb.querySelectorAll("tr")];
    for (const r of rows) { r.classList.add("is-read"); await sleep(reduce ? 0 : 170); }
    seen = true; showRecs();
  }, .3);
  let tries = 0;
  (function waitForData() {
    if (!recs) return;
    if (E.ready) {
      const res = E.strategy({ domain: "com", school: "HEC Paris", routeKey: "prepa-ecg", average: rep.average, maths: rep.maths, places: [] });
      picks = ["ambitious", "aligned", "lower-risk", "last-resort"].map(t => res.choices.find(c => c.tier === t)).filter(Boolean);
      showRecs(); return;
    }
    if (++tries > 75) { recs.innerHTML = '<li class="recs__loading">The admissions data could not be loaded. Reload the page to try again.</li>'; return; }
    setTimeout(waitForData, 400);
  })();

  /* ---------- 4. Safety ladder ---------- */
  const ladder = $("l-ladder");
  if (ladder && E.TIERS) ladder.innerHTML = ["ambitious", "aligned", "lower-risk", "last-resort"]
    .map(t => `<li><h3>${esc(E.TIERS[t].label)}</h3><p>${esc(fmt(E.TIERS[t].desc))}</p></li>`).join("");

  /* ---------- 5–6. Route map + rejection ---------- */
  const SCHOOL = "HEC Paris";
  const routes = E.routes("com", SCHOOL);
  const A = routes.find(r => r.key === "prepa-ecg"), B = routes.find(r => r.key === "licence-ast");
  const svg = $("rmap");
  if (svg && A && B) {
    const node = (x, y, stage, title, gloss) =>
      `<g class="rm-node"><circle cx="${x}" cy="${y}" r="9"/><text class="rm-stage" x="${x}" y="${y - 52}" text-anchor="middle">${esc(stage)}</text><text class="rm-title" x="${x}" y="${y - 33}" text-anchor="middle">${esc(title)}</text><text class="rm-gloss" x="${x}" y="${y - 16}" text-anchor="middle">${esc(gloss)}</text></g>`;
    const prepa = A.nodes.find(n => /Prépa ECG/.test(n.title)) || A.nodes[1];
    svg.insertAdjacentHTML("beforeend", `
      <g class="rm-a">
        <path class="rm-line rm-line--a" d="M60 200 C 160 200, 180 100, 290 100 L 560 100 C 700 100, 760 200, 862 200"/>
        ${node(300, 100, `Years 1 and 2 · ${prepa.duration || "duration to be verified"}`, "Prépa ECG", "a business preparatory course")}
        ${node(560, 100, "End of year 2", "Competitive entrance exams", "the concours")}
        <text class="rm-off" x="430" y="134" text-anchor="middle">Unavailable (simulated)</text>
      </g>
      <g class="rm-b">
        <path class="rm-line rm-line--b" d="M60 200 C 160 200, 180 310, 290 310 L 560 310 C 700 310, 760 200, 862 200"/>
        ${node(300, 310, "Years 1 to 3 · 3 years", "University licence", "a bachelor's degree")}
        ${node(560, 310, "After year 3 · 180 ECTS", "Admission sur titre", "direct entry with a degree")}
        <text class="rm-flag" x="430" y="350" text-anchor="middle">Alternative pathway found</text>
      </g>
      <g class="rm-node"><circle cx="60" cy="200" r="9"/><text class="rm-stage" x="24" y="238" text-anchor="start">Today</text><text class="rm-title" x="24" y="258" text-anchor="start">Final year</text><text class="rm-title" x="24" y="277" text-anchor="start">of school</text></g>
      <g class="rm-node rm-dream"><circle cx="870" cy="200" r="13"/><text class="rm-stage" x="912" y="172" text-anchor="end">Your destination</text><text class="rm-title" x="912" y="246" text-anchor="end">${esc(SCHOOL)}</text></g>`);
  }
  const fig = document.querySelector(".rmap"), status = $("l-status"), rej = $("l-reject"), reset = $("l-reset"), dream = $("l-dream");
  if (rej && fig) {
    rej.addEventListener("click", async () => {
      rej.disabled = true;
      fig.classList.add("is-rejected");
      status.innerHTML = "<strong>Route unavailable. Exploring alternatives…</strong> (hypothetical simulation)";
      await sleep(reduce ? 200 : 1300);
      const res = E.reroute(routes, ["prepa-ecg"]);
      if (res.route && res.route.endsAtDream) {
        fig.classList.add("is-found");
        const sc = fig.querySelector(".rmap__scroll");
        if (sc && sc.scrollWidth > sc.clientWidth) sc.scrollTo({ left: sc.scrollWidth, behavior: reduce ? "auto" : "smooth" });
        status.innerHTML = `<strong>Alternative pathway found.</strong> ${esc(res.route.label)}. Same destination: ${esc(SCHOOL)}.`;
        setTimeout(() => dream.classList.add("is-on"), reduce ? 0 : 900);
      } else {
        status.innerHTML = "<strong>No documented alternative remains in this simulation.</strong> The Safety Net lists your other options.";
      }
      rej.hidden = true; reset.hidden = false; reset.focus();
    });
    reset.addEventListener("click", () => {
      fig.classList.remove("is-rejected", "is-found"); dream.classList.remove("is-on");
      status.textContent = "Hypothetical simulation. The current route is the prépa ECG.";
      reset.hidden = true; rej.hidden = false; rej.disabled = false; rej.focus();
    });
  }

  /* ---------- 7. Collaboration illustration ---------- */
  const duo = $("duo");
  onceVisible(duo, () => duo.classList.add("is-in"), .3);

  const cta2 = $("cta2");
  if (cta2) cta2.addEventListener("click", e => { e.preventDefault(); $("cta").click(); });
})();
