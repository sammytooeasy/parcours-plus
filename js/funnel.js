// Parcours+ : parcours en écrans successifs (un seul choix par écran).
// Le moteur (js/engine.js) reste la seule source des chemins ; Supabase (js/sync.js) sauvegarde et synchronise.
// Le bulletin est lu sur l'appareil, par des règles fixes : rien n'est envoyé ni stocké.
(function () {
  "use strict";
  const PP = window.PP || {}, E = PP.engine, S = PP.sync;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const fr = n => n == null || Number.isNaN(+n) ? "–" : (+n).toFixed(1).replace(".", ",");
  const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = ms => new Promise(r => setTimeout(r, reduce ? Math.min(ms, 60) : ms));
  if (!E) return;

  /* ---------- État ---------- */
  const st = { step: 0, domain: "com", school: null, average: 14, maths: 14, subjects: [], routes: [], off: [], current: null, choices: [], notes: [] };

  /* ---------- Données : open data officielle (copie enregistrée si l'API est lente) ---------- */
  const dataReady = E.load({ timeoutMs: 8000, snapshotUrl: E.SNAPSHOT.url }).catch(() => null);

  /* ---------- Logos (Wikimedia Commons, licence par fichier dans credits.json) ---------- */
  let LOGOS = [];
  const logoOf = name => { const k = norm(name); const l = LOGOS.find(x => norm(x.name) === k); return l ? l.src : null; };
  const mono = name => esc(String(name).replace(/^(École|Ecole)\s+(des|de|du|d')?\s*/i, "").split(/[\s-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase());
  const logosReady = fetch("assets/logos/credits.json").then(r => r.json()).then(l => { LOGOS = l; }).catch(() => {});

  /* ---------- Navigation ---------- */
  const PROG = [0, 22, 48, 64, 80, 90, 100];
  function go(n, push = true) {
    if (n === st.step) return;
    const from = document.querySelector(".screen.is-active");
    const to = document.querySelector(`.screen[data-screen="${n}"]`);
    if (!to) return;
    if (from) { from.classList.add("is-leaving"); from.classList.remove("is-active"); setTimeout(() => from.classList.remove("is-leaving"), 600); }
    to.classList.add("is-active"); to.scrollTop = 0;
    st.step = n; document.body.dataset.step = n;
    $("progress").firstElementChild.style.width = PROG[n] + "%";
    $("back").hidden = n === 0 || n === 3;
    if (push) history.pushState({ step: n }, "", n ? `#etape-${n}` : location.pathname);
    const h = to.querySelector("h1, h2"); if (h && n) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
    onEnter(n);
  }
  addEventListener("popstate", e => {
    let n = (e.state && e.state.step) || 0;
    if (n === 3) n = 2;                      // l'écran d'analyse ne se rejoue pas en arrière
    if (n >= 4 && !st.routes.length) n = st.school ? 2 : 1;
    go(n, false);
  });
  $("back").addEventListener("click", () => history.back());
  document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go(+b.dataset.go); });
  history.replaceState({ step: 0 }, "", location.pathname);

  function onEnter(n) {
    if (n === 4) { drawReveal(); drawMap($("map"), { mode: "reveal" }); }
    if (n === 1) renderSchools();
    if (n === 6) renderPlan();
  }

  /* ---------- 1. École de rêve ---------- */
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
    st.domain = t.dataset.dom;
    document.querySelectorAll(".tab").forEach(x => x.setAttribute("aria-selected", String(x === t)));
    renderSchools();
  }));
  function renderSchools() {
    $("schools").innerHTML = (E.SCHOOLS[st.domain] || []).map((s, i) => {
      const src = logoOf(s);
      return `<button type="button" class="school" role="listitem" data-school="${esc(s)}" aria-pressed="${s === st.school}" style="animation-delay:${i * 35}ms">
        ${src ? `<img src="${esc(src)}" alt="">` : `<b class="mono" aria-hidden="true">${mono(s)}</b>`}<span>${esc(s)}</span></button>`;
    }).join("");
  }
  $("schools").addEventListener("click", e => {
    const b = e.target.closest("[data-school]"); if (!b) return;
    st.school = b.dataset.school;
    $("schools").querySelectorAll(".school").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    setTimeout(() => go(2), reduce ? 0 : 280);
  });

  /* ---------- 2. Profil ---------- */
  function syncSlider(id) {
    const el = $(id), v = +el.value;
    $(`${id}-out`).textContent = fr(v);
    el.style.setProperty("--fill", ((v - el.min) / (el.max - el.min) * 100) + "%");
    st[id === "avg" ? "average" : "maths"] = v;
  }
  ["avg", "maths"].forEach(id => { $(id).addEventListener("input", () => { syncSlider(id); st.subjects = []; $("import-note").textContent = "Ton bulletin est lu sur ton appareil, par des règles fixes (pas d'IA). Il n'est jamais envoyé ni stocké."; }); syncSlider(id); });
  function applyReport(text, label) {
    const r = E.analyseReport(text);
    if (!r.subjects.length) { $("err").textContent = `Aucune note trouvée dans ${label}. Écris des lignes comme « Mathématiques : 15,5 », ou utilise les curseurs.`; return false; }
    st.subjects = r.subjects;
    if (r.average != null) { $("avg").value = Math.max(8, Math.min(20, r.average)); syncSlider("avg"); }
    if (r.maths != null) { $("maths").value = Math.max(6, Math.min(20, r.maths)); syncSlider("maths"); }
    $("import-note").innerHTML = `<strong>${r.subjects.length} matières lues</strong> dans ${esc(label)} : moyenne ${fr(r.average)}, maths ${fr(r.maths)}. Vérifie les curseurs et corrige si besoin.`;
    return true;
  }
  async function pdfText(file) {
    const pdfjs = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const lines = [];
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const rows = new Map();
      for (const it of (await (await doc.getPage(p)).getTextContent()).items) { const y = Math.round(it.transform[5]); (rows.get(y) || rows.set(y, []).get(y)).push(it); }
      [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, r]) => lines.push(r.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(" ")));
    }
    return lines.join("\n");
  }
  $("file").addEventListener("change", async e => {
    $("err").textContent = "";
    const f = e.target.files && e.target.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { $("err").textContent = "Fichier trop lourd (5 Mo maximum)."; return; }
    $("import-note").textContent = `Lecture de ${f.name}…`;
    try { applyReport(/\.pdf$/i.test(f.name) || f.type === "application/pdf" ? await pdfText(f) : await f.text(), f.name); }
    catch (x) { $("err").textContent = "Ce fichier n'a pas pu être lu. Essaie un export texte, ou utilise les curseurs."; }
    e.target.value = "";
  });
  $("fake").addEventListener("click", () => { $("err").textContent = ""; applyReport(E.SYNTHETIC_REPORT, "le bulletin fictif"); });
  $("analyse").addEventListener("click", () => { if (!st.school) { go(1); return; } analyse(); });

  /* ---------- 3. Analyse : les vraies étapes du calcul ---------- */
  async function analyse() {
    go(3);
    const src = logoOf(st.school); const img = $("pulse-logo");
    if (src) { img.src = src; img.hidden = false; } else img.hidden = true;
    const ol = $("checks");
    const steps = ["Lecture de ton profil", "Recherche dans l'open data Parcoursup 2025", `Calcul des chemins vers ${st.school}`, "Préparation de ton filet de sécurité"];
    ol.innerHTML = steps.map(s => `<li><i></i><span>${esc(s)}</span></li>`).join("");
    const li = [...ol.children];
    const tick = async (i, work) => { li[i].classList.add("on"); const t = wait(650); await work; await t; li[i].classList.add("done"); };
    await tick(0, null);
    await tick(1, dataReady.then(() => { if (E.ready) li[1].lastChild.textContent = `${E.DATA.length.toLocaleString("fr-FR")} formations Parcoursup 2025 passées en revue`; }));
    await tick(2, Promise.resolve().then(() => { st.routes = E.routes(st.domain, st.school); st.off = []; st.current = st.routes.find(r => r.kind === "primary") || st.routes[0]; }));
    await tick(3, Promise.resolve());
    await wait(350);
    if (S && S.user) persist();
    go(4);
  }

  /* ---------- 4-5. Carte des chemins ---------- */
  function lanesFor() { return st.routes.filter(r => r.endsAtDream); }
  function drawMap(host, { mode }) {
    const lanes = lanesFor();
    const W = Math.max(320, host.clientWidth || host.parentElement.clientWidth), small = W < 640;
    const top = 30, gap = small ? 92 : 104, H = top + gap * lanes.length + 10;
    const x0 = small ? 46 : 92, x1 = W - (small ? 96 : 120), yc = top + gap * (lanes.length - 1) / 2 + 22;
    const laneY = i => top + i * gap + 22;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`Chemins vers ${st.school}`)}">`;
    const paths = [];
    lanes.forEach((r, i) => {
      const y = laneY(i), steps = r.nodes.filter(n => n.id !== "now" && n.id !== "dream");
      const a = x0 + (small ? 30 : 130), b = x1 - (small ? 36 : 120);
      const d = `M${x0} ${yc} C${x0 + 40} ${yc} ${a - 40} ${y} ${a} ${y} L${b} ${y} C${b + 40} ${y} ${x1 - 40} ${yc} ${x1} ${yc}`;
      const off = st.off.includes(r.key), chosen = mode === "reroute" && st.current && st.current.key === r.key;
      const cls = off ? "off" : chosen ? "chosen" : r.kind;
      paths.push({ r, d, cls, chosen });
      svg += `<path class="lane-path ${cls}" id="lane-${esc(r.key)}-${host.id}" d="${d}"/>`;
      const tagTxt = off ? "Refusé (simulation)" : chosen ? "Nouveau chemin" : r.kind === "primary" ? "Chemin principal" : "Autre chemin";
      svg += `<text class="lane-title${off ? " off" : ""}${small ? " lane-title--sm" : ""}" x="${small ? 4 : a}" y="${y - 14}">${esc(r.label)}</text>`;
      if (!small) svg += `<text class="lane-tag ${off ? "off" : chosen ? "alt" : ""}" x="${b}" y="${y - 14}" text-anchor="end">${esc(tagTxt)}</text>`;
      steps.forEach((n, k) => {
        const x = a + (b - a) * (steps.length === 1 ? .5 : k / (steps.length - 1));
        svg += `<circle class="lane-dot${off ? " off" : ""}" cx="${x}" cy="${y}" r="7" tabindex="0" role="button" aria-label="${esc(`${n.stage} : ${n.title}`)}" data-route="${esc(r.key)}" data-node="${esc(n.id)}"/>`;
        svg += `<text class="lane-label" x="${x}" y="${y + 24}" text-anchor="middle">${esc(small ? n.stage.replace(/^Bac\+1 et bac\+2$/, "Bac+1/+2") : n.stage)}</text>`;
      });
    });
    svg += `<g><rect class="node-now" x="${x0 - (small ? 40 : 76)}" y="${yc - 17}" rx="17" width="${small ? 80 : 116}" height="34"/><text class="node-now-label" x="${x0 - (small ? 0 : 18)}" y="${yc + 5}" text-anchor="middle">${small ? "Toi" : "Toi, en Terminale"}</text></g>`;
    svg += `</svg>`;
    const src = logoOf(st.school);
    host.innerHTML = svg + `<div class="dream-card${small ? " dream-card--sm" : ""}" style="left:${small ? W - 44 : x1 + 56}px;top:${yc}px">${src ? `<img src="${esc(src)}" alt="">` : `<b class="mono" aria-hidden="true">${mono(st.school)}</b>`}<strong>${esc(st.school)}</strong><span>Ton objectif</span></div>`;
    if (!reduce) paths.forEach((p, i) => {
      const el = host.querySelector(`#lane-${CSS.escape(p.r.key)}-${host.id}`);
      if (mode === "reveal" || p.chosen) { const L = el.getTotalLength(); el.style.setProperty("--len", L); el.style.animationDelay = (mode === "reveal" ? i * 250 : 300) + "ms"; el.classList.add("draw"); }
    });
    const chosen = paths.find(p => p.chosen);
    if (chosen && !reduce) setTimeout(() => comet(host, chosen.d), 600);
    else if (chosen) host.querySelector(".dream-card").classList.add("glow");
  }
  function comet(host, d) {
    const svg = host.querySelector("svg"); if (!svg) return;
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d); p.setAttribute("class", "comet"); svg.appendChild(p);
    const L = p.getTotalLength(); p.style.strokeDasharray = `70 ${L + 70}`;
    const a = p.animate([{ strokeDashoffset: 70 }, { strokeDashoffset: -L }], { duration: 1500, easing: "cubic-bezier(.4,0,.2,1)" });
    a.onfinish = () => { p.remove(); const c = host.querySelector(".dream-card"); if (c) { c.classList.remove("glow"); void c.offsetWidth; c.classList.add("glow"); } };
  }
  function nodeDetail(routeKey, nodeId) {
    const r = st.routes.find(x => x.key === routeKey), n = r && r.nodes.find(x => x.id === nodeId);
    if (!n) return "";
    const src = n.source && safeUrl(n.source.url) ? ` <a href="${esc(n.source.url)}" target="_blank" rel="noopener">${esc(n.source.label)}</a>` : "";
    return `<strong>${esc(n.stage)} · ${esc(n.title)}</strong>${n.duration ? ` (${esc(n.duration)})` : ""}. ${esc(n.prerequisites)} ${esc(n.mechanism)}${src}${n.verified ? "" : ` <span class="tbv">À vérifier.</span>`}`;
  }
  ["map", "map2"].forEach(id => {
    const host = $(id), out = $(id === "map" ? "detail" : "detail2");
    const pick = t => { const c = t.closest(".lane-dot"); if (!c) return; host.querySelectorAll(".lane-dot").forEach(x => x.classList.toggle("sel", x === c)); out.innerHTML = nodeDetail(c.dataset.route, c.dataset.node); };
    host.addEventListener("click", e => pick(e.target));
    host.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e.target); } });
  });
  function introDetail() {
    const lanes = lanesFor(), p = st.current;
    return `<strong>${esc(p.label)}</strong> : ${esc(p.summary)} Touche une étape pour voir les conditions. ${lanes.length > 1 ? `${lanes.length - 1} autre${lanes.length > 2 ? "s" : ""} chemin${lanes.length > 2 ? "s" : ""} mène${lanes.length > 2 ? "nt" : ""} au même endroit.` : ""}`;
  }
  const drawReveal = () => {
    const n = lanesFor().length;
    $("t4").innerHTML = `${n} chemin${n > 1 ? "s" : ""} mène${n > 1 ? "nt" : ""} à <em>${esc(st.school)}</em>`;
    $("detail").innerHTML = introDetail();
  };

  function reject() {
    const before = st.current;
    st.off = [...new Set([...st.off, before.key])];
    const res = E.reroute(st.routes, st.off);
    st.current = res.route;
    if (S && S.user) { S.logRejection(before.key, res.route ? res.route.key : null).catch(() => {}); persist(); }
    if (!res.route || !res.route.endsAtDream) {
      $("t5").innerHTML = `Plus de chemin direct. <em>Ton filet est prêt.</em>`;
      $("detail2").innerHTML = esc(res.steps[0] || "") + (res.route ? ` <strong>Repli : ${esc(res.route.label)}.</strong>` : "");
      $("reject-again").hidden = true;
    } else {
      $("t5").innerHTML = `Le chemin change. <em>Le rêve, non.</em>`;
      $("detail2").innerHTML = `<strong>Refusé·e en « ${esc(before.label)} » (simulation).</strong> Nouveau chemin : <strong>${esc(res.route.label)}</strong>. ${esc(res.route.summary)}`;
      $("reject-again").hidden = !lanesFor().some(r => !st.off.includes(r.key) && r.key !== res.route.key);
    }
    return res;
  }
  $("reject").addEventListener("click", () => { reject(); go(5); requestAnimationFrame(() => drawMap($("map2"), { mode: "reroute" })); });
  $("reject-again").addEventListener("click", () => { reject(); drawMap($("map2"), { mode: "reroute" }); });
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => {
    if (st.step === 4) drawMap($("map"), { mode: "static" });
    if (st.step === 5) drawMap($("map2"), { mode: "static-reroute" });
  }, 150); });

  /* ---------- 6. Plan ---------- */
  async function renderPlan() {
    $("t6").innerHTML = `Ton plan pour <em>${esc(st.school)}</em>`;
    $("wishes").innerHTML = `<li class="fine">Chargement des formations…</li>`;
    await dataReady;
    if (!E.ready) { $("wishes").innerHTML = `<li class="err">Les données officielles n'ont pas pu être chargées. Recharge la page.</li>`; }
    else {
      const out = E.strategy({ domain: st.domain, school: st.school, routeKey: st.current ? st.current.key : "", average: st.average, maths: st.maths, places: [] });
      st.choices = out.choices; st.notes = out.notes;
      $("wishes-note").textContent = out.notes[0] || "";
      $("wishes").innerHTML = out.choices.map((c, i) => {
        const u = safeUrl(c.url);
        return `<li><span class="n">${i + 1}</span><span class="w">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}<small>${esc(c.programme)} · ${esc(c.city)} · ${esc(c.reasons[0] || "")}</small></span><span class="tier tier--${esc(c.tier)}" title="${esc(E.TIERS[c.tier].desc)}">${esc(E.TIERS[c.tier].label)}</span></li>`;
      }).join("") || `<li class="fine">Aucune formation trouvée.</li>`;
    }
    const net = E.safetyNet({ domain: st.domain, school: st.school, average: st.average });
    const items = net.sections.filter(s => s.items.length).map(s => ({ sec: s.title, ...s.items[0] })).slice(0, 5);
    $("net").innerHTML = items.map(x => `<li>${x.url && safeUrl(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : `<strong>${esc(x.title)}</strong>`}${x.verified ? "" : ` <span class="tbv">À vérifier</span>`}<span>${esc(x.sec)} · ${esc(x.detail)}</span></li>`).join("");
    $("source").textContent = (E.SOURCE === "snapshot" ? `L'API officielle n'a pas répondu : copie enregistrée des mêmes données (téléchargée le ${E.SNAPSHOT.saved}). ` : "") + (st.notes.find(n => /probabilité/.test(n)) || "") + " Parcours+ est indépendant et n'est affilié ni à Parcoursup ni à l'État.";
    if (S && S.user) { $("save-btn").textContent = "Sauvegarder"; persist(true); }
  }

  /* ---------- Supabase : sauvegarde + temps réel avec le conseiller ---------- */
  const toast = msg => { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3600); };
  let wsOpen = false;
  async function persist(withWishes = false) {
    if (!S || !S.user || !st.school) return;
    try {
      if (!wsOpen) { await S.openWorkspace(); wsOpen = true; }
      await S.saveState({ dream_school: st.school, domain: st.domain, route_key: st.current ? st.current.key : null, unavailable_routes: st.off,
        profile: { average: st.average, maths: st.maths, subjects: st.subjects.slice(0, 20), places: [] } });
      if (withWishes) for (const c of st.choices) await S.addWish(c);
      $("save-status").textContent = withWishes ? "Plan sauvegardé. Synchronisé en direct avec ton conseiller." : "Synchronisé.";
    } catch (e) { $("save-status").textContent = "La sauvegarde a échoué. Réessaie."; }
  }
  if (S) {
    S.init().then(() => { if (S.user) $("save-btn").textContent = "Sauvegarder"; }).catch(() => {});
    S.onRemote(ev => {
      if (ev.type === "rejection") toast("Ton conseiller a simulé un refus sur ton plan.");
      else if (ev.type === "wishes") toast("Tes vœux ont été mis à jour.");
      else if (ev.type === "state") toast("Ton plan a été mis à jour depuis une autre session.");
    });
  }
  $("save-btn").addEventListener("click", async () => {
    if (S && S.user) { $("save-status").textContent = "Sauvegarde…"; await persist(true); return; }
    $("email").value = PP.config.demo.email; $("password").value = PP.config.demo.password;
    $("signin").showModal();
  });
  $("signin-form").addEventListener("submit", async e => {
    e.preventDefault(); $("signin-err").textContent = ""; $("signin-submit").disabled = true;
    try {
      await S.signIn($("email").value, $("password").value);
      $("signin").close(); $("save-btn").textContent = "Sauvegarder"; $("save-status").textContent = "Sauvegarde…";
      await persist(true); toast("Plan sauvegardé.");
    } catch (x) { $("signin-err").textContent = "Connexion impossible : vérifie l'e-mail et le mot de passe."; }
    $("signin-submit").disabled = false;
  });

  /* ---------- Ciel : étoiles discrètes + étoiles filantes sur tous les écrans ---------- */
  const cv = $("sky"), cx = cv.getContext("2d");
  let W = 0, H = 0, stars = [], shooting = [], nextShot = 0.8, lastT = 0;
  function resizeSky() {
    const dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.round(W * H / 9000) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.1 + .3, p: Math.random() * 6.28, s: .4 + Math.random() }));
    if (reduce) drawSky(0, 0);
  }
  function shoot() {
    const ang = (200 + Math.random() * 30) * Math.PI / 180, sp = 700 + Math.random() * 500;
    shooting.push({ x: W * (.35 + Math.random() * .75), y: -20 + Math.random() * H * .45, vx: Math.cos(ang) * sp, vy: Math.abs(Math.sin(ang)) * sp, len: 140 + Math.random() * 160, life: 0, max: .9 + Math.random() * .6 });
  }
  function drawSky(t, dt) {
    cx.clearRect(0, 0, W, H);
    for (const s of stars) { const a = .14 + .14 * Math.sin(t * s.s + s.p); cx.fillStyle = `rgba(67,56,202,${a.toFixed(3)})`; cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, 6.283); cx.fill(); }
    shooting = shooting.filter(m => (m.life += dt) < m.max);
    for (const m of shooting) {
      m.x += m.vx * dt; m.y += m.vy * dt;
      const k = Math.min(1, m.life / .15) * Math.max(0, 1 - Math.max(0, m.life - m.max * .6) / (m.max * .4));
      const n = Math.hypot(m.vx, m.vy), tx = m.x - m.vx / n * m.len, ty = m.y - m.vy / n * m.len;
      const g = cx.createLinearGradient(tx, ty, m.x, m.y);
      g.addColorStop(0, "rgba(67,56,202,0)"); g.addColorStop(1, `rgba(67,56,202,${(.85 * k).toFixed(3)})`);
      cx.strokeStyle = g; cx.lineWidth = 1.6; cx.lineCap = "round"; cx.beginPath(); cx.moveTo(tx, ty); cx.lineTo(m.x, m.y); cx.stroke();
      cx.fillStyle = `rgba(255,255,255,${k.toFixed(3)})`; cx.shadowColor = "rgba(99,91,219,.9)"; cx.shadowBlur = 12;
      cx.beginPath(); cx.arc(m.x, m.y, 2, 0, 6.283); cx.fill(); cx.shadowBlur = 0;
    }
  }

  /* ---------- Accueil : orbite de logos autour du titre ---------- */
  const orbitEl = $("orbit"), hero = $("hero");
  let chips = [];
  function buildOrbit() {
    orbitEl.innerHTML = ""; chips = [];
    if (!LOGOS.length) return;
    const small = innerWidth < 700, n = small ? 12 : Math.min(LOGOS.length, 22);
    const list = LOGOS.slice().sort(() => Math.random() - .5).slice(0, n);
    list.forEach((l, i) => {
      const el = document.createElement("span"); el.className = "chip";
      el.innerHTML = `<img src="${esc(l.src)}" alt="" decoding="async"><span>${esc(l.name)}</span>`;
      orbitEl.appendChild(el);
      const ring = small ? (i % 2) : (i % 3 === 0 ? 0 : 1);
      chips.push({ el, ring, a: (i / n) * Math.PI * 2 + ring * .4, w: 0, h: 0, z: 0, box: null });
    });
    requestAnimationFrame(() => chips.forEach(c => { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }));
  }
  function placeOrbit(t) {
    if (st.step !== 0 || !chips.length) return;
    const r = orbitEl.getBoundingClientRect(), hb = hero.getBoundingClientRect(), small = innerWidth < 700;
    const keep = { l: hb.left - r.left - 18, r: hb.right - r.left + 18, t: hb.top - r.top - 14, b: hb.bottom - r.top + 14 };
    const cxo = r.width / 2, cyo = r.height / 2;
    for (const c of chips) {
      let x, y, z;
      if (small) {   // deux rubans : au-dessus et au-dessous du titre
        const row = c.ring, sp = 22, total = chips.filter(k => k.ring === row).length, idx = chips.filter(k => k.ring === row).indexOf(c);
        const span = Math.max(r.width * 1.9, total * 150), off = ((t * sp * (row ? -1 : 1) + idx * span / total) % span + span) % span - (span - r.width) / 2;
        x = off; y = row ? Math.min(r.height - 64, keep.b + c.h / 2 + 14) : Math.max(76, keep.t - c.h / 2 - 14); z = 1;
      } else {
        const R = c.ring ? [r.width * .46, r.height * .41] : [r.width * .34, r.height * .33], sp = c.ring ? .045 : -.065;
        const a = c.a + t * sp; x = cxo + Math.cos(a) * R[0]; y = cyo + Math.sin(a) * R[1]; z = (Math.sin(a) + 1) / 2;
      }
      const sc = small ? 1 : .82 + .18 * z, w = c.w * sc, h = c.h * sc;
      c.box = { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 }; c.z = z;
      const hit = c.box.r > keep.l && c.box.l < keep.r && c.box.b > keep.t && c.box.t < keep.b;
      const edge = c.box.l < 4 || c.box.r > r.width - 4 || c.box.t < 60 || c.box.b > r.height - 40;
      c.op = hit || (!small && edge) ? 0 : small ? 1 : .5 + .5 * z;
      c.el.style.transform = `translate3d(${(x - c.w / 2).toFixed(1)}px,${(y - c.h / 2).toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
      c.el.style.zIndex = Math.round(z * 100);
    }
    for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
      const a = chips[i].box, b = chips[j].box;
      if (a.r > b.l - 6 && a.l < b.r + 6 && a.b > b.t - 4 && a.t < b.b + 4) (chips[i].z < chips[j].z ? chips[i] : chips[j]).op = 0;
    }
    for (const c of chips) { c.cur = c.cur == null ? c.op : c.cur + (c.op - c.cur) * .12; c.el.style.opacity = c.cur.toFixed(3); }
  }

  /* ---------- Boucle d'animation unique ---------- */
  let raf = 0;
  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    const t = now / 1000, dt = Math.min(.05, lastT ? t - lastT : 0); lastT = t;
    if ((nextShot -= dt) <= 0) { shoot(); nextShot = 1.1 + Math.random() * 2.2; }
    drawSky(t, dt);
    placeOrbit(t);
    raf = requestAnimationFrame(frame);
  }
  const start = () => { if (!raf && !reduce) { lastT = 0; raf = requestAnimationFrame(frame); } };
  resizeSky();
  addEventListener("resize", () => { resizeSky(); const s = innerWidth < 700; if (s !== buildOrbit.small) { buildOrbit.small = s; buildOrbit(); } chips.forEach(c => { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }); if (reduce) placeOrbit(0); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) start(); });
  logosReady.then(() => { buildOrbit.small = innerWidth < 700; buildOrbit(); renderSchools(); requestAnimationFrame(() => { chips.forEach(c => { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }); if (reduce) { placeOrbit(0); chips.forEach(c => c.el.style.opacity = c.op); } }); });
  if (reduce) drawSky(0, 0); else start();
})();
