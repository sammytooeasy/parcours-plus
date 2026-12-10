// Parcours+ home: the start card drives the existing workspace (js/app.js) through its own controls,
// so the recommendation engine, sync and GPS stay the single source of truth.
// Reports are read on this device only (text or PDF via pdf.js); nothing is uploaded or stored.
(function () {
  const PP = window.PP || {}, E = PP.engine;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!E) return;
  const MAX_BYTES = 5 * 1024 * 1024;
  let reportText = "";

  // Dream school selector, grouped by type of school.
  const sel = $("start-school");
  const DOM = { com: "Business schools", ing: "Engineering schools (GEI-UNIV)" };
  sel.innerHTML = Object.entries(DOM).map(([k, label]) =>
    `<optgroup label="${esc(label)}">${(E.SCHOOLS[k] || []).map(s => `<option value="${k}|${esc(s)}">${esc(s)}</option>`).join("")}</optgroup>`).join("");
  sel.value = "com|HEC Paris";

  const err = msg => { $("start-error").textContent = msg || ""; };

  function showExtract(res, source) {
    const box = $("extract");
    if (!res.subjects.length) {
      box.hidden = false;
      box.innerHTML = `<p><strong>No grades found in ${esc(source)}.</strong> Use lines such as "Mathematics: 15.5", or try the instant demo.</p>`;
      return false;
    }
    box.hidden = false;
    box.innerHTML = `<p class="extract__head"><strong>${res.subjects.length} subjects found</strong><span>average ${res.average != null ? res.average.toFixed(1) : "not found"} / 20</span></p>
      <ul>${res.subjects.map(s => `<li><span>${esc(s.subject)}</span><b>${s.grade.toFixed(1)}</b></li>`).join("")}</ul>
      <p class="extract__note">From ${esc(source)}. Check these; you can correct any grade in your roadmap.</p>`;
    return true;
  }

  async function pdfText(file) {
    const pdfjs = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const lines = [];
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const items = (await (await doc.getPage(p)).getTextContent()).items;
      const rows = new Map();   // group text runs into lines by their vertical position
      for (const it of items) { const y = Math.round(it.transform[5]); (rows.get(y) || rows.set(y, []).get(y)).push(it); }
      [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, r]) => lines.push(r.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(" ")));
    }
    return lines.join("\n");
  }

  $("start-file").addEventListener("change", async e => {
    err("");
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > MAX_BYTES) { err("That file is larger than 5 MB. Please use a smaller export."); return; }
    $("drop-main").textContent = `Reading ${file.name}…`;
    try {
      reportText = /\.pdf$/i.test(file.name) || file.type === "application/pdf" ? await pdfText(file) : await file.text();
      $("drop-main").textContent = file.name;
      showExtract(E.analyseReport(reportText), file.name);
    } catch (x) {
      reportText = "";
      $("drop-main").textContent = "Upload your report (PDF or text)";
      err("This file could not be read. Try a text export, or the instant demo.");
    }
  });

  // Press the workspace's own controls so state, saving and sync behave exactly as if done by hand.
  function press(selector) {
    const b = document.querySelector(selector);
    if (b && b.getAttribute("aria-pressed") !== "true") b.click();
    return !!b;
  }
  function generate(text) {
    const [dom, school] = sel.value.split("|");
    press(`#domain-toggle [data-domain="${CSS.escape(dom)}"]`);
    setTimeout(() => {
      if (!press(`#school-cards [data-school="${CSS.escape(school)}"]`)) { err("That school could not be selected. Please try again."); return; }
      $("report").value = text;
      $("analyse-btn").click();
      document.body.classList.add("has-roadmap");
      renderSummary();
      const target = $("summary");
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 50);
  }
  $("start").addEventListener("submit", e => {
    e.preventDefault(); err("");
    if (!reportText) { err("Upload a school report first, or try the instant demo."); return; }
    if (!E.analyseReport(reportText).subjects.length) { err("No grades were found in that report. Check the format, or try the instant demo."); return; }
    generate(reportText);
  });
  $("start-demo").addEventListener("click", () => {
    err("");
    reportText = E.SYNTHETIC_REPORT || "";
    sel.value = "com|HEC Paris";
    showExtract(E.analyseReport(reportText), "the synthetic demo report");
    $("drop-main").textContent = "Synthetic demo report";
    generate(reportText);
  });

  // Summary bar: dream school and profile at a glance, read from the workspace's current state.
  function renderSummary() {
    const school = document.querySelector("#school-cards [aria-pressed='true']");
    const name = school ? school.dataset.school : "your dream school";
    document.querySelectorAll(".js-school").forEach(n => n.textContent = name);
    const rows = [...document.querySelectorAll("#grades-body tr")].map(tr => {
      const th = tr.querySelector("th"), inp = tr.querySelector("input");
      return th && inp ? { s: th.textContent.trim(), g: parseFloat(inp.value) } : null;
    }).filter(x => x && !isNaN(x.g)).sort((a, b) => b.g - a.g);
    const one = v => v === "" || isNaN(+v) ? "" : (+v).toFixed(1);
    const avg = one($("avg").value), maths = one($("maths").value);
    $("summary").innerHTML = `<div class="summary__item summary__item--school"><span>Dream school</span><strong>${esc(name)}</strong></div>
      <div class="summary__item"><span>Average</span><strong>${avg ? esc(avg) + " / 20" : "Not set"}</strong></div>
      <div class="summary__item"><span>Mathematics</span><strong>${maths ? esc(maths) + " / 20" : "Not set"}</strong></div>
      <div class="summary__item"><span>Strongest subjects</span><strong>${rows.slice(0, 2).map(r => esc(r.s)).join(", ") || "Not set"}</strong></div>
      <a class="summary__edit" href="#details">Edit details</a>`;
  }
  document.addEventListener("click", e => { if (e.target.closest("#school-cards, #domain-toggle")) setTimeout(renderSummary, 30); });
  document.addEventListener("input", e => { if (e.target.closest("#details, #grades-body") || e.target.id === "avg" || e.target.id === "maths") renderSummary(); });
  setTimeout(renderSummary, 0);
})();
