/* 외근·출장 관리 — 독립 웹앱용 백엔드 연결
 * 앱 본체(index.html)는 window.claude.use('db'|'user'|'assets'|'downloads')로 데이터를 다룹니다.
 * 이 파일이 그 자리에 Supabase(로그인 + Postgres 데이터베이스)를 끼워 넣습니다.
 * config.js에 Supabase 설정이 비어 있으면 "체험 모드"(이 브라우저에만 저장)로 동작합니다.
 */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const DEMO = !(CFG.supabase && CFG.supabase.url && CFG.supabase.anonKey);
  const SB_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const permErr = e => {
    const code = e && e.code;
    if (code === '42501' || code === 'PGRST301' || code === 'permission-denied' || (e && /row-level security/i.test(e.message || ''))) { const x = new Error('권한 없음'); x.code = 'invalid_argument'; x.cause = e; return x; }
    if (code === 'resource-exhausted') { const x = new Error('용량 초과'); x.code = 'quota_exceeded'; return x; }
    return e;
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- 스타일 ---------- */
  const css = document.createElement('style');
  css.textContent = `
  .gate{position:fixed;inset:0;z-index:100;background:var(--bg,#dff1f7);display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto}
  .gate .box{width:min(400px,100%);background:var(--card,#fff);border:1px solid var(--line,#b9d9e4);border-radius:16px;padding:26px 22px;color:var(--ink,#06222e)}
  .gate h2{margin:0 0 4px;font-size:22px}.gate p{margin:0 0 16px;color:var(--mute,#4b6b78);font-size:14px}
  .gate label{display:block;font-size:13px;font-weight:500;margin:10px 0 4px}
  .gate input{width:100%;font:inherit;padding:11px 12px;border-radius:10px;border:1px solid var(--line,#b9d9e4);background:var(--bg,#fff);color:inherit}
  .gate .b{display:block;width:100%;margin-top:12px;font:inherit;font-weight:700;padding:12px;border-radius:10px;border:0;background:var(--ink,#06222e);color:var(--bg,#fff);cursor:pointer}
  .gate .b.ghost{background:transparent;color:inherit;border:1px solid var(--line,#b9d9e4);font-weight:500}
  .gate .row{display:flex;justify-content:space-between;gap:8px;margin-top:12px;font-size:13px}
  .gate .row button{all:unset;cursor:pointer;color:var(--mute,#4b6b78);text-decoration:underline}
  .gate .msg{min-height:20px;margin-top:10px;font-size:13px;color:#d1245f}
  .gate .or{text-align:center;font-size:12px;color:var(--mute,#4b6b78);margin:16px 0 4px}
  .gate code{background:var(--bg,#eef);padding:2px 6px;border-radius:6px;word-break:break-all}
  #acct{display:flex;gap:6px;align-items:center;font-size:13px;flex-wrap:wrap}
  #acct span{color:var(--mute,#4b6b78)}
  #acct button{font:inherit;font-size:13px;padding:6px 10px;border-radius:999px;border:1px solid var(--line,#b9d9e4);background:transparent;color:inherit;cursor:pointer}
  .demo-bar{background:#fff3c4;color:#5a4300;text-align:center;font-size:13px;padding:6px 10px}
  .acl{position:fixed;inset:0;z-index:90;background:rgba(6,34,46,.55);display:flex;align-items:center;justify-content:center;padding:16px}
  .acl .box{width:min(520px,100%);max-height:90vh;overflow:auto;background:var(--card,#fff);color:var(--ink,#06222e);border-radius:16px;padding:22px;border:1px solid var(--line,#b9d9e4)}
  .acl h3{margin:0 0 6px}.acl p{margin:0 0 12px;font-size:13px;color:var(--mute,#4b6b78)}
  .acl textarea{width:100%;min-height:70px;font:inherit;padding:10px;border-radius:10px;border:1px solid var(--line,#b9d9e4);background:var(--bg,#fff);color:inherit}
  .acl ul{list-style:none;padding:0;margin:12px 0}.acl li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line,#b9d9e4);font-size:14px}
  .acl button{font:inherit;font-size:13px;padding:7px 12px;border-radius:8px;border:1px solid var(--line,#b9d9e4);background:transparent;color:inherit;cursor:pointer}
  .acl button.p{background:var(--ink,#06222e);color:var(--bg,#fff);border:0}
  .acl .bar{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:10px}
  img[data-blob]{background:var(--line,#b9d9e4)}
  `;
  document.head.appendChild(css);

  /* ---------- 사진(data-blob) 표시 ---------- */
  const blobCache = new Map();
  let blobGet = null; // id -> Promise<dataURL>
  function fillBlobs() {
    if (!blobGet) return;
    document.querySelectorAll('img[data-blob]:not([data-blob-on])').forEach(img => {
      const id = img.getAttribute('data-blob');
      img.setAttribute('data-blob-on', '1');
      if (!blobCache.has(id)) blobCache.set(id, blobGet(id).catch(() => ''));
      blobCache.get(id).then(src => {
        if (!src) return;
        img.src = src; img.style.cursor = 'zoom-in';
        img.onclick = () => { const w = window.open(); if (w) w.document.write('<title>사진</title><body style="margin:0;background:#111"><img src="' + src + '" style="max-width:100%;display:block;margin:auto">'); };
      });
    });
  }
  new MutationObserver(fillBlobs).observe(document.documentElement, { childList: true, subtree: true });

  /* 사진 압축: 긴 변 1280px JPEG — Firestore 문서 1MB 제한 안에 담기 위해 */
  function compress(file) {
    return new Promise((res, rej) => {
      if (!file.type.startsWith('image/')) {
        if (file.size > 700 * 1024) return rej(new Error('파일이 너무 큽니다 (사진만 가능)'));
        const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); return;
      }
      const url = URL.createObjectURL(file); const im = new Image();
      im.onload = () => {
        let q = 0.72, max = 1280, out;
        for (let i = 0; i < 4; i++) {
          const s = Math.min(1, max / Math.max(im.width, im.height));
          const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', q);
          if (out.length < 900 * 1024) break;
          max = Math.round(max * 0.75); q -= 0.08;
        }
        URL.revokeObjectURL(url); res(out);
      };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 읽지 못했습니다')); };
      im.src = url;
    });
  }

  const downloads = {
    async save({ filename, data, mimeType }) {
      const b = data instanceof Blob ? data : new Blob([(/\.csv$/i.test(filename) ? '﻿' : '') + data], { type: mimeType || (/\.csv$/i.test(filename) ? 'text/csv;charset=utf-8' : 'application/json') });
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  };

  /* ---------- 상단 계정 표시 ---------- */
  function mountAccount({ name, admin, onLogout, onAccess, onImport }) {
    const h = document.querySelector('header'); if (!h) return;
    let el = $('#acct'); if (!el) { el = document.createElement('div'); el.id = 'acct'; h.appendChild(el); }
    el.innerHTML = `<span>${esc(name)}</span>${admin ? '<button data-x="acl">접근 관리</button>' : ''}<button data-x="out">로그아웃</button>`;
    el.onclick = e => { const x = e.target.closest('button')?.dataset.x; if (x === 'out') onLogout(); if (x === 'acl') onAccess(); };
  }

  /* ---------- 체험 모드 (localStorage) ---------- */
  function demoBackend() {
    const KEY = 'fieldapp-demo-v1';
    let store = {}; try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { }
    const subs = new Set();
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { const x = new Error('용량 초과'); x.code = 'quota_exceeded'; throw x; } subs.forEach(f => f()); };
    const col = n => (store[n] = store[n] || {});
    const split = p => { const i = p.indexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };
    const cmp = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b, 'in': (a, b) => b.includes(a) };
    const query = (name, conds) => ({
      where: (f, op, v) => query(name, [...conds, [f, op, v]]),
      onSnapshot(cb, err) {
        const run = () => { try { const docs = Object.entries(col(name)).filter(([, d]) => conds.every(([f, op, v]) => d[f] != null && cmp[op](d[f], v))).map(([id, d]) => ({ id, data: () => JSON.parse(JSON.stringify(d)) })); cb({ docs, size: docs.length, empty: !docs.length }); } catch (e) { err && err(e); } };
        subs.add(run); setTimeout(run, 0); return () => subs.delete(run);
      },
      async get() { return new Promise(r => { const u = this.onSnapshot(s => { setTimeout(() => u(), 0); r(s); }); }); }
    });
    const db = {
      collection: n => query(n, []),
      doc(p) {
        const [c, id] = split(p);
        return {
          id,
          onSnapshot(cb) { const run = () => { const d = col(c)[id]; cb({ id, exists: !!d, data: () => d ? JSON.parse(JSON.stringify(d)) : undefined }); }; subs.add(run); setTimeout(run, 0); return () => subs.delete(run); },
          async get() { const d = col(c)[id]; return { id, exists: !!d, data: () => d }; },
          async set(v) { col(c)[id] = JSON.parse(JSON.stringify(v)); save(); },
          async update(v) { if (!col(c)[id]) { const x = new Error('not found'); x.code = 'not_found'; throw x; } Object.assign(col(c)[id], JSON.parse(JSON.stringify(v))); save(); },
          async delete() { delete col(c)[id]; save(); }
        };
      }
    };
    blobGet = async id => (store.blobs && store.blobs[id] && store.blobs[id].data) || '';
    const assets = { async upload(f) { const data = await compress(f); const id = newId(); col('blobs')[id] = { data, uid: 'demo', at: Date.now() }; save(); return { id }; } };
    const user = { id: async () => 'demo', canEdit: async () => true, can: async () => true, profiles: async ids => Object.fromEntries(ids.map(i => [i, { name: i === 'demo' ? '체험 관리자' : '직원' }])) };
    const bar = document.createElement('div'); bar.className = 'demo-bar';
    bar.textContent = '체험 모드 — config.js에 Supabase 설정을 넣기 전까지 데이터는 이 브라우저에만 저장됩니다.';
    document.body.prepend(bar);
    mountAccount({ name: '체험 관리자', admin: true, onLogout: () => { if (confirm('체험 데이터를 모두 지울까요?')) { localStorage.removeItem(KEY); location.reload(); } }, onAccess: () => openAccess(null) });
    return Promise.resolve({ db, user, assets, downloads });
  }

  /* ---------- 접근 관리 창 (관리자) ---------- */
  let ACL = null; // {list(cb), add(emails), remove(email), importData(obj)}
  function openAccess() {
    const wrap = document.createElement('div'); wrap.className = 'acl';
    wrap.innerHTML = `<div class="box" role="dialog" aria-label="접근 관리">
      <h3>접근 관리</h3>
      <p>여기에 등록된 이메일만 앱을 쓸 수 있어요. 직원을 등록한 뒤 바로 가입하라고 알려 주세요. 관리자는 Supabase의 app_admins 표에 적힌 이메일입니다.</p>
      <textarea id="aclIn" placeholder="직원 이메일 (여러 개는 줄바꿈이나 쉼표로)"></textarea>
      <div class="bar"><button class="p" data-x="add">추가</button></div>
      <ul id="aclList"><li>불러오는 중…</li></ul>
      <h3 style="margin-top:18px">이전 데이터 가져오기</h3>
      <p>claude.ai 앱의 관리자 화면에서 받은 '외근출장_이전데이터_….json' 파일을 고르면 거점·직원·업체·설정을 옮겨옵니다.</p>
      <div class="bar"><input type="file" id="aclFile" accept=".json,application/json" hidden><button data-x="imp">파일 선택</button><button data-x="close">닫기</button></div>
    </div>`;
    document.body.appendChild(wrap);
    if (!ACL) { $('#aclList').innerHTML = '<li>체험 모드에서는 접근 관리가 필요 없습니다.</li>'; }
    const unsub = ACL ? ACL.list(rows => {
      $('#aclList').innerHTML = rows.length ? rows.map(r => `<li><span>${esc(r.email)} <small style="color:var(--mute)">${r.joined ? '· 가입함' : '· 가입 전'}</small></span><button data-rm="${esc(r.email)}">삭제</button></li>`).join('') : '<li>아직 등록된 직원이 없습니다.</li>';
    }) : () => { };
    const close = () => { unsub(); wrap.remove(); };
    wrap.addEventListener('click', async e => {
      if (e.target === wrap) return close();
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.x === 'close') return close();
      if (b.dataset.x === 'imp') return $('#aclFile').click();
      if (b.dataset.x === 'add' && ACL) {
        const list = $('#aclIn').value.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
        if (!list.length) return alert('이메일 형식을 확인해 주세요.');
        try { await ACL.add(list); $('#aclIn').value = ''; } catch (er) { alert('저장하지 못했습니다: ' + (er.code || er.message)); }
      }
      if (b.dataset.rm && ACL && confirm(b.dataset.rm + ' 의 접근을 막을까요?')) { try { await ACL.remove(b.dataset.rm); } catch (er) { alert('삭제하지 못했습니다'); } }
    });
    $('#aclFile').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const n = await importData(JSON.parse(await f.text())); alert(n + '건을 가져왔습니다.'); } catch (er) { console.error(er); alert('가져오지 못했습니다: ' + (er.code || er.message)); }
    });
  }
  let importData = async () => 0;
  function makeImporter(db) {
    importData = async j => {
      let n = 0;
      for (const p of j.places || []) { const { id, ...d } = p; if (id) { await db.doc('places/' + id).set(d); n++; } }
      for (const s of j.staff || []) { const { id, ...d } = s; if (id) { await db.doc('staff/' + id).set(d); n++; } }
      for (const [id, d] of Object.entries(j.vpay || {})) { await db.doc('vendorpay/' + id).set(d); n++; }
      if (j.settings) { await db.doc('settings/main').set(j.settings); n++; }
      return n;
    };
  }

  /* ---------- 로그인 화면 ---------- */
  function gate(html) {
    let g = $('#gate'); if (!g) { g = document.createElement('div'); g.id = 'gate'; g.className = 'gate'; document.body.appendChild(g); }
    g.innerHTML = `<div class="box">${html}</div>`; return g;
  }
  const closeGate = () => { const g = $('#gate'); if (g) g.remove(); };
  const sbMsg = e => {
    const m = (e && (e.message || e.code)) || '';
    if (/Invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 맞지 않습니다.';
    if (/already registered|already been registered/i.test(m)) return '이미 가입된 이메일입니다. 로그인해 주세요.';
    if (/Email not confirmed/i.test(m)) return '이메일 인증이 끝나지 않았습니다. 받은 메일의 링크를 눌러 주세요.';
    if (/Password should be/i.test(m)) return '비밀번호는 6자 이상이어야 합니다.';
    if (/rate limit|too many/i.test(m)) return '시도가 너무 많습니다. 잠시 후 다시 해 주세요.';
    if (/invalid.*email|Unable to validate email/i.test(m)) return '이메일 형식을 확인해 주세요.';
    if (/provider is not enabled/i.test(m)) return '이 로그인 방식이 켜져 있지 않습니다.';
    if (/Failed to fetch|NetworkError/i.test(m)) return '인터넷 연결을 확인해 주세요.';
    return '오류: ' + m;
  };

  /* ---------- Supabase 모드 ---------- */
  async function supabaseBackend() {
    const { createClient } = await import(SB_LIB);
    const sb = createClient(CFG.supabase.url, CFG.supabase.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const title = esc(CFG.appName || document.title || '외근·출장 관리');
    const chk = r => { if (r.error) throw permErr(r.error); return r.data; };

    const sess = await new Promise(resolve => {
      sb.auth.getSession().then(({ data }) => { if (data.session) resolve(data.session); else showLogin('login'); });
      sb.auth.onAuthStateChange((ev, s) => { if (s && (ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED' || ev === 'INITIAL_SESSION')) resolve(s); if (ev === 'PASSWORD_RECOVERY') showNewPw(); });

      function showLogin(mode) {
        const signup = mode === 'signup';
        const g = gate(`<h2>${title}</h2><p>${signup ? '관리자에게 등록 요청한 이메일로 가입하세요.' : '등록된 계정으로 로그인하세요.'}</p>
          <form id="gf">${signup ? '<label for="gn">이름</label><input id="gn" required autocomplete="name">' : ''}
          <label for="ge">이메일</label><input id="ge" type="email" required autocomplete="email">
          <label for="gp">비밀번호</label><input id="gp" type="password" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}">
          <button class="b" type="submit">${signup ? '가입하기' : '로그인'}</button></form>
          <div class="row"><button data-m="${signup ? 'login' : 'signup'}">${signup ? '이미 계정이 있어요' : '처음이에요 (가입)'}</button>${signup ? '' : '<button data-m="reset">비밀번호를 잊었어요</button>'}</div>
          ${CFG.googleLogin ? '<div class="or">또는</div><button class="b ghost" data-m="google">Google 계정으로 로그인</button>' : ''}
          <div class="msg" id="gm" role="alert"></div>`);
        g.querySelector('#gf').onsubmit = async e => {
          e.preventDefault(); const m = $('#gm'); m.textContent = '';
          const email = $('#ge').value.trim().toLowerCase(), password = $('#gp').value;
          const btn = g.querySelector('[type=submit]'); btn.disabled = true;
          try {
            if (signup) {
              const r = await sb.auth.signUp({ email, password, options: { data: { name: $('#gn').value.trim() }, emailRedirectTo: location.origin + location.pathname } });
              if (r.error) throw r.error;
              if (!r.data.session) gate(`<h2>이메일 인증</h2><p><code>${esc(email)}</code> 로 인증 메일을 보냈어요. 메일의 링크를 누르면 바로 로그인됩니다. 스팸함도 확인해 주세요.</p><button class="b ghost" onclick="location.reload()">로그인 화면으로</button>`);
            } else { const r = await sb.auth.signInWithPassword({ email, password }); if (r.error) throw r.error; }
          } catch (er) { m.textContent = sbMsg(er); } finally { btn.disabled = false; }
        };
        g.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => {
          const m = b.dataset.m;
          if (m === 'google') { const r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (r.error) $('#gm').textContent = sbMsg(r.error); }
          else if (m === 'reset') {
            const em = $('#ge').value.trim(); if (!em) { $('#gm').textContent = '이메일을 먼저 입력하세요.'; return; }
            const r = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
            $('#gm').textContent = r.error ? sbMsg(r.error) : '비밀번호 재설정 메일을 보냈습니다. (메일이 오지 않으면 관리자에게 문의하세요)';
          } else showLogin(m);
        });
      }
      function showNewPw() {
        const g = gate(`<h2>새 비밀번호</h2><form id="np"><label for="p1">새 비밀번호 (6자 이상)</label><input id="p1" type="password" minlength="6" required autocomplete="new-password"><button class="b">변경</button></form><div class="msg" id="gm"></div>`);
        g.querySelector('#np').onsubmit = async e => { e.preventDefault(); const r = await sb.auth.updateUser({ password: $('#p1').value }); if (r.error) $('#gm').textContent = sbMsg(r.error); else location.replace(location.pathname); };
      }
    });
    if (location.hash.includes('access_token') || location.search.includes('code=')) history.replaceState(null, '', location.pathname);

    const me = sess.user, uidv = me.id, email = (me.email || '').toLowerCase();
    const name = (me.user_metadata && (me.user_metadata.name || me.user_metadata.full_name)) || email.split('@')[0];
    const logout = async () => { await sb.auth.signOut(); location.reload(); };

    let acc = { admin: false, member: false };
    try { acc = chk(await sb.rpc('my_access')) || acc; } catch (e) { console.warn(e); gate(`<h2>설정 확인 필요</h2><p>데이터베이스 준비가 끝나지 않았어요. 안내서의 SQL을 Supabase에서 실행했는지 확인하세요.</p><p><code>${esc(e.message || e.code)}</code></p><button class="b ghost" data-v="out">로그아웃</button>`).querySelector('[data-v=out]').onclick = logout; return new Promise(() => { }); }
    const admin = !!acc.admin;
    if (!acc.member) {
      const g = gate(`<h2>승인 대기</h2><p><code>${esc(email)}</code> 계정은 아직 등록되지 않았어요. 관리자에게 이 이메일을 '접근 관리'에 추가해 달라고 요청한 뒤 다시 확인을 누르세요.</p>
        <button class="b" data-v="re">다시 확인</button><button class="b ghost" data-v="out">로그아웃</button>`);
      g.querySelector('[data-v=re]').onclick = () => location.reload();
      g.querySelector('[data-v=out]').onclick = logout;
      return new Promise(() => { });
    }
    closeGate();
    sb.from('docs').upsert({ col: 'profiles', id: uidv, data: { name, email, at: Date.now() } }).then(r => r.error && console.warn(r.error));

    /* 실시간: docs 테이블 변경이 오면 그 컬렉션을 보고 있는 화면을 다시 읽음 */
    const watchers = new Map(); // col -> Set<fn>
    const pending = new Map();
    const bump = col => { const s = watchers.get(col); if (!s) return; clearTimeout(pending.get(col)); pending.set(col, setTimeout(() => s.forEach(f => f()), 120)); };
    sb.channel('docs-all').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => bump((p.new && p.new.col) || (p.old && p.old.col))).subscribe(st => { if (st === 'SUBSCRIBED') watchers.forEach((_, c) => bump(c)); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) watchers.forEach((_, c) => bump(c)); });
    const watch = (col, fn) => { if (!watchers.has(col)) watchers.set(col, new Set()); watchers.get(col).add(fn); fn(); return () => watchers.get(col).delete(fn); };

    const OPS = { '==': 'eq', '!=': 'neq', '>=': 'gte', '<=': 'lte', '>': 'gt', '<': 'lt' };
    const query = (col, conds) => ({
      where: (f, op, v) => query(col, [...conds, [f, op, v]]),
      async get() {
        const rows = [];
        for (let from = 0; ; from += 1000) { // Supabase는 한 번에 최대 1000행 → 나눠 읽기
          let q = sb.from('docs').select('id,data').eq('col', col);
          for (const [f, op, v] of conds) q = op === 'in' ? q.in('data->>' + f, v) : q.filter('data->>' + f, OPS[op], v);
          const part = chk(await q.order('id').range(from, from + 999));
          rows.push(...part); if (part.length < 1000) break;
        }
        const docs = rows.map(r => ({ id: r.id, data: () => r.data }));
        return { docs, size: docs.length, empty: !docs.length };
      },
      onSnapshot(cb, err) { let n = 0; return watch(col, () => { const k = ++n; this.get().then(s => { if (k === n) cb(s); }, e => err && err(e)); }); }
    });
    const split = p => { const i = p.indexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };
    const db = {
      collection: c => query(c, []),
      doc(p) {
        const [col, id] = split(p);
        const get = async () => { const r = chk(await sb.from('docs').select('data').eq('col', col).eq('id', id).maybeSingle()); return { id, exists: !!r, data: () => r ? r.data : undefined }; };
        return {
          id, get,
          onSnapshot(cb, err) { let n = 0; return watch(col, () => { const k = ++n; get().then(s => { if (k === n) cb(s); }, e => err && err(e)); }); },
          async set(v) { chk(await sb.from('docs').upsert({ col, id, data: JSON.parse(JSON.stringify(v)) })); bump(col); },
          async update(v) { const n = chk(await sb.rpc('doc_update', { p_col: col, p_id: id, p_patch: JSON.parse(JSON.stringify(v)) })); if (!n) { const x = new Error('권한 없음 또는 문서 없음'); x.code = 'invalid_argument'; throw x; } bump(col); },
          async delete() { chk(await sb.from('docs').delete().eq('col', col).eq('id', id)); bump(col); }
        };
      }
    };
    blobGet = async id => { const r = chk(await sb.from('blobs').select('data').eq('id', id).maybeSingle()); return r ? r.data : ''; };
    fillBlobs();
    const assets = { async upload(f) { const data = await compress(f); const id = newId(); chk(await sb.from('blobs').insert({ id, data })); return { id }; } };
    const profCache = {};
    const user = {
      id: async () => uidv, canEdit: async () => admin, can: async () => true,
      async profiles(ids) {
        const need = ids.filter(i => !(i in profCache));
        if (need.length) { try { const rows = chk(await sb.from('docs').select('id,data').eq('col', 'profiles').in('id', need)); need.forEach(i => profCache[i] = null); rows.forEach(r => profCache[r.id] = r.data); } catch (e) { } }
        const out = {}; ids.forEach(i => { if (profCache[i]) out[i] = { name: profCache[i].name }; }); return out;
      }
    };
    if (admin) {
      ACL = {
        list(cb) {
          const load = async () => {
            const [al, pr] = await Promise.all([sb.from('allowed').select('email').order('email'), sb.from('docs').select('data').eq('col', 'profiles')]);
            const joined = new Set((pr.data || []).map(r => (r.data.email || '').toLowerCase()));
            cb((al.data || []).map(r => ({ email: r.email, joined: joined.has(r.email) })));
          };
          load(); const t = setInterval(load, 5000); this._load = load; return () => clearInterval(t);
        },
        async add(list) { chk(await sb.from('allowed').upsert(list.map(e => ({ email: e })))); this._load && this._load(); },
        async remove(e) { chk(await sb.from('allowed').delete().eq('email', e)); this._load && this._load(); }
      };
      makeImporter(db);
    }
    mountAccount({ name, admin, onLogout: logout, onAccess: openAccess });
    return { db, user, assets, downloads };
  }

  let ready;
  window.claude = {
    use(k) {
      if (!ready) {
        ready = new Promise(r => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r(); })
          .then(() => DEMO ? demoBackend().then(x => { makeImporter(x.db); return x; }) : supabaseBackend())
          .catch(e => { console.error(e); gate(`<h2>연결 실패</h2><p>서버에 연결하지 못했습니다. config.js 설정과 인터넷 연결을 확인해 주세요.</p><p><code>${esc(e.code || e.message)}</code></p>`); return {}; });
      }
      return ready.then(r => r[k] || null);
    }
  };
})();
