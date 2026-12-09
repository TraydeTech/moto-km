/* Login do Moto KM (Supabase Auth, e-mail e senha), sem bibliotecas.
 *
 * Sessão como no Instagram: entra uma vez e fica logado.
 *  - A sessão (tokens) fica no Keychain do iPhone (plugin nativo MotoAuth). No site (PWA), no localStorage.
 *  - Ao abrir o app, a sessão é lida do Keychain SEM internet, antes de decidir se mostra a tela de login.
 *  - O token de acesso é renovado sozinho antes de vencer, ao voltar para o app e quando a internet volta.
 *  - Sem internet (ou servidor fora do ar) a sessão continua; só sai da conta se o servidor recusar o
 *    refresh token de vez (conta apagada, sessão encerrada, token revogado) ou se a pessoa tocar em "Sair".
 *  - Tokens nunca vão para o console nem para mensagens de erro.
 *
 * Perfil público (nome de exibição): tabela public.profiles no Supabase, uma linha por conta (id = id do usuário).
 *  - Lida e gravada com o token da própria pessoa; as regras (RLS, supabase/migrations) só deixam cada
 *    um gravar a própria linha. O e-mail não vai para essa tabela: fica só na conta (área privada).
 *  - O último nome salvo fica guardado no aparelho para aparecer sem internet.
 *
 * As telas só usam window.AuthStore.
 */
