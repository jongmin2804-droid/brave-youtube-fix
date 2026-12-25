(() => {
  // brave-youtube-fix v1.4.7 - https://github.com/jongmin2804-droid/brave-youtube-fix
  // Debug log: run  localStorage.setItem('ytFixDebug', '1')  in the YouTube tab's console and reload.
  // Turn it off with  localStorage.removeItem('ytFixDebug').
  const VERSION = '1.4.7';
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
  // eAFgAQ -> 8AUB -> no change when the player reports an error, the server refuses the lever (the
  // player re-requests in a loop), or the lever no longer helps (snackbar, or no media data at all).
  // (Up to v1.2 the 8AUB step also set clientScreen CHANNEL; the server now answers that UNPLAYABLE.)
  // ---------------------------------------------------------------------------------------------
  if (location.hostname !== 'www.youtube.com' || location.pathname.startsWith('/tv')) { return; }
  const LEVERS = ['eafg', '8aub', 'none'];
  const OWN = new Set(['eAFgAQ', '8AUB']);
  const UBO = /^(YAHI|oAEB)/;
  // uBO's own fallback (quick-fixes, late 2026) marks the client userAgent ("; channel", "; eafg", ...)
  // after it saw a stall, then reloads the video itself. Such requests are left to uBO.
  const UBO_UA = /; (channel|yahi|adunit|inline|oaeb|eafg|yaf4)\b/;
  const nParse = JSON.parse;
  const nStringify = JSON.stringify;
  const nSetTimeout = window.setTimeout.bind(window);
  const nClearTimeout = window.clearTimeout.bind(window);
  // Runs fn when the page is next drawn, so only while the tab is really shown. Brave's background-play
  // scriptlets block visibilitychange on YouTube (one also reports every tab as visible), so neither can
  // be relied on to notice that a background tab was opened (v1.4.5).
  const nRaf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : (fn) => nSetTimeout(fn, 50);
  const KEY = 'ytEafgLever:';         // sessionStorage, per video: index into LEVERS after a fallback
  const MISS = 'ytFixMiss:';          // sessionStorage, per lever: failures in a row this session
  const MISS_LIMIT = 3;               // after this many failures in a row, start new videos one step later
  const PREMIUM_KEY = 'ytFixPremium:'; // localStorage, per account (hashed id): '1' Premium / '0' not
  const MAX_IDS = 30;                 // video states remembered (lever, checks, muteOnStart fix)
  const STALL_MS = 6000;              // no snackbar: no media data at all after this long = lever did not help
  const CHECK_MS = [1500, 3000, 5000, 6500, 9000];
  const LOOP_N = 4;                   // re-requests of one start with the same lever = the server refused it
  const NET_GRACE = 8000;             // a media/player request failed this recently = connection problem
  const NET_WAITS = 40;               // follow-up checks (3 s apart) while waiting for the connection
  const IDX = 'ytFixLeverIds';        // sessionStorage: video IDs that have a KEY entry, oldest first
  let store = null, lstore = null;
  try { store = window.sessionStorage; } catch (e) { }
  try { lstore = window.localStorage; } catch (e) { }
  try { if (lstore) { lstore.removeItem('ytFixPremium'); } } catch (e) { } // v1.1 key, not per account

  const sGet = (k) => { try { return store ? store.getItem(k) : null; } catch (e) { return null; } };
  const sSet = (k, v) => { try { if (store) { store.setItem(k, String(v)); } } catch (e) { } };
  const sDel = (k) => { try { if (store) { store.removeItem(k); } } catch (e) { } };
  // Per-video fallback choices in sessionStorage are bounded too: at most MAX_IDS videos (listed in
  // IDX, oldest first); older entries, and entries of videos dropped from memory, are deleted.
  const leverIds = () => { try { const a = nParse(sGet(IDX) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; } catch (e) { return []; } };
  const keepLever = (vid, idx) => {
    const ids = leverIds().filter(x => x !== vid);
    ids.push(vid);
    while (ids.length > MAX_IDS) { sDel(KEY + ids.shift()); }
    sSet(IDX, nStringify(ids));
    sSet(KEY + vid, idx);
  };
  const dropLever = (vid) => {
    if (sGet(KEY + vid) === null) { return; }
    sDel(KEY + vid);
    sSet(IDX, nStringify(leverIds().filter(x => x !== vid)));
  };
  const misses = (lever) => parseInt(sGet(MISS + lever), 10) || 0;
  // First lever to try for a new video: skip levers that failed MISS_LIMIT times in a row this session
  const startIdx = () => {
    let i = 0;
    while (i < LEVERS.length - 1 && misses(LEVERS[i]) >= MISS_LIMIT) { i++; }
    return i;
  };

  // Per-video state, so requests for other videos (prefetch, previews) never disturb a video that is
  // still starting: idx = lever index, lever = lever last applied ('' = none yet), at = when it was
  // applied, timers = pending health checks, levered = request was changed (muteOnStart fix applies).
  // Bounded: the least recently used video is dropped once more than MAX_IDS are remembered.
  const vids = new Map();
  const stopChecks = (s) => { for (const t of s.timers) { nClearTimeout(t); } s.timers = []; s.pending = 0; };
  const vidState = (vid) => {
    let s = vids.get(vid);
    if (s) {
      vids.delete(vid);
      // Requested earlier (prefetch) but never played: a lever given up since then is not tried again (v1.4.7)
      if (!s.ok) { s.idx = Math.max(s.idx, startIdx()); }
    }
    else {
      const saved = parseInt(sGet(KEY + vid), 10) || 0;
      s = { idx: Math.min(Math.max(saved, startIdx(), 0), LEVERS.length - 1), lever: '', at: 0, n: 0, req: 0, timers: [], pending: 0, netWaits: 0, netSeen: false, ok: false, hid: false, t0: null, oldSnack: '', levered: false };
    }
    vids.set(vid, s);
    while (vids.size > MAX_IDS) { const first = vids.keys().next().value; stopChecks(vids.get(first)); vids.delete(first); dropLever(first); }
    return s;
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

  // Shorts: ads are separate entries there, so Shorts start without the penalty and are left alone, and
  // their player (#shorts-player) is not the one the checks below look at (v1.4.7). The request names the
  // page it is for in currentUrl; the address bar still shows the previous page when a Short is clicked.
  // Requests the player makes itself have no currentUrl: those are for the page already open.
  const isShort = (ctxs) => {
    for (const c of ctxs) {
      const u = c.contentPlaybackContext && c.contentPlaybackContext.currentUrl;
      if (typeof u === 'string' && u) { return /^(https?:\/\/[^/]+)?\/shorts\//.test(u); }
    }
    return location.pathname.startsWith('/shorts/');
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
    // Checked first: uBO's yahi/oaeb steps also put uBO params in the request, and the checks must stop.
    // uBO's fallback is active: stop this script's checks for the video so the two never reload it
    // against each other. If uBO picked eAFgAQ itself, the muted-preview side effect is the same, so
    // the muteOnStart fix still applies.
    const um = typeof client.userAgent === 'string' ? client.userAgent.match(UBO_UA) : null;
    if (um) {
      const us = vidState(vid);
      stopChecks(us); us.lever = '';
      us.levered = holders.some(o => o.params === 'eAFgAQ');
      log(vid + ': skipped - uBO fallback active (' + um[1] + ')' + (us.levered ? ', muteOnStart fix kept' : ''));
      return false;
    }
    // Requests that already carry uBO's own params (or hover-preview params) anywhere - top level,
    // playerRequest or a playbackContext - are left exactly as they are.
    if (holders.some(o => typeof o.params === 'string' && UBO.test(o.params))) { log(vid + ': skipped - request already has uBO/preview params'); return false; }
    if (isShort(ctxs)) { log(vid + ': skipped - Shorts'); return false; }
    const s = vidState(vid);
    let lever = LEVERS[s.idx];
    // Loop guard: when the server refuses a lever (e.g. answers UNPLAYABLE), the player re-requests
    // right away, many times a second. Then this very request already gets the next lever. Only until the
    // start has played: repeated requests after that are not a refusal (fixed in v1.4.4), also when no
    // check has seen it playing yet (v1.4.6). (The web client encodes each body
    // twice in a row; requests within 50 ms of the last counted one count as one.)
    const now = Date.now(), again = now - (s.last || 0) < 50;
    if (!again) { s.last = now; }
    if (lever !== 'none' && !s.ok && s.lever === lever && now - s.at < 5000 && !again && !netDown(s.req) && !isPlaying(vid) && ++s.n >= LOOP_N) {
      failLever(vid, s, 'was refused (' + (s.n + 1) + ' requests for one start)');
      lever = LEVERS[s.idx];
    }
    let removed = false;
    for (const o of holders) { if (OWN.has(o.params)) { delete o.params; removed = true; } }
    if (lever === 'none') {
      s.lever = 'none'; s.levered = false; stopChecks(s);
      log(vid + ': no lever (fallback finished), Brave default behaviour');
      return removed;   // nothing removed = the request goes out exactly as YouTube made it
    }
    const val = lever === 'eafg' ? 'eAFgAQ' : '8AUB';
    body.params = val;
    if (pr) { pr.params = val; }
    // contentPlaybackContext.lactMilliseconds is left as the page set it. It is the time since the
    // user's last activity, not a timestamp: a huge value makes the server attach a youThereRenderer
    // ("Video paused. Continue watching?") that opens as soon as the video starts (fixed in v1.4.3).
    for (const pbc of ctxs) { pbc.params = val; }
    try { delete client.configInfo.appInstallData; } catch (e) { }
    s.levered = true;
    // New checks when the lever changed, or for a new playback of this video (no checks pending and
    // the last start is over 10 s ago); repeated requests of the same start do not restart them.
    if (s.lever !== lever || (!s.timers.length && Date.now() - s.at > 10000)) { s.lever = lever; s.at = Date.now(); s.req = s.at; s.n = 0; s.ok = false; s.hid = false; s.netWaits = 0; s.netSeen = false; s.oldSnack = snackText(); scheduleChecks(vid, s); }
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
  // Media requests (/videoplayback) still downloading, for the stall check: during YouTube's ad
  // penalty the media server answers at once with a tiny "back off" reply, while on a slow connection
  // a media request stays open as data trickles in. Resource Timing reports a request once its body
  // has fully arrived; only URLs and start times are kept, the data itself is never touched.
  const mediaOpen = new Map();
  try {
    new window.PerformanceObserver((list) => {
      if (!mediaOpen.size) { return; }
      for (const en of list.getEntries()) { mediaOpen.delete(en.name); }
    }).observe({ type: 'resource' });
  } catch (e) { }
  // Connection problems are not YouTube's penalty: under the penalty the servers still answer, so a
  // media or player request that FAILS (no answer at all) means the network is down. Only those two
  // kinds of request count - Shields blocks other YouTube requests (log_event, stats), and a blocked
  // request fails the same way. Aborted requests (seeking, switching videos) do not count either.
  let lastNetErr = 0;
  // since: only failures after this time count (the request of the start being judged), so a failure
  // left over from an earlier page or video does not hold up the next one.
  const netDown = (since) => {
    try { if (window.navigator && window.navigator.onLine === false) { return 'offline'; } } catch (e) { }
    if (lastNetErr && lastNetErr >= (since || 0) && Date.now() - lastNetErr < NET_GRACE) { return 'network error ' + (Date.now() - lastNetErr) + ' ms ago'; }
    return '';
  };
  const trackMedia = (input, p) => {
    try {
      const u = typeof input === 'string' ? input : (input && input.url);
      if (typeof u !== 'string') { return; }
      const media = u.indexOf('/videoplayback') !== -1;
      if (!media && !isPlayerUrl(u)) { return; }
      let url = '';
      if (media) {
        url = new URL(u, location.href).href;
        mediaOpen.set(url, Date.now());
        if (mediaOpen.size > 40) { mediaOpen.delete(mediaOpen.keys().next().value); }
      }
      if (p && typeof p.then === 'function') {
        p.then(null, (err) => {
          if (url) { mediaOpen.delete(url); }
          if (!(err && err.name === 'AbortError')) {
            lastNetErr = Date.now();
            let path = '';
            try { path = new URL(u, location.href).pathname; } catch (e) { }
            log('request failed: ' + path + ' (' + ((err && err.name) || typeof err) + ')');
          }
        });
      }
    } catch (e) { }
  };
  const mediaOpenMs = (since) => {
    let oldest = 0; const now = Date.now();
    for (const [u, t0] of mediaOpen) {
      if (now - t0 > 20000) { mediaOpen.delete(u); } else if (t0 >= (since || 0) && now - t0 > oldest) { oldest = now - t0; }
    }
    return oldest;
  };
  window.fetch = new Proxy(window.fetch, {
    apply(target, thisArg, args) {
      if (args.length > 1) { args = [args[0], fixInit(args[1])].concat(Array.prototype.slice.call(args, 2)); }
      const p = Reflect.apply(target, thisArg, args);
      trackMedia(args[0], p);
      return p;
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
      const st = id ? vids.get(id) : null;
      if (ac && ac.muteOnStart === true && st && st.levered) { delete ac.muteOnStart; changed = true; log(id + ': removed muteOnStart'); }
    }
    return changed;
  };
  JSON.parse = new Proxy(JSON.parse, {
    apply(target, thisArg, args) {
      const o = Reflect.apply(target, thisArg, args);
      if (vids.size && o && typeof o === 'object') {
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
        if (!vids.size || !isPlayerUrl(thisArg && thisArg.url)) { return p; }
        return p.then(o => { try { unmute(o); } catch (e) { } return o; });
      }
    });
    RP.text = new Proxy(RP.text, {
      apply(target, thisArg, args) {
        const p = Reflect.apply(target, thisArg, args);
        if (!vids.size || !isPlayerUrl(thisArg && thisArg.url)) { return p; }
        return p.then(s => {
          if (typeof s !== 'string' || !/"muteOnStart"\s*:\s*true/.test(s)) { return s; }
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

  // Health checks after a lever is applied (at CHECK_MS). Each video has its own checks; a check only
  // acts while its video is the one in the player, so requests for other videos (prefetch etc.)
  // neither cancel nor confuse it.
  //  - healthy: the video is playing -> reset this lever's failure count, stop checking
  //  - error:   playabilityStatus is an error -> next lever for this video
  //  - stalled: still buffering before the first frame (from 0 s or from a later start position:
  //             resumed, &t=60s, or reloaded by a fallback), in a visible tab, not paused, no ad, and
  //             either the "Experiencing interruptions?" snackbar is open, or STALL_MS have passed
  //             and NO media data is arriving at all (empty <video>.buffered, loaded fraction 0 and
  //             no media request downloading for over 1 s). During YouTube's ad penalty the server
  //             sends no media; on a merely slow network a media request stays open, so slow
  //             connections are not mistaken for a dead lever -> next lever for this video
  //  - network: while the connection is down (offline, or a media/player request failed in the last
  //             NET_GRACE ms) nothing is judged or counted; checking resumes when it is back
  const SKIP = new Set(['OK', 'LOGIN_REQUIRED', 'CONTENT_CHECK_REQUIRED', 'AGE_CHECK_REQUIRED', 'AGE_VERIFICATION_REQUIRED', 'LIVE_STREAM_OFFLINE']);
  // Snackbars: YouTube uses the same container for other messages too ("Saved to Watch later", ...).
  // A snackbar counts as the penalty when its text is the known "Experiencing interruptions?" message
  // (English / Korean), or - in any language - when no media data is arriving at the same time.
  // One that was already showing when the lever was applied (e.g. left over from the previous
  // attempt) does not count; a different or a new one does. If the container's class or layout
  // changes, no snackbar is seen and only the no-data rule below applies.
  const KNOWN_SNACK = /interruptions?\b|\uB04A\uAE40/i;
  function snackText() {
    try {
      const c = document.querySelector('.ytSnackbarContainerOpened');
      if (!c) { return ''; }
      const t = String(c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim();
      return t ? t.slice(0, 200) : '(snackbar)';
    } catch (e) { return ''; }
  }
  const mediaInfo = (player, t, since) => {
    let v = null, buf = 0, frac = 0;
    try { v = (player.querySelector && player.querySelector('video')) || document.querySelector('#movie_player video'); } catch (e) { }
    try { const b = v && v.buffered; if (b && b.length) { buf = Math.max(0, b.end(b.length - 1) - t); } } catch (e) { }
    try { frac = typeof player.getVideoLoadedFraction === 'function' ? (+player.getVideoLoadedFraction() || 0) : 0; } catch (e) { }
    const open = mediaOpenMs(since);   // requests left over from an earlier video do not count
    const data = buf > 0.05 || frac > 0;
    return { v, buf, frac, open, data, none: !data && open < 1000 };
  };
  const isPlaying = (vid) => {
    try {
      const p = document.getElementById('movie_player');
      return p.getVideoData().video_id === vid && p.getPlayerState() === 1 && p.getCurrentTime() > 0.2;
    } catch (e) { return false; }
  };
  const failLever = (vid, s, why) => {
    const failed = LEVERS[s.idx];
    s.idx = Math.min(s.idx + 1, LEVERS.length - 1);
    keepLever(vid, s.idx);
    const n = misses(failed) + 1;
    sSet(MISS + failed, n);
    log(vid + ': lever ' + failed + ' ' + why + ' -> retrying with ' + LEVERS[s.idx] + (n >= MISS_LIMIT ? ' (failed ' + n + 'x in a row: new videos start with the next lever this session)' : ''));
    s.lever = '';
    stopChecks(s);
  };
  const nextLever = (player, vid, s, why) => {
    if (s.idx >= LEVERS.length - 1) { return; }
    failLever(vid, s, why);
    let t = 0;
    try { t = Math.floor(player.getCurrentTime()) || 0; } catch (e) { }
    try { player.loadVideoById(vid, t); } catch (e) { }
  };
  const check = (want) => {
    const s = vids.get(want);
    if (!s || !s.lever || s.lever === 'none') { return; }
    const player = document.getElementById('movie_player');
    if (!player || typeof player.getPlayerResponse !== 'function') { return; }
    const vd = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    const vid = (vd && vd.video_id) || new URLSearchParams(location.search).get('v');
    if (vid !== want) { return; }
    let state = null, t = 0;
    try { state = player.getPlayerState(); } catch (e) { }
    try { t = player.getCurrentTime() || 0; } catch (e) { }
    // Start position (s.t0): a video resumed or opened at 60 s reports 60 before anything has loaded, so
    // the time alone does not show that it played. While nothing has arrived, the position is the start
    // position (it can still jump from 0 to 60). Data already there at the first check: start unknown,
    // judged by the time alone as before (v1.4.7).
    const m = mediaInfo(player, t, s.req), first = s.t0 === null;
    if (!m.data && (first || state !== 1)) { s.t0 = t; } else if (first) { s.t0 = 0; }
    if (state === 1 && t > 0.2 && (m.data || t > s.t0 + 0.2)) {
      sSet(MISS + s.lever, 0);
      log(vid + ': playing ' + (Date.now() - s.at) + ' ms after the request (lever ' + s.lever + ')');
      s.ok = true;
      stopChecks(s);
      return;
    }
    // Connection down: nothing is judged or counted. The start is re-timed from now, and checks go on
    // every 3 s until the connection is back (the 'online' event also restarts them).
    const net = netDown(s.req);
    if (net) {
      s.netSeen = true;
      s.at = Date.now(); s.oldSnack = snackText();
      log(vid + ': ' + net + ' - connection problem, not counted as a failure; waiting');
      more(vid, s);
      return;
    }
    const resp = player.getPlayerResponse();
    const status = resp && resp.playabilityStatus && resp.playabilityStatus.status;
    const errored = (status && !SKIP.has(status)) || (vd && vd.errorCode != null && !SKIP.has(status));
    if (errored) { nextLever(player, vid, s, 'got player error ' + (status || (vd && vd.errorCode))); return; }
    let ad = false;
    try { ad = !!(player.classList && player.classList.contains('ad-showing')); } catch (e) { }
    const visible = document.visibilityState === undefined || document.visibilityState === 'visible';
    if (!visible && !s.hid) { s.hid = true; nRaf(tabShown); }
    // Shown a moment ago, first frame not drawn yet: start over instead of judging too early (v1.4.6)
    if (visible && s.hid) { recheck(vid, s, 'tab is visible'); return; }
    // A start at a later position waits for its data as "unstarted" (-1), not as "buffering" (3). A tab
    // where the browser blocks autoplay is -1 too, but its <video> is paused: nothing to fix there (v1.4.7).
    const starting = state === 3 || (state === -1 && !!m.v && !m.v.paused);
    if (!starting || t >= s.t0 + 0.5 || ad || !visible) { more(vid, s); return; }
    const sn = snackText();
    if (!sn) { s.oldSnack = ''; }
    if (sn && sn !== s.oldSnack) {
      if (KNOWN_SNACK.test(sn)) { nextLever(player, vid, s, 'did not help (snackbar shown)'); return; }
      if (m.none) { nextLever(player, vid, s, 'did not help (snackbar shown, no media data)'); return; }
      log(vid + ': other snackbar while media is arriving - ignored');
      s.oldSnack = sn;
    }
    const waited = Date.now() - s.at;
    if (waited < STALL_MS) { more(vid, s); return; }
    if (m.none) { nextLever(player, vid, s, 'did not help (no media data after ' + waited + ' ms)'); }
    else { log(vid + ': slow start (' + waited + ' ms), media is arriving (buffered ' + m.buf.toFixed(1) + ' s, loaded ' + m.frac.toFixed(3) + ', media request open ' + m.open + ' ms) - waiting'); more(vid, s); }
  };
  // Checks for one start: CHECK_MS, plus (only after a connection problem during this start) single
  // follow-up checks 3 s apart until the video plays or a decision is made, at most NET_WAITS.
  // netSeen remembers the problem even when it was over before the last scheduled check: the start was
  // re-timed then, so that check is too early to judge, and without follow-ups nothing would (v1.4.4).
  const addCheck = (vid, s, ms) => {
    s.pending += 1;
    s.timers.push(nSetTimeout(() => {
      s.pending -= 1;
      try { check(vid); } catch (e) { }
      if (s.pending <= 0) { s.pending = 0; s.timers = []; }
    }, ms));
  };
  function more(vid, s) {
    if (s.pending > 0 || s.netWaits >= NET_WAITS) { return; }   // a later check is still due, or limit
    if (!s.netSeen && !netDown(s.req)) { return; }                   // only after a connection problem
    s.netWaits += 1;
    addCheck(vid, s, 3000);
  }
  const scheduleChecks = (vid, s) => {
    stopChecks(s);
    s.t0 = null;
    for (const ms of CHECK_MS) { addCheck(vid, s, ms); }
  };
  // Start the checks of the video in the player over, timed from now (pending checks are cancelled).
  const recheck = (vid, s, why) => {
    log(vid + ': ' + why + ' - checking again');
    s.at = Date.now(); s.oldSnack = snackText(); s.n = 0; s.netWaits = 0; s.netSeen = false; s.hid = false;
    scheduleChecks(vid, s);
  };
  // Connection back: re-check the video that is still starting, timed from now.
  try {
    window.addEventListener('online', () => {
      lastNetErr = 0;
      const p = document.getElementById('movie_player');
      let v = null;
      try { v = p && typeof p.getVideoData === 'function' ? p.getVideoData().video_id : null; } catch (e) { }
      const s = v ? vids.get(v) : null;
      if (!s || !s.lever || s.lever === 'none' || s.ok) { return; }
      recheck(v, s, 'connection is back');
    });
  } catch (e) { }
  // Tab shown again: a video opened in a background tab does not start loading until the tab is
  // visible, so its checks ran out or are about to: a check due right after the tab is shown would
  // judge a load that has only just begun. Re-check it, timed from now, cancelling the pending checks
  // (only when a check saw the tab hidden during this start and the video has not played yet; v1.4.4).
  function tabShown() {
    try {
      const p = document.getElementById('movie_player');
      let v = null;
      try { v = p && typeof p.getVideoData === 'function' ? p.getVideoData().video_id : null; } catch (e) { }
      const s = v ? vids.get(v) : null;
      if (!s || !s.lever || s.lever === 'none' || s.ok || !s.hid) { return; }
      recheck(v, s, 'tab is visible');
    } catch (e) { }
  }
  try { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tabShown(); } }); } catch (e) { }
  // Watch page opened directly (new tab, link from another site, reload): the first player response is
  // part of the page itself (ytInitialPlayerResponse), so there is no request to change. When ads were
  // assigned in it, ask the player to load the video again as soon as it is ready; that request gets
  // the lever like any other. A page response without ads is left alone: it starts normally (v1.4.5).
  let direct = null;                  // { vid, start, seen, waited } while such a page waits for its player
  const DIRECT_WAIT = 30000;          // ms to wait for the player; time in the background does not count
  const tryDirect = () => {           // runs once per drawn frame: never in a background tab
    const d = direct;
    if (!d) { return; }
    const stop = (why) => { direct = null; log(d.vid + ': opened directly, ' + why); };
    const now = Date.now();
    d.waited += Math.min(Math.max(now - d.seen, 0), 1000);   // a longer gap = the tab was not drawn
    d.seen = now;
    const again = () => { if (d.waited > DIRECT_WAIT) { stop('player not ready, left alone'); } else { nextFrame(); } };
    if (location.pathname !== '/watch' || new URLSearchParams(location.search).get('v') !== d.vid) { stop('page changed, left alone'); return; }
    if (vids.has(d.vid)) { stop('already requested again'); return; }
    const p = document.getElementById('movie_player');
    const vd = p && typeof p.loadVideoById === 'function' && typeof p.getVideoData === 'function' ? p.getVideoData() : null;
    if (!vd || vd.video_id !== d.vid) { again(); return; }
    const prem = premiumStatus();
    if (prem) { stop('Premium account, left alone'); return; }
    if (prem === null) { again(); return; }
    const saved = parseInt(sGet(KEY + d.vid), 10) || 0;
    if (LEVERS[Math.min(Math.max(saved, startIdx()), LEVERS.length - 1)] === 'none') { stop('no lever left, left alone'); return; }
    let t = 0, state = null;
    try { t = p.getCurrentTime() || 0; } catch (e) { }
    try { state = p.getPlayerState(); } catch (e) { }
    // Already playing, or its data arrived while the tab was in the background: nothing to gain
    if (state === 1 || t > d.start + 0.2 || mediaInfo(p, t, 0).buf > 0.05) { stop('already loaded, left alone'); return; }
    stop('ads assigned in the page -> loading again with the lever');
    if (d.start > 0) { p.loadVideoById(d.vid, d.start); } else { p.loadVideoById(d.vid); }
  };
  const nextFrame = () => { nRaf(() => { try { tryDirect(); } catch (e) { direct = null; } }); };
  const filled = (x) => Array.isArray(x) ? x.length > 0 : !!x;
  const seenInitial = (r) => {
    if (!r || typeof r !== 'object' || location.pathname !== '/watch') { return; }
    if (!filled(r.adSlots) && !filled(r.playerAds)) { return; }
    const vid = r.videoDetails && r.videoDetails.videoId;
    if (!vid || !r.playabilityStatus || r.playabilityStatus.status !== 'OK') { return; }
    const sc = r.playerConfig && r.playerConfig.playbackStartConfig;
    direct = { vid, start: (sc && +sc.startSeconds) || 0, seen: Date.now(), waited: 0 };
    nextFrame();
  };
  // Brave's lists (uBO) trap the same property to hide the ad entries. Any earlier trap is kept and
  // called, this one stays configurable so a later one can wrap it, and the value is never changed.
  try {
    const IPR = 'ytInitialPlayerResponse';
    const pd = Object.getOwnPropertyDescriptor(window, IPR);
    let val = pd && !pd.get ? pd.value : undefined;
    if (!pd || pd.configurable) {
      Object.defineProperty(window, IPR, {
        configurable: true, enumerable: true,
        get() { return pd && pd.get ? pd.get.call(window) : val; },
        set(v) {
          try { seenInitial(v); } catch (e) { }
          if (pd && pd.set) { pd.set.call(window, v); } else { val = v; }
        }
      });
    }
  } catch (e) { }
  log('active on ' + location.pathname + ', first lever this session: ' + LEVERS[startIdx()]);
})();
