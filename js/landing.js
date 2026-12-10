// Parcours+ landing page: comparison reveal, HEC route map with rejection simulation, live report demo, safety ladder.
// All facts come from PP.engine (documented routes, official 2025 open data); nothing here is invented.
(function () {
  const PP = window.PP || {}, E = PP.engine;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!E) return;

  // Secondary CTA in the closing section behaves like the main one.
  const cta2 = $("cta2");
  if (cta2) cta2.addEventListener("click", e => { e.preventDefault(); $("cta").click(); });

  // 1. Comparison lines draw once when they enter the viewport.
  const cmp = $("cmp");
  if (cmp) {
    if (reduce || !("IntersectionObserver" in window)) cmp.classList.add("is-in");
    else {
      const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { cmp.classList.add("is-in"); io.disconnect(); } }, { threshold: .15 });
      io.observe(cmp);
    }
  }

  // 2. Route map. Labels condense the engine's documented HEC Paris routes.
  const SCHOOL = "HEC Paris";
  const routes = E.routes("com", SCHOOL);
  const A = routes.find(r => r.key === "prepa-ecg"), B = routes.find(r => r.key === "licence-ast");
  const svg = $("rmap");
  if (svg && A && B) {
    const node = (x, y, stage, title, anchor = "middle") =>
      `<g class="rm-node"><circle cx="${x}" cy="${y}" r="9"/><text class="rm-stage" x="${x}" y="${y - 34}" text-anchor="${anchor}">${esc(stage)}</text><text class="rm-title" x="${x}" y="${y - 16}" text-anchor="${anchor}">${esc(title)}</text></g>`;
    const prepa = A.nodes.find(n => /Prépa ECG/.test(n.title)) || A.nodes[1];
    svg.insertAdjacentHTML("beforeend", `
      <g class="rm-a">
        <path class="rm-line rm-line--a" d="M60 180 C 160 180, 180 90, 290 90 L 560 90 C 700 90, 760 180, 870 180"/>
        ${node(300, 90, `Bac+1 and bac+2 · ${prepa.duration || "duration to be verified"}`, "Prépa ECG")}
        ${node(560, 90, "End of bac+2", "Competitive entrance exams")}
        <text class="rm-off" x="430" y="122" text-anchor="middle">Unavailable (simulated)</text>
      </g>
      <g class="rm-b">
        <path class="rm-line rm-line--b" d="M60 180 C 160 180, 180 290, 290 290 L 560 290 C 700 290, 760 180, 870 180"/>
        ${node(300, 290, "L1 to L3 · 3 years", "University licence")}
        ${node(560, 290, "After L3 · bac+3, 180 ECTS", "Admission sur titre")}
        <text class="rm-flag" x="430" y="330" text-anchor="middle">Alternative pathway found</text>
      </g>
      <g class="rm-node"><circle cx="60" cy="180" r="9"/><text class="rm-stage" x="60" y="222" text-anchor="start">Today</text><text class="rm-title" x="60" y="242" text-anchor="start">Final year of lycée</text></g>
      <g class="rm-node rm-dream"><circle cx="870" cy="180" r="13"/><text class="rm-stage" x="900" y="160" text-anchor="end">Your destination</text><text class="rm-title" x="900" y="222" text-anchor="end">${esc(SCHOOL)}</text></g>`);
  }
  const fig = document.querySelector(".rmap"), status = $("l-status"), rej = $("l-reject"), reset = $("l-reset");
  const sleep = ms => new Promise(r => setTimeout(r, ms));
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
      } else {
        status.innerHTML = "<strong>No documented alternative remains in this simulation.</strong> The Safety Net lists your other options.";
      }
      rej.hidden = true; reset.hidden = false; reset.focus();
    });
    reset.addEventListener("click", () => {
      fig.classList.remove("is-rejected", "is-found");
      status.textContent = "Hypothetical simulation. Your current route is the prépa ECG.";
      reset.hidden = true; rej.hidden = false; rej.disabled = false; rej.focus();
    });
  }

  // 3. Synthetic report → deterministic analysis → live shortlist from the 2025 open data.
  const rep = E.analyseReport(E.SYNTHETIC_REPORT || "");
  const tb = document.querySelector("#l-report tbody");
  if (tb) tb.innerHTML = rep.subjects.map(s => `<tr><td>${esc(s.subject)}</td><td>${s.grade.toFixed(1)}</td></tr>`).join("");
  if ($("l-avg") && rep.average != null) $("l-avg").textContent = `Average ${rep.average.toFixed(1)} / 20 · Mathematics ${rep.maths ?? "—"}`;
  const recs = $("l-recs");
  let tries = 0;
  (function waitForData() {
    if (!recs) return;
    if (E.ready) {
      const res = E.strategy({ domain: "com", school: SCHOOL, routeKey: "prepa-ecg", average: rep.average, maths: rep.maths, places: [] });
      const picks = ["ambitious", "aligned", "lower-risk", "last-resort"].map(t => res.choices.find(c => c.tier === t)).filter(Boolean);
      recs.innerHTML = picks.length ? picks.map(c => `<li><span class="recs__tier">${esc(E.TIERS[c.tier].label)}</span><span class="recs__name">${esc(c.name)}</span><span class="recs__why">${esc(c.city)} · ${esc(c.reasons[0] || "")}</span></li>`).join("")
        : '<li class="recs__loading">No programmes match yet. Try the full roadmap below.</li>';
      return;
    }
    if (++tries > 75) { recs.innerHTML = '<li class="recs__loading">The admissions data could not be loaded. Reload the page to try again.</li>'; return; }
    setTimeout(waitForData, 400);
  })();

  // 4. Safety ladder from the engine's tier definitions.
  const ladder = $("l-ladder");
  if (ladder && E.TIERS) ladder.innerHTML = ["ambitious", "aligned", "lower-risk", "last-resort"]
    .map(t => `<li><h3>${esc(E.TIERS[t].label)}</h3><p>${esc(E.TIERS[t].desc)}</p></li>`).join("");
})();