(function () {
  'use strict';
  const cfg = window.MOTOKM_AUTH_CONFIG || {};
  const BASE = String(cfg.url || '').replace(/\/+$/, '') + '/auth/v1';
  const REST = String(cfg.url || '').replace(/\/+$/, '') + '/rest/v1';
  const KEY = String(cfg.publishableKey || '').trim();
  const CAP = window.Capacitor;
  const NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
  const plug = name => (typeof CAP?.registerPlugin === 'function' ? CAP.registerPlugin(name) : CAP?.Plugins?.[name]);
  const N = NATIVE ? plug('MotoAuth') : null;
  const APP = NATIVE ? plug('App') : null;
  const NATIVE_REDIRECT = cfg.nativeRedirect || 'br.motokm.app://auth/callback';
  const LS = 'motokm:auth:';
  const REFRESH_BEFORE = 120;            // segundos antes de vencer o token de acesso

  /* ---------- Armazenamento seguro ---------- */
  let secure = NATIVE;                   // vira false se o app nativo não tiver o plugin (build antigo)
  const lsGet = k => { try { return localStorage.getItem(LS + k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(LS + k, v); } catch (e) {} };
  const lsDel = k => { try { localStorage.removeItem(LS + k); } catch (e) {} };
  const missingPlugin = e => /not implemented|unimplemented|not available/i.test(String(e?.code || '') + ' ' + String(e?.message || ''));
  const store = {
    async get(k) {
      if (secure) {
        try { return (await N.getItem({ key: k }))?.value ?? null; }
        catch (e) { if (!missingPlugin(e)) throw e; secure = false; }
      }
      return lsGet(k);
    },
    async set(k, v) {
      if (secure) {
        try { await N.setItem({ key: k, value: v }); return; }
        catch (e) { if (!missingPlugin(e)) throw e; secure = false; }
      }
      lsSet(k, v);
    },
    async remove(k) {
      if (secure) {
        try { await N.removeItem({ key: k }); return; }
        catch (e) { if (!missingPlugin(e)) throw e; secure = false; }
      }
      lsDel(k);
    }
  };

  /* ---------- Erros em português ---------- */
  const MSG = {
    invalid_credentials: 'E-mail ou senha incorretos.',
    user_already_exists: 'Já existe uma conta com este e-mail. Toque em Entrar.',
    email_exists: 'Já existe uma conta com este e-mail. Toque em Entrar.',
    weak_password: 'Senha fraca. Use pelo menos 6 caracteres.',
    email_address_invalid: 'Este e-mail não parece válido.',
    validation_failed: 'Confira o e-mail e a senha.',
    email_not_confirmed: 'Este e-mail ainda não foi confirmado.',
    signup_disabled: 'Novos cadastros estão desligados no momento.',
    over_request_rate_limit: 'Muitas tentativas. Espere um pouco e tente de novo.',
    over_email_send_rate_limit: 'Muitos e-mails enviados. Espere alguns minutos e tente de novo.',
    same_password: 'A nova senha precisa ser diferente da atual.',
    flow_state_expired: 'O link expirou. Peça outro em "Esqueci minha senha".',
    flow_state_not_found: 'Este link já foi usado ou expirou. Peça outro.',
    bad_code_verifier: 'Abra o link no mesmo aparelho em que pediu.',
    otp_expired: 'O link expirou. Peça outro em "Esqueci minha senha".'
  };
  class AuthError extends Error {
    constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
  }
  const fail = (code, message, extra) => new AuthError(code, message, extra);

  async function api(path, { method = 'POST', body, token } = {}) {
    if (!KEY) throw fail('not_configured', 'Falta configurar a chave publishable do Supabase (auth-config.js).');
    const headers = { apikey: KEY, 'Content-Type': 'application/json;charset=UTF-8', 'X-Client-Info': 'motokm-app' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    try { res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { throw fail('network', 'Sem conexão com a internet. Confira e tente de novo.', { transient: true }); }
    let data = {};
    try { const t = await res.text(); data = t ? JSON.parse(t) : {}; } catch (e) {}
    if (!res.ok) {
      const code = data.error_code || (typeof data.error === 'string' ? data.error : '') || String(data.code || '');
      const raw = String(data.msg || data.message || data.error_description || '');
      const transient = res.status >= 500 || res.status === 429 || res.status === 408;
      let msg = MSG[code] || (transient ? 'O servidor não respondeu. Tente de novo em instantes.' : '');
      if (!msg && /invalid login credentials/i.test(raw)) msg = MSG.invalid_credentials;
      if (!msg && /already registered/i.test(raw)) msg = MSG.user_already_exists;
      if (!msg && /password/i.test(raw) && /(least|short|weak|characters)/i.test(raw)) msg = MSG.weak_password;
      if (!msg && /api key/i.test(raw)) msg = 'Chave do Supabase inválida. Confira a publishable em auth-config.js.';
      throw fail(code || 'http_' + res.status, msg || 'Não deu certo. Tente de novo.', { status: res.status, transient, apiKey: /api key/i.test(raw) });
    }
    return data;
  }

  /* ---------- Sessão ---------- */
  let session = null, ready = false, initP = null;
  let refreshing = null, timer = null, retryT = null, retryN = 0;
  const listeners = new Set();
  const now = () => Math.floor(Date.now() / 1000);

  function toSession(d, prevUser) {
    if (!d || !d.access_token || !d.refresh_token) return null;
    return {
      access_token: d.access_token, refresh_token: d.refresh_token, token_type: d.token_type || 'bearer',
      expires_at: Number(d.expires_at) || now() + (Number(d.expires_in) || 3600),
      user: d.user || prevUser || null
    };
  }
  function emit(event) {
    for (const fn of listeners) { try { fn(event, session); } catch (e) { console.error('[auth] listener', e?.message); } }
  }
  async function setSession(s, event) {
    session = s;
    try { s ? await store.set('session', JSON.stringify(s)) : await store.remove('session'); }
    catch (e) { console.warn('[auth] não consegui gravar a sessão no aparelho'); }
    schedule();
    emit(event);
    return s;
  }
  function schedule() {
    clearTimeout(timer); timer = null;
    if (!session) { clearTimeout(retryT); retryT = null; retryN = 0; return; }
    const ms = (session.expires_at - REFRESH_BEFORE) * 1000 - Date.now();
    timer = setTimeout(() => refresh().catch(() => {}), Math.max(1000, Math.min(ms, 2 ** 31 - 1)));
  }
  function scheduleRetry() {
    clearTimeout(retryT);
    const ms = Math.min(5 * 60e3, 15e3 * 2 ** Math.min(retryN++, 5));    // 15 s, 30 s, 1 min… até 5 min
    retryT = setTimeout(() => ensureFresh().catch(() => {}), ms);
  }
  // Renova o token de acesso. Só uma renovação por vez (o refresh token é de uso único).
  function refresh() {
    if (refreshing) return refreshing;
    const rt = session?.refresh_token;
    if (!rt) return Promise.resolve(null);
    refreshing = (async () => {
      try {
        const d = await api('/token?grant_type=refresh_token', { body: { refresh_token: rt } });
        retryN = 0; clearTimeout(retryT);
        return await setSession(toSession(d, session?.user), 'TOKEN_REFRESHED');
      } catch (e) {
        // Sem internet, servidor fora ou chave errada: mantém a sessão e tenta de novo depois.
        if (e.transient || e.apiKey || e.code === 'not_configured' || !(e.status >= 400 && e.status < 500)) { scheduleRetry(); throw e; }
        // Recusa definitiva do servidor: a sessão acabou. Só limpa se ninguém trocou a sessão nesse meio-tempo.
        if (session && session.refresh_token === rt) await setSession(null, 'SESSION_EXPIRED');
        throw e;
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  async function ensureFresh() {
    if (!session) return null;
    if (session.expires_at - now() > REFRESH_BEFORE) return session;
    try { await refresh(); } catch (e) { /* offline: segue com a sessão guardada */ }
    return session;
  }

  /* ---------- PKCE (link de "Esqueci minha senha") ---------- */
  const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const randomString = (n = 48) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a); };
  async function sha256(str) {
    const data = new TextEncoder().encode(str);
    if (crypto.subtle?.digest) {
      try { return new Uint8Array(await crypto.subtle.digest('SHA-256', data)); } catch (e) {}
    }
    return sha256js(data);
  }
  function sha256js(msg) {   // SHA-256 em JS puro, para WebViews sem crypto.subtle
    const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
    const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    const len = msg.length, total = ((len + 9 + 63) >> 6) << 6, buf = new Uint8Array(total);
    buf.set(msg); buf[len] = 0x80;
    const dv = new DataView(buf.buffer); dv.setUint32(total - 4, len * 8); dv.setUint32(total - 8, Math.floor(len / 0x20000000));
    const W = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    const out = new Uint8Array(32), odv = new DataView(out.buffer);
    H.forEach((v, i) => odv.setUint32(i * 4, v));
    return out;
  }
  async function newPkce(kind) {
    const verifier = randomString(48);
    const challenge = b64url(await sha256(verifier));
    await store.set('pkce', JSON.stringify({ verifier, kind, ts: Date.now() }));
    return challenge;
  }
  // Para onde o Supabase manda de volta: o app (esquema br.motokm.app) ou esta mesma página no site.
  const redirectUrl = () => NATIVE ? NATIVE_REDIRECT : location.origin + location.pathname;

  // Recebe o link de "Esqueci minha senha" (…?code=…) e troca pela sessão de recuperação.
  async function handleCallbackUrl(url) {
    let u; try { u = new URL(url); } catch (e) { return null; }
    const q = u.searchParams, h = new URLSearchParams(u.hash.replace(/^#/, ''));
    const errCode = q.get('error_code') || h.get('error_code') || q.get('error') || h.get('error');
    const code = q.get('code');
    if (!errCode && !code) return null;
    if (!NATIVE) history.replaceState(null, '', location.pathname);       // tira o código da barra de endereço
    let p = null; try { p = JSON.parse(await store.get('pkce') || 'null'); } catch (e) {}
    if (errCode) {
      await store.remove('pkce');
      throw fail(errCode, MSG[errCode] || 'Não deu para entrar por esse link. Tente de novo.');
    }
    if (!p?.verifier) throw fail('pkce_missing', 'Abra o link no mesmo aparelho em que pediu, ou peça outro.');
    const d = await api('/token?grant_type=pkce', { body: { auth_code: code, code_verifier: p.verifier } });
    await store.remove('pkce');
    await setSession(toSession(d), p.kind === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN');
    return p.kind;
  }

  /* ---------- Início ---------- */
  function onUrl(url) {
    if (!url || !String(url).startsWith(NATIVE_REDIRECT.split('?')[0])) return;
    handleCallbackUrl(url).catch(e => emit({ type: 'ERROR', error: e }));
  }
  function init() {
    if (initP) return initP;
    initP = (async () => {
      try {
        const raw = await store.get('session');
        session = raw ? toSession(JSON.parse(raw)) : null;
      } catch (e) { session = null; }
      if (session) await readCachedProfile();
      ready = true;
      setTimeout(loadProfileQuiet, 0);
      schedule();
      // Renova em segundo plano: abrir o app nunca espera a internet.
      if (session && session.expires_at - now() <= REFRESH_BEFORE) refresh().catch(() => {});
      const wake = () => ensureFresh().catch(() => {});
      window.addEventListener('online', () => { retryN = 0; wake(); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
      if (APP) {
        try { APP.addListener('appStateChange', st => { if (st?.isActive) wake(); }); } catch (e) {}
        try { APP.addListener('appUrlOpen', ev => onUrl(ev?.url)); } catch (e) {}
        try { APP.getLaunchUrl?.().then(r => onUrl(r?.url)).catch(() => {}); } catch (e) {}
      } else if (!NATIVE && /[?&#](code|error_code|error)=/.test(location.search + location.hash)) {
        setTimeout(() => handleCallbackUrl(location.href).catch(e => emit({ type: 'ERROR', error: e })), 0);
      }
      return session;
    })();
    return initP;
  }

  /* ---------- Ações ---------- */
  const normEmail = e => String(e || '').trim().toLowerCase();
  function check(email, password) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail('email_address_invalid', MSG.email_address_invalid);
    if (password != null && String(password).length < 6) throw fail('weak_password', MSG.weak_password);
  }

  /* ---------- Perfil (nome de exibição) ---------- */
  const NAME_MAX = 50;
  // Nome como a pessoa digitou, com espaços repetidos juntados. Aceita acentos e espaços.
  function normName(n) { return String(n ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(); }
  function checkName(n) {
    if (!n) throw fail('name_required', 'Digite seu nome.');
    if (n.length > NAME_MAX) throw fail('name_too_long', `Use até ${NAME_MAX} caracteres.`);
    if (!/\p{L}/u.test(n)) throw fail('name_invalid', 'O nome precisa ter letras.');
    if (/\S+@\S+\.\S+/.test(n)) throw fail('name_is_email', 'Use o seu nome, não o e-mail. Ele aparece para outras pessoas.');
  }
  let profile = null;                    // { id, display_name } da conta logada
  const metaName = () => normName(session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.display_name || '');
  async function rest(path, { method = 'GET', body, prefer } = {}) {
    await ensureFresh();
    if (!session) throw fail('no_session', 'Entre na conta primeiro.');
    const headers = { apikey: KEY, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json', Accept: 'application/json', 'X-Client-Info': 'motokm-app' };
    if (prefer) headers.Prefer = prefer;
    let res;
    try { res = await fetch(REST + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { throw fail('network', 'Sem conexão com a internet. Seu nome não mudou; tente de novo.', { transient: true }); }
    let data = null; try { const t = await res.text(); data = t ? JSON.parse(t) : null; } catch (e) {}
    if (!res.ok) {
      const code = String(data?.code || 'http_' + res.status);
      const msg = code === '42501' || res.status === 403 ? 'Você só pode editar o seu próprio perfil.'
        : code === 'PGRST205' || code === '42P01' || res.status === 404 ? 'O perfil ainda não está configurado no servidor. Seu nome não mudou.'
        : res.status === 401 ? 'Sua sessão precisa ser renovada. Tente de novo.'
        : res.status >= 500 || res.status === 429 ? 'O servidor não respondeu. Seu nome não mudou; tente de novo.'
        : 'Não deu para salvar. Seu nome não mudou; tente de novo.';
      throw fail(code, msg, { status: res.status, transient: res.status >= 500 || res.status === 429 });
    }
    return data;
  }
  async function cacheProfile(p) {
    profile = p;
    try { p ? await store.set('profile', JSON.stringify(p)) : await store.remove('profile'); } catch (e) {}
  }
  async function readCachedProfile() {
    try { const p = JSON.parse(await store.get('profile') || 'null'); profile = p && p.id === session?.user?.id ? p : null; }
    catch (e) { profile = null; }
  }
  // Busca o nome no servidor. Sem internet (ou antes de configurar a tabela) fica o que já estava guardado.
  async function loadProfile() {
    const uid = session?.user?.id; if (!uid) return null;
    const rows = await rest(`/profiles?id=eq.${encodeURIComponent(uid)}&select=id,display_name`);
    if (session?.user?.id !== uid) return null;
    const row = Array.isArray(rows) ? rows[0] : null;
    const before = profile?.display_name || '';
    if (row) await cacheProfile({ id: uid, display_name: normName(row.display_name) || null });
    if ((profile?.display_name || '') !== before) emit('PROFILE_UPDATED');
    return profile;
  }
  // Grava o nome da conta logada. Se o servidor recusar, nada muda no aparelho (fica o nome anterior).
  async function saveProfile(name) {
    name = normName(name); checkName(name);
    const uid = session?.user?.id; if (!uid) throw fail('no_session', 'Entre na conta primeiro.');
    const rows = await rest('/profiles?on_conflict=id', { method: 'POST', body: [{ id: uid, display_name: name }],
      prefer: 'resolution=merge-duplicates,return=representation' });
    const row = Array.isArray(rows) ? rows.find(r => r.id === uid) : null;
    if (!row) throw fail('42501', 'Você só pode editar o seu próprio perfil.');
    if (session?.user?.id !== uid) return null;
    await cacheProfile({ id: uid, display_name: normName(row.display_name) });
    emit('PROFILE_UPDATED');
    // Cópia nos dados da conta (privados), só para conveniência; o nome que vale é o do perfil.
    AuthStore.updateUser({ data: { full_name: name } }).catch(() => {});
    return profile;
  }
  const loadProfileQuiet = () => { if (session) loadProfile().catch(() => {}); };
  listeners.add(ev => {
    if (ev === 'SIGNED_IN') { profile = null; readCachedProfile().then(loadProfileQuiet); }
    if (ev === 'SIGNED_OUT' || ev === 'SESSION_EXPIRED') { profile = null; store.remove('profile').catch(() => {}); }
  });

  const AuthStore = {
    NATIVE,
    get configured() { return !!KEY; },
    get ready() { return ready; },
    get session() { return session; },
    get user() { return session?.user || null; },
    get secureStorage() { return secure; },
    get redirectUrl() { return redirectUrl(); },
    // Nome de exibição da conta: o perfil salvo; enquanto não carrega, o nome dado no cadastro. Nunca o e-mail.
    get displayName() { return normName(profile?.display_name) || metaName(); },
    get profile() { return profile; },
    normName, checkName,
    loadProfile, saveProfile,
    init,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    async signUp(email, password, name) {
      name = normName(name); checkName(name);
      email = normEmail(email); check(email, password);
      // O nome vai nos dados do cadastro; o gatilho do banco cria o perfil com ele.
      const d = await api('/signup', { body: { email, password, data: { full_name: name, display_name: name } } });
      const s = toSession(d);
      if (!s) throw fail('email_not_confirmed', 'Conta criada, mas o Supabase pediu confirmação por e-mail. Desligue "Confirm email" e tente entrar.');
      await setSession(s, 'SIGNED_IN');
      // Garante o perfil mesmo se o gatilho não existir; sem internet, fica para depois.
      saveProfile(name).catch(() => {});
      return s;
    },
    async signIn(email, password) {
      email = normEmail(email); check(email, null);
      if (!password) throw fail('validation_failed', 'Digite a senha.');
      const d = await api('/token?grant_type=password', { body: { email, password } });
      return setSession(toSession(d), 'SIGNED_IN');
    },
    async resetPassword(email) {
      email = normEmail(email); check(email, null);
      const challenge = await newPkce('recovery');
      await api(`/recover?redirect_to=${encodeURIComponent(redirectUrl())}`,
        { body: { email, code_challenge: challenge, code_challenge_method: 's256' } });
    },
    async updateUser(attrs) {
      await ensureFresh();
      if (!session) throw fail('no_session', 'Entre na conta primeiro.');
      const u = await api('/user', { method: 'PUT', body: attrs, token: session.access_token });
      if (session) await setSession({ ...session, user: u?.id ? u : session.user }, 'USER_UPDATED');
      return u;
    },
    async updatePassword(password) {
      if (String(password || '').length < 6) throw fail('weak_password', MSG.weak_password);
      return AuthStore.updateUser({ password });
    },
    // Sai só deste aparelho. As viagens, recargas e ajustes continuam salvos no iPhone.
    async signOut() {
      const old = session;
      await setSession(null, 'SIGNED_OUT');
      await store.remove('pkce').catch(() => {});
      if (old && KEY) api('/logout?scope=local', { token: old.access_token }).catch(() => {});
    },
    async getAccessToken() { await ensureFresh(); return session?.access_token || null; },
    handleCallbackUrl,
    _refresh: refresh            // usado nos testes
  };
  window.AuthStore = AuthStore;
})();
