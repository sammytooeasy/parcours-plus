// PP.sync — Supabase persistence + Realtime for the shared orientation workspace (see docs/CONTRACT.md).
(function () {
  const PP = (window.PP = window.PP || {});
  const cfg = PP.config;
  let client = null, ws = null, channel = null, user = null, status = "signed-out";
  let lastWritten = "";
  const ownRejections = new Set(); // ids this session inserted, to skip our own Realtime echo
  const statusCbs = [], remoteCbs = [];

  const setStatus = s => { status = s; statusCbs.forEach(cb => { try { cb(s); } catch (e) { console.error(e); } }); };
  const emit = ev => remoteCbs.forEach(cb => { try { cb(ev); } catch (e) { console.error(e); } });
  const need = () => { if (!client || !user) throw new Error("Connecte-toi pour sauvegarder."); if (!ws) throw new Error("Espace non ouvert."); };
  const fail = (error, what) => { if (error) { console.error(what, error); setStatus("error"); throw new Error(`Impossible de ${what}. Réessaie.`); } };

  const toState = row => ({
    dream_school: row.dream_school, domain: row.domain, route_key: row.route_key,
    unavailable_routes: row.unavailable_routes || [], profile: row.profile || {}
  });
  const sig = s => JSON.stringify([s.dream_school, s.domain, s.route_key, s.unavailable_routes, s.profile]);
  const toWish = r => ({ id: r.id, choice_id: r.choice_id, name: r.name, city: r.city, programme: r.programme, tier: r.tier, url: r.url });

  async function listWishes() {
    const { data, error } = await client.from("wishlist_items").select("*").eq("workspace_id", ws.id).order("created_at");
    fail(error, "charger tes vœux");
    return data.map(toWish);
  }

  function subscribe() {
    if (channel) client.removeChannel(channel);
    const f = `workspace_id=eq.${ws.id}`;
    channel = client.channel(`ws:${ws.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "strategies", filter: f }, p => {
        const s = toState(p.new);
        if (sig(s) === lastWritten) return; // our own echo
        lastWritten = sig(s);
        emit({ type: "state", state: s });
      })
      // DELETE payloads carry only the primary key, so refetch the list on any change.
      .on("postgres_changes", { event: "*", schema: "public", table: "wishlist_items", filter: f },
        async () => { try { emit({ type: "wishes", wishes: await listWishes() }); } catch (e) { /* status already set */ } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "rejection_events", filter: f },
        p => { if (ownRejections.has(p.new.id)) return; emit({ type: "rejection", route_key: p.new.route_key, alternative_key: p.new.alternative_key }); })
      .subscribe(st => {
        if (st === "SUBSCRIBED") setStatus("live");
        else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT") setStatus("error");
        else if (st === "CLOSED" && user) setStatus("connecting");
      });
  }

  PP.sync = {
    DEMO: cfg.demo, DEMO_ADVISER: cfg.demoAdviser,
    get user() { return user ? { email: user.email } : null; },
    get status() { return status; },
    get workspace() { return ws ? { id: ws.id, name: ws.name, role: ws.role } : null; },
    onStatus(cb) { statusCbs.push(cb); cb(status); },
    onRemote(cb) { remoteCbs.push(cb); },

    async init() {
      if (!window.supabase || !cfg) { setStatus("error"); throw new Error("Le service de compte n'a pas pu se charger."); }
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true } });
      const { data } = await client.auth.getSession();
      user = data.session ? data.session.user : null;
      setStatus(user ? "connecting" : "signed-out");
    },

    async signIn(email, password) {
      if (!client) throw new Error("Service de compte non initialisé.");
      setStatus("connecting");
      const { data, error } = await client.auth.signInWithPassword({ email: String(email).trim().slice(0, 200), password: String(password).slice(0, 200) });
      if (error) { setStatus("signed-out"); throw new Error(/confirm/i.test(error.message) ? "Confirme d'abord ton adresse avec le lien reçu par e-mail." : "Connexion impossible : vérifie l'e-mail et le mot de passe."); }
      user = data.user;
    },

    // Inscription : session immédiate si la confirmation d'e-mail est désactivée, sinon e-mail de confirmation.
    async signUp(email, password, redirectTo) {
      if (!client) throw new Error("Service de compte non initialisé.");
      const { data, error } = await client.auth.signUp({ email: String(email).trim().slice(0, 200), password: String(password).slice(0, 200), options: { emailRedirectTo: redirectTo } });
      if (error) throw new Error(/registered|exists/i.test(error.message) ? "Un compte existe déjà avec cet e-mail : connecte-toi." : /password/i.test(error.message) ? "Mot de passe trop faible : 8 caractères minimum." : /rate|limit/i.test(error.message) ? "Trop de tentatives : réessaie dans quelques minutes." : "Inscription impossible. Vérifie l'e-mail et réessaie.");
      user = data.session ? data.user : null;
      return { confirmed: !!data.session };
    },
    async resetPassword(email, redirectTo) {
      if (!client) throw new Error("Service de compte non initialisé.");
      const { error } = await client.auth.resetPasswordForEmail(String(email).trim().slice(0, 200), { redirectTo });
      if (error) throw new Error("Envoi impossible pour le moment. Réessaie dans quelques minutes.");
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password: String(password).slice(0, 200) });
      if (error) throw new Error("Mot de passe non modifié : 8 caractères minimum, ou lien expiré.");
    },
    onAuth(cb) { if (client) client.auth.onAuthStateChange((ev, session) => { user = session ? session.user : null; cb(ev, !!session); }); },

    async deleteAccount() {
      if (!client || !user) throw new Error("Connecte-toi d'abord.");
      const { error } = await client.rpc("delete_my_account");
      if (error) throw new Error(/demo/.test(error.message) ? "Le compte de démonstration ne peut pas être supprimé." : "Suppression impossible pour le moment. Réessaie.");
      if (channel) { await client.removeChannel(channel); channel = null; }
      await client.auth.signOut({ scope: "local" });
      user = null; ws = null; setStatus("signed-out");
    },
    async clearData() {
      need();
      const del = await client.from("wishlist_items").delete().eq("workspace_id", ws.id);
      fail(del.error, "effacer tes vœux");
      const up = await client.from("strategies").update({ profile: {} }).eq("workspace_id", ws.id);
      fail(up.error, "effacer tes réponses");
    },

    async signOut() {
      if (channel) { await client.removeChannel(channel); channel = null; }
      await client.auth.signOut();
      user = null; ws = null; setStatus("signed-out");
    },

    async openWorkspace() {
      if (!client || !user) throw new Error("Connecte-toi pour sauvegarder.");
      setStatus("connecting");
      let { data, error } = await client.from("workspace_members")
        .select("role, workspaces(id, name, created_at)").eq("user_id", user.id);
      fail(error, "ouvrir ton espace");
      let row = (data || []).filter(r => r.workspaces).sort((a, b) => a.workspaces.created_at.localeCompare(b.workspaces.created_at))[0];
      if (!row) {
        const ins = await client.from("workspaces").insert({ name: "Mon projet" }).select("id, name, created_at").single();
        fail(ins.error, "créer ton espace");
        row = { role: "student", workspaces: ins.data };
      }
      ws = { ...row.workspaces, role: row.role };
      const st = await client.from("strategies").select("*").eq("workspace_id", ws.id).single();
      fail(st.error, "charger ton projet");
      const state = toState(st.data);
      lastWritten = sig(state);
      state.wishes = await listWishes();
      subscribe();
      return state;
    },

    async saveState(partial) {
      need();
      const allowed = ["dream_school", "domain", "route_key", "unavailable_routes", "profile"];
      const patch = Object.fromEntries(Object.entries(partial || {}).filter(([k]) => allowed.includes(k)));
      if (!Object.keys(patch).length) return;
      const { data, error } = await client.from("strategies").update(patch).eq("workspace_id", ws.id).select("*").single();
      fail(error, "sauvegarder ton projet");
      lastWritten = sig(toState(data));
      return toState(data);
    },

    async addWish(c) {
      need();
      const row = {
        workspace_id: ws.id, choice_id: String(c.id).slice(0, 40), name: String(c.name || "").slice(0, 200),
        city: c.city ? String(c.city).slice(0, 120) : null, programme: c.programme ? String(c.programme).slice(0, 300) : null,
        tier: c.tier, url: /^https:\/\//.test(c.url || "") ? String(c.url).slice(0, 500) : null
      };
      const { data, error } = await client.from("wishlist_items").upsert(row, { onConflict: "workspace_id,choice_id" }).select("*").single();
      fail(error, "ajouter ce vœu");
      return toWish(data);
    },

    async removeWish(id) {
      need();
      const { error } = await client.from("wishlist_items").delete().eq("workspace_id", ws.id).eq("id", id);
      fail(error, "retirer ce vœu");
    },

    async logRejection(route_key, alternative_key) {
      need();
      // Generate the id client-side so the echo can be recognised even if it arrives before the insert returns.
      const id = crypto.randomUUID();
      ownRejections.add(id);
      const { error } = await client.from("rejection_events").insert({ id, workspace_id: ws.id, route_key, alternative_key: alternative_key || null });
      fail(error, "enregistrer la simulation");
    }
  };
})();
