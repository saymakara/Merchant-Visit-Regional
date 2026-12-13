/* Regional Merchant Visit launcher: opens the form (config.js) with Telegram sign-in, location, theme and
   one-day session support. Only the launcher's own files are cached; no merchant data is stored here. */
(function () {
  'use strict';
  var cfg = window.MV_CONFIG || {}, start = window.MV_START || { search: '', hash: '' };
  var APP_URL = String(cfg.APP_URL || '').trim();
  var frame = document.getElementById('app');
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^\/]+\/|macros\/)s\/[\w-]+\/exec$/.test(APP_URL)) {
    frame.parentNode.removeChild(frame);
    document.getElementById('ld').className = 'hidden';
    var d = document.createElement('div'); d.className = 'msg';
    var b = document.createElement('b'); b.textContent = 'Setup needed';
    d.appendChild(b); d.appendChild(document.createElement('br'));
    d.appendChild(document.createTextNode('Open config.js and paste your Web app link (ending with /exec) into APP_URL.'));
    document.body.appendChild(d);
    return;
  }
  // (v22) keep this outer shell locked to the visible screen (100dvh, zero scroll): on iPhone Safari / Home Screen, turning
  // landscape and back to portrait could leave the outer page scrolled or taller than Safari's bottom bar, shifting touches
  // against the form's fixed bottom bar by ~40-50 px.
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overscrollBehavior = 'none';
  frame.style.height = '100%';
  frame.style.height = '100dvh';

  // only the parts of the address the form needs: ?t=… (one-time link) and Telegram's data
  var search = '';
  try {
    var q = new URLSearchParams(start.search), keep = new URLSearchParams();
    ['t', 'tgWebAppStartParam'].forEach(function (k) { var v = q.get(k); if (v && v.length <= 800) keep.set(k, v); });
    search = keep.toString() ? '?' + keep.toString() : '';
  } catch (e) { search = ''; }
  var hash = /^#tgWebApp/.test(start.hash) ? start.hash : '';
  var tg = window.Telegram && window.Telegram.WebApp;
  try {
    if (tg && tg.initData) {                                             // signed by Telegram; checked again by the server
      hash = '#tgWebAppData=' + encodeURIComponent(tg.initData) +
        '&tgWebAppVersion=' + encodeURIComponent(tg.version || '') +
        '&tgWebAppPlatform=' + encodeURIComponent(tg.platform || '');
    }
    if (tg) { tg.ready(); tg.expand(); }
    try { var last = JSON.parse(localStorage.getItem('mvr_bars') || 'null'); if (last) setBars(last.bar, last.bg); else setBars('#0B3D5C', '#F2F5F8'); } catch (e) { setBars('#0B3D5C', '#F2F5F8'); }
  } catch (e) { /* not opened inside Telegram - the form still works with Staff ID + PIN */ }
  var SRC = APP_URL + search + hash;

  // ---- Telegram's top bar (clock area) and background in the form's colours: navy in Light mode, graphite in Dark mode
  function setBars(bar, bg) {
    var HEX = /^#[0-9A-Fa-f]{6}$/;
    if (!HEX.test(bar || '') || !HEX.test(bg || '')) return;
    document.documentElement.style.background = bg; document.body.style.background = bg;     // (v11) behind the form: the page colour (the form's own header covers the clock area)
    var lb = document.getElementById('ldbg'); if (lb) lb.style.background = bg;      // the loading screen in the form's colour
    var lum = parseInt(bg.substr(1, 2), 16) * .299 + parseInt(bg.substr(3, 2), 16) * .587 + parseInt(bg.substr(5, 2), 16) * .114;
    document.documentElement.classList.toggle('dk', lum < 100);       // the loading logo's text follows Light / Dark
    try { localStorage.setItem('mvr_bars', JSON.stringify({ bar: bar, bg: bg })); } catch (e) { /* private mode */ }
    if (!tg) return;
    try { if (tg.setHeaderColor) tg.setHeaderColor(bar); } catch (e) { /* older Telegram */ }
    try { if (tg.setBackgroundColor) tg.setBackgroundColor(bg); } catch (e) { /* older Telegram */ }
    var btm = lum < 100 ? '#15191E' : '#FFFFFF';
    try { if (tg.setBottomBarColor && tg.isVersionAtLeast && tg.isVersionAtLeast('7.10')) tg.setBottomBarColor(btm); } catch (e) { /* older Telegram */ }
  }

  // ---- loading watch: no blank screen when the connection is slow or lost
  var loaded = false, timer = 0, SLOW_MS = Number(cfg.SLOW_MS) || 20000;
  var nt = document.getElementById('nt'), ntT = document.getElementById('ntT'), ntS = document.getElementById('ntS');
  function notice(kind) {
    if (!kind) { nt.className = 'nt hidden'; return; }
    ntT.textContent = kind === 'offline' ? 'No internet connection' : 'Taking longer than usual';
    ntS.textContent = kind === 'offline' ? 'Connect to Wi-Fi or mobile data. The form opens by itself when you are back online.'
      : 'The form is still loading. Check the internet connection, then try again.';
    nt.className = 'nt';
  }
  function open() {
    loaded = false; clearTimeout(timer);
    timer = setTimeout(function () { if (!loaded) notice(navigator.onLine === false ? 'offline' : 'slow'); }, SLOW_MS);
    frame.src = SRC;
  }
  // ---- the hand-over: the loading logo stays above the form until the form says it is ready, then morphs into the
  // sign-in page's own logo (same place, same size) while the page appears around it. An older form (no "ready"),
  // or no answer in time: the logo simply fades out as before – it can never stay stuck on the screen.
  var T0 = Date.now(), MIN_MS = 380, MORPH_MS = 460,   // (v16) quicker: the logo only waits to finish springing in
      handed = false, morphApp = false, fallTimer = 0;
  function reduced() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function fadeOut() {
    if (handed) return; handed = true; clearTimeout(fallTimer);
    var ld = document.getElementById('ld'), lg = document.getElementById('lg');
    if (!ld || ld.className.indexOf('hidden') >= 0) return;
    // (v20) the logo leaves FIRST (a quick shrink and fade), then the background clears: the logo never hangs half-faded
    // over the form (it looked like a flicker when the form opens straight away, without the sign-in page)
    if (lg && lg.animate && !reduced()) {
      var cs = getComputedStyle(lg), tf = cs.transform && cs.transform !== 'none' ? cs.transform : 'matrix(1,0,0,1,0,0)';
      lg.style.animation = 'none';
      lg.animate([{ transform: tf, opacity: cs.opacity }, { transform: 'scale(.82)', opacity: 0 }], { duration: 180, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
      setTimeout(function () { ld.className = 'ld out'; setTimeout(function () { ld.className = 'hidden'; }, 380); }, 150);
    } else { ld.className = 'ld out'; setTimeout(function () { ld.className = 'hidden'; }, 380); }
  }
  // (v9) the breathing settles back to rest while the logo glides, so it arrives exactly as the sign-in logo looks
  function settle(el, ms) {
    if (!el || !el.animate) return;
    var cs = getComputedStyle(el), tf = cs.transform && cs.transform !== 'none' ? cs.transform : 'matrix(1,0,0,1,0,0)', op = cs.opacity;
    el.style.animation = 'none'; el.style.transform = tf; el.style.opacity = op;
    el.animate([{ transform: tf, opacity: op }, { transform: 'matrix(1,0,0,1,0,0)', opacity: 1 }], { duration: ms, easing: 'cubic-bezier(.33,0,.2,1)', fill: 'forwards' });
  }
  function morphTo(r, vw, vh) {                                          // r: the sign-in logo's box in the form's window
    if (handed) return 0; handed = true; clearTimeout(fallTimer);
    var ld = document.getElementById('ld'), lg = document.getElementById('lg'), bg = document.getElementById('ldbg');
    var wait = Math.max(0, T0 + MIN_MS - Date.now());                     // the logo has faded in and taken a breath first
    if (!r || !lg || !lg.animate || reduced()) { setTimeout(fadeOut2, wait); return wait; }
    setTimeout(function () {
      ['tile', 'h1', 'h2'].forEach(function (id) { settle(document.getElementById(id), MORPH_MS); });
      lg.style.animation = 'none';
      var a = lg.getBoundingClientRect(), offY = (window.innerHeight - (vh || window.innerHeight)), offX = (window.innerWidth - (vw || window.innerWidth)) / 2;
      var tx = r.x + offX + r.w / 2 - (a.left + a.width / 2), ty = r.y + offY + r.h / 2 - (a.top + a.height / 2), k = r.w / a.width;
      if (!(k > .5 && k < 2)) k = 1;
      ld.className = 'ld morph';
      lg.animate([{ transform: 'translate3d(0,0,0) scale(1)' }, { transform: 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + k + ')' }],
        { duration: MORPH_MS, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'forwards' });
      bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MORPH_MS - 120, delay: 80, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      setTimeout(function () {                                           // landed: the form's own logo appears underneath (identical),
        lg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'linear', fill: 'forwards' });   // then this one leaves
        setTimeout(function () { ld.className = 'hidden'; }, 150);
      }, MORPH_MS + 70);
    }, wait);
    return wait;
    function fadeOut2() { handed = false; fadeOut(); }
  }
  frame.addEventListener('load', function () {
    if (!frame.src || frame.src === 'about:blank') return;
    loaded = true; clearTimeout(timer); notice(null);
    // a form that knows the hand-over says hello first; otherwise (an older form) the logo fades out after a moment
    if (!morphApp) { clearTimeout(fallTimer); fallTimer = setTimeout(function () { if (!morphApp) fadeOut(); }, 3500); }
  });
  document.getElementById('ntBtn').addEventListener('click', function () { notice(null); open(); });
  window.addEventListener('offline', function () { if (!loaded) notice('offline'); });
  window.addEventListener('online', function () { if (!loaded) { notice(null); open(); } });
  if (navigator.onLine === false) notice('offline');
  open();

  // ---- (v8) Telegram full-screen: the form runs under the clock and Telegram's buttons – tell it how high they are,
  // so its navy header covers them (normal mode: 0, nothing changes)
  var appWin = null, appOrigin = '';
  var probe = null;
  function envTop() {                                                    // how far this page really runs under the clock (0 when iOS already keeps it below)
    try {
      if (!probe) { probe = document.createElement('div'); probe.style.position = 'fixed'; probe.style.top = '0'; probe.style.left = '0'; probe.style.width = '1px'; probe.style.visibility = 'hidden'; probe.style.pointerEvents = 'none'; probe.style.height = 'env(safe-area-inset-top, 0px)'; document.body.appendChild(probe); }
      return probe.getBoundingClientRect().height;
    } catch (e) { return -1; }
  }
  // (v10) every way the page can end up under the clock: Telegram full-screen, Safari's edge-to-edge page (iOS 26),
  // a Home Screen app. Normal Telegram (its own top bar above the page): the page is not under the clock → 0.
  function topInset() {
    try {
      var e = Math.max(0, envTop());
      if (tg) {
        if (!tg.isFullscreen) return 0;
        var a = tg.safeAreaInset || {}, c = tg.contentSafeAreaInset || {};
        return Math.round(Math.max(e, Number(a.top) || 0) + (Number(c.top) || 0));   // the clock + Telegram's own buttons row
      }
      return Math.round(e);
    } catch (e2) { return 0; }
  }
  function pushInsets() { if (appWin) try { appWin.postMessage({ mva: 1, type: 'insets', top: topInset() }, appOrigin); } catch (e) { /* form closed */ } }
  try { if (tg && tg.onEvent) ['fullscreenChanged', 'safeAreaChanged', 'contentSafeAreaChanged'].forEach(function (e) { tg.onEvent(e, pushInsets); }); } catch (e) { /* older Telegram */ }
  var lastTop = -1, rsz = 0;                                             // (v10) the phone turned, Safari's bars changed
  function insetsChanged() { clearTimeout(rsz); rsz = setTimeout(function () { var t = topInset(); if (t !== lastTop) { lastTop = t; pushInsets(); } }, 120); }
  window.addEventListener('resize', insetsChanged); window.addEventListener('orientationchange', insetsChanged);

  // ---- (v21/v22) after turning landscape and back to portrait, iPhone Safari / Home Screen can leave the outer page scrolled
  // or keep the frame's touch map offset above the bottom bar until both dimensions are flushed after the bars settle.
  var turnT = [], vvT = 0;
  function zeroScroll() { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); }
  function renewFrame() {
    zeroScroll();
    var f = document.getElementById('app'); if (!f) return;
    f.style.width = 'calc(100% - 1px)'; f.style.height = 'calc(100% - 1px)'; f.style.height = 'calc(100dvh - 1px)';
    void f.offsetHeight;
    requestAnimationFrame(function () {
      zeroScroll();
      f.style.width = ''; f.style.height = '100%'; f.style.height = '100dvh';
      void f.offsetHeight;
      fitFrame();
      if (appWin) try { appWin.postMessage({ mva: 1, type: 'frame_settled' }, appOrigin); } catch (e) { /* form closed */ }
    });
  }
  // (v27) after the keyboard closes inside the form (export PIN, sheets), iPhone Telegram can leave this page scrolled
  // or the frame measured at the keyboard-open height, so the form showed a short page with a blank area under it.
  var setT = [];
  function settle() {
    zeroScroll();
    setT.forEach(clearTimeout);
    setT = [80, 420, 1000].map(function (ms) { return setTimeout(renewFrame, ms); });
  }
  // (v28) iPhone Telegram can keep "100dvh" at the keyboard-open height after the keyboard closes, so the frame stayed
  // short and this page's grey showed under the form. Measure the real window and give the frame that exact height.
  function fitFrame() {
    var f = document.getElementById('app'); if (!f) return;
    var h = window.innerHeight, r = f.getBoundingClientRect();
    if (h > 0 && Math.abs(r.height - h) > 2) f.style.height = h + 'px';
  }
  var fitT = 0;
  function fitSoon() { clearTimeout(fitT); fitT = setTimeout(fitFrame, 60); }
  function turned() {
    zeroScroll();
    turnT.forEach(clearTimeout);
    turnT = [140, 480, 960].map(function (ms) { return setTimeout(renewFrame, ms); });
  }
  window.addEventListener('orientationchange', turned);
  var lastW = window.innerWidth, lastH = window.innerHeight;
  window.addEventListener('resize', function () {
    zeroScroll(); fitSoon();
    if (window.innerWidth !== lastW) { lastW = window.innerWidth; lastH = window.innerHeight; turned(); }
    else if (Math.abs(window.innerHeight - lastH) > 2 && Math.abs(window.innerHeight - lastH) < 140) { lastH = window.innerHeight; clearTimeout(vvT); vvT = setTimeout(renewFrame, 120); }
    else { if (window.innerHeight - lastH >= 140) settle(); lastH = window.innerHeight; }   // (v27) grew back: keyboard closed
  });
  if (window.visualViewport) {
    var vvw = Math.round(visualViewport.width), vvh = Math.round(visualViewport.height);
    visualViewport.addEventListener('resize', function () {
      var w = Math.round(visualViewport.width), h = Math.round(visualViewport.height);
      fitSoon();
      if (w !== vvw) { vvw = w; vvh = h; turned(); }
      else if (Math.abs(h - vvh) > 2 && Math.abs(h - vvh) < 140) { vvh = h; clearTimeout(vvT); vvT = setTimeout(renewFrame, 120); }
      else { if (h - vvh >= 140 && !authOn) settle(); vvh = h; }   // (v27) keyboard closed
    });
    visualViewport.addEventListener('scroll', function () {
      if (visualViewport.scale === 1 && Math.abs(visualViewport.height - window.innerHeight) < 120) zeroScroll();
    });
  }
  window.addEventListener('scroll', function () {
    if (authOn || !window.visualViewport || Math.abs(visualViewport.height - window.innerHeight) < 120) zeroScroll();
    if (authOn) holdAuth();
  }, { passive: true });
  // ---- (v25) sign-in page: when the keyboard opens, iPhone slides this whole page up to show the field, which moved the
  // sign-in logo and header. The sign-in fields already sit above the keyboard, so while the sign-in page is on screen
  // this page stays at the top and the form is held exactly where it was (no movement, full logo and header).
  var authOn = false;
  function holdAuth() {
    if (!authOn) { if (frame.style.transform) frame.style.transform = ''; tellKb(); return; }
    zeroScroll();
    var y = window.visualViewport && visualViewport.scale === 1 ? Math.max(0, Math.round(visualViewport.offsetTop)) : 0;
    frame.style.transform = y ? 'translate3d(0,' + y + 'px,0)' : '';
    tellKb();
  }
  // (v29) the page is held still, so the form cannot see the keyboard: tell it where the keyboard starts (in the form's
  // own coordinates), so Change PIN / Forgot PIN fields low on the page are moved up just enough, never under the keyboard.
  var kbSent = '';
  function tellKb() {
    if (!appWin || !window.visualViewport) return;
    var vv = window.visualViewport, open = authOn && vv.scale === 1 && window.innerHeight - vv.height > 120;
    var bottom = open ? Math.round(vv.offsetTop + vv.height - frame.getBoundingClientRect().top) : 0;
    var key = open + ':' + bottom;
    if (key === kbSent) return;
    kbSent = key;
    try { appWin.postMessage({ mva: 1, type: 'kb', open: open, bottom: bottom }, appOrigin); } catch (e) { /* form closed */ }
  }
  if (window.visualViewport) { visualViewport.addEventListener('scroll', function () { if (authOn) holdAuth(); }); visualViewport.addEventListener('resize', function () { if (authOn) holdAuth(); }); }
  try { if (tg && tg.onEvent) tg.onEvent('viewportChanged', function (e) { fitSoon(); if (e && e.isStateStable) turned(); }); } catch (e) { /* older Telegram */ }
  var t0 = null;
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; t0 = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    var t = e.changedTouches[0], s = t0; t0 = null;
    if (!s || !t || !appWin || Date.now() - s.at > 600 || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10) return;
    if (t.clientY < window.innerHeight - 110) return;                     // only the bottom bar's area
    var fr = frame.getBoundingClientRect();
    try { appWin.postMessage({ mva: 1, type: 'tap_at', x: t.clientX - fr.left, y: t.clientY - fr.top }, appOrigin); } catch (x) { /* form closed */ }
  }, { passive: true });

  // ---- (v19) the form's day session, kept for the same Telegram account only. Nothing else is stored.
  var SESS_KEY = 'mvr_sess', TOKEN_RE = /^[A-Za-z0-9_=-]{8,400}\.[A-Za-z0-9_=+\/-]{8,200}$/;
  var cloud = null;
  try { if (tg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9')) cloud = tg.CloudStorage; } catch (e) { cloud = null; }
  function tgUid() { try { var u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; return u && u.id ? String(u.id) : ''; } catch (e) { return ''; } }
  function sessValid(o) {
    return !!o && typeof o.t === 'string' && TOKEN_RE.test(o.t) && Number(o.exp) > Date.now() &&
      Number(o.exp) - Date.now() < 26 * 3600000 && String(o.uid || '') === tgUid();   // (another Telegram account on this phone: not given)
  }
  function sessSave(t, exp) {
    var o = { t: String(t || ''), exp: Number(exp) || 0, uid: tgUid() };
    if (!sessValid(o)) return;
    var v = JSON.stringify(o);
    try { localStorage.setItem(SESS_KEY, v); } catch (e) { /* private mode */ }
    try { if (cloud && o.uid) cloud.setItem(SESS_KEY, v, function () {}); } catch (e) { /* older Telegram */ }
  }
  function sessClear() {
    try { localStorage.removeItem(SESS_KEY); } catch (e) { /* private mode */ }
    try { if (cloud) cloud.removeItem(SESS_KEY, function () {}); } catch (e) { /* older Telegram */ }
  }
  function sessGet(cb) {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(SESS_KEY) || 'null'); } catch (e) { o = null; }
    if (sessValid(o)) return cb(o.t);
    if (!cloud || !tgUid()) return cb('');
    var done = false, fin = function (t) { if (!done) { done = true; cb(t); } };
    setTimeout(function () { fin(''); }, 1500);                           // Telegram slow to answer: the sign-in page as before
    try {
      cloud.getItem(SESS_KEY, function (err, v) {
        var c = null; try { c = err ? null : JSON.parse(v || 'null'); } catch (e) { c = null; }
        if (sessValid(c)) { try { localStorage.setItem(SESS_KEY, v); } catch (e) { /* private mode */ } fin(c.t); } else fin('');
      });
    } catch (e) { fin(''); }
  }

  // ---- (v24) KHQR failed attempts / wrong scans still waiting to be sent: a copy, given back on the next open
  var KEEP_RE = /^(qrlog|mc)_[A-Za-z0-9_-]{1,40}$/,   // (v26) mc_: Market Coverage on/off + last tag of the day
      KEEP_MAX = 200000, CLOUD_PART = 4000, CLOUD_PARTS = 12;
  function keepGetLocal(k) {
    try { var o = JSON.parse(localStorage.getItem('mvr_keep_' + k) || 'null'); return o && typeof o.v === 'string' && String(o.uid || '') === tgUid() ? o.v : ''; }
    catch (e) { return ''; }
  }
  function cloudKeep(k, v) {                                            // in parts (Telegram keeps at most 4,096 characters a value)
    if (!cloud || !tgUid()) return;
    try {
      var n = v && v !== '[]' ? Math.ceil(v.length / CLOUD_PART) : 0, keys = [];
      if (n > CLOUD_PARTS) n = 0;                                          // too long for the cloud copy: this phone's copy only
      for (var i = 0; i < n; i++) cloud.setItem(k + '_' + i, v.slice(i * CLOUD_PART, (i + 1) * CLOUD_PART), function () {});
      cloud.setItem(k + '_n', String(n), function () {});
      for (var j = n; j < CLOUD_PARTS; j++) keys.push(k + '_' + j);
      cloud.removeItems(keys, function () {});
    } catch (e) { /* older Telegram, no connection */ }
  }
  function keepSet(k, v) {
    if (!KEEP_RE.test(String(k)) || typeof v !== 'string' || v.length > KEEP_MAX) return false;
    try {
      if (!v || v === '[]') localStorage.removeItem('mvr_keep_' + k);
      else localStorage.setItem('mvr_keep_' + k, JSON.stringify({ uid: tgUid(), v: v, at: Date.now() }));
    } catch (e) { /* storage full / private mode: the cloud copy still */ }
    cloudKeep(k, v);
    return true;
  }
  function keepGet(k, cb) {
    if (!KEEP_RE.test(String(k))) return cb('');
    var local = keepGetLocal(k);
    if (local || !cloud || !tgUid()) return cb(local);
    var done = false, fin = function (v) { if (!done) { done = true; cb(v); } };
    setTimeout(function () { fin(''); }, 1500);                           // Telegram slow to answer: the form goes on without it
    try {
      cloud.getItem(k + '_n', function (err, nv) {
        var n = err ? 0 : Number(nv) || 0, keys = [];
        if (!(n > 0 && n <= CLOUD_PARTS)) return fin('');
        for (var i = 0; i < n; i++) keys.push(k + '_' + i);
        cloud.getItems(keys, function (err2, vals) {
          if (err2 || !vals) return fin('');
          var v = keys.map(function (x) { return vals[x] || ''; }).join('');
          try { JSON.parse(v); } catch (e) { return fin(''); }
          fin(v);
        });
      });
    } catch (e) { fin(''); }
  }

  // ---- Telegram location for the form
  var FORM_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|script\.google\.com)$/;
  var lm = tg && tg.LocationManager;
  var canTg = false;
  try { canTg = !!(lm && tg.isVersionAtLeast && tg.isVersionAtLeast('8.0')); } catch (e) { canTg = false; }
  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || typeof m !== 'object' || m.mva !== 1 || !ev.source || !FORM_ORIGIN.test(ev.origin)) return;   // only Google's frames of the form
    var sent = false;
    var reply = function (o) {
      if (sent) return;
      sent = true; o.mva = 1; o.id = m.id; o.type = m.type;
      try { ev.source.postMessage(o, ev.origin); } catch (e) { /* form closed */ }
    };
    if (m.type === 'hello') {
      if (m.morph) { morphApp = true; clearTimeout(fallTimer); fallTimer = setTimeout(fadeOut, 2500); }   // (v22/3.96.2) never stuck: 2.5 s at most
      appWin = ev.source; appOrigin = ev.origin;                           // (v8) for Telegram full-screen updates
      lastTop = topInset();
      return reply({ location: canTg, launcher: 30, morph: !handed, top: lastTop });
    }
    if (m.type === 'ready') {                                             // the form is on screen: hand over
      var box = m.logo && typeof m.logo.x === 'number' ? m.logo : null;
      if (handed) return reply({ go: true, start: 0, land: 0 });
      var start = box ? morphTo(box, m.vw, m.vh) : (function () { var w = Math.max(0, T0 + MIN_MS - Date.now()); setTimeout(fadeOut, w); return w; })();
      return reply({ go: true, start: start, land: box ? start + MORPH_MS : start + 200 });
    }
    if (m.type === 'location') {
      if (!canTg) return reply({ error: 'NO_TG' });
      var ask = function () {
        if (sent) return;
        try {
          if (!lm.isLocationAvailable) return reply({ error: 'NO_TG' });      // e.g. Telegram Desktop
          lm.getLocation(function (d) {                                       // Telegram asks the user the first time
            if (d && typeof d.latitude === 'number') return reply({ lat: d.latitude, lng: d.longitude, acc: d.horizontal_accuracy });
            reply({ error: lm.isAccessRequested && !lm.isAccessGranted ? 'DENIED' : 'NO_FIX' });
          });
        } catch (e) { reply({ error: 'NO_TG' }); }
      };
      try {
        if (lm.isInited) ask();
        else { setTimeout(function () { if (!lm.isInited) reply({ error: 'NO_TG' }); }, 8000); lm.init(ask); }   // no answer: the phone's GPS is used
      } catch (e) { reply({ error: 'NO_TG' }); }
      return;
    }
    if (m.type === 'session_save') { sessSave(m.t, m.exp); return reply({ ok: true }); }   // (v19)
    if (m.type === 'session_get') { sessGet(function (t) { reply({ t: t || '' }); }); return; }
    if (m.type === 'session_clear') { sessClear(); return reply({ ok: true }); }
    if (m.type === 'keep_set') { return reply({ ok: keepSet(m.k, m.v) }); }                     // (v24)
    if (m.type === 'keep_get') { keepGet(m.k, function (v) { reply({ v: v || '' }); }); return; }
    if (m.type === 'settle') { settle(); return; }                        // (v27) the form's keyboard closed: page back to the top, frame re-measured
    if (m.type === 'auth') { authOn = !!m.on; holdAuth(); return; }   // (v25) sign-in page on screen: keep it still above the keyboard
    if (m.type === 'theme') { setBars(m.bar, m.bg); return; }          // the form's Light / Dark mode: Telegram's top bar follows
    if (m.type === 'open_link') {                                         // (v30) a link in the form (e.g. "Open bot"): Telegram does not open links from inside the frame
      var u = String(m.url || '');
      if (!tg || !/^https:\/\/[^\s"'<>]+$/.test(u) || u.length > 2048) return reply({ ok: false });
      try {
        if (/^https:\/\/t\.me\//.test(u) && tg.openTelegramLink) tg.openTelegramLink(u);
        else if (tg.openLink) tg.openLink(u);
        else return reply({ ok: false });
        return reply({ ok: true });
      } catch (e) { return reply({ ok: false }); }
    }
    if (m.type === 'write_access') {                                      // (v30) "Allow & send": Telegram asks the user to let the bot send them messages
      try {
        if (!tg || !tg.requestWriteAccess || !(tg.isVersionAtLeast && tg.isVersionAtLeast('6.9'))) return reply({ ok: false });
        tg.requestWriteAccess(function (granted) { reply({ ok: !!granted }); });
      } catch (e) { reply({ ok: false }); }
      return;
    }
    if (m.type === 'location_settings') {                                   // "Open settings" in the form
      try { lm.openSettings(); }
      catch (e) { try { window.Telegram.WebView.postEvent('web_app_open_location_settings', false); } catch (e2) { /* not available */ } }
    }
  });

  // ---- (v16) keep this page on the phone for a faster next open (Android, desktop browsers; where Telegram does not
  // allow it, e.g. some iPhone versions, nothing changes). Registered after the form has started loading, never before.
  try {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      setTimeout(function () { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () { /* not allowed here */ }); }, 1500);
    }
  } catch (e) { /* not available */ }
})();
