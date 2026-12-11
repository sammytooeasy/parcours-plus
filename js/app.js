/* Parcours+ · UI wiring. Data/logic lives in PP.engine, persistence in PP.sync (see docs/CONTRACT.md). */
(function () {
  "use strict";
  const PP = (window.PP = window.PP || {});
  const E = PP.engine;
  const S = PP.sync || null;
  const G = PP.graph;
  const $ = (id) => document.getElementById(id);
  const esc = G.esc;
  const safeUrl = G.safeUrl;
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!E) {
    document.querySelector("main").insertAdjacentHTML("afterbegin", '<p class="banner banner--error" role="alert">The planning engine failed to load. Please reload the page.</p>');
    return;
  }

  /* ---------- State (single source of truth for the UI) ---------- */
  const st = {
    domain: "com",
    school: (E.SCHOOLS.com || [])[0] || "",
    routeKey: null,
    unavailable: [],
    profile: { average: null, maths: null, subjects: [], places: [] },
    wishes: [], // Wish[] (signed in) or local wish-like objects
    home: "",
  };
  let dataStatus = "loading"; // loading | ready | error
  let routes = [];
  let activeNode = null;
  let highlightKey = null;
  let lastStrategy = null;
  let simBusy = false;
  let shown = 30;
  let connStatus = "signed-out";

  const signedIn = () => !!(S && S.user);

  /* ---------- Persistence helpers (never throw into the UI) ---------- */
  async function save(partial) {
    if (!signedIn()) return;
    try { await S.saveState(partial); } catch (e) { toast("Could not save: " + (e && e.message ? e.message : "connection error")); }
  }
  let profileTimer = null;
  function saveProfileSoon() {
    clearTimeout(profileTimer);
    profileTimer = setTimeout(() => save({ profile: profilePayload() }), 600);
  }
  const profilePayload = () => ({
    average: st.profile.average, maths: st.profile.maths,
    subjects: st.profile.subjects.map((s) => ({ subject: s.subject, grade: s.grade })),
    places: st.profile.places.slice(),
  });

  /* ---------- Toast ---------- */
  let toastTimer = null;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ---------- Step 1: dream school ---------- */
  function renderDomain() {
    $("domain-toggle").innerHTML = Object.entries(E.DOMAINS).map(([k, label]) =>
      `<button type="button" class="seg" data-domain="${esc(k)}" aria-pressed="${k === st.domain}">${esc(label)}</button>`).join("");
    $("school-cards").innerHTML = (E.SCHOOLS[st.domain] || []).map((s) =>
      `<button type="button" class="school" data-school="${esc(s)}" aria-pressed="${s === st.school}">
        <span class="school__name">${esc(s)}</span>
        <svg class="school__tick" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
      </button>`).join("");
  }
  $("domain-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("[data-domain]");
    if (!b || b.dataset.domain === st.domain) return;
    st.domain = b.dataset.domain;
    st.school = (E.SCHOOLS[st.domain] || [])[0] || "";
    st.routeKey = null; st.unavailable = []; activeNode = null; highlightKey = null;
    refreshAll();
    save({ domain: st.domain, dream_school: st.school, route_key: st.routeKey, unavailable_routes: [] });
  });
  $("school-cards").addEventListener("click", (e) => {
    const b = e.target.closest("[data-school]");
    if (!b || b.dataset.school === st.school) return;
    st.school = b.dataset.school;
    st.routeKey = null; st.unavailable = []; activeNode = null; highlightKey = null;
    refreshAll();
    save({ dream_school: st.school, route_key: st.routeKey, unavailable_routes: [] });
  });

  /* ---------- Step 2: profile ---------- */
  function applyAnalysis(res, fromUser) {
    st.profile.subjects = (res.subjects || []).map((s) => ({ subject: s.subject, grade: s.grade }));
    if (res.average != null) st.profile.average = res.average;
    if (res.maths != null) st.profile.maths = res.maths;
    $("method").textContent = res.method ? "Method: " + res.method : "";
    renderProfile();
    if (fromUser) { refreshStrategy(); saveProfileSoon(); }
  }
  function renderProfile() {
    const subs = st.profile.subjects;
    $("grades-body").innerHTML = subs.length ? subs.map((s, i) =>
      `<tr><th scope="row">${esc(s.subject)}</th><td><input type="number" min="0" max="20" step="0.1" inputmode="decimal" data-i="${i}" value="${s.grade ?? ""}" aria-label="Grade for ${esc(s.subject)}"></td></tr>`).join("")
      : '<tr><td colspan="2" class="muted">No grades yet. Analyse your report to fill this table.</td></tr>';
    $("avg").value = st.profile.average ?? "";
    $("maths").value = st.profile.maths ?? "";
    renderChips();
  }
  const clampGrade = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : null; };
  $("analyse-btn").addEventListener("click", () => {
    const text = $("report").value.slice(0, 20000);
    const res = E.analyseReport(text);
    if (!res.subjects || !res.subjects.length) {
      $("method").textContent = "No grades found. Use lines such as “Mathematics: 15.5”.";
      return;
    }
    applyAnalysis(res, true);
  });
  $("grades-body").addEventListener("change", (e) => {
    const i = e.target.dataset.i;
    if (i == null) return;
    const g = clampGrade(e.target.value);
    if (g == null) return;
    st.profile.subjects[+i].grade = g;
    // Recompute averages through the engine's own parser to keep one source of logic.
    const res = E.analyseReport(st.profile.subjects.map((s) => `${s.subject}: ${s.grade}`).join("\n"));
    if (res.average != null) st.profile.average = res.average;
    if (res.maths != null) st.profile.maths = res.maths;
    $("avg").value = st.profile.average ?? ""; $("maths").value = st.profile.maths ?? "";
    refreshStrategy(); saveProfileSoon();
  });
  ["avg", "maths"].forEach((id) => $(id).addEventListener("input", () => {
    const g = clampGrade($(id).value);
    if (g == null) return;
    st.profile[id === "avg" ? "average" : "maths"] = g;
    refreshStrategy(); saveProfileSoon();
  }));

  function renderChips() {
    $("chips").innerHTML = st.profile.places.map((k) =>
      `<button type="button" class="chip" data-k="${esc(k)}" aria-label="Remove ${esc(k)}">${esc(k)}
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`).join("");
  }
  $("place").addEventListener("input", (e) => {
    const v = e.target.value;
    if (!E.PLACES || !E.PLACES.has(v) || st.profile.places.includes(v)) return;
    st.profile.places.push(v); e.target.value = "";
    renderChips(); placesChanged();
  });
  $("chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    st.profile.places = st.profile.places.filter((k) => k !== b.dataset.k);
    renderChips(); placesChanged();
    $("place").focus();
  });
  $("home").addEventListener("change", () => { st.home = $("home").value; shown = 30; explore(); });
  function placesChanged() { shown = 30; explore(); refreshStrategy(); saveProfileSoon(); }

  /* ---------- Step 3: strategy + map ---------- */
  const TIER_ORDER = ["ambitious", "aligned", "lower-risk", "last-resort"];
  const TIER_MARK = { ambitious: "A", aligned: "P", "lower-risk": "L", "last-resort": "R" };
  const wishFor = (choiceId) => st.wishes.find((w) => String(w.choice_id) === String(choiceId));

  function refreshStrategy() {
    const box = $("strategy");
    if (dataStatus === "loading") {
      box.innerHTML = '<div class="state state--loading"><span class="spinner" aria-hidden="true"></span>Loading 2025 open data to build your shortlist…</div>';
      drawMap([]); return;
    }
    if (dataStatus === "error") {
      box.innerHTML = '<div class="state state--error" role="alert">The open data could not be loaded, so no shortlist can be built. <button type="button" class="btn btn--ghost btn--sm" data-retry>Try again</button></div>';
      drawMap([]); return;
    }
    let res;
    try {
      res = E.strategy({ domain: st.domain, school: st.school, routeKey: st.routeKey, average: st.profile.average ?? null, maths: st.profile.maths ?? null, places: st.profile.places.slice() });
    } catch (e) {
      box.innerHTML = '<div class="state state--error" role="alert">Something went wrong while building the shortlist.</div>';
      return;
    }
    lastStrategy = res;
    const notes = (res.notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
    if (!res.choices || !res.choices.length) {
      box.innerHTML = '<div class="state state--empty">No programme matches these places. Add more places in step 2, or remove them all to search the whole of France.</div>' + (notes ? `<ul class="notes">${notes}</ul>` : "");
      drawMap([]); return;
    }
    const groups = TIER_ORDER.map((t) => {
      const list = res.choices.filter((c) => c.tier === t);
      if (!list.length) return "";
      const meta = (E.TIERS && E.TIERS[t]) || { label: t, desc: "" };
      return `<section class="tier tier--${t}" aria-label="${esc(meta.label)}">
        <header class="tier__head"><span class="mark mark--${t}" aria-hidden="true">${TIER_MARK[t]}</span><h4>${esc(meta.label)}</h4><p class="muted small">${esc(meta.desc)}</p></header>
        <ul class="choices">${list.map(choiceHtml).join("")}</ul></section>`;
    }).join("");
    box.innerHTML = wishlistHtml() + (notes ? `<ul class="notes">${notes}</ul>` : "") + groups;
    drawMap(res.choices);
  }
  // Saved wishlist (synced via Supabase) stays visible even when the shortlist changes with the route.
  function wishlistHtml() {
    if (!st.wishes.length) return '<section class="wishlist" aria-label="Your wishlist"><h4>Your wishlist</h4><p class="muted small">Nothing saved yet. Add choices below; signed-in changes sync to everyone in this workspace.</p></section>';
    return `<section class="wishlist" aria-label="Your wishlist"><h4>Your wishlist <span class="muted small">(${st.wishes.length})</span></h4><ul class="wishlist__list">${st.wishes.map((w) =>
      `<li><span class="mark mark--${esc(w.tier)}" aria-hidden="true">${TIER_MARK[w.tier] || ""}</span><span><strong>${esc(w.name)}</strong> <span class="muted small">· ${esc(w.city || "")} · ${esc((E.TIERS && E.TIERS[w.tier] && E.TIERS[w.tier].label) || w.tier)}</span></span>
       <button type="button" class="btn btn--sm btn--ghost" data-unwish="${esc(w.id)}" aria-label="Remove ${esc(w.name)} from wishlist">Remove</button></li>`).join("")}</ul></section>`;
  }
  function choiceHtml(c) {
    const w = wishFor(c.id);
    const url = safeUrl(c.url);
    return `<li class="choice">
      <div class="choice__main">
        <p class="choice__name">${esc(c.name)} <span class="muted">· ${esc(c.city)}</span></p>
        <p class="small">${esc(c.programme)}</p>
        <ul class="reasons">${(c.reasons || []).map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        <p class="small muted">${c.accessRate == null ? "Access rate not published" : `Access rate ${esc(c.accessRate)} %`}${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener">Official page<span class="sr-only"> for ${esc(c.name)} (opens in a new tab)</span></a>` : ""}</p>
      </div>
      <button type="button" class="btn btn--sm ${w ? "btn--ghost" : "btn--soft"}" data-wish="${esc(c.id)}" aria-pressed="${!!w}" aria-label="${w ? "Remove" : "Add"} ${esc(c.name)}, ${esc(c.programme)} ${w ? "from" : "to"} wishlist">${w ? "Remove" : "Add to wishlist"}</button>
    </li>`;
  }
  $("strategy").addEventListener("click", async (e) => {
    if (e.target.closest("[data-retry]")) { loadData(); return; }
    const u = e.target.closest("[data-unwish]");
    if (u) {
      const wish = st.wishes.find((w) => String(w.id) === u.dataset.unwish);
      if (!wish) return;
      u.disabled = true;
      try { if (signedIn() && !String(wish.id).startsWith("local-")) await S.removeWish(wish.id); st.wishes = st.wishes.filter((w) => w !== wish); }
      catch (err) { toast("Wishlist not updated: " + (err && err.message ? err.message : "connection error")); }
      refreshStrategy(); return;
    }
    const b = e.target.closest("[data-wish]");
    if (!b || !lastStrategy) return;
    const choice = lastStrategy.choices.find((c) => String(c.id) === b.dataset.wish);
    if (!choice) return;
    b.disabled = true;
    const existing = wishFor(choice.id);
    try {
      if (existing) {
        if (signedIn()) await S.removeWish(existing.id);
        st.wishes = st.wishes.filter((w) => w !== existing);
      } else {
        const wish = signedIn() ? await S.addWish(choice)
          : { id: "local-" + choice.id, choice_id: choice.id, name: choice.name, city: choice.city, programme: choice.programme, tier: choice.tier, url: choice.url };
        if (!wishFor(choice.id)) st.wishes.push(wish);
      }
    } catch (err) {
      toast("Wishlist not updated: " + (err && err.message ? err.message : "connection error"));
    }
    refreshStrategy();
    const again = $("strategy").querySelector(`[data-wish="${CSS.escape(String(choice.id))}"]`);
    if (again) again.focus();
  });

  let map = null, layer = null;
  function drawMap(choices) {
    if (!window.L) { $("map").hidden = true; return; }
    if (!map) {
      map = L.map("map", { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors", maxZoom: 18 }).addTo(map);
      layer = L.featureGroup().addTo(map);
    }
    layer.clearLayers();
    choices.forEach((c) => {
      if (c.lat == null || c.lon == null) return;
      const label = (E.TIERS && E.TIERS[c.tier] && E.TIERS[c.tier].label) || c.tier;
      const icon = L.divIcon({ className: "", html: `<span class="pin pin--${esc(c.tier)}"><span>${TIER_MARK[c.tier] || "?"}</span></span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
      L.marker([c.lat, c.lon], { icon, title: `${c.name} (${label})`, alt: `${c.name}, ${label}` })
        .bindPopup(`<b>${esc(c.name)}</b><br>${esc(c.programme)}<br><span>${esc(label)}</span>`).addTo(layer);
    });
    map.invalidateSize();
    if (layer.getLayers().length) map.fitBounds(layer.getBounds().pad(0.2), { maxZoom: 11 });
    else map.setView([46.6, 2.4], 5);
  }
  function renderLegend() {
    $("map-legend").innerHTML = TIER_ORDER.map((t) =>
      `<li><span class="pin pin--${t}" aria-hidden="true"><span>${TIER_MARK[t]}</span></span>${esc((E.TIERS && E.TIERS[t] && E.TIERS[t].label) || t)}</li>`).join("");
  }

  $("copy-btn").addEventListener("click", async () => {
    const r = routes.find((x) => x.key === st.routeKey);
    const lines = [`My roadmap to ${st.school}`, ...(r ? r.nodes.map((n) => `→ ${n.stage}: ${n.title}`) : []), "", "My wishlist:",
      ...(st.wishes.length ? st.wishes.map((w) => `- ${w.name} (${w.city}) · ${w.programme}`) : ["- (empty)"]),
      "", "Made with Parcours+ (independent, not affiliated with Parcoursup)."];
    const text = lines.join("\n");
    try { await navigator.clipboard.writeText(text); $("copy-status").textContent = "Copied to clipboard."; }
    catch (e) { window.prompt("Copy your roadmap:", text); }
  });

  /* ---------- Step 4: Academic GPS ---------- */
  function refreshRoutes() {
    try { routes = E.routes(st.domain, st.school) || []; } catch (e) { routes = []; }
    if (!routes.some((r) => r.key === st.routeKey)) st.routeKey = routes.length ? routes[0].key : null;
    renderRouteList();
    renderGraph();
  }
  function renderRouteList() {
    const off = new Set(st.unavailable);
    $("route-list").innerHTML = routes.length ? routes.map((r) =>
      `<label class="route ${off.has(r.key) ? "route--off" : ""} route--${esc(r.kind)}">
        <input type="radio" name="route" value="${esc(r.key)}" ${r.key === st.routeKey ? "checked" : ""}>
        <span class="route__body"><span class="route__label">${esc(r.label)}</span>
        <span class="route__meta">${esc(kindLabel(r.kind))}${off.has(r.key) ? " · Unavailable (simulated)" : ""}${r.endsAtDream ? "" : " · does not lead to your dream school"}</span>
        <span class="route__sum">${esc(r.summary)}</span></span></label>`).join("")
      : '<p class="muted small">No documented route for this school yet.</p>';
    $("reject-btn").disabled = simBusy || !st.routeKey || off.has(st.routeKey);
    $("reset-btn").disabled = simBusy || !st.unavailable.length;
  }
  const kindLabel = (k) => ({ primary: "Primary route", alternative: "Alternative route", fallback: "Fallback route", international: "International route" }[k] || k);
  function renderGraph() {
    G.render($("graph"), routes, {
      selectedKey: st.routeKey, unavailable: st.unavailable, highlightKey, activeNodeId: activeNode && activeNode.id,
      reduceMotion,
      onSelectNode: (n) => {
        activeNode = activeNode && activeNode.id === n.id ? null : n;
        renderGraph();
        const btn = $("graph").querySelector(`[data-id="${CSS.escape(n.id)}"]`);
        if (btn) btn.focus();
      },
    });
    $("node-detail").innerHTML = G.detail(activeNode);
  }
  $("route-list").addEventListener("change", (e) => {
    if (e.target.name !== "route") return;
    st.routeKey = e.target.value; highlightKey = null;
    renderRouteList(); renderGraph(); refreshStrategy();
    save({ route_key: st.routeKey });
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function showSimResult(res, prefix) {
    const sim = $("sim");
    if (res.route) {
      sim.className = "sim sim--ok";
      sim.innerHTML = `<p class="sim__dream">The route changes. The dream <em>doesn't.</em></p>
        <p>${prefix}<strong>Alternative pathway found.</strong> <span class="muted">(Hypothetical simulation.)</span></p>
        <p class="small">${esc(res.route.label)} — ${esc(kindLabel(res.route.kind))}</p>
        ${res.steps && res.steps.length ? `<ol class="sim__steps">${res.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}`;
    } else {
      sim.className = "sim sim--none";
      sim.innerHTML = `<p>${prefix}<strong>No documented alternative remains in this simulation.</strong> Reset the simulation, or see the Safety Net below.</p>`;
    }
  }
  // A rejection simulated in another session: replay the same reroute sequence here (no save; state already synced).
  async function remoteReroute() {
    if (simBusy) return;
    simBusy = true;
    const sim = $("sim");
    sim.className = "sim sim--busy";
    sim.innerHTML = '<span class="spinner" aria-hidden="true"></span><span><strong>Shared session · hypothetical simulation.</strong> Route unavailable. Exploring alternatives…</span>';
    highlightKey = null; renderRouteList(); renderGraph();
    await sleep(reduceMotion ? 300 : 1200);
    let res = { route: null, steps: [] };
    try { res = E.reroute(routes, st.unavailable) || res; } catch (e) { /* treated as no alternative */ }
    simBusy = false;
    if (res.route) { st.routeKey = res.route.key; highlightKey = res.route.key; }
    showSimResult(res, '<span class="muted">Updated from the shared session. </span>');
    renderRouteList(); renderGraph(); refreshStrategy();
  }
  $("reject-btn").addEventListener("click", async () => {
    const rejected = st.routeKey;
    if (!rejected || st.unavailable.includes(rejected) || simBusy) return;
    simBusy = true;
    st.unavailable = [...st.unavailable, rejected];
    highlightKey = null;
    renderRouteList(); renderGraph();
    const sim = $("sim");
    sim.className = "sim sim--busy";
    sim.innerHTML = '<span class="spinner" aria-hidden="true"></span><span><strong>Hypothetical simulation.</strong> Route unavailable. Exploring alternatives…</span>';
    await sleep(reduceMotion ? 300 : 1200);
    let res = { route: null, steps: [] };
    try { res = E.reroute(routes, st.unavailable) || res; } catch (e) { /* treated as no alternative */ }
    simBusy = false;
    if (res.route) { st.routeKey = res.route.key; highlightKey = res.route.key; }
    showSimResult(res, "");
    renderRouteList(); renderGraph(); refreshStrategy();
    save({ unavailable_routes: st.unavailable.slice(), route_key: st.routeKey });
    if (signedIn()) { try { await S.logRejection(rejected, res.route ? res.route.key : null); } catch (e) { /* non-blocking */ } }
  });
  $("reset-btn").addEventListener("click", () => {
    st.unavailable = []; highlightKey = null;
    st.routeKey = routes.length ? routes[0].key : null;
    $("sim").className = "sim"; $("sim").textContent = "Simulation reset. All routes are available again.";
    renderRouteList(); renderGraph(); refreshStrategy();
    save({ unavailable_routes: [], route_key: st.routeKey });
  });

  /* ---------- Step 5: safety net ---------- */
  function refreshSafety() {
    let sn;
    try { sn = E.safetyNet({ domain: st.domain, school: st.school, average: st.profile.average }); } catch (e) { sn = null; }
    if (!sn || !sn.sections || !sn.sections.length) { $("safety").innerHTML = '<div class="state state--empty">No safety-net options documented for this school yet.</div>'; return; }
    $("safety").innerHTML = `${sn.title ? `<p class="safety__title">${esc(sn.title)}</p>` : ""}<p class="muted">${esc(sn.intro)}</p>
      <p class="small muted">A less selective programme is not a lesser one: many lead to the same degrees and the same parallel admissions.</p>
      <div class="safety">${sn.sections.map((s) => `<section class="card card--flat"><h4>${esc(s.title)}</h4><ul class="safety__items">${(s.items || []).map((it) => {
        const u = safeUrl(it.url);
        return `<li><p class="safety__item">${esc(it.title)}${it.verified ? "" : ' <span class="badge badge--tbv">To be verified</span>'}</p><p class="small muted">${esc(it.detail)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">Source<span class="sr-only"> (opens in a new tab)</span></a>` : ""}</p></li>`;
      }).join("")}</ul></section>`).join("")}</div>`;
  }

  /* ---------- Abroad ---------- */
  function renderAbroad() {
    if (!E.COUNTRIES || !E.abroadList) return;
    if (!$("countries").children.length)
      $("countries").innerHTML = Object.entries(E.COUNTRIES).map(([k, n]) => `<label class="check-inline"><input type="checkbox" value="${esc(k)}" checked> ${esc(n)}</label>`).join("");
    const countries = [...document.querySelectorAll("#countries input:checked")].map((i) => i.value);
    let list = [];
    try { list = E.abroadList({ countries, domain: $("adomain").value, frenchOnly: $("french").checked, today: new Date() }) || []; } catch (e) { list = []; }
    $("deadlines").innerHTML = list.length ? list.map((x) => {
      const u = safeUrl(x.url);
      return `<div class="item"><div><p class="item__title">${esc(x.when)} · ${esc(x.country)}</p><p>${esc(x.title)}</p>
        <p class="small muted">${esc(x.info)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">Source<span class="sr-only"> (opens in a new tab)</span></a>` : ""}</p></div>
        <span class="tag tag--${esc(x.tag && x.tag.kind)}">${esc(x.tag && x.tag.text)}</span></div>`;
    }).join("") : '<p class="muted">No deadline matches these filters.</p>';
  }
  ["countries", "adomain", "french"].forEach((id) => $(id).addEventListener("change", renderAbroad));

  /* ---------- Explorer ---------- */
  function rowHtml(d) {
    const km = E.distance ? E.distance(d, st.home) : null;
    const info = [d.fil_lib_voe_acc + (d.detail_forma ? ` (${d.detail_forma})` : ""),
      d.taux_acces_ens == null ? "access rate not published" : `access rate ${d.taux_acces_ens} %`];
    if (km != null) info.push(`${km} km away`);
    const u = safeUrl(d.lien_form_psup);
    return `<div class="item"><div><p class="item__title">${esc(d.g_ea_lib_vx)} <span class="muted">· ${esc(d.ville_etab)}</span></p>
      <p class="small muted">${esc(info.join(" · "))}${u ? ` · <a href="${esc(u)}" target="_blank" rel="noopener">Official page<span class="sr-only"> (opens in a new tab)</span></a>` : ""}</p></div></div>`;
  }
  function explore() {
    if (dataStatus !== "ready") return;
    const sort = $("sort").value;
    let list = [];
    try { list = E.matches({ q: $("q").value.slice(0, 200), sort, home: st.home, places: st.profile.places.slice() }) || []; } catch (e) { list = []; }
    const needCity = sort === "near" && !(E.CITIES && E.CITIES.has(st.home));
    $("count").textContent = `${list.length} result${list.length === 1 ? "" : "s"}` + (needCity ? " · enter your city in step 2 to sort by distance" : "");
    $("list").innerHTML = list.length ? list.slice(0, shown).map(rowHtml).join("") : '<p class="muted">No licence matches this search.</p>';
    $("more").hidden = list.length <= shown;
  }
  $("q").addEventListener("input", () => { shown = 30; explore(); });
  $("sort").addEventListener("change", () => { shown = 30; explore(); });
  $("more").addEventListener("click", () => { shown += 30; explore(); });
  $("csv").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([E.csv()], { type: "text/csv;charset=utf-8" }));
    a.download = "licences-2025.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------- Data loading ---------- */
  async function loadData() {
    dataStatus = "loading";
    refreshStrategy();
    $("stats").textContent = "Loading the open data…";
    try {
      await E.load({ timeoutMs: 8000, snapshotUrl: E.SNAPSHOT.url });
      dataStatus = "ready";
      const fill = (id, keys) => { $(id).replaceChildren(...[...keys].sort((a, b) => a.localeCompare(b, "fr")).map((k) => new Option(k))); };
      if (E.PLACES) fill("places", E.PLACES.keys());
      if (E.CITIES) fill("cities", E.CITIES.keys());
      const lic = E.LIC || [];
      $("stats").textContent = `${lic.length} programmes (licences, LAS and PASS) across ${new Set(lic.map((d) => d.g_ea_lib_vx)).size} universities and other institutions.` +
        (E.SOURCE === "snapshot" ? ` The live official API did not respond in time, so this is our saved copy of the same official data (downloaded ${E.SNAPSHOT.saved}).` : "");
      $("csv").disabled = false;
      explore();
    } catch (e) {
      dataStatus = "error";
      $("stats").textContent = "The dataset could not be loaded. Check your connection and reload the page.";
    }
    refreshStrategy();
  }

  /* ---------- Sync wiring ---------- */
  const STATUS_TEXT = { live: "Live · synced", connecting: "Connecting…", "signed-out": "Signed out", error: "Connection error" };
  function setConn(status) {
    connStatus = status;
    $("conn").dataset.status = status;
    $("conn-text").textContent = STATUS_TEXT[status] || status;
    const inside = signedIn();
    $("account-btn").textContent = inside ? "Account" : "Sign in";
    $("signin-form").hidden = inside;
    $("signed-in").hidden = !inside;
    $("signed-in-email").textContent = inside ? S.user.email : "";
    $("sync-hint").textContent = inside
      ? "Your roadmap saves automatically and syncs across your sessions."
      : "Sign in to save and sync. Without signing in, everything stays on this page only.";
  }
  function togglePanel(open) {
    const p = $("account-panel");
    const willOpen = open == null ? p.hidden : open;
    p.hidden = !willOpen;
    $("account-btn").setAttribute("aria-expanded", String(willOpen));
    if (willOpen) { const f = p.querySelector("input:not([hidden]), button"); if (f && !$("signin-form").hidden) $("signin-email").focus(); else $("signout-btn").focus(); }
  }
  $("account-btn").addEventListener("click", () => togglePanel());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("account-panel").hidden) { togglePanel(false); $("account-btn").focus(); } });
  document.addEventListener("click", (e) => { if (!$("account-panel").hidden && !e.target.closest(".account")) togglePanel(false); });

  $("signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!S) { $("signin-error").textContent = "Sync is unavailable right now."; return; }
    const email = $("signin-email").value.trim(), pw = $("signin-password").value;
    if (!email || !pw) { $("signin-error").textContent = "Enter an email and a password."; return; }
    $("signin-error").textContent = "";
    $("signin-submit").disabled = true; $("signin-submit").textContent = "Signing in…";
    try {
      await S.signIn(email, pw);
      const remote = await S.openWorkspace();
      if (remote) applyState(remote, false);
      togglePanel(false);
      toast("Signed in. Your roadmap now syncs.");
    } catch (err) {
      $("signin-error").textContent = "Sign-in failed: " + (err && err.message ? err.message : "please try again.");
    } finally {
      $("signin-submit").disabled = false; $("signin-submit").textContent = "Sign in";
      setConn(connStatus);
    }
  });
  $("signout-btn").addEventListener("click", async () => {
    try { await S.signOut(); } catch (e) { /* ignore */ }
    setConn(connStatus); togglePanel(false); toast("Signed out. Changes now stay on this page only.");
  });

  /** Apply a State from the server to the UI. Never saves (prevents echo loops). */
  function applyState(s, flash) {
    if (!s) return;
    const before = JSON.stringify(snapshot());
    if (s.domain && E.SCHOOLS[s.domain]) st.domain = s.domain;
    if (s.dream_school && (E.SCHOOLS[st.domain] || []).includes(s.dream_school)) st.school = s.dream_school;
    else if (!(E.SCHOOLS[st.domain] || []).includes(st.school)) st.school = (E.SCHOOLS[st.domain] || [])[0] || "";
    if ("route_key" in s) st.routeKey = s.route_key || null;
    if (Array.isArray(s.unavailable_routes)) st.unavailable = s.unavailable_routes.slice();
    if (s.profile) {
      const p = s.profile;
      // A fresh workspace has an empty profile: keep the locally analysed one rather than wiping it.
      st.profile = {
        average: p.average ?? st.profile.average, maths: p.maths ?? st.profile.maths,
        subjects: Array.isArray(p.subjects) && p.subjects.length ? p.subjects.map((x) => ({ subject: x.subject, grade: x.grade })) : st.profile.subjects,
        places: Array.isArray(p.places) ? p.places.slice() : [],
      };
    }
    if (Array.isArray(s.wishes)) st.wishes = s.wishes.slice();
    const changed = JSON.stringify(snapshot()) !== before;
    if (changed) { refreshAll(); shown = 30; explore(); if (flash) toast("Updated from another session"); }
  }
  const snapshot = () => ({ d: st.domain, s: st.school, r: st.routeKey, u: st.unavailable, p: st.profile, w: st.wishes.map((w) => w.choice_id) });

  function wireSync() {
    if (!S) { setConn("error"); $("conn-text").textContent = "Sync unavailable"; return; }
    if (S.DEMO) { $("signin-email").value = S.DEMO.email || ""; $("signin-password").value = S.DEMO.password || ""; }
    S.onStatus((status) => setConn(status));
    S.onRemote((msg) => {
      if (!msg) return;
      if (msg.type === "state") applyState(msg.state, true);
      else if (msg.type === "wishes" && Array.isArray(msg.wishes)) {
        const before = st.wishes.map((w) => w.choice_id).sort().join("|");
        st.wishes = msg.wishes.slice();
        if (st.wishes.map((w) => w.choice_id).sort().join("|") !== before) { refreshStrategy(); toast("Updated from another session"); }
      } else if (msg.type === "rejection") {
        toast("Another session simulated a rejection.");
        remoteReroute();
      }
    });
    setConn(S.user ? "connecting" : "signed-out");
    Promise.resolve().then(() => S.init()).then(async () => {
      setConn(connStatus);
      if (S.user) { try { applyState(await S.openWorkspace(), false); } catch (e) { setConn("error"); } }
    }).catch(() => setConn("error"));
  }

  /* ---------- Boot ---------- */
  function refreshAll() {
    if (!st.unavailable.length && !simBusy) { $("sim").className = "sim"; $("sim").textContent = ""; }
    renderDomain();
    renderProfile();
    refreshRoutes();
    refreshStrategy();
    refreshSafety();
  }
  if ($("cta")) $("cta").addEventListener("click", (e) => {
    e.preventDefault();
    $("roadmap").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    $("roadmap").focus({ preventScroll: true });
  });

  $("report").value = E.SYNTHETIC_REPORT || "";
  $("source-note").textContent = E.SOURCE_NOTE || "";
  try { applyAnalysis(E.analyseReport($("report").value), false); } catch (e) { /* leave table empty */ }
  renderLegend();
  refreshAll();
  renderAbroad();
  wireSync();
  loadData();
})();
