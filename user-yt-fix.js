(() => {
  // brave-youtube-fix v1.2 - https://github.com/jongmin2804-droid/brave-youtube-fix
  // Debug log: run  localStorage.setItem('ytFixDebug', '1')  in the YouTube tab's console and reload.
  // Turn it off with  localStorage.removeItem('ytFixDebug').
  const VERSION = '1.2';
  let DEBUG = false;
  try { DEBUG = window.localStorage.getItem('ytFixDebug') === '1'; } catch (e) { }
  let lastMsg = '';
  const log = function () {
    if (!DEBUG) { return; }
    const parts = ['[yt-fix ' + VERSION + ']'].concat(Array.prototype.slice.call(arguments));
    const msg = parts.join(' ');
    if (msg === lastMsg) { return; }
    lastMsg = msg;
    try { console.info(msg); } catch (e) { }
  };

  // ---------------------------------------------------------------------------------------------
  // Part 1 - sandboxed about:blank child frames (YouTube's <iframe sandbox="allow-same-origin">).
  // Brave injects scriptlets there although the frame is not allowed to run scripts, so timers
  // they start can never fire; brave-youtube-theater-fix's 1 s interval then logs
  // "Blocked script execution in 'about:blank' ..." every second. Cancel those dead timers and
  // swallow new ones created from this frame's own code. Nothing else in the frame is touched.
  // ---------------------------------------------------------------------------------------------
  if (window.top !== window) {
    let fe = null;
    try { fe = window.frameElement; } catch (e) { }
    const sb = fe && typeof fe.getAttribute === 'function' ? fe.getAttribute('sandbox') : null;
    if (sb === null || /(^|\s)allow-scripts(\s|$)/i.test(sb)) { return; }
    const W = window;
    const Fn = W.Function;
    const nSetTimeout = W.setTimeout;
    const nClearTimeout = W.clearTimeout;
    // Timer IDs are per document and start at 1, so 1..last covers every timer this frame has
    // created so far (only scriptlet timers - page scripts cannot run here). Capped at 256 IDs.
    try {
      const last = nSetTimeout.call(W, () => { }, 0);
      const first = Math.max(1, last - 255);
      for (let i = first; i <= last; i++) { nClearTimeout.call(W, i); }
      log('sandboxed frame: cleared timer ids ' + first + '..' + last);
    } catch (e) { }
    let fakeId = 0x40000000;
    const swallow = (orig) => new Proxy(orig, {
      apply(target, thisArg, args) {
        if (typeof args[0] === 'function' && args[0] instanceof Fn) { fakeId += 1; return fakeId; }
        return Reflect.apply(target, thisArg, args);
      }
    });
    try { W.setInterval = swallow(W.setInterval); W.setTimeout = swallow(W.setTimeout); } catch (e) { }
    return;
  }

  // ---------------------------------------------------------------------------------------------
  // Part 2 - www.youtube.com top frame: ask the player API for an ad-free playback context up front
  // (lever "eAFgAQ"), so the server never assigns ads that Shields would strip (stripping triggers
  // SABR's start-up penalty and the "experiencing interruptions?" snackbar). Per video it falls back
  // eAFgAQ -> 8AUB+CHANNEL -> no change when the player reports an error, or when the lever no
  // longer helps (the video stalls before its first frame or the snackbar appears).
  // ---------------------------------------------------------------------------------------------
  if (location.hostname !== 'www.youtube.com' || location.pathname.startsWith('/tv')) { return; }
  const LEVERS = ['eafg', '8aub', 'none'];
  const OWN = new Set(['eAFgAQ', '8AUB']);
  const UBO = /^(YAHI|oAEB)/;
  const nParse = JSON.parse;
  const nStringify = JSON.stringify;
  const nSetTimeout = window.setTimeout.bind(window);
  const nClearTimeout = window.clearTimeout.bind(window);
  const KEY = 'ytEafgLever:';         // sessionStorage, per video: index into LEVERS after a fallback
  const MISS = 'ytFixMiss:';          // sessionStorage, per lever: failures in a row this session
  const MISS_LIMIT = 3;               // after this many failures in a row, start new videos one step later
  const PREMIUM_KEY = 'ytFixPremium:'; // localStorage, per account (hashed id): '1' Premium / '0' not
  const MAX_IDS = 30;                 // video IDs remembered for the muteOnStart fix
  const STALL_MS = 4500;              // no first frame after this long = lever did not help
  let store = null, lstore = null;
  try { store = window.sessionStorage; } catch (e) { }
  try { lstore = window.localStorage; } catch (e) { }
  try { if (lstore) { lstore.removeItem('ytFixPremium'); } } catch (e) { } // v1.1 key, not per account
  let curVid = null, curIdx = 0, appliedVid = null, appliedLever = '', appliedAt = 0;

  // Video IDs whose request this script changed (only these get muteOnStart removed). Bounded: the
  // oldest ID is dropped once more than MAX_IDS are remembered.
  const leveredVids = new Set();
  const remember = (vid) => {
    leveredVids.delete(vid);
    leveredVids.add(vid);
    while (leveredVids.size > MAX_IDS) { leveredVids.delete(leveredVids.values().next().value); }
  };

  const sGet = (k) => { try { return store ? store.getItem(k) : null; } catch (e) { return null; } };
  const sSet = (k, v) => { try { if (store) { store.setItem(k, String(v)); } } catch (e) { } };
  const misses = (lever) => parseInt(sGet(MISS + lever), 10) || 0;
  // First lever to try for a new video: skip levers that failed MISS_LIMIT times in a row this session
  const startIdx = () => {
    let i = 0;
    while (i < LEVERS.length - 1 && misses(LEVERS[i]) >= MISS_LIMIT) { i++; }
    return i;
  };
  const leverIndex = (vid) => {
    if (vid !== curVid) {
      curVid = vid;
      const saved = parseInt(sGet(KEY + vid), 10) || 0;
      curIdx = Math.min(Math.max(saved, startIdx(), 0), LEVERS.length - 1);
    }
    return curIdx;
  };

  // Account the page belongs to: 'anon' when signed out, a short hash of YouTube's per-account id
  // when signed in, or null when it cannot be read. Only a hash is stored, never the id itself.
  const cfgGet = (k) => {
    const c = window.ytcfg;
    if (!c) { return undefined; }
    if (typeof c.get === 'function') { return c.get(k); }
    return c.data_ ? c.data_[k] : undefined;
  };
  const hash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
  const accountKey = () => {
    try {
      if (cfgGet('LOGGED_IN') === false) { return 'anon'; }
      const id = cfgGet('DATASYNC_ID') || cfgGet('DELEGATED_SESSION_ID');
      if (typeof id === 'string' && id) { return hash(id); }
    } catch (e) { }
    return null;
  };

  // Premium status: true / false, or null when it cannot be determined. Premium accounts get no
  // ads, so there is nothing to fix; when the status is unknown the script does nothing (fail safe).
  // Sources: signed out (never Premium); the masthead logo in ytInitialData (YOUTUBE_LOGO vs
  // YOUTUBE_PREMIUM_LOGO) or its tooltip; the logo element; then the last definite answer saved
  // for this same account (e.g. on days with a doodle logo). Without an account key, no cache.
  let premiumCached = null, premiumAcct = null;
  const premiumStatus = () => {
    const acct = accountKey();
    if (premiumCached !== null && acct === premiumAcct) { return premiumCached; }
    let res = null;
    if (acct === 'anon') { res = false; }
    if (res === null) {
      try {
        const logo = window.ytInitialData.topbar.desktopTopbarRenderer.logo;
        const s = logo ? nStringify(logo) : '';
        const icon = /"iconType":"([A-Z0-9_]+)"/.exec(s);
        const tip = /"tooltipText":\{"runs":\[\{"text":"([^"]*)"/.exec(s);
        if (icon && icon[1].indexOf('PREMIUM') !== -1) { res = true; }
        else if (tip && /premium/i.test(tip[1])) { res = true; }
        else if (icon && icon[1].indexOf('YOUTUBE') === 0) { res = false; }
      } catch (e) { }
    }
    if (res === null) {
      try {
        const el = document.querySelector('ytd-topbar-logo-renderer');
        const t = el && ((el.getAttribute('title') || '') + ' ' + (el.textContent || ''));
        if (t && /premium/i.test(t)) { res = true; }
      } catch (e) { }
    }
    if (res === null) {
      if (!acct) { return null; }
      try { const v = lstore && lstore.getItem(PREMIUM_KEY + acct); if (v === '1') { res = true; } else if (v === '0') { res = false; } } catch (e) { }
      return res;
    }
    premiumCached = res; premiumAcct = acct;
    if (acct && acct !== 'anon') { try { if (lstore) { lstore.setItem(PREMIUM_KEY + acct, res ? '1' : '0'); } } catch (e) { } }
    return res;
  };

  const edit = (body) => {
    const client = body && body.context && body.context.client;
    if (!client || client.clientName !== 'WEB') { return false; }
    const pr = body.playerRequest && typeof body.playerRequest === 'object' ? body.playerRequest : null;
    const vid = body.videoId || (pr && pr.videoId);
    if (!vid) { return false; }
    const prem = premiumStatus();
    if (prem !== false) { log(vid + ': skipped - ' + (prem ? 'Premium account' : 'Premium status unknown')); return false; }
    const ctxs = [body.playbackContext, pr && pr.playbackContext].filter(o => o && typeof o === 'object');
    const holders = [body, pr].concat(ctxs).filter(Boolean);
    // Requests that already carry uBO's own params (or hover-preview params) anywhere - top level,
    // playerRequest or a playbackContext - are left exactly as they are.
    if (holders.some(o => typeof o.params === 'string' && UBO.test(o.params))) { log(vid + ': skipped - request already has uBO/preview params'); return false; }
    const lever = LEVERS[leverIndex(vid)];
    for (const o of holders) { if (OWN.has(o.params)) { delete o.params; } }
    if (lever === 'none') { appliedVid = null; log(vid + ': no lever (fallback finished), Brave default behaviour'); return true; }
    const val = lever === 'eafg' ? 'eAFgAQ' : '8AUB';
    body.params = val;
    if (pr) { pr.params = val; }
    for (const pbc of ctxs) {
      pbc.params = val;
      if (pbc.contentPlaybackContext && typeof pbc.contentPlaybackContext === 'object') {
        pbc.contentPlaybackContext.lactMilliseconds = String(Date.now());
      }
    }
    if (lever === '8aub' && !body.playlistId && !(pr && pr.playlistId)) { client.clientScreen = 'CHANNEL'; }
    try { delete client.configInfo.appInstallData; } catch (e) { }
    remember(vid);
    if (appliedVid !== vid || appliedLever !== lever) { appliedAt = Date.now(); scheduleChecks(vid); }
    appliedVid = vid; appliedLever = lever;
    log(vid + ': lever ' + lever + ' (params ' + val + ')');
    return true;
  };

  const transform = (s) => {
    if (typeof s !== 'string' || s.length < 40 || s.charCodeAt(0) !== 123 || s.indexOf('"contentPlaybackContext"') === -1) { return s; }
    let body;
    try { body = nParse(s); } catch (e) { return s; }
    try { if (!edit(body)) { return s; } return nStringify(body); } catch (e) { return s; }
  };

  // Request bodies: JSON string -> TextEncoder.encode -> gzip (current web client), with string-body fallbacks
  const TE = window.TextEncoder && window.TextEncoder.prototype;
  if (TE && TE.encode) {
    TE.encode = new Proxy(TE.encode, {
      apply(target, thisArg, args) {
        if (args.length && typeof args[0] === 'string') { const n = transform(args[0]); if (n !== args[0]) { args = [n].concat(Array.prototype.slice.call(args, 1)); } }
        return Reflect.apply(target, thisArg, args);
      }
    });
  }
  const XS = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XS && XS.send) {
    XS.send = new Proxy(XS.send, {
      apply(target, thisArg, args) {
        if (args.length && typeof args[0] === 'string') { const n = transform(args[0]); if (n !== args[0]) { args = [n]; } }
        return Reflect.apply(target, thisArg, args);
      }
    });
  }
  const fixInit = (init) => {
    if (!init || typeof init !== 'object' || typeof init.body !== 'string') { return init; }
    const n = transform(init.body);
    return n === init.body ? init : Object.assign({}, init, { body: n });
  };
  window.Request = new Proxy(window.Request, {
    construct(target, args, newTarget) {
      if (args.length > 1) { args = [args[0], fixInit(args[1])].concat(Array.prototype.slice.call(args, 2)); }
      return Reflect.construct(target, args, newTarget);
    }
  });
  window.fetch = new Proxy(window.fetch, {
    apply(target, thisArg, args) {
      if (args.length > 1) { args = [args[0], fixInit(args[1])].concat(Array.prototype.slice.call(args, 2)); }
      return Reflect.apply(target, thisArg, args);
    }
  });

  // The ad-free context is the one YouTube uses for muted previews, so the server adds
  // playerConfig.audioConfig.muteOnStart. Drop that flag only for videos this script changed,
  // so the main player keeps the user's own volume/mute setting (hover previews stay muted).
  const unmute = (o) => {
    let changed = false;
    const list = Array.isArray(o) ? o.map(x => x && x.playerResponse) : [o && o.playerResponse ? o.playerResponse : o];
    for (const r of list) {
      const ac = r && r.playerConfig && r.playerConfig.audioConfig;
      const id = r && r.videoDetails && r.videoDetails.videoId;
      if (ac && ac.muteOnStart === true && id && leveredVids.has(id)) { delete ac.muteOnStart; changed = true; log(id + ': removed muteOnStart'); }
    }
    return changed;
  };
  JSON.parse = new Proxy(JSON.parse, {
    apply(target, thisArg, args) {
      const o = Reflect.apply(target, thisArg, args);
      if (leveredVids.size && o && typeof o === 'object') {
        try {
          if (Array.isArray(o) ? (o.length < 10 && o.some(x => x && x.playerResponse)) : (o.playerConfig || o.playerResponse)) { unmute(o); }
        } catch (e) { }
      }
      return o;
    }
  });
  const isPlayerUrl = (u) => typeof u === 'string' && /\/youtubei\/v1\/(player|get_watch)\b/.test(u);
  const RP = window.Response && window.Response.prototype;
  if (RP && RP.json && RP.text) {
    RP.json = new Proxy(RP.json, {
      apply(target, thisArg, args) {
        const p = Reflect.apply(target, thisArg, args);
        if (!leveredVids.size || !isPlayerUrl(thisArg && thisArg.url)) { return p; }
        return p.then(o => { try { unmute(o); } catch (e) { } return o; });
      }
    });
    RP.text = new Proxy(RP.text, {
      apply(target, thisArg, args) {
        const p = Reflect.apply(target, thisArg, args);
        if (!leveredVids.size || !isPlayerUrl(thisArg && thisArg.url)) { return p; }
        return p.then(s => {
          if (typeof s !== 'string' || s.indexOf('"muteOnStart":true') === -1) { return s; }
          try {
            const m = /^\)\]\}'\s*/.exec(s);
            const pre = m ? m[0] : '';
            const o = nParse(s.slice(pre.length));
            return unmute(o) ? pre + nStringify(o) : s;
          } catch (e) { return s; }
        });
      }
    });
  }

  // Health checks after a lever is applied. Each check belongs to one video: it does nothing unless
  // that video is still the one with a lever applied and the one in the player. Checks from a
  // previous video are cancelled.
  //  - healthy: the video is playing -> reset this lever's failure count, stop checking
  //  - error:   playabilityStatus is an error -> next lever for this video
  //  - stalled: still buffering before the first frame, in a visible tab, and either the
  //             "Experiencing interruptions?" snackbar is open or STALL_MS have passed -> the server
  //             still applied its ad penalty, so the lever did not help -> next lever for this video
  const SKIP = new Set(['OK', 'LOGIN_REQUIRED', 'CONTENT_CHECK_REQUIRED', 'AGE_CHECK_REQUIRED', 'AGE_VERIFICATION_REQUIRED', 'LIVE_STREAM_OFFLINE']);
  let checkTimers = [];
  const stopChecks = () => { for (const t of checkTimers) { nClearTimeout(t); } checkTimers = []; };
  const nextLever = (player, vid, why) => {
    const idx = leverIndex(vid);
    if (idx >= LEVERS.length - 1) { return; }
    const failed = LEVERS[idx];
    curIdx = idx + 1;
    sSet(KEY + vid, curIdx);
    const n = misses(failed) + 1;
    sSet(MISS + failed, n);
    log(vid + ': lever ' + failed + ' ' + why + ' -> retrying with ' + LEVERS[curIdx] + (n >= MISS_LIMIT ? ' (failed ' + n + 'x in a row: new videos start with the next lever this session)' : ''));
    appliedVid = null;
    stopChecks();
    let t = 0;
    try { t = Math.floor(player.getCurrentTime()) || 0; } catch (e) { }
    try { player.loadVideoById(vid, t); } catch (e) { }
  };
  const check = (want) => {
    if (!want || want !== appliedVid) { return; }
    const player = document.getElementById('movie_player');
    if (!player || typeof player.getPlayerResponse !== 'function') { return; }
    const vd = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    const vid = (vd && vd.video_id) || new URLSearchParams(location.search).get('v');
    if (vid !== want) { return; }
    const resp = player.getPlayerResponse();
    const status = resp && resp.playabilityStatus && resp.playabilityStatus.status;
    const errored = (status && !SKIP.has(status)) || (vd && vd.errorCode != null && !SKIP.has(status));
    if (errored) { nextLever(player, vid, 'got player error ' + (status || (vd && vd.errorCode))); return; }
    let state = null, t = 0;
    try { state = player.getPlayerState(); } catch (e) { }
    try { t = player.getCurrentTime() || 0; } catch (e) { }
    if (state === 1 && t > 0.2) {
      sSet(MISS + appliedLever, 0);
      log(vid + ': playing ' + (Date.now() - appliedAt) + ' ms after the request (lever ' + appliedLever + ')');
      stopChecks();
      return;
    }
    let ad = false;
    try { ad = !!(player.classList && player.classList.contains('ad-showing')); } catch (e) { }
    const visible = document.visibilityState === undefined || document.visibilityState === 'visible';
    if (state !== 3 || t >= 0.5 || ad || !visible) { return; }
    let snack = false;
    try { snack = !!document.querySelector('.ytSnackbarContainerOpened'); } catch (e) { }
    const waited = Date.now() - appliedAt;
    if (snack || waited >= STALL_MS) { nextLever(player, vid, snack ? 'did not help (snackbar shown)' : 'did not help (no first frame after ' + waited + ' ms)'); }
  };
  const scheduleChecks = (vid) => {
    stopChecks();
    checkTimers = [1500, 3000, 5000, 8000].map(ms => nSetTimeout(() => { try { check(vid); } catch (e) { } }, ms));
  };
  log('active on ' + location.pathname + ', first lever this session: ' + LEVERS[startIdx()]);
})();
