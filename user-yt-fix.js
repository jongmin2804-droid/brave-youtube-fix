(() => {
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
    try {
      const last = nSetTimeout.call(W, () => { }, 0);
      for (let i = Math.max(1, last - 5000); i <= last; i++) { nClearTimeout.call(W, i); }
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
  // SABR's start-up penalty and the "experiencing interruptions?" snackbar). Falls back
  // 8AUB+CHANNEL -> none per video if the player reports an error with a lever applied.
  // ---------------------------------------------------------------------------------------------
  if (location.hostname !== 'www.youtube.com' || location.pathname.startsWith('/tv')) { return; }
  const LEVERS = ['eafg', '8aub', 'none'];
  const OWN = new Set(['eAFgAQ', '8AUB']);
  const UBO = /^(YAHI|oAEB)/;
  const nParse = JSON.parse;
  const nStringify = JSON.stringify;
  const nSetTimeout = window.setTimeout.bind(window);
  const KEY = 'ytEafgLever:';
  let store = null;
  try { store = window.sessionStorage; } catch (e) { }
  let curVid = null, curIdx = 0, appliedVid = null, appliedLever = '';
  const leveredVids = new Set();

  const leverIndex = (vid) => {
    if (vid !== curVid) {
      curVid = vid;
      let saved = 0;
      try { saved = parseInt(store && store.getItem(KEY + vid), 10) || 0; } catch (e) { }
      curIdx = Math.min(Math.max(saved, 0), LEVERS.length - 1);
    }
    return curIdx;
  };
  const isPremium = () => {
    try { return window.ytInitialData.topbar.desktopTopbarRenderer.logo.topbarLogoRenderer.iconImage.iconType === 'YOUTUBE_PREMIUM_LOGO'; } catch (e) { return false; }
  };

  const edit = (body) => {
    const client = body && body.context && body.context.client;
    if (!client || client.clientName !== 'WEB') { return false; }
    const pr = body.playerRequest && typeof body.playerRequest === 'object' ? body.playerRequest : null;
    const vid = body.videoId || (pr && pr.videoId);
    if (!vid || isPremium()) { return false; }
    const lever = LEVERS[leverIndex(vid)];
    const ctxs = [body.playbackContext, pr && pr.playbackContext].filter(o => o && typeof o === 'object');
    for (const o of [body, pr].concat(ctxs)) { if (o && OWN.has(o.params)) { delete o.params; } }
    if (lever === 'none') { appliedVid = null; return true; }
    if (typeof body.params === 'string' && UBO.test(body.params)) { return true; }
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
    leveredVids.add(vid);
    if (appliedVid !== vid || appliedLever !== lever) { scheduleChecks(); }
    appliedVid = vid; appliedLever = lever;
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
      if (ac && ac.muteOnStart === true && id && leveredVids.has(id)) { delete ac.muteOnStart; changed = true; }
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

  // Fallback: if the player errors while a lever is applied, try the next lever for this video
  const SKIP = new Set(['OK', 'LOGIN_REQUIRED', 'CONTENT_CHECK_REQUIRED', 'AGE_CHECK_REQUIRED', 'AGE_VERIFICATION_REQUIRED', 'LIVE_STREAM_OFFLINE']);
  const check = () => {
    const player = document.getElementById('movie_player');
    if (!player || typeof player.getPlayerResponse !== 'function' || !appliedVid) { return; }
    const vd = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    const vid = (vd && vd.video_id) || new URLSearchParams(location.search).get('v');
    if (vid !== appliedVid) { return; }
    const resp = player.getPlayerResponse();
    const status = resp && resp.playabilityStatus && resp.playabilityStatus.status;
    const errored = (status && !SKIP.has(status)) || (vd && vd.errorCode != null && !SKIP.has(status));
    if (!errored) { return; }
    const idx = leverIndex(vid);
    if (idx >= LEVERS.length - 1) { return; }
    curIdx = idx + 1;
    try { if (store) { store.setItem(KEY + vid, String(curIdx)); } } catch (e) { }
    appliedVid = null;
    let t = 0;
    try { t = Math.floor(player.getCurrentTime()) || 0; } catch (e) { }
    try { player.loadVideoById(vid, t); } catch (e) { }
  };
  const scheduleChecks = () => { for (const ms of [1500, 3000, 5000, 8000]) { nSetTimeout(() => { try { check(); } catch (e) { } }, ms); } };
})();
