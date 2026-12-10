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
  const need = () => { if (!client || !user) throw new Error("Sign in to save and sync."); if (!ws) throw new Error("Workspace not open."); };
  const fail = (error, what) => { if (error) { console.error(what, error); setStatus("error"); throw new Error(`Could not ${what}. Please try again.`); } };

  const toState = row => ({
    dream_school: row.dream_school, domain: row.domain, route_key: row.route_key,
    unavailable_routes: row.unavailable_routes || [], profile: row.profile || {}
  });
  const sig = s => JSON.stringify([s.dream_school, s.domain, s.route_key, s.unavailable_routes, s.profile]);
  const toWish = r => ({ id: r.id, choice_id: r.choice_id, name: r.name, city: r.city, programme: r.programme, tier: r.tier, url: r.url });

  async function listWishes() {
    const { data, error } = await client.from("wishlist_items").select("*").eq("workspace_id", ws.id).order("created_at");
    fail(error, "load the wishlist");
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
      if (!window.supabase || !cfg) { setStatus("error"); throw new Error("Supabase library failed to load."); }
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true } });
      const { data } = await client.auth.getSession();
      user = data.session ? data.session.user : null;
      setStatus(user ? "connecting" : "signed-out");
    },

    async signIn(email, password) {
      if (!client) throw new Error("Supabase is not initialised.");
      setStatus("connecting");
      const { data, error } = await client.auth.signInWithPassword({ email: String(email).trim().slice(0, 200), password: String(password).slice(0, 200) });
      if (error) { setStatus("signed-out"); throw new Error("Sign-in failed: check the email and password."); }
      user = data.user;
    },

    async signOut() {
      if (channel) { await client.removeChannel(channel); channel = null; }
      await client.auth.signOut();
      user = null; ws = null; setStatus("signed-out");
    },

    async openWorkspace() {
      if (!client || !user) throw new Error("Sign in to save and sync.");
      setStatus("connecting");
      let { data, error } = await client.from("workspace_members")
        .select("role, workspaces(id, name, created_at)").eq("user_id", user.id);
      fail(error, "open your workspace");
      let row = (data || []).filter(r => r.workspaces).sort((a, b) => a.workspaces.created_at.localeCompare(b.workspaces.created_at))[0];
      if (!row) {
        const ins = await client.from("workspaces").insert({ name: "My roadmap" }).select("id, name, created_at").single();
        fail(ins.error, "create your workspace");
        row = { role: "student", workspaces: ins.data };
      }
      ws = { ...row.workspaces, role: row.role };
      const st = await client.from("strategies").select("*").eq("workspace_id", ws.id).single();
      fail(st.error, "load your strategy");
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
      fail(error, "save your strategy");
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
      fail(error, "add this choice to your wishlist");
      return toWish(data);
    },

    async removeWish(id) {
      need();
      const { error } = await client.from("wishlist_items").delete().eq("workspace_id", ws.id).eq("id", id);
      fail(error, "remove this choice");
    },

    async logRejection(route_key, alternative_key) {
      need();
      // Generate the id client-side so the echo can be recognised even if it arrives before the insert returns.
      const id = crypto.randomUUID();
      ownRejections.add(id);
      const { error } = await client.from("rejection_events").insert({ id, workspace_id: ws.id, route_key, alternative_key: alternative_key || null });
      fail(error, "record the simulation");
    }
  };
})();
