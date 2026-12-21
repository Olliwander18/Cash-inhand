// Data layer: everything that talks to Supabase lives here.
// app.js only calls window.Store, so the UI never touches the database directly.
(function () {
  'use strict';

  var client = null;
  var PAGE = 1000;

  function fail(error) {
    var e = new Error((error && error.message) || 'Request failed');
    e.code = error && error.code;
    e.status = error && error.status;
    throw e;
  }
  function check(res) {
    if (res.error) fail(res.error);
    return res.data;
  }

  var Store = {
    // Returns false when config.js still has the placeholder values.
    init: function (cfg) {
      if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return false;
      if (/YOUR-PROJECT-ID|YOUR-ANON/.test(cfg.supabaseUrl + cfg.supabaseAnonKey)) return false;
      if (!window.supabase || !window.supabase.createClient) return false;
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      return true;
    },

    // ---- sign-in ----
    getSessionEmail: async function () {
      var res = await client.auth.getSession();
      var s = res.data && res.data.session;
      return s && s.user && s.user.email ? s.user.email.toLowerCase() : null;
    },
    onAuthChange: function (cb) {
      client.auth.onAuthStateChange(function (_event, session) {
        cb(session && session.user && session.user.email ? session.user.email.toLowerCase() : null);
      });
    },
    sendCode: async function (email) {
      var res = await client.auth.signInWithOtp({
        email: email,
        options: { shouldCreateUser: true, emailRedirectTo: location.href.split('#')[0] },
      });
      if (res.error) fail(res.error);
    },
    verifyCode: async function (email, code) {
      var res = await client.auth.verifyOtp({ email: email, token: code, type: 'email' });
      if (res.error) fail(res.error);
    },
    signOut: async function () {
      await client.auth.signOut();
    },

    // ---- reads ----
    // Rows of {email, display_name}. Empty when the signed-in email is not a member.
    members: async function () {
      return check(await client.from('members').select('email, display_name'));
    },
    budgets: async function () {
      return check(await client.from('budgets').select('month, amount_cents'));
    },
    monthExpenses: async function (month) {
      return check(await client.from('expenses')
        .select('id, spent_on, amount_cents, category, note, created_by_email, created_at')
        .eq('month', month)
        .order('spent_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(5000));
    },
    allExpenses: async function () {
      var out = [], from = 0;
      for (;;) {
        var rows = check(await client.from('expenses')
          .select('id, spent_on, amount_cents, category, note, created_by_email, created_at')
          .order('spent_on', { ascending: false })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1));
        out = out.concat(rows);
        if (rows.length < PAGE) return out;
        from += PAGE;
      }
    },

    // ---- writes ----
    addExpense: async function (row) {
      check(await client.from('expenses').insert(row));
    },
    updateExpense: async function (id, fields) {
      check(await client.from('expenses').update(fields).eq('id', id));
    },
    deleteExpense: async function (id) {
      check(await client.from('expenses').delete().eq('id', id));
    },
    setBudget: async function (month, cents, email) {
      check(await client.from('budgets').upsert({
        month: month, amount_cents: cents, updated_by_email: email, updated_at: new Date().toISOString(),
      }));
    },
    // Rows carry import_key; rows already imported are skipped. Returns how many were added.
    importExpenses: async function (rows) {
      var added = 0;
      for (var i = 0; i < rows.length; i += 500) {
        var data = check(await client.from('expenses')
          .upsert(rows.slice(i, i + 500), { onConflict: 'import_key', ignoreDuplicates: true })
          .select('id'));
        added += data ? data.length : 0;
      }
      return added;
    },

    // ---- live updates ----
    // Calls onChange() whenever either person changes an expense or budget.
    subscribe: function (onChange, onStatus) {
      var ch = client.channel('cash-changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'budgets' }, onChange)
        .subscribe(function (status) { if (onStatus) onStatus(status); });
      return function () { client.removeChannel(ch); };
    },
  };

  window.Store = Store;
})();
