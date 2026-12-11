// Parcours+ : connexion, inscription, mot de passe oublié (Supabase Auth). Aucune autre donnée demandée que l'e-mail.
(function () {
  "use strict";
  const S = window.PP && window.PP.sync;
  const $ = id => document.getElementById(id);
  const APP = new URL("app.html", location.href).href;
  const COPY = {
    connexion: { title: "Bon retour <em>parmi nous.</em>", sub: "Retrouve tes vœux, ton plan et tes conseils.", submit: "Se connecter" },
    inscription: { title: "Crée ton <em>compte.</em>", sub: "Gratuit. Il te faut juste un e-mail et un mot de passe de 8 caractères minimum.", submit: "Créer mon compte" },
    oubli: { title: "Mot de passe <em>oublié ?</em>", sub: "Indique ton e-mail : tu recevras un lien pour en choisir un nouveau.", submit: "Recevoir le lien" },
    nouveau: { title: "Nouveau <em>mot de passe.</em>", sub: "Choisis un mot de passe de 8 caractères minimum.", submit: "Enregistrer" }
  };
  let mode = "connexion";
  function setMode(m) {
    mode = m;
    const c = COPY[m];
    $("auth-title").innerHTML = c.title; $("auth-sub").textContent = c.sub; $("submit").textContent = c.submit;
    $("consents").hidden = m !== "inscription";
    $("f-pass").hidden = m === "oubli"; $("f-email").hidden = m === "nouveau";
    $("forgot").hidden = m !== "connexion";
    $("switch").hidden = m === "oubli" || m === "nouveau";
    $("password").autocomplete = m === "connexion" ? "current-password" : "new-password";
    document.querySelectorAll("#switch button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.mode === m)));
    $("err").textContent = ""; $("ok").textContent = "";
  }
  document.querySelectorAll("#switch button").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("forgot").addEventListener("click", () => setMode("oubli"));
  const params = new URLSearchParams(location.search);
  setMode(params.get("mode") === "inscription" ? "inscription" : "connexion");

  const ready = S ? S.init().catch(() => { $("err").textContent = "Le service de compte ne répond pas. Réessaie dans un instant."; }) : Promise.resolve();
  ready.then(() => {
    if (!S) return;
    S.onAuth(ev => { if (ev === "PASSWORD_RECOVERY") setMode("nouveau"); });
    if (S.user && !/type=recovery/.test(location.hash)) location.replace(APP);
  });

  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    $("err").textContent = ""; $("ok").textContent = "";
    const email = $("email").value.trim(), pass = $("password").value;
    if (mode !== "nouveau" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("err").textContent = "Indique une adresse e-mail valide."; return; }
    if ((mode === "inscription" || mode === "nouveau" || mode === "connexion") && pass.length < (mode === "connexion" ? 1 : 8)) { $("err").textContent = mode === "connexion" ? "Indique ton mot de passe." : "Mot de passe trop court : 8 caractères minimum."; return; }
    if (mode === "inscription" && !($("c-age").checked && $("c-data").checked)) { $("err").textContent = "Coche les deux cases pour créer ton compte."; return; }
    const btn = $("submit"); btn.disabled = true;
    try {
      await ready;
      if (!S) throw new Error("Le service de compte n'a pas pu se charger.");
      if (mode === "connexion") { await S.signIn(email, pass); location.replace(APP); }
      else if (mode === "inscription") {
        const r = await S.signUp(email, pass, APP);
        if (r.confirmed) location.replace(APP);
        else $("ok").textContent = "Compte créé. Ouvre l'e-mail que nous venons de t'envoyer et clique sur le lien pour l'activer.";
      } else if (mode === "oubli") {
        await S.resetPassword(email, new URL("connexion.html", location.href).href);
        $("ok").textContent = "Si un compte existe avec cet e-mail, un lien vient de t'être envoyé.";
      } else { await S.updatePassword(pass); location.replace(APP); }
    } catch (x) { $("err").textContent = x.message || "Une erreur est survenue. Réessaie."; }
    btn.disabled = false;
  });
})();
