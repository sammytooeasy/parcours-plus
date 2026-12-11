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
  // Categories: by programme type (fili), by name for school families, and by discipline from the
  // programmes each institution offers in the engine's official dataset. Nothing here is invented.
  const PROGS = new Map();      // normalised institution name -> Set of programme names (lower case)
  const has = (x, ...t) => t.some(f => x.types.has(f));
  const named = re => x => re.test(norm(x.name));
  const offers = re => x => [...(PROGS.get(norm(x.name)) || [])].some(p => re.test(p));
  const CATS = [
    ["all", "All", () => true],
    ["roadmap", "Roadmap available", x => VERIFIED.has(norm(x.name))],
    ["business", "Business", x => has(x, "Ecole de Commerce")],
    ["engineering", "Engineering", x => has(x, "Ecole d'Ingénieur")],
    ["university", "Universities", x => has(x, "Licence", "Licence_Las")],
    ["iep", "Sciences Po & IEPs", named(/sciences po|etudes politiques/)],
    ["ens", "ENS", named(/normale superieure/)],
    ["health", "Medicine & health", x => has(x, "PASS", "Licence_Las", "IFSI") || offers(/sante|medecine|pharmacie/)(x)],
    ["law", "Law", offers(/droit/)],
    ["maths", "Mathematics", offers(/mathematiques/)],
    ["cs", "Computer science", offers(/informatique/)],
    ["econ", "Economics", offers(/economie/)],
    ["cpge", "Prep classes (CPGE)", x => has(x, "CPGE")],
    ["bts", "BTS", x => has(x, "BTS")],
    ["but", "BUT & IUT", x => has(x, "BUT") || named(/\biut\b/)(x)],
    ["arts", "Arts & design", named(/beaux-arts|\bart(s)?\b|design/)],
    ["architecture", "Architecture", named(/architecture/)],
    ["vet", "Veterinary", named(/veterinaire|vetagro|oniris/)],
    ["apprentice", "Apprenticeships", named(/apprenti|\bcfa\b/)],
    ["social", "Social work", x => has(x, "EFTS")]
  ];
  let cat = "all";
  const cats = $("cats");
  function pool() {
    const test = CATS.find(c => c[0] === cat)[2];
    const TYPE = { com: "Ecole de Commerce", ing: "Ecole d'Ingénieur" };
    const v = [...VERIFIED.values()].map(x => ({ name: x.sc, types: new Set([TYPE[x.dom], ...((ALL.get(norm(x.sc)) || {}).types || [])]), verified: true }));
    const o = [...ALL.values()].filter(x => !VERIFIED.has(norm(x.name)));
    return [...v, ...o].filter(test);
  }
  function fillList() {
    const items = pool().sort((a, b) => (b.verified ? 1 : 0) - (a.verified ? 1 : 0) || a.name.localeCompare(b.name, "fr"));
    list.innerHTML = items.map(x => `<option value="${esc(x.name)}">${x.verified ? "Roadmap available" : esc([...x.types].map(t => FILI[t] || t).slice(0, 2).join(", "))}</option>`).join("");
    const label = CATS.find(c => c[0] === cat)[1];
    input.placeholder = cat === "all" ? `Search ${items.length.toLocaleString("en-GB")} institutions` : `${label}: ${items.length.toLocaleString("en-GB")} institutions`;
  }
  if (cats) {
    cats.innerHTML = CATS.map(([id, label]) => `<button type="button" class="cat" data-cat="${id}" aria-pressed="${id === cat}">${esc(label)}</button>`).join("");
    cats.addEventListener("click", e => {
      const b = e.target.closest("[data-cat]"); if (!b) return;
      cat = b.dataset.cat;
      cats.querySelectorAll("[data-cat]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      fillList(); input.value = ""; describe(); input.focus();
    });
  }
  fillList();
  // Institution list: the official 2025 Parcoursup open data, saved with the site so search never waits on the API.
  fetch("data/institutions-2025.json")
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(rows => { rows.forEach(r => { const k = norm(r.g_ea_lib_vx); if (!k) return; (ALL.get(k) || ALL.set(k, { name: r.g_ea_lib_vx, types: new Set() }).get(k)).types.add(r.fili); }); fillList(); describe(); })
    .catch(() => { hint.textContent = "Only institutions with a documented roadmap can be searched right now."; });
  (function progs(n = 0) {   // disciplines become filterable once the engine's official dataset is loaded
    if (!E.ready) return n < 150 ? setTimeout(() => progs(n + 1), 400) : undefined;
    E.DATA.forEach(d => { const k = norm(d.g_ea_lib_vx); (PROGS.get(k) || PROGS.set(k, new Set()).get(k)).add(norm(d.fil_lib_voe_acc)); });
    fillList();
  })();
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
      : input.value.trim() ? "Choose an institution from the list" : "Pick a category or start typing";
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

  /* ---------- Academic constellation ----------
     Official logos (assets/logos/credits.json: Wikimedia Commons files linked from each institution's
     Wikidata entry, licence recorded per file) orbit on three tilted elliptical rings with depth.
     Fine "route" strands fan behind them and comets travel along the strands. Spec: docs/design/DIRECTION.md. */
  const orbit = $("orbit"), host = $("marks"), svg = $("strands"), home = document.querySelector(".home");
  if (!orbit || !host || !svg) return;
  const NS = "http://www.w3.org/2000/svg";
  const RINGS = [{ rx: 150, n: 4, rev: 70, dir: 1 }, { rx: 250, n: 6, rev: 110, dir: -1 }, { rx: 360, n: 8, rev: 160, dir: 1 }];
  const TILT = -12 * Math.PI / 180, RATIO = 1.9;
  let logos = [], chips = [], spare = [], geo = null, zones = [], running = true, last = 0, nextComet = 1.2, lastStrand = -1, swapT = 20;
  const mode = () => innerWidth < 768 ? "marquee" : innerWidth < 1100 ? "band" : "full";
  const chipEl = l => {
    const el = document.createElement("span"); el.className = "chip";
    el.innerHTML = `<img src="${esc(l.src)}" alt="" width="24" height="24" decoding="async"><span>${esc(l.name)}</span>`;
    return el;
  };
  function layout() {
    const r = orbit.getBoundingClientRect(), W = r.width, H = r.height, m = mode();
    const cx = m === "full" ? W * .72 : W / 2, cy = m === "full" ? H * .46 : H / 2;
    const s = m === "full" ? Math.max(.7, Math.min(1.15, W / 1440)) : Math.min(1, (W / 2 - 70) / 360, (H / 2 - 10) / (360 / RATIO));
    geo = { W, H, cx, cy, s, m };
    // keep-out zones: every hero text/form block, in orbit coordinates
    zones = [...document.querySelectorAll("#hero-center > *, #affil, .home__world")].filter(e => e.offsetParent).map(e => {
      const b = e.getBoundingClientRect();
      return { l: b.left - r.left - 24, t: b.top - r.top - 24, r: b.right - r.left + 24, b: b.bottom - r.top + 24 };
    });
    drawStrands();
  }
  function ringPos(ring, th) {
    const rx = ring.rx * geo.s, ry = rx / RATIO, x = Math.cos(th) * rx, y = Math.sin(th) * ry;
    return [geo.cx + x * Math.cos(TILT) - y * Math.sin(TILT), geo.cy + x * Math.sin(TILT) + y * Math.cos(TILT)];
  }
  let strandPaths = [];
  function drawStrands() {
    const { W, H, cx, cy, s } = geo;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const R = 360 * s, ox = cx - R * 1.05, oy = cy + R / RATIO * 1.35;   // shared origin, bottom-left of the rings
    let html = `<defs><linearGradient id="comet" gradientUnits="objectBoundingBox"><stop offset="0" stop-color="#4338CA" stop-opacity="0"/><stop offset="1" stop-color="#4338CA"/></linearGradient></defs>`;
    strandPaths = [];
    for (let i = 0; i < 28; i++) {
      const a = (-100 + (100 * i) / 27) * Math.PI / 180;         // fan of ~100 degrees, opening up and to the right
      const ex = ox + Math.cos(a) * R * 2.6, ey = oy + Math.sin(a) * R * 1.55;
      const c1x = ox + R * .55, c1y = oy - R * .05, c2x = cx + (ex - cx) * .35, c2y = cy + (ey - cy) * .35;
      const d = `M${ox.toFixed(1)} ${oy.toFixed(1)} C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      strandPaths.push(d);
      html += `<path class="s" d="${d}" opacity="${i % 3 === 2 ? .18 : .35}"/>`;
    }
    svg.innerHTML = html;
  }
  function place(c, t) {
    const ring = RINGS[c.ring], th = c.th0 + c.dir * (t * 2 * Math.PI / ring.rev);
    const [x, y] = ringPos(ring, th), z = (Math.sin(th) + 1) / 2;   // front half of the ellipse is nearer
    const w = c.el.offsetWidth || 140, h = 36, sc = .78 + .22 * z;
    const box = { l: x - w * sc / 2, r: x + w * sc / 2, t: y - h * sc / 2, b: y + h * sc / 2 };
    const blocked = zones.some(q => box.r > q.l && box.l < q.r && box.b > q.t && box.t < q.b) || box.l < 0 || box.r > geo.W || box.t < 0 || box.b > geo.H;
    c.x = x; c.y = y; c.box = box; c.z = z;
    c.el.style.transform = `translate3d(${(x - w / 2).toFixed(1)}px, ${(y - h / 2).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
    c.el.style.opacity = blocked || c.fading ? 0 : (.45 + .55 * z).toFixed(3);
    c.el.style.filter = z < .5 ? `blur(${(1.2 * (1 - z * 2)).toFixed(2)}px)` : "none";
    c.el.style.zIndex = String(Math.round(z * 100));
  }
  function hideOverlaps() {   // two chips crossing on the tilted rings: the farther one steps back
    for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
      const a = chips[i].box, b = chips[j].box;
      if (a && b && a.r > b.l - 6 && a.l < b.r + 6 && a.b > b.t - 4 && a.t < b.b + 4) (chips[i].z < chips[j].z ? chips[i] : chips[j]).el.style.opacity = 0;
    }
  }
  function build() {
    host.innerHTML = ""; chips = []; spare = [];
    const m = mode();
    if (m === "marquee") {   // two identical runs make a seamless loop
      [...logos, ...logos].forEach(l => host.appendChild(chipEl(l)));
      svg.innerHTML = "";
      return;
    }
    const order = [...logos];
    let k = 0;
    RINGS.forEach((ring, ri) => {
      for (let i = 0; i < ring.n && k < order.length; i++, k++) {
        const el = chipEl(order[k]); host.appendChild(el);
        chips.push({ el, ring: ri, dir: ring.dir, th0: (i / ring.n) * 2 * Math.PI + ri * .5, logo: order[k] });
      }
    });
    spare = order.slice(k);
    layout();
    const t = reduce ? 0 : performance.now() / 1000;
    chips.forEach(c => place(c, t)); hideOverlaps();
    if (!reduce) chips.forEach((c, i) => { c.el.animate([{ opacity: 0 }, { opacity: c.el.style.opacity }], { duration: 700, delay: 150 + i * 60, fill: "backwards", easing: "ease-out" }); });
  }
  function comet() {
    if (!strandPaths.length) return;
    let i; do { i = Math.floor(Math.random() * strandPaths.length); } while (i === lastStrand && strandPaths.length > 1);
    lastStrand = i;
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", strandPaths[i]); p.setAttribute("class", "c");
    svg.appendChild(p);
    const L = p.getTotalLength();
    p.style.strokeDasharray = `90 ${L + 90}`;
    const a = p.animate([{ strokeDashoffset: 90 }, { strokeDashoffset: -L }], { duration: 2400, easing: "ease-in-out" });
    a.onfinish = () => {
      p.remove();
      const near = chips.filter(c => c.ring === 0 && +c.el.style.opacity > .4);
      const hit = near[Math.floor(Math.random() * near.length)];
      if (hit) { hit.el.classList.add("is-hit"); setTimeout(() => hit.el.classList.remove("is-hit"), 400); }
    };
  }
  function swap() {   // crossfade one orbiting logo for one waiting off-stage, so all institutions appear over time
    if (!spare.length || !chips.length) return;
    const c = chips[Math.floor(Math.random() * chips.length)];
    c.fading = true;
    setTimeout(() => {
      spare.push(c.logo); c.logo = spare.shift();
      const n = chipEl(c.logo); c.el.innerHTML = n.innerHTML; c.fading = false;
    }, 400);
  }
  let raf = 0;
  function tick(now) {
    raf = 0;
    if (!running || document.hidden || mode() === "marquee") return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const t = now / 1000;
    chips.forEach(c => place(c, t));
    hideOverlaps();
    if ((nextComet -= dt) <= 0) { if (svg.querySelectorAll(".c").length < 2) comet(); nextComet = 3.2; }
    if ((swapT -= dt) <= 0) { swap(); swapT = 20; }
    raf = requestAnimationFrame(tick);
  }
  const start = () => { if (reduce || raf) return; last = performance.now(); raf = requestAnimationFrame(tick); };
  fetch("assets/logos/credits.json").then(r => r.json()).then(list => {
    logos = list;
    build(); start();
    let lastMode = mode();
    let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (mode() !== lastMode) { lastMode = mode(); build(); start(); } else if (lastMode !== "marquee") { layout(); if (reduce) { chips.forEach(c => place(c, 0)); hideOverlaps(); } } }, 120); });
    // the form grows when grades are extracted: refresh the keep-out zones
    new ResizeObserver(() => { if (geo && mode() !== "marquee") { layout(); if (reduce) { chips.forEach(c => place(c, 0)); hideOverlaps(); } } }).observe($("hero-center"));
    new IntersectionObserver(es => { running = es[0].isIntersecting; if (running) start(); }).observe(home);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && running) start(); });
  }).catch(() => { orbit.hidden = true; });
})();
