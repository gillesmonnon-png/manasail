// ManaSail — sauvegarde des scénarios : sur l'appareil, et dans le compte quand on est connecté.
// MSave.pull(clé) rend la sauvegarde la plus récente (appareil ou compte) ; MSave.push(clé, état) enregistre ; MSave.drop(clé) efface.
window.MSave = (() => {
  let sb = null, user = null, ready;
  try { sb = window.supabase && supabase.createClient('https://vpsbykisjmbnemqzttuq.supabase.co', 'sb_publishable_KSStuUXxAuKntqSLkxaQOQ_5JAVf-qD'); } catch (e) { sb = null; }
  ready = sb ? sb.auth.getSession().then(r => { user = r.data.session ? r.data.session.user : null; }).catch(() => {}) : Promise.resolve();
  const local = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  let timer = {}, pending = {};
  async function send(k) { const s = pending[k]; if (!s) return; delete pending[k]; await ready; if (!user) return; try { await sb.from('manasail_saves').upsert({ user_id: user.id, scenario: k, state: s, updated_at: new Date(s.savedAt).toISOString() }); } catch (e) {} }
  return {
    async pull(k) {
      const l = local(k); await ready;
      if (!sb || !user) return l;
      try {
        const { data } = await sb.from('manasail_saves').select('state, updated_at').eq('user_id', user.id).eq('scenario', k).maybeSingle();
        if (!data) return l;
        const r = { ...data.state, savedAt: Date.parse(data.updated_at) };
        if (!l || !l.savedAt || r.savedAt > l.savedAt) { try { localStorage.setItem(k, JSON.stringify(r)); } catch (e) {} return r; }
      } catch (e) {}
      return l;
    },
    push(k, state) {
      const s = { ...state, savedAt: Date.now() };
      try { localStorage.setItem(k, JSON.stringify(s)); } catch (e) {}
      if (!sb) return;
      pending[k] = s; clearTimeout(timer[k]); timer[k] = setTimeout(() => send(k), 1500);
    },
    async drop(k) {
      try { localStorage.removeItem(k); } catch (e) {}
      await ready; if (sb && user) try { await sb.from('manasail_saves').delete().eq('user_id', user.id).eq('scenario', k); } catch (e) {}
    },
    flush() { for (const k in timer) clearTimeout(timer[k]); return Promise.race([Promise.all(Object.keys(pending).map(send)), new Promise(r => setTimeout(r, 2500))]); },
    get connected() { return !!user; },
  };
})();
