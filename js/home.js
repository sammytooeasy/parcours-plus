// Parcours+ home: hero constellation + start card. The start card drives the existing workspace (js/app.js)
// through its own controls, so the engine, Supabase sync and GPS stay the single source of truth.
// Reports are read on this device only (text, or PDF via pdf.js); nothing is uploaded or stored.
(function () {
  const PP = window.PP || {}, E = PP.engine;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!E) return;
  const API = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-parcoursup/exports/json";
  const MAX_BYTES = 5 * 1024 * 1024;
  let reportText = "";

  /* ---------- Institution search: documented roadmaps + every institution in the 2025 open data ---------- */
  const VERIFIED = new Map();   // normalised name -> {domain, school}
  for (const [dom, list] of Object.entries(E.SCHOOLS)) for (const sc of list) VERIFIED.set(norm(sc), { dom, sc });
  const ALL = new Map();        // normalised name -> {name, types:Set}
  const FILI = { "BTS": "BTS (two-year vocational diploma)", "BUT": "BUT (three-year university technology degree)", "CPGE": "Preparatory class (CPGE)",
    "Licence": "University bachelor's (licence)", "Licence_Las": "Licence with health access (LAS)", "PASS": "Medicine access year (PASS)",
    "Ecole d'Ingénieur": "Engineering school", "Ecole de Commerce": "Business school", "IFSI": "Nursing school (IFSI)",
    "EFTS": "Social work school", "Autre formation": "Other programme" };
  const list = $("inst-list"), input = $("start-school"), hint = $("start-school-hint");
  function fillList() {
    const v = [...VERIFIED.values()].map(x => `<option value="${esc(x.sc)}">Roadmap available</option>`);
    const o = [...ALL.values()].filter(x => !VERIFIED.has(norm(x.name))).sort((a, b) => a.name.localeCompare(b.name, "fr"))
      .map(x => `<option value="${esc(x.name)}">${esc([...x.types].map(t => FILI[t] || t).slice(0, 2).join(", "))}</option>`);
    list.innerHTML = v.join("") + o.join("");
  }
  fillList();
  fetch(API + "?" + new URLSearchParams({ select: "g_ea_lib_vx,fili", group_by: "g_ea_lib_vx,fili" }))
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(rows => { rows.forEach(r => { const k = norm(r.g_ea_lib_vx); if (!k) return; (ALL.get(k) || ALL.set(k, { name: r.g_ea_lib_vx, types: new Set() }).get(k)).types.add(r.fili); }); fillList(); describe(); })
    .catch(() => { hint.textContent = "Only institutions with a documented roadmap can be searched right now."; });
  function lookup() {
    const k = norm(input.value);
    if (VERIFIED.has(k)) return { kind: "verified", ...VERIFIED.get(k) };
    if (ALL.has(k)) return { kind: "data", name: ALL.get(k).name };
    return { kind: "none" };
  }
  function describe() {
    const r = lookup();
    hint.className = "start__hint" + (r.kind === "verified" ? " is-ok" : "");
    hint.textContent = r.kind === "verified" ? "Roadmap available" : r.kind === "data" ? "Pathways not yet documented: official programme data only"
      : input.value.trim() ? "Choose an institution from the list" : "Search more than 3,000 institutions";
  }
  input.addEventListener("input", describe);
  describe();

  /* ---------- Report reading (on device) ---------- */
  const err = msg => { $("start-error").textContent = msg || ""; };
  function showExtract(res, source) {
    const box = $("extract"); box.hidden = false;
    if (!res.subjects.length) { box.innerHTML = `<p><strong>No grades found in ${esc(source)}.</strong> Use lines such as "Mathematics: 15.5", or try the instant demo.</p>`; return; }
    box.innerHTML = `<p class="extract__head"><strong>${res.subjects.length} subjects found. Please check them.</strong><span>Average ${res.average != null ? res.average.toFixed(1) : "not found"} / 20</span></p>
      <ul>${res.subjects.map(s => `<li><span>${esc(s.subject)}</span><b>${s.grade.toFixed(1)}</b></li>`).join("")}</ul>
      <p class="extract__note">From ${esc(source)}. You can correct any grade in your roadmap.</p>`;
  }
  async function pdfText(file) {
    const pdfjs = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const lines = [];
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const rows = new Map();   // group text runs into lines by vertical position
      for (const it of (await (await doc.getPage(p)).getTextContent()).items) { const y = Math.round(it.transform[5]); (rows.get(y) || rows.set(y, []).get(y)).push(it); }
      [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, r]) => lines.push(r.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(" ")));
    }
    return lines.join("\n");
  }
  $("start-file").addEventListener("change", async e => {
    err();
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > MAX_BYTES) { err("That file is larger than 5 MB. Please use a smaller export."); return; }
    $("drop-main").textContent = `Reading ${file.name}…`;
    try {
      reportText = /\.pdf$/i.test(file.name) || file.type === "application/pdf" ? await pdfText(file) : await file.text();
      $("drop-main").textContent = file.name;
      showExtract(E.analyseReport(reportText), file.name);
    } catch (x) { reportText = ""; $("drop-main").textContent = "Upload PDF or text"; err("This file could not be read. Try a text export, or the instant demo."); }
  });

  /* ---------- Generate ---------- */
  const press = sel => { const b = document.querySelector(sel); if (b && b.getAttribute("aria-pressed") !== "true") b.click(); return !!b; };
  const go = el => el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  function generateVerified(dom, school, text) {
    $("undoc").hidden = true;
    press(`#domain-toggle [data-domain="${CSS.escape(dom)}"]`);
    setTimeout(() => {
      if (!press(`#school-cards [data-school="${CSS.escape(school)}"]`)) { err("That institution could not be selected. Please try again."); return; }
      if (text) { $("report").value = text; $("analyse-btn").click(); }
      renderSummary(); go($("summary"));
    }, 50);
  }
  async function showUndocumented(name) {
    const box = $("undoc"); box.hidden = false;
    box.innerHTML = `<h2>${esc(name)}</h2><p class="undoc__lead">Admission pathways for this institution are not yet documented in Parcours+, so we will not guess them. Here are its programmes in the official 2025 Parcoursup data.</p><p class="muted" id="undoc-loading">Loading programmes…</p>`;
    go(box);
    try {
      const q = new URLSearchParams({ select: "fil_lib_voe_acc,ville_etab,taux_acces_ens,lien_form_psup", where: `g_ea_lib_vx="${name.replace(/["\\]/g, "")}"`, limit: "40" });
      const r = await fetch(API + "?" + q); if (!r.ok) throw new Error(r.status);
      const rows = (await r.json()).slice(0, 40);
      const safe = u => /^https:\/\//.test(u || "") ? u : null;
      box.querySelector("#undoc-loading").outerHTML = rows.length ? `<ul class="undoc__list">${rows.map(d => `<li><span><strong>${esc(d.fil_lib_voe_acc)}</strong><span class="muted"> · ${esc(d.ville_etab)}</span></span><span class="undoc__meta">${d.taux_acces_ens == null ? "Access rate not published" : `Access rate ${d.taux_acces_ens}% in 2025`}${safe(d.lien_form_psup) ? ` · <a href="${esc(safe(d.lien_form_psup))}" target="_blank" rel="noopener">Official page</a>` : ""}</span></li>`).join("")}</ul>
        <p class="muted small">Want the full experience? Try a documented roadmap such as HEC Paris or École polytechnique.</p>` : '<p class="muted">No programmes found for this name.</p>';
    } catch (x) { const l = box.querySelector("#undoc-loading"); if (l) l.textContent = "The official data could not be loaded. Please try again."; }
  }
  $("start").addEventListener("submit", e => {
    e.preventDefault(); err();
    const r = lookup();
    if (r.kind === "none") { err("Choose an institution from the list."); input.focus(); return; }
    if (r.kind === "data") { showUndocumented(r.name); return; }
    if (!reportText) { err("Upload a school report first, or try the instant demo."); return; }
    if (!E.analyseReport(reportText).subjects.length) { err("No grades were found in that report. Check the format, or try the instant demo."); return; }
    generateVerified(r.dom, r.sc, reportText);
  });
  $("start-demo").addEventListener("click", () => {
    err();
    reportText = E.SYNTHETIC_REPORT || "";
    input.value = "HEC Paris"; describe();
    showExtract(E.analyseReport(reportText), "the synthetic demo report");
    $("drop-main").textContent = "Synthetic demo report";
    generateVerified("com", "HEC Paris", reportText);
  });

  $("quick-demo").addEventListener("click", () => $("start-demo").click());

  /* ---------- Summary bar ---------- */
  function renderSummary() {
    const school = document.querySelector("#school-cards [aria-pressed='true']");
    const name = school ? school.dataset.school : "your dream institution";
    document.querySelectorAll(".js-school").forEach(n => n.textContent = name);
    const rows = [...document.querySelectorAll("#grades-body tr")].map(tr => {
      const th = tr.querySelector("th"), inp = tr.querySelector("input");
      return th && inp ? { s: th.textContent.trim(), g: parseFloat(inp.value) } : null;
    }).filter(x => x && !isNaN(x.g)).sort((a, b) => b.g - a.g);
    const one = v => v === "" || isNaN(+v) ? "" : (+v).toFixed(1);
    const avg = one($("avg").value), maths = one($("maths").value);
    $("summary").innerHTML = `<div class="summary__item summary__item--school"><span>Dream institution</span><strong>${esc(name)}</strong></div>
      <div class="summary__item"><span>Average</span><strong>${avg ? avg + " / 20" : "Not set"}</strong></div>
      <div class="summary__item"><span>Mathematics</span><strong>${maths ? maths + " / 20" : "Not set"}</strong></div>
      <div class="summary__item"><span>Strongest subjects</span><strong>${rows.slice(0, 2).map(r => esc(r.s)).join(", ") || "Not set"}</strong></div>
      <a class="summary__edit" href="#details">Edit details</a>`;
  }
  document.addEventListener("click", e => { if (e.target.closest("#school-cards, #domain-toggle")) setTimeout(renderSummary, 30); });
  document.addEventListener("input", e => { if (e.target.closest("#details, #grades-body") || e.target.id === "avg" || e.target.id === "maths") renderSummary(); });
  setTimeout(renderSummary, 0);

  /* ---------- Pricing dialog ---------- */
  const dlg = $("pricing");
  $("pricing-btn").addEventListener("click", () => { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); });
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

  /* ---------- Academic constellation ---------- */
  // Field icons are generic glyphs drawn for Parcours+, not institutional logos. Names are shown for
  // illustration only and imply no affiliation or endorsement.
  const ICON = {
    business: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
    engineering: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
    university: '<path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
    research: '<path d="M4 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H4zM20 5h-4a3 3 0 0 0-3 3"/>',
    politics: '<path d="M12 4v16M6 8h12M6 8l-3 6h6zM18 8l-3 6h6zM8 20h8"/>',
    health: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>',
    arts: '<path d="M12 4a8 8 0 1 0 0 16c1.5 0 2-1 1.5-2s.2-2 1.5-2H18a3 3 0 0 0 3-3c0-5-4-9-9-9z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="8" r="1"/><circle cx="16" cy="11" r="1"/>',
    architecture: '<path d="M12 3l-7 17M12 3l7 17M7.5 14h9M12 3v3"/>',
    veterinary: '<circle cx="7" cy="9" r="1.6"/><circle cx="17" cy="9" r="1.6"/><circle cx="10" cy="5.5" r="1.6"/><circle cx="14" cy="5.5" r="1.6"/><path d="M12 12c-3 0-5 3-5 5s2 2 5 1c3 1 5 1 5-1s-2-5-5-5z"/>',
    prep: '<path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3"/>',
    vocational: '<path d="M14 6a4 4 0 0 0-5 5l-5 5 3 3 5-5a4 4 0 0 0 5-5l-2 2-3-3z"/>',
    maths: '<path d="M18 5H7l6 7-6 7h11"/>'
  };
  const POOL = [
    ["HEC Paris", "business"], ["ESSEC", "business"], ["ESCP", "business"], ["EDHEC", "business"], ["emlyon", "business"], ["IÉSEG", "business"],
    ["École polytechnique", "engineering"], ["CentraleSupélec", "engineering"], ["MINES Paris", "engineering"], ["École des Ponts", "engineering"], ["INSA Lyon", "engineering"],
    ["Université Paris-Saclay", "university"], ["Sorbonne Université", "university"], ["Université Paris Cité", "university"], ["Paris Dauphine-PSL", "university"],
    ["Université Paris-Panthéon-Assas · Law", "university"], ["UPEC", "university"], ["ENS-PSL", "research"], ["ENS de Lyon", "research"], ["ENS Paris-Saclay", "research"], ["INSA Toulouse", "engineering"],
    ["Sciences Po", "politics"], ["Sciences Po Lyon", "politics"], ["Medicine · PASS & LAS", "health"], ["Pharmacy", "health"], ["Nursing · IFSI", "health"],
    ["Maths & computer science", "maths"], ["Beaux-Arts de Paris", "arts"], ["Arts & design", "arts"], ["ENSA Paris-Belleville · Architecture", "architecture"],
    ["Vet school · ENVA", "veterinary"], ["CPGE preparatory classes", "prep"], ["BUT · IUT", "vocational"], ["BTS", "vocational"], ["Apprenticeships", "vocational"]
  ];
  const host = $("marks"), hero = document.querySelector(".home"), center = $("hero-center"), sky = $("sky");
  if (!host || !hero || !center) return;
  const rand = (a, b) => a + Math.random() * (b - a);
  const mq = () => window.innerWidth;
  const count = () => mq() < 700 ? 0 : mq() < 1200 ? 8 : 16;
  let order = POOL.map((_, i) => i).sort(() => Math.random() - .5), cursor = 0;
  const nextInst = () => POOL[order[cursor++ % order.length]];
  function makeMark(i, n) {
    const el = document.createElement("button");
    el.type = "button"; el.tabIndex = -1; el.className = "mark-i";
    const m = { el, z: rand(.55, 1), zone: i % 2, rf: rand(.5, 1), th: (i / n) * Math.PI * 2, dir: i % 2 ? 1 : -1,
      occ: 1, speed: rand(.1, .2), bob: rand(0, 6.28), life: rand(9, 18), age: rand(0, 5), shoot: 0, hover: false, w: 0, h: 0, p: null };
    assign(m, nextInst());
    el.addEventListener("mouseenter", () => m.hover = true); el.addEventListener("mouseleave", () => m.hover = false);
    el.addEventListener("click", () => { const v = VERIFIED.get(norm(m.name)); input.value = v ? v.sc : m.name; describe(); input.focus(); });
    host.appendChild(el);
    return m;
  }
  function assign(m, [name, cat]) {
    m.name = name;
    const ok = VERIFIED.has(norm(name));
    m.el.style.setProperty("--fs", `${Math.round(12 + m.z * 4)}px`);
    m.el.innerHTML = `<span class="mark-i__in"><svg class="mark-i__ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[cat]}</svg><span>${esc(name)}</span>${ok ? '<span class="mark-i__ok" title="Roadmap available"></span>' : ""}</span>`;
    m.w = m.el.offsetWidth; m.h = m.el.offsetHeight;
  }
  let marks = [], W = 0, H = 0, protect = null, zones = [];
  function build() {
    host.innerHTML = ""; marks = [];
    const n = reduce ? Math.min(count(), 10) : count();
    for (let i = 0; i < n; i++) marks.push(makeMark(i, n));
    measure();
    marks.forEach(m => { respawn(m); m.p = pos(m); });
    marks.forEach((m, i) => setTimeout(() => m.el.classList.add("is-on"), reduce ? 0 : 300 + i * 90));
  }
  function measure() {
    const r = host.getBoundingClientRect(), c = center.getBoundingClientRect();
    W = r.width; H = r.height;
    protect = { l: c.left - r.left - 24, r: c.right - r.left + 24, t: c.top - r.top - 12, b: c.bottom - r.top + 12 };
    marks.forEach(m => { m.w = m.el.offsetWidth; m.h = m.el.offsetHeight; });
    const side = protect.l;
    zones = [{ cx: side / 2, cy: H / 2, rx: Math.max(10, side / 2 - 70), ry: H * .4 }, { cx: W - side / 2, cy: H / 2, rx: Math.max(10, side / 2 - 70), ry: H * .4 }];
  }
  function pos(m) {
    const z = zones[m.zone];
    const x = z.cx + Math.cos(m.th) * z.rx * m.rf, y = z.cy + Math.sin(m.th) * z.ry * m.rf + Math.sin(m.bob) * 5;
    return [Math.min(W - m.w / 2 - 8, Math.max(m.w / 2 + 8, x)), Math.min(H - m.h / 2 - 8, Math.max(m.h / 2 + 8, y))];
  }
  function clear(x, y, m) {   // 0 over the text/product column, 1 well clear of it
    const hw = m.w / 2, hh = m.h / 2;
    const dx = Math.max(protect.l - (x + hw), (x - hw) - protect.r, 0), dy = Math.max(protect.t - (y + hh), (y - hh) - protect.b, 0);
    return Math.min(1, Math.max(dx, dy) / 30);
  }
  function place(m, a) {
    const [x, y] = pos(m); m.p = [x, y];
    const vis = clear(x, y, m);
    m.el.style.transform = `translate3d(${(x - m.w / 2).toFixed(1)}px, ${(y - m.h / 2).toFixed(1)}px, 0)`;
    m.el.style.opacity = (a * vis * m.occ * (0.5 + m.z * 0.5)).toFixed(3);
    m.el.style.pointerEvents = vis > .5 && a > .5 ? "auto" : "none";
  }
  function respawn(m) {   // re-enter at the free spot farthest from every other badge
    let best = null, bestD = -1;
    for (let k = 0; k < 12; k++) {
      m.th = rand(0, 6.28); m.zone = Math.random() < .5 ? 0 : 1; m.rf = rand(.45, 1);
      const [x, y] = pos(m);
      const d = Math.min(...marks.filter(o => o !== m && o.p).map(o => Math.hypot((o.p[0] - x) / ((o.w + m.w) / 2), (o.p[1] - y) / ((o.h + m.h) / 2 + 8))), 9);
      if (d > bestD) { bestD = d; best = [m.th, m.zone, m.rf]; }
    }
    [m.th, m.zone, m.rf] = best;
  }
  function separate() {
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
      const a = marks[i], b = marks[j];
      if (a.p && b.p && Math.abs(a.p[0] - b.p[0]) < (a.w + b.w) / 2 + 6 && Math.abs(a.p[1] - b.p[1]) < (a.h + b.h) / 2 + 4) {
        const back = a.z < b.z ? a : b; if (!back.hover) { back.th += 0.04 * back.dir; back.rf = Math.max(.35, Math.min(1, back.rf + (back.p[1] < (a === back ? b : a).p[1] ? -.01 : .01))); }
      }
    }
  }
  build();
  let lastW = window.innerWidth;
  window.addEventListener("resize", () => { if (Math.abs(window.innerWidth - lastW) > 80) { lastW = window.innerWidth; build(); } else measure(); if (reduce) marks.forEach(m => place(m, 1)); });
  if (reduce) { marks.forEach(m => place(m, 1)); return; }
  let running = true, last = performance.now(), nextShoot = 3, nextMeteor = 1.5;
  function meteor() {
    if (!sky || mq() < 700) return;
    const s = document.createElement("span"); s.className = "meteor";
    s.style.left = `${rand(55, 100)}%`; s.style.top = `${rand(-5, 30)}%`; s.style.setProperty("--d", `${rand(3.5, 6).toFixed(1)}s`);
    sky.appendChild(s); s.addEventListener("animationend", () => s.remove());
  }
  function tick(now) {
    if (!running || document.hidden) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if ((nextShoot -= dt) <= 0) {
      const c = marks.filter(m => !m.hover && !m.shoot), m = c[Math.floor(Math.random() * c.length)];
      if (m) { m.shoot = 1.2; m.el.classList.add("is-shooting"); }
      nextShoot = rand(4.5, 8);
    }
    if ((nextMeteor -= dt) <= 0) { meteor(); nextMeteor = rand(4.2, 8.7); }
    separate();
    const hit = new Set();
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
      const p = marks[i], q = marks[j];
      if (p.p && q.p && Math.abs(p.p[0] - q.p[0]) < (p.w + q.w) / 2 + 4 && Math.abs(p.p[1] - q.p[1]) < (p.h + q.h) / 2 + 2) hit.add(p.hover ? q : q.hover ? p : (p.z < q.z ? p : q));
    }
    for (const m of marks) m.occ += ((hit.has(m) ? 0 : 1) - m.occ) * Math.min(1, dt * 10);
    for (const m of marks) {
      if (!m.hover) {
        let v = m.speed * (m.zone ? 1 : -1);
        if (m.shoot > 0) {
          m.shoot -= dt; v *= 12;
          const sd = m.zone ? 1 : -1, z = zones[m.zone], vx = -Math.sin(m.th) * z.rx * sd, vy = Math.cos(m.th) * z.ry * sd;
          m.el.style.setProperty("--trail", `${(Math.atan2(vy, vx) * 180 / Math.PI).toFixed(0)}deg`);
          if (m.shoot <= 0) { m.shoot = 0; m.el.classList.remove("is-shooting"); }
        }
        m.th += v * dt; m.bob += dt * .9; m.age += dt;
      }
      let a = 1;   // lifecycle: fade out, swap to the next institution in the rotation, fade back in elsewhere
      if (m.age > m.life) { a = Math.max(0, 1 - (m.age - m.life) / .8); if (a === 0) { m.age = 0; m.life = rand(9, 18); assign(m, nextInst()); respawn(m); } }
      else if (m.age < .8) a = m.age / .8;
      if (m.hover) a = 1;
      place(m, a);
    }
    requestAnimationFrame(tick);
  }
  new IntersectionObserver(es => { running = es[0].isIntersecting; if (running) { last = performance.now(); requestAnimationFrame(tick); } }).observe(hero);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && running) { last = performance.now(); requestAnimationFrame(tick); } });
})();
