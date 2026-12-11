// Parcours+ : espace élève (connexion obligatoire). Questionnaire, vœux, conseils, calendrier, compte.
// Les réponses sont gardées dans le projet Supabase de l'élève (strategies.profile), protégé par RLS.
(function () {
  "use strict";
  const PP = window.PP || {}, E = PP.engine, O = PP.orientation, S = PP.sync;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;
  const fr = n => (+n).toFixed(1).replace(".", ",");
  const toast = msg => { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3600); };

  let q = {};                 // réponses au questionnaire
  let kept = [];              // vœux gardés (Supabase)
  let result = null;          // recommandation courante
  let LOGOS = [];

  /* ---------- Démarrage : session obligatoire ---------- */
  const dataReady = O.load().catch(() => null);
  const logosReady = PP.sky.logos.then(l => (LOGOS = l || []));
  (async function boot() {
    try { await S.init(); } catch (e) { show("loading"); $("main").querySelector('[data-v="loading"] p').textContent = "Le service de compte ne répond pas. Recharge la page dans un instant."; return; }
    if (!S.user) { location.replace("connexion.html"); return; }
    $("who").textContent = S.user.email;
    let state;
    try { state = await S.openWorkspace(); }
    catch (e) { $("main").querySelector('[data-v="loading"] p').textContent = e.message; return; }
    q = (state.profile && state.profile.q) || {};
    kept = state.wishes || [];
    S.onRemote(ev => {
      if (ev.type === "state" && ev.state.profile && ev.state.profile.q) { q = ev.state.profile.q; toast("Ton projet a été mis à jour depuis une autre session."); route(); }
      else if (ev.type === "wishes") { kept = ev.wishes; renderKept(); }
    });
    await Promise.all([dataReady, logosReady]);
    if (!O.ready) { $("main").querySelector('[data-v="loading"] p').textContent = "Les données des formations n'ont pas pu être chargées. Recharge la page."; return; }
    if (!location.hash) location.replace(q.done ? "#voeux" : "#projet");
    route();
  })();

  /* ---------- Navigation ---------- */
  const VIEWS = ["projet", "voeux", "conseils", "calendrier", "compte"];
  function show(v) {
    document.body.dataset.view = v;
    document.querySelectorAll("[data-nav]").forEach(a => { if (a.dataset.nav === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  }
  function route() {
    if (!O.ready) return;
    let v = location.hash.slice(1);
    if (!VIEWS.includes(v)) v = q.done ? "voeux" : "projet";
    if ((v === "voeux" || v === "conseils") && !q.done) v = "projet";
    show(v);
    if (v === "projet") { step = 0; renderStep(); }
    if (v === "voeux") renderWishes();
    if (v === "conseils") renderAdvice();
    if (v === "calendrier") renderCalendar();
    scrollTo({ top: 0 });
  }
  addEventListener("hashchange", route);
  $("logout").addEventListener("click", async () => { await S.signOut(); location.replace("./"); });

  /* ---------- Questionnaire : une question à la fois ---------- */
  let step = 0;
  const pressed = (on) => `aria-pressed="${on ? "true" : "false"}"`;
  const STEPS = [
    { title: "Où en es-tu <em>aujourd'hui ?</em>", help: "Ta situation pour la session Parcoursup 2027.",
      body: () => `<div class="opts">${O.SITUATIONS.map(s => `<button type="button" class="opt" data-one="situation" data-val="${s.key}" ${pressed(q.situation === s.key)}><span class="dot"></span>${esc(s.label)}</button>`).join("")}</div>`,
      ok: () => q.situation ? true : "Choisis ta situation." },
    { title: "Qu'est-ce qui <em>t'attire ?</em>", help: "Choisis jusqu'à 3 domaines.",
      body: () => `<div class="opts">${O.DOMAINES.map(d => `<button type="button" class="opt" data-many="domaines" data-max="3" data-val="${d.key}" ${pressed((q.domaines || []).includes(d.key))}><span class="dot"></span>${esc(d.label)}</button>`).join("")}</div>`,
      ok: () => (q.domaines || []).length ? true : "Choisis au moins un domaine." },
    { title: "Quelles formations <em>te tentent ?</em>", help: "Plusieurs choix possibles. Si tu ne sais pas encore, passe : on cherchera partout.",
      body: () => `<div class="opts">${O.TYPES.map(t => `<button type="button" class="opt" data-many="types" data-val="${t.key}" ${pressed((q.types || []).includes(t.key))}><span class="dot"></span>${esc(t.label)}</button>`).join("")}</div>`,
      ok: () => true },
    { title: "Où veux-tu <em>étudier ?</em>", help: "Les licences non sélectives donnent la priorité aux candidats de l'académie.",
      body: () => `<label class="field">Ton académie<select id="acad"><option value="">Choisis ton académie</option>${O.ACADEMIES.map(a => `<option ${q.academie === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
        <div class="opts">${[["academie", "Dans mon académie"], ["region", "Dans ma région"], ["france", "Partout en France"]].map(([k, l]) => `<button type="button" class="opt" data-one="zone" data-val="${k}" ${pressed((q.zone || "region") === k)}><span class="dot"></span>${l}</button>`).join("")}</div>`,
      ok: () => (q.zone || "region") === "france" || q.academie ? true : "Choisis ton académie, ou « Partout en France »." },
    { title: "Ta moyenne <em>générale.</em>", help: "Celle de ton dernier bulletin. Elle sert seulement à te comparer aux admis de 2025.",
      body: () => `<label class="slider"><span>Moyenne générale</span><output id="avg-out">${fr(q.moyenne ?? 13)}</output><input type="range" id="avg" min="6" max="20" step="0.1" value="${q.moyenne ?? 13}"></label>
        <div class="row"><label class="filebtn"><input type="file" id="file" class="sr-only" accept=".txt,.pdf,text/plain,application/pdf">Remplir depuis mon bulletin</label><span class="fine" id="file-note">Lu sur ton appareil, par des règles fixes (sans IA). Jamais envoyé ni stocké.</span></div>`,
      ok: () => { q.moyenne = q.moyenne ?? 13; return true; } },
    { title: "Plutôt viser haut <em>ou sécuriser ?</em>", help: "Ça change le mélange de tes 10 vœux.",
      body: () => `<div class="opts">${Object.entries(O.STRATEGIES).map(([k, s]) => `<button type="button" class="opt" data-one="strategie" data-val="${k}" ${pressed((q.strategie || "equilibre") === k)}><span class="dot"></span><span>${esc(s.label)}<small>${esc(s.desc)}</small></span></button>`).join("")}</div>`,
      ok: () => { q.strategie = q.strategie || "equilibre"; return true; } },
    { title: "Une école <em>de rêve ?</em>", help: "Facultatif. Si on connaît ses admissions parallèles, on te montre tous les chemins pour y entrer.",
      body: () => `<label class="field">École ou université<input id="ecole" list="ecoles" maxlength="120" value="${esc(q.ecole || "")}" placeholder="Ex. HEC Paris, École polytechnique, Sorbonne Université"></label><datalist id="ecoles">${schoolOptions()}</datalist>`,
      ok: () => true },
    { title: "Raconte-nous <em>ton projet.</em>", help: "Facultatif. Un métier, une ville, une passion, une contrainte : quelques phrases suffisent.",
      body: () => `<label class="field">Ta description<textarea id="desc" maxlength="800" placeholder="Ex. J'aimerais travailler dans le droit des affaires, idéalement à Lyon, et je veux garder une porte ouverte vers une école de commerce.">${esc(q.description || "")}</textarea></label>
        <div class="detected" id="detected"></div>
        <p class="fine">Pour l'instant, ta description est lue par mots-clés pour repérer des domaines (pas d'IA). Elle est gardée dans ton compte et tu peux l'effacer à tout moment.</p>`,
      ok: () => true }
  ];
  function schoolOptions() {
    const known = [...(E.SCHOOLS.com || []), ...(E.SCHOOLS.ing || [])];
    const etabs = [...new Set(O.DATA.map(d => d.g_ea_lib_vx))].filter(n => /universit|ecole|école|institut|sciences po|hec|essec|insa|ens/i.test(n)).slice(0, 2500);
    return [...known, ...etabs].map(n => `<option value="${esc(n)}"></option>`).join("");
  }
  function renderStep() {
    const s = STEPS[step];
    $("q-step").textContent = `Question ${step + 1} sur ${STEPS.length}`;
    $("q-bar").style.width = ((step + 1) / STEPS.length * 100) + "%";
    $("q-title").innerHTML = s.title; $("q-help").textContent = s.help; $("q-body").innerHTML = s.body(); $("q-err").textContent = "";
    $("q-prev").style.visibility = step ? "visible" : "hidden";
    $("q-next").firstChild.textContent = step === STEPS.length - 1 ? "Voir mes 10 vœux " : "Continuer ";
    wireStep();
  }
  function wireStep() {
    const avg = $("avg");
    if (avg) avg.addEventListener("input", () => { q.moyenne = +avg.value; $("avg-out").textContent = fr(avg.value); });
    const acad = $("acad"); if (acad) acad.addEventListener("change", () => { q.academie = acad.value; });
    const ecole = $("ecole"); if (ecole) ecole.addEventListener("input", () => { q.ecole = ecole.value.trim().slice(0, 120); });
    const desc = $("desc");
    if (desc) { const upd = () => { q.description = desc.value.slice(0, 800); detect(); }; desc.addEventListener("input", upd); detect(); }
    const file = $("file"); if (file) file.addEventListener("change", onFile);
  }
  function detect() {
    const found = O.domainsFromText(q.description || "").filter(k => !(q.domaines || []).includes(k));
    $("detected").innerHTML = found.length ? `<span class="fine">Domaines repérés dans ta description :</span>` + found.map(k => `<button type="button" class="chipbtn" data-add-dom="${k}">+ ${esc(O.DOMAINES.find(d => d.key === k).label)}</button>`).join("") : "";
  }
  $("q-body").addEventListener("click", e => {
    const one = e.target.closest("[data-one]"), many = e.target.closest("[data-many]"), add = e.target.closest("[data-add-dom]");
    if (one) { q[one.dataset.one] = one.dataset.val; $("q-body").querySelectorAll(`[data-one="${one.dataset.one}"]`).forEach(b => b.setAttribute("aria-pressed", String(b === one))); $("q-err").textContent = ""; }
    if (many) {
      const k = many.dataset.many, list = new Set(q[k] || []), v = many.dataset.val, max = +many.dataset.max || 99;
      if (list.has(v)) list.delete(v); else { if (list.size >= max) { $("q-err").textContent = `${max} choix maximum.`; return; } list.add(v); }
      q[k] = [...list]; many.setAttribute("aria-pressed", String(list.has(v))); $("q-err").textContent = "";
    }
    if (add) { const d = new Set(q.domaines || []); d.add(add.dataset.addDom); q.domaines = [...d].slice(0, 5); toast("Domaine ajouté à tes choix."); detect(); }
  });
  $("q-prev").addEventListener("click", () => { if (step) { step--; renderStep(); } });
  $("q-next").addEventListener("click", async () => {
    const ok = STEPS[step].ok();
    if (ok !== true && typeof ok === "string") { $("q-err").textContent = ok; return; }
    if (step < STEPS.length - 1) { step++; renderStep(); $("q-title").focus?.(); return; }
    q.done = true; q.zone = q.zone || "region";
    $("q-next").disabled = true;
    try { await S.saveState({ profile: { q } }); } catch (e) { toast(e.message); }
    $("q-next").disabled = false;
    location.hash = "#voeux";
  });

  /* Bulletin : lu sur l'appareil (texte ou PDF), règles fixes du moteur. */
  async function onFile(e) {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const note = $("file-note");
    if (f.size > 5 * 1024 * 1024) { note.textContent = "Fichier trop lourd (5 Mo maximum)."; return; }
    note.textContent = `Lecture de ${f.name}…`;
    try {
      let text;
      if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
        const pdfjs = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";
        const doc = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise, lines = [];
        for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
          const rows = new Map();
          for (const it of (await (await doc.getPage(p)).getTextContent()).items) { const y = Math.round(it.transform[5]); (rows.get(y) || rows.set(y, []).get(y)).push(it); }
          [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, r]) => lines.push(r.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(" ")));
        }
        text = lines.join("\n");
      } else text = await f.text();
      const r = E.analyseReport(text);
      if (r.average == null) { note.textContent = "Aucune note trouvée. Utilise le curseur, ou un fichier avec des lignes comme « Mathématiques : 15,5 »."; return; }
      q.moyenne = Math.max(6, Math.min(20, Math.round(r.average * 10) / 10));
      $("avg").value = q.moyenne; $("avg-out").textContent = fr(q.moyenne);
      note.textContent = `${r.subjects.length} matières lues : moyenne ${fr(r.average)}. Vérifie et corrige si besoin.`;
    } catch (x) { note.textContent = "Ce fichier n'a pas pu être lu. Utilise le curseur."; }
    e.target.value = "";
  }

  /* ---------- Vœux ---------- */
  // Logo d'un établissement : nom exact, nom complet contenu dans le libellé Parcoursup, ou variante connue.
  const ALIAS = { "pantheon assas": "Paris-Panthéon-Assas", "pantheon sorbonne": "Université Paris 1 Panthéon-Sorbonne", "paris dauphine": "Dauphine-PSL",
    "lumiere lyon 2": "Université Lumière Lyon 2", "jean moulin lyon 3": "Université Jean Moulin Lyon 3", "claude bernard": null, "sciences po paris": "Sciences Po",
    "institut d etudes politiques de bordeaux": "Sciences Po Bordeaux", "universite de nantes": "Nantes Université", "insa lyon": "INSA Lyon", "insa toulouse": "INSA Toulouse" };
  function logoFor(name) {
    const n = " " + norm(name) + " ";
    const byName = k => { const l = LOGOS.find(x => x.name === k); return l ? l.src : null; };
    const exact = LOGOS.find(l => norm(l.name) === norm(name)); if (exact) return exact.src;
    const full = LOGOS.find(l => { const k = norm(l.name.replace(/\(.*\)/, "")); return k.length >= 6 && k.split(" ").length >= 2 && n.includes(" " + k + " "); });
    if (full) return full.src;
    for (const [k, v] of Object.entries(ALIAS)) if (v && n.includes(" " + k + " ")) return byName(v);
    return null;
  }
  const initials = s => esc(String(s).replace(/^(Université|Universite|Lycée|Lycee|École|Ecole|Institut)\s+(de la|des|de|du|d')?\s*/i, "").split(/[\s-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase());
  function renderWishes() {
    result = O.recommend(q);
    const zone = q.zone === "france" ? "partout en France" : q.zone === "academie" ? `académie de ${q.academie}` : `région de l'académie de ${q.academie}`;
    $("v-sum").textContent = `${O.DOMAINES.filter(d => (q.domaines || []).includes(d.key)).map(d => d.label).join(", ")} · ${zone} · moyenne ${fr(q.moyenne ?? 13)} · ${O.STRATEGIES[q.strategie || "equilibre"].label}`;
    $("wishes").innerHTML = result.choices.map((c, i) => {
      const src = logoFor(c.name), u = safeUrl(c.url), on = kept.some(w => w.choice_id === c.id);
      return `<li class="wish" style="animation-delay:${i * 45}ms">
        <span class="mark">${src ? `<img src="${esc(src)}" alt="">` : `<b aria-hidden="true">${initials(c.name)}</b>`}</span>
        <div><h3>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}</h3>
          <p>${esc(c.programme)} · ${esc(c.city)}</p>
          <div class="why">${c.reasons.map(r => `<span>${esc(r)}</span>`).join("")}</div></div>
        <div class="side-r"><span class="tier tier--${esc(c.tier)}" title="${esc(E.TIERS[c.tier].desc)}">${esc(E.TIERS[c.tier].label)}</span>
          <button type="button" class="keep" data-keep="${esc(c.id)}" ${pressed(on)}>${on ? "Gardé" : "Garder"}</button></div></li>`;
    }).join("") || `<li class="card glass"><p>${esc(result.notes.find(n => /Aucune/.test(n)) || "Aucune formation trouvée.")}</p><p><a href="#projet">Modifier mes réponses</a></p></li>`;
    $("rules").innerHTML = O.REGLES.map(r => `<li><strong>${esc(r.titre)}${r.aVerifier ? ` <span class="tag tag--verif">À vérifier</span>` : ""}</strong>${esc(r.texte)} <a href="${esc(r.source.url)}" target="_blank" rel="noopener">Source</a></li>`).join("");
    $("v-notes").textContent = result.notes.join(" ") + ` Données : open data Parcoursup 2025, copie du ${O.saved}.`;
    renderKept();
  }
  function renderKept() {
    $("v-kept").textContent = `${kept.length} vœu${kept.length > 1 ? "x" : ""} gardé${kept.length > 1 ? "s" : ""} sur 10`;
    document.querySelectorAll("[data-keep]").forEach(b => { const on = kept.some(w => w.choice_id === b.dataset.keep); b.setAttribute("aria-pressed", String(on)); b.textContent = on ? "Gardé" : "Garder"; });
  }
  $("wishes").addEventListener("click", async e => {
    const b = e.target.closest("[data-keep]"); if (!b) return;
    const c = result.choices.find(x => x.id === b.dataset.keep), w = kept.find(x => x.choice_id === c.id);
    b.disabled = true;
    try {
      if (w) { await S.removeWish(w.id); kept = kept.filter(x => x !== w); }
      else { if (kept.length >= 10) { toast("10 vœux maximum sur Parcoursup."); b.disabled = false; return; } kept.push(await S.addWish(c)); }
      renderKept();
    } catch (x) { toast(x.message); }
    b.disabled = false;
  });

  /* ---------- Conseils ---------- */
  function renderAdvice() {
    const school = (q.ecole || "").trim();
    const dom = (E.SCHOOLS.com || []).includes(school) ? "com" : (E.SCHOOLS.ing || []).includes(school) ? "ing" : null;
    const src = school ? logoFor(school) : null;
    if (dom) {
      const rs = E.routes(dom, school);
      $("dream").className = "dream card glass";
      $("dream").innerHTML = `<div class="logo">${src ? `<img src="${esc(src)}" alt="">` : `<b class="display" style="font-size:34px;color:#1D2436">${initials(school)}</b>`}</div>
        <div><h2>${rs.filter(r => r.endsAtDream).length} chemins mènent à ${esc(school)}</h2>
        <ul class="routes">${rs.map(r => `<li><strong>${esc(r.label)}${r.endsAtDream ? "" : " (plan B)"}</strong><span>${esc(r.summary)}</span>${r.nodes.some(n => !n.verified) ? ` <span class="tag tag--verif">À vérifier</span>` : ""}</li>`).join("")}</ul></div>`;
    } else if (school) {
      $("dream").className = "dream card glass";
      $("dream").innerHTML = `<div class="logo">${src ? `<img src="${esc(src)}" alt="">` : `<b class="display" style="font-size:34px;color:#1D2436">${initials(school)}</b>`}</div>
        <div><h2>${esc(school)}</h2><p class="muted">Nous n'avons pas encore documenté les admissions parallèles de cet établissement. Les conseils ci-dessous restent valables ; vérifie aussi la page « admissions » de l'établissement. <span class="tag tag--verif">À vérifier</span></p></div>`;
    } else { $("dream").className = ""; $("dream").innerHTML = ""; }
    $("advice").innerHTML = O.conseilsFor(q).map(c => `<section class="card glass"><h2>${esc(c.titre)}</h2><ul class="tips">${c.items.map(it => {
      const tag = it.kind === "fait" && !it.aVerifier ? `<span class="tag tag--fait">Fait vérifié</span>` : it.kind === "conseil" && !it.aVerifier ? `<span class="tag tag--conseil">Conseil</span>` : `<span class="tag tag--verif">À vérifier</span>`;
      return `<li>${tag}<h3>${esc(it.titre)}</h3><p>${esc(it.texte)}</p>${it.source ? `<a href="${esc(it.source.url)}" target="_blank" rel="noopener">${esc(it.source.label)}</a>` : ""}</li>`;
    }).join("")}</ul></section>`).join("");
  }

  /* ---------- Calendrier ---------- */
  function renderCalendar() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const D = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
    const fmt = s => D(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
    let nextDone = false;
    $("timeline").innerHTML = O.CALENDRIER.map(ev => {
      const end = D(ev.fin || ev.date), past = end < today, isNext = !past && !nextDone; if (isNext) nextDone = true;
      const days = Math.round((D(ev.date) - today) / 864e5);
      const when = past ? "Passé" : days <= 0 ? "En cours" : days === 1 ? "Demain" : `Dans ${days} jours`;
      return `<li class="${past ? "past" : isNext ? "next" : ""}"><span class="d">${fmt(ev.date)}${ev.fin ? ` – ${fmt(ev.fin)}` : ""}<small>${D(ev.date).getFullYear()}</small></span><span class="pin"></span><span class="t">${esc(ev.titre)}<span>${when}</span></span></li>`;
    }).join("");
  }

  /* ---------- Compte ---------- */
  $("clear").addEventListener("click", async () => {
    $("a-ok").textContent = ""; $("a-err").textContent = "";
    try { await S.clearData(); q = {}; kept = []; $("a-ok").textContent = "Tes réponses et tes vœux ont été effacés."; }
    catch (e) { $("a-err").textContent = e.message; }
  });
  $("delete").addEventListener("click", () => $("confirm-delete").showModal());
  $("delete-yes").addEventListener("click", async () => {
    $("delete-yes").disabled = true;
    try { await S.deleteAccount(); location.replace("./"); }
    catch (e) { $("confirm-delete").close(); $("a-err").textContent = e.message; }
    $("delete-yes").disabled = false;
  });
})();
