// Unit tests for user-yt-fix.js. No dependencies. Run from the repository root:
//   node tests/unit.test.mjs                  tests ./user-yt-fix.js
//   node tests/unit.test.mjs --all            also lists the tests that passed
//   node tests/unit.test.mjs path/to/old.js   tests another version of the script
// (deno run --allow-read tests/unit.test.mjs works too.)
//
// The script runs against a mock page: a virtual clock, timers and animation frames that only fire
// when a test says so, and a fake player that records loadVideoById calls. Nothing is sent to
// YouTube, so these tests check the script's decisions, not whether a real video plays.
import { readFileSync } from 'node:fs';
import process from 'node:process';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--')) || new URL('../user-yt-fix.js', import.meta.url);

const main = async () => {
  const SRC = readFileSync(file, 'utf8');
  const VER = (SRC.match(/const VERSION = '([\d.]+)'/) || [])[1];
  const HEAD = (SRC.match(/\/\/ brave-youtube-fix v([\d.]+) /) || [])[1];
  if (!VER || VER !== HEAD) { throw new Error('version in the first comment (' + HEAD + ') and VERSION (' + VER + ') differ'); }
  const run = new Function('window', 'location', 'document', 'JSON', SRC);
  const results = [];
  const ok = (name, cond, info) => results.push((cond ? 'PASS ' : 'FAIL ') + name + (info ? ' :: ' + info : ''));
  const realNow = Date.now; let clock = 1e12; Date.now = () => clock;
  const realInfo = console.info; let infoLines = []; console.info = (m) => { infoLines.push(String(m)); };

  const mkStore = (init) => { const m = Object.assign({}, init || {}); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _m: m }; };
  const env = (opt) => {
    opt = opt || {};
    const timers = []; const cleared = []; const obs = []; const lis = {}; const rafs = [];
    const w = {
      TextEncoder: class { encode(s) { return s; } },
      XMLHttpRequest: class { send() { } },
      Request: function () { }, fetch: function (u) { return opt.fetchFail ? opt.fetchFail(u) : Promise.resolve(); },
      Response: class { constructor(url, body) { this.url = url; this._b = body; } json() { return Promise.resolve(JSON.parse(this._b)); } text() { return Promise.resolve(this._b); } },
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimeout: (id) => { cleared.push(id); },
      requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
      sessionStorage: opt.ss || mkStore(), localStorage: opt.lsStore || mkStore(opt.ls),
      ytInitialData: opt.yid,
      PerformanceObserver: class { constructor(cb) { obs.push(cb); } observe() { } },
      navigator: opt.nav || { onLine: true },
      addEventListener: (type, fn) => { (lis[type] = lis[type] || []).push(fn); },
    };
    if (opt.cfg) { w.ytcfg = { get: k => opt.cfg[k] }; }
    w.top = w; if (opt.pre) { opt.pre(w); }
    const doc = {
      getElementById: id => (id === 'movie_player' ? opt.player || null : null),
      querySelector: sel => { if (opt.qsThrows) { throw new Error('dom'); } if (sel === '.ytSnackbarContainerOpened') { const v = opt.snack && opt.snack(); return v ? (typeof v === 'string' ? { innerText: v } : {}) : null; } return opt.logoEl || null; },
      get visibilityState() { return opt.hidden ? 'hidden' : 'visible'; },
      addEventListener: (type, fn) => { (lis['doc:' + type] = lis['doc:' + type] || []).push(fn); },
    };
    const J = { parse: JSON.parse, stringify: JSON.stringify };
    run(w, { hostname: 'www.youtube.com', pathname: opt.path || '/watch', search: opt.search || '' }, doc, J);
    return { w, timers, cleared, J, obs, lis, rafs };
  };
  const A = { LOGGED_IN: true, DATASYNC_ID: 'accountA||' }, B = { LOGGED_IN: true, DATASYNC_ID: 'accountB||' };
  const logo = (icon, tip) => ({ topbar: { desktopTopbarRenderer: { logo: { topbarLogoRenderer: Object.assign(icon ? { iconImage: { iconType: icon } } : {}, { tooltipText: { runs: [{ text: tip || 'YouTube Home' }] } }) } } } });
  const req = (vid, extra) => {
    const b = { context: { client: { clientName: 'WEB', clientVersion: '2.x' } }, videoId: vid, playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } } };
    if (extra) { extra(b); }
    return JSON.stringify(b);
  };
  const send = (e, s) => new e.w.TextEncoder().encode(s);
  // the page's own fetch call; a simulated network error is expected here, so it is caught
  const get = (e, u, o) => { e.w.fetch(u, o).catch(() => { }); };
  const P = (s) => JSON.parse(s);
  const premKeys = (st) => Object.keys(st._m).filter(k => k.indexOf('ytFixPremium:') === 0);
  const vidN = (i) => ('V' + String(i).padStart(10, '0'));
  const MU = (n) => 'https://rr1---sn-test.googlevideo.com/videoplayback?rn=' + n;
  const done = (e, url) => e.obs.forEach(cb => cb({ getEntries: () => [{ name: url }] }));
  const at = (e, ms) => e.timers.filter(t => t.ms === ms);   // checks scheduled at this delay
  const fire = (x) => { if (x) { x.fn(); } };   // a check that does not exist (older versions) is skipped

  // --- levers, uBO params ---
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const o = P(send(e, req('AAAAAAAAAAA')));
    ok('T1 normal account gets lever', o.params === 'eAFgAQ' && o.playbackContext.params === 'eAFgAQ'); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const s = req('BBBBBBBBBBB', b => { b.playerRequest = { videoId: 'BBBBBBBBBBB', params: 'YAHIAQ%3D%3D', playbackContext: {} }; });
    ok('T2 nested uBO params in playerRequest untouched', send(e, s) === s); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const s = req('CCCCCCCCCCC', b => { b.playbackContext.params = 'oAEBogYBLg'; });
    ok('T3 uBO params in playbackContext untouched', send(e, s) === s); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const s = req('CCCCCCCCCCD', b => { b.params = 'YAHIAQ'; });
    ok('T3b top-level uBO params untouched', send(e, s) === s); }

  // --- Premium detection, per-account cache ---
  { const e = env({ cfg: A, yid: logo('YOUTUBE_PREMIUM_LOGO', 'YouTube Premium Home') }); const s = req('DDDDDDDDDDD');
    ok('T4 premium (icon) untouched', send(e, s) === s); const k = premKeys(e.w.localStorage); ok('T4b premium cached under a per-account key', k.length === 1 && e.w.localStorage._m[k[0]] === '1', k.join(',')); }
  { const e = env({ cfg: A }); const s = req('EEEEEEEEEEE');
    ok('T5 unknown status untouched', send(e, s) === s); ok('T5b nothing cached', premKeys(e.w.localStorage).length === 0); }
  {
    const shared = mkStore();
    send(env({ cfg: A, yid: logo('YOUTUBE_LOGO'), lsStore: shared }), req('FFFFFFFFFF0'));
    send(env({ cfg: B, yid: logo('YOUTUBE_PREMIUM_LOGO'), lsStore: shared }), req('FFFFFFFFFF1'));
    ok('T6 two accounts get two cache entries', premKeys(shared).length === 2);
    const oA = P(send(env({ cfg: A, lsStore: shared }), req('FFFFFFFFFFF')));
    ok('T6b account A (doodle day) uses its own cache -> lever', oA.params === 'eAFgAQ');
    const sB = req('FFFFFFFFFFG'); ok('T6c account B (doodle day) uses its own cache -> untouched', send(env({ cfg: B, lsStore: shared }), sB) === sB);
    const sC = req('FFFFFFFFFFH'); ok('T6d account C has no cache -> untouched', send(env({ cfg: { LOGGED_IN: true, DATASYNC_ID: 'accountC||' }, lsStore: shared }), sC) === sC);
    const sN = req('FFFFFFFFFFI'); ok('T6e no account id readable -> untouched', send(env({ lsStore: shared }), sN) === sN);
  }
  { const e = env({ cfg: { LOGGED_IN: false } }); const o = P(send(e, req('GGGGGGGGGG0')));
    ok('T6f signed out gets lever without logo', o.params === 'eAFgAQ' && premKeys(e.w.localStorage).length === 0); }
  { const e = env({ cfg: A, ls: { ytFixPremium: '0' } }); const s = req('GGGGGGGGGG1');
    ok('T6g old v1.1 shared key ignored and removed', send(e, s) === s && !('ytFixPremium' in e.w.localStorage._m)); }
  { const e = env({ cfg: A, yid: logo(null, 'YouTube Premium Home') }); const s = req('GGGGGGGGGGG'); ok('T7 doodle + premium tooltip untouched', send(e, s) === s); }
  { const e = env({ cfg: A, yid: logo(null, 'Happy holidays') }); const s = req('GGGGGGGGGGH'); ok('T7b doodle, no cache -> untouched', send(e, s) === s); }

  // --- player mock ---
  // a real player that is playing has loaded data, so the mock reports some unless a test sets frac itself
  const mkPlayer = (st) => ({
    getPlayerResponse: () => ({ playabilityStatus: { status: st.status || 'OK' } }), getVideoData: () => ({ video_id: st.cur }),
    getCurrentTime: () => st.t, getPlayerState: () => st.state, getVideoLoadedFraction: () => (st.frac !== undefined ? st.frac : (st.state === 1 && st.t > 0 ? 0.05 : 0)),
    classList: { contains: c => c === 'ad-showing' && !!st.ad },
    querySelector: sel => (sel === 'video' && !st.noVideo ? { paused: !!st.paused, buffered: { length: st.bufEnd ? 1 : 0, end: () => st.bufEnd } } : null),
    loadVideoById: (v) => st.loads.push(v),
  });
  const pEnv = (o) => {
    const st = Object.assign({ state: 3, t: 0, cur: o.vid, loads: [], snack: false, hidden: false }, o.st || {});
    const e = env(Object.assign({ cfg: A, yid: logo('YOUTUBE_LOGO'), player: mkPlayer(st), snack: () => st.snack, ss: o.ss, get hidden() { return st.hidden; } }, o.env || {}));
    return { e, st };
  };

  // --- 1-1 per-video state: other requests do not disturb a starting video ---
  {
    const { e, st } = pEnv({ vid: 'AAAAAAAAAA1', st: { status: 'ERROR' } });
    send(e, req('AAAAAAAAAA1'));                 // A starts (player shows A)
    send(e, req('BBBBBBBBBB1'));                 // a request for B arrives (prefetch) while A is starting
    ok('T8 B request does not cancel A checks', e.cleared.length === 0 && e.timers.length === 10, 'cleared=' + e.cleared.length + ' timers=' + e.timers.length);
    e.timers[0].fn();                             // A's first check: A errored -> fallback for A
    ok('T8b A still falls back after the B request', st.loads.length === 1 && st.loads[0] === 'AAAAAAAAAA1', st.loads.join(','));
    e.timers[5].fn();                             // B's first check while the player shows A
    ok('T8c B check does nothing while the player shows A', st.loads.length === 1 && !('ytEafgLever:BBBBBBBBBB1' in e.w.sessionStorage._m));
    ok('T8d fallback lever saved for A only', e.w.sessionStorage._m['ytEafgLever:AAAAAAAAAA1'] === '1');
    const o = P(send(e, req('AAAAAAAAAA1'))); ok('T8e A retried with 8AUB', o.params === '8AUB' && o.context.client.clientScreen !== 'CHANNEL');
    const ob = P(send(e, req('BBBBBBBBBB1'))); ok('T8f B keeps its own lever (eAFgAQ)', ob.params === 'eAFgAQ');
  }
  { // repeated requests of the same start do not restart the checks; a new playback >10 s later does
    const { e } = pEnv({ vid: 'RRRRRRRRRRR', st: { state: 1, t: 1 } });
    send(e, req('RRRRRRRRRRR')); send(e, req('RRRRRRRRRRR'));
    ok('T15 duplicate request of the same start: one set of checks', e.timers.length === 5);
    e.timers[0].fn();                             // healthy -> checks stopped
    clock += 11000; send(e, req('RRRRRRRRRRR'));
    ok('T15b new playback later gets new checks', e.timers.length === 10);
  }

  { // loop guard: the server refuses a lever and the player re-requests many times a second
    const { e, st } = pEnv({ vid: 'LOOPLOOPLO1' }); const ps = [];
    for (let i = 0; i < 5; i++) { clock += 120; ps.push(P(send(e, req('LOOPLOOPLO1'))).params); }
    ok('T16 loop guard: 5th request of one start gets the next lever', ps.slice(0, 4).every(p => p === 'eAFgAQ') && ps[4] === '8AUB', ps.join(','));
    ok('T16b loop guard does not reload the player', st.loads.length === 0 && e.w.sessionStorage._m['ytFixMiss:eafg'] === '1');
    for (let i = 0; i < 5; i++) { clock += 120; ps.push(P(send(e, req('LOOPLOOPLO1'))).params); }
    ok('T16c 8aub refused too -> request left to Brave (no params)', ps[7] === '8AUB' && ps[8] === undefined && ps[9] === undefined && st.loads.length === 0, ps.join(','));
    const { e: e2 } = pEnv({ vid: 'LOOPLOOPLO2' }); const qs = [];
    for (let i = 0; i < 3; i++) { qs.push(P(send(e2, req('LOOPLOOPLO2'))).params); }
    clock += 6000; for (let i = 0; i < 3; i++) { qs.push(P(send(e2, req('LOOPLOOPLO2'))).params); }
    const { e: e3 } = pEnv({ vid: 'LOOPLOOPLO3' }); const rs = [];
    for (let i = 0; i < 4; i++) { clock += 120; rs.push(P(send(e3, req('LOOPLOOPLO3'))).params); rs.push(P(send(e3, req('LOOPLOOPLO3'))).params); }
    ok('T16e double-encoded bodies (same ms) count once', rs.every(p => p === 'eAFgAQ'), rs.join(','));
    ok('T16d a few requests per start, spread out -> no loop guard', qs.every(p => p === 'eAFgAQ'), qs.join(',')); }

  // --- 1-2 stall detection: snackbar, or no media data at all ---
  { const { e, st } = pEnv({ vid: 'SSSSSSSSSS1' }); send(e, req('SSSSSSSSSS1')); st.snack = true; clock += 1500; at(e, 1500)[0].fn();
    ok('T12 snackbar while stalled -> next lever at once', st.loads.length === 1 && e.w.sessionStorage._m['ytFixMiss:eafg'] === '1');
    ok('T12a remaining checks cancelled after fallback', [2, 3, 4, 5].every(id => e.cleared.indexOf(id) !== -1)); }
  { // the snackbar from the failed eafg attempt is still open when the 8aub retry starts
    const { e, st } = pEnv({ vid: 'STALESTALE1' }); send(e, req('STALESTALE1')); st.snack = true; clock += 1500; at(e, 1500)[0].fn();
    const o = P(send(e, req('STALESTALE1')));      // reload after fallback -> 8AUB, snackbar still open
    clock += 1500; at(e, 1500)[1].fn(); fire(at(e, 3000)[1]);
    ok('T12x stale snackbar from the previous lever is ignored', o.params === '8AUB' && st.loads.length === 1, st.loads.length);
    st.snack = false; clock += 2000; at(e, 5000)[1].fn();   // it closes ...
    st.snack = true; clock += 1500; at(e, 6500)[1].fn();    // ... and a new one opens -> counts
    ok('T12y a new snackbar after the old one closed counts', st.loads.length === 2 && e.w.sessionStorage._m['ytFixMiss:8aub'] === '1', st.loads.length); }
  { const { e, st } = pEnv({ vid: 'STALESTALE2' }); send(e, req('STALESTALE2')); st.snack = true; clock += 1500; at(e, 1500)[0].fn();
    send(e, req('STALESTALE2')); clock += 6500; at(e, 6500)[1].fn();   // snackbar never closes, still no media data
    ok('T12z stale snackbar + no media data after 6 s -> next lever', st.loads.length === 2); }
  { const { e, st } = pEnv({ vid: 'SSSSSSSSSS2' }); send(e, req('SSSSSSSSSS2')); clock += 5000; at(e, 5000)[0].fn();
    const early = st.loads.length; clock += 1500; at(e, 6500)[0].fn();
    ok('T12b no snackbar, no data: waits until 6 s, then next lever', early === 0 && st.loads.length === 1, early + '/' + st.loads.length); }
  { infoLines = []; const ss = mkStore(); const { e, st } = pEnv({ vid: 'SLOWSLOWSL1', ss, st: { bufEnd: 0.8 } }); send(e, req('SLOWSLOWSL1')); clock += 9000; at(e, 6500)[0].fn(); at(e, 9000)[0].fn();
    ok('T12s slow network (some media buffered) -> no fallback', st.loads.length === 0 && !ss._m['ytFixMiss:eafg']); }
  { const { e, st } = pEnv({ vid: 'SLOWSLOWSL2', st: { frac: 0.002 } }); send(e, req('SLOWSLOWSL2')); clock += 9000; at(e, 6500)[0].fn();
    ok('T12t slow network (loaded fraction > 0) -> no fallback', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'SLOWSLOWSL3' }); send(e, req('SLOWSLOWSL3')); clock += 3500; get(e, MU(1), { method: 'POST' }); clock += 3000; at(e, 6500)[0].fn();
    ok('T12m slow network (media request open 3 s, nothing buffered yet) -> no fallback', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'PENALTYPEN1' }); send(e, req('PENALTYPEN1')); clock += 2000; get(e, MU(2), {}); clock += 100; done(e, MU(2)); clock += 4400; at(e, 6500)[0].fn();
    ok('T12n penalty (media replies finish at once, no data) -> next lever', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'PENALTYPEN2' }); get(e, MU(3), {}); clock += 25000; send(e, req('PENALTYPEN2')); clock += 6500; at(e, 6500)[0].fn();
    ok('T12o a media request left open over 20 s is ignored', st.loads.length === 1); }
  // --- v1.4 P0: connection problems are not the penalty ---
  const tick = async () => { for (let i = 0; i < 5; i++) { await Promise.resolve(); } };
  { const nav = { onLine: false }; const ss = mkStore(); const { e, st } = pEnv({ vid: 'OFFLINEOFF1', ss, env: { nav } }); send(e, req('OFFLINEOFF1'));
    st.snack = 'Experiencing interruptions?';
    for (const ms of [1500, 3000, 5000, 6500, 9000]) { clock += 1600; at(e, ms)[0].fn(); }
    ok('N1 offline: no fallback, nothing counted', st.loads.length === 0 && !ss._m['ytFixMiss:eafg'] && !ss._m['ytEafgLever:OFFLINEOFF1']);
    ok('N1b offline: follow-up check every 3 s after the last scheduled one', at(e, 3000).length === 2, String(at(e, 3000).length));
    fire(at(e, 3000)[1]); ok('N1c still offline: keeps waiting (next follow-up)', at(e, 3000).length === 3 && st.loads.length === 0);
    nav.onLine = true; st.snack = false; const before = e.timers.length; e.lis.online.forEach(f => f());
    ok('N2 back online: checks restart for the starting video', e.timers.length === before + 5);
    clock += 6500; e.timers.slice(before).filter(x => x.ms === 6500)[0].fn();
    ok('N2b online, still no media after 6 s -> now it is a real failure: next lever', st.loads.length === 1 && ss._m['ytFixMiss:eafg'] === '1'); }
  { const { e, st } = pEnv({ vid: 'OFFLINEOFF2', st: { status: 'ERROR' }, env: { nav: { onLine: false } } }); send(e, req('OFFLINEOFF2')); clock += 1500; at(e, 1500)[0].fn();
    ok('N3 player error while offline -> not counted', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'NETERRNETE1', env: { fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); send(e, req('NETERRNETE1'));
    clock += 3000; get(e, MU(9), {}); await tick(); clock += 3500; at(e, 6500)[0].fn();
    ok('N4 media request failed 3.5 s ago -> connection problem, no fallback', st.loads.length === 0);
    clock += 9000; at(e, 9000)[0].fn(); const f = at(e, 3000); f[f.length - 1].fn();
    ok('N4b 8 s later, connection fine but still no media -> next lever', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'NETERRNETE2', env: { fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); send(e, req('NETERRNETE2'));
    clock += 3000; get(e, 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {}); await tick(); clock += 3500; at(e, 6500)[0].fn();
    ok('N5 player request failed -> connection problem too', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'NETERRNETE3', env: { fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); send(e, req('NETERRNETE3'));
    clock += 3000; get(e, 'https://www.youtube.com/youtubei/v1/log_event?alt=json', {}); get(e, 'https://www.youtube.com/api/stats/qoe?x=1', {}); await tick(); clock += 3500; at(e, 6500)[0].fn();
    ok('N6 requests blocked by Shields (log_event, stats) are not a connection problem', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'NETERRNETE4', env: { fetchFail: () => { const x = new Error('aborted'); x.name = 'AbortError'; return Promise.reject(x); } } }); send(e, req('NETERRNETE4'));
    clock += 3000; get(e, MU(10), {}); await tick(); clock += 3500; at(e, 6500)[0].fn();
    ok('N7 aborted media request (seek / switch) is not a connection problem', st.loads.length === 1); }
  { const { e } = pEnv({ vid: 'OFFLOOPOFF1', env: { nav: { onLine: false } } }); const ps = [];
    for (let i = 0; i < 6; i++) { clock += 120; ps.push(P(send(e, req('OFFLOOPOFF1'))).params); }
    ok('N8 offline retries do not trip the loop guard', ps.every(p => p === 'eAFgAQ'), ps.join(',')); }
  { const { e, st } = pEnv({ vid: 'ONLINEPLAY1', st: { state: 1, t: 2 } }); send(e, req('ONLINEPLAY1')); clock += 1500; at(e, 1500)[0].fn(); const n0 = e.timers.length;
    e.lis.online.forEach(f => f()); ok('N9 online event ignores a video that already plays', e.timers.length === n0 && st.loads.length === 0); }

  { const { e, st } = pEnv({ vid: 'STALEERRST1', env: { fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } });
    get(e, MU(11), {}); await tick(); clock += 2000; send(e, req('STALEERRST1')); clock += 6500; at(e, 6500)[0].fn();
    ok('N10 a request that failed BEFORE this video was requested does not hold up its check', st.loads.length === 1); }
  { infoLines = []; const { e, st } = pEnv({ vid: 'PLAYNETERR1', env: { ls: { ytFixDebug: '1' }, fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); send(e, req('PLAYNETERR1'));
    clock += 1000; get(e, MU(12), {}); await tick(); st.state = 1; st.t = 1; clock += 500; at(e, 1500)[0].fn();
    ok('N11 playing wins over a recent network error: logged as playing, checks stop', infoLines.some(l => /PLAYNETERR1: playing/.test(l)) && !infoLines.some(l => /PLAYNETERR1: network error/.test(l)) && e.w.sessionStorage._m['ytFixMiss:eafg'] === '0', infoLines.join(' / ')); }
  { infoLines = []; const { e } = pEnv({ vid: 'FAILLOGFAI1', env: { ls: { ytFixDebug: '1' }, fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); send(e, req('FAILLOGFAI1'));
    get(e, MU(13), {}); await tick();
    ok('N12 failed request logged with path and error name only', infoLines.some(l => l.indexOf('request failed: /videoplayback (TypeError)') !== -1) && !infoLines.some(l => /request failed:.*[?&]/.test(l)), infoLines.join(' / ')); }
  // --- v1.4 P1: sessionStorage stays bounded ---
  { const ss = mkStore();
    for (let i = 0; i < 105; i++) { delete ss._m['ytFixMiss:eafg']; delete ss._m['ytFixMiss:8aub']; const v = vidN(i); const pe = pEnv({ vid: v, ss, st: { status: 'ERROR' } }); send(pe.e, req(v)); clock += 1500; at(pe.e, 1500)[0].fn(); }
    const keys = Object.keys(ss._m).filter(k => k.indexOf('ytEafgLever:') === 0); const ids = JSON.parse(ss._m.ytFixLeverIds || '[]');
    ok('S1 105 videos with a fallback: at most 30 per-video entries kept', keys.length === 30 && ids.length === 30, keys.length + '/' + ids.length);
    ok('S1b the 30 most recent are the ones kept', ids[0] === vidN(75) && ids[29] === vidN(104) && ss._m['ytEafgLever:' + vidN(104)] === '1' && !(('ytEafgLever:' + vidN(74)) in ss._m)); }
  { const ss = mkStore(); const pe = pEnv({ vid: 'REPEATREPE1', ss, st: { status: 'ERROR' } });
    for (let i = 0; i < 2; i++) { send(pe.e, req('REPEATREPE1')); clock += 1500; const a = at(pe.e, 1500); a[a.length - 1].fn(); }
    ok('S2 same video falling back twice: one entry, latest lever', JSON.parse(ss._m.ytFixLeverIds).length === 1 && ss._m['ytEafgLever:REPEATREPE1'] === '2'); }
  { const ss = mkStore(); const pe = pEnv({ vid: 'EVICTEVICT1', ss, st: { status: 'ERROR' } }); send(pe.e, req('EVICTEVICT1')); clock += 1500; at(pe.e, 1500)[0].fn();
    const had = ss._m['ytEafgLever:EVICTEVICT1'] === '1';
    for (let i = 0; i < 31; i++) { send(pe.e, req(vidN(500 + i))); }
    ok('S3 video dropped from memory (LRU) -> its stored entry is deleted too', had && !('ytEafgLever:EVICTEVICT1' in ss._m) && JSON.parse(ss._m.ytFixLeverIds).indexOf('EVICTEVICT1') === -1); }
  { const ss = mkStore(); const a = pEnv({ vid: 'RELOADRELO1', ss, st: { status: 'ERROR' } }); send(a.e, req('RELOADRELO1')); clock += 1500; at(a.e, 1500)[0].fn();
    const b = pEnv({ vid: 'RELOADRELO1', ss }); const o = P(send(b.e, req('RELOADRELO1')));
    ok('S4 after a page reload the stored fallback is still used', o.params === '8AUB'); }

  // --- v1.4 P2: only the interruptions snackbar (or a snackbar with no media at all) counts ---
  const KO = String.fromCharCode(0xB3D9, 0xC601, 0xC0C1, 0x20, 0xB04A, 0xAE40, 0x20, 0xD604, 0xC0C1, 0xC774, 0x20, 0xBC1C, 0xC0DD, 0xD558, 0xB098, 0xC694, 0x3F);
  { const { e, st } = pEnv({ vid: 'SNACKSNAC1', st: { bufEnd: 0.8 } }); send(e, req('SNACKSNAC1')); st.snack = 'Experiencing interruptions? Learn more'; clock += 1500; at(e, 1500)[0].fn();
    ok('K1 "Experiencing interruptions?" -> next lever at once', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'SNACKSNAC2', st: { bufEnd: 0.8 } }); send(e, req('SNACKSNAC2')); st.snack = KO; clock += 1500; at(e, 1500)[0].fn();
    ok('K2 Korean interruptions snackbar -> next lever at once', st.loads.length === 1); }
  { infoLines = []; const { e, st } = pEnv({ vid: 'SNACKSNAC3', st: { bufEnd: 0.8 }, env: { ls: { ytFixDebug: '1' } } }); send(e, req('SNACKSNAC3')); st.snack = 'Saved to Watch later'; clock += 1500; at(e, 1500)[0].fn(); clock += 1500; at(e, 3000)[0].fn();
    ok('K3 other snackbar while media is arriving -> ignored', st.loads.length === 0 && infoLines.some(l => /other snackbar/.test(l))); }
  { const { e, st } = pEnv({ vid: 'SNACKSNAC4' }); send(e, req('SNACKSNAC4')); st.snack = 'Unbekannte Meldung'; clock += 1500; at(e, 1500)[0].fn();
    ok('K4 unknown-language snackbar with no media at all -> next lever (language independent)', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'SNACKSNAC5', st: { bufEnd: 0.8 } }); send(e, req('SNACKSNAC5')); st.snack = 'Link copied'; clock += 1500; at(e, 1500)[0].fn();
    const first = st.loads.length; st.snack = 'Experiencing interruptions?'; clock += 1500; at(e, 3000)[0].fn();
    ok('K5 snackbars in a row: other one ignored, then the interruptions one counts', first === 0 && st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'SNACKSNAC6', st: { bufEnd: 0.8 }, env: { qsThrows: true } }); send(e, req('SNACKSNAC6')); let threw = false;
    try { clock += 1500; at(e, 1500)[0].fn(); clock += 5000; at(e, 6500)[0].fn(); } catch (x) { threw = true; }
    ok('K6 DOM lookups throwing -> no crash, slow start not judged', !threw && st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'SNACKSNAC7', st: { bufEnd: 0.8 } }); send(e, req('SNACKSNAC7')); clock += 6500; at(e, 6500)[0].fn();
    ok('K7 buffering only, no snackbar, media arriving -> no fallback', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'SSSSSSSSSS3', st: { hidden: true } }); send(e, req('SSSSSSSSSS3')); clock += 7000; at(e, 6500)[0].fn();
    ok('T12c background tab -> no action', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'SSSSSSSSSS4', st: { ad: true } }); send(e, req('SSSSSSSSSS4')); clock += 7000; at(e, 6500)[0].fn();
    ok('T12d ad showing -> no action', st.loads.length === 0); }
  { const { e, st } = pEnv({ vid: 'SSSSSSSSSS5', st: { state: 2 } }); send(e, req('SSSSSSSSSS5')); clock += 7000; at(e, 6500)[0].fn();
    ok('T12e paused by user -> no action', st.loads.length === 0); }
  {
    const ss = mkStore();
    for (let i = 0; i < 3; i++) { const p = pEnv({ vid: 'MMMMMMMMMM' + i, ss }); send(p.e, req('MMMMMMMMMM' + i)); clock += 7000; at(p.e, 6500)[0].fn(); }
    ok('T12f three failures in a row counted', ss._m['ytFixMiss:eafg'] === '3');
    const n = pEnv({ vid: 'NNNNNNNNNNN', ss }); const o = P(send(n.e, req('NNNNNNNNNNN')));
    ok('T12g then new videos start with 8AUB this session', o.params === '8AUB');
    const h = pEnv({ vid: 'HHHHHHHHHHH', ss: mkStore({ 'ytFixMiss:eafg': '2' }) }); send(h.e, req('HHHHHHHHHHH')); h.st.state = 1; h.st.t = 1.2; clock += 1500; at(h.e, 1500)[0].fn();
    ok('T12h a healthy start resets the failure count', h.e.w.sessionStorage._m['ytFixMiss:eafg'] === '0' && h.st.loads.length === 0);
  }

  // --- v1.4.1: uBO's own fallback (userAgent marker) is left alone ---
  { const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; channel) AppleWebKit/537.36,gzip(gfe)';
    const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const out = P(send(e, req('UBOUAUBOUA1', b => { b.context.client.userAgent = UA; })));
    ok('U1 uBO "; channel" marker -> request unchanged, no checks', out.params === undefined && out.playbackContext.params === undefined && e.timers.length === 0); }
  { const { e, st } = pEnv({ vid: 'UBOUAUBOUA2' }); send(e, req('UBOUAUBOUA2')); const n0 = e.timers.length;
    const out = P(send(e, req('UBOUAUBOUA2', b => { b.context.client.userAgent = 'Mozilla/5.0 (X11; Linux x86_64; oaeb) x'; })));
    clock += 9000; e.timers.slice(0, n0).forEach(x => x.fn());
    ok('U2 uBO takes over a video this script started -> its checks stop, never reloads', n0 > 0 && out.params === undefined && st.loads.length === 0); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') });
    const out = P(send(e, req('UBOUAUBOUA3', b => { b.context.client.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; eafg) x'; b.params = 'eAFgAQ'; })));
    const a = e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"UBOUAUBOUA3"}}');
    ok('U3 uBO chose eAFgAQ itself -> request kept as uBO sent it, muteOnStart still removed', out.params === 'eAFgAQ' && a.playerConfig.audioConfig.muteOnStart === undefined && e.timers.length === 0); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') });
    const out = P(send(e, req('UBOUAUBOUA4', b => { b.context.client.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; channel) x'; })));
    const a = e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"UBOUAUBOUA4"}}');
    ok('U4 uBO lever without eAFgAQ -> muteOnStart left as YouTube sent it', a.playerConfig.audioConfig.muteOnStart === true); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') });
    const out = P(send(e, req('UBOUAUBOUA5', b => { b.context.client.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; channelized) x'; })));
    ok('U5 normal userAgent (no exact marker) -> lever applied as usual', out.params === 'eAFgAQ'); }
  // --- v1.4.2 ---
  { infoLines = []; const { e, st } = pEnv({ vid: 'G1G1G1G1G11', env: { ls: { ytFixDebug: '1' } } }); send(e, req('G1G1G1G1G11')); const n0 = e.timers.length;
    const out = P(send(e, req('G1G1G1G1G11', b => { b.context.client.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; oaeb) x'; b.params = 'oAEBogYBLg'; })));
    clock += 9000; e.timers.slice(0, n0).forEach(x => x.fn());
    ok('G1 uBO oaeb step (marker + uBO params) -> recognised as uBO fallback, checks stop', out.params === 'oAEBogYBLg' && st.loads.length === 0 && infoLines.some(l => /G1G1G1G1G11: skipped - uBO fallback active \(oaeb\)/.test(l)), infoLines.join(' / ')); }
  { const { e } = pEnv({ vid: 'G2G2G2G2G21' }); const ps = [];
    for (let i = 0; i < 10; i++) { clock += 30; ps.push(P(send(e, req('G2G2G2G2G21'))).params); }
    ok('G2 loop guard: requests every 30 ms still counted (window from the last counted request)', ps.slice(0, 8).every(p => p === 'eAFgAQ') && ps[8] === '8AUB', ps.join(',')); }
  { const { e, st } = pEnv({ vid: 'G3G3G3G3G31', env: { fetchFail: () => new Promise(() => { }) } });
    get(e, MU(30), {}); clock += 2000; send(e, req('G3G3G3G3G31')); clock += 6500; at(e, 6500)[0].fn();
    ok('G3 media request still open from BEFORE this start does not hide "no media data"', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'G3G3G3G3G32', env: { fetchFail: () => new Promise(() => { }) } });
    send(e, req('G3G3G3G3G32')); clock += 1000; get(e, MU(31), {}); clock += 5500; at(e, 6500)[0].fn();
    ok('G3b media request opened for this start still counts (slow network, no fallback)', st.loads.length === 0); }
  { infoLines = []; const { e, st } = pEnv({ vid: 'G4G4G4G4G41', st: { hidden: true }, env: { ls: { ytFixDebug: '1' } } }); send(e, req('G4G4G4G4G41'));
    const first = e.timers.slice(); clock += 9000; first.forEach(x => x.fn()); const n1 = e.timers.length;
    st.hidden = false; (e.lis['doc:visibilitychange'] || []).forEach(f => f()); const n2 = e.timers.length;
    clock += 6500; (e.timers.slice(n1).filter(x => x.ms === 6500)[0] || { fn() { } }).fn();
    ok('G4 background tab: no decision while hidden; checks restart when the tab is shown; then judged', n2 - n1 === 5 && st.loads.length === 1 && infoLines.some(l => /G4G4G4G4G41: tab is visible - checking again/.test(l)), 'n1=' + n1 + ' n2=' + n2 + ' loads=' + st.loads.length); }
  { const { e } = pEnv({ vid: 'G4G4G4G4G42' }); send(e, req('G4G4G4G4G42'));
    const first = e.timers.slice(); clock += 9000; first.forEach(x => x.fn()); const n1 = e.timers.length;
    (e.lis['doc:visibilitychange'] || []).forEach(f => f());
    ok('G4b tab switch for a start that was visible all along -> no new checks', e.timers.length === n1); }
  { const { e, st } = pEnv({ vid: 'G4G4G4G4G43', st: { hidden: true } }); send(e, req('G4G4G4G4G43'));
    const first = e.timers.slice(); clock += 1500; first[0].fn(); st.hidden = false; st.state = 1; st.t = 1; clock += 1500; first[1].fn(); const n1 = e.timers.length;
    (e.lis['doc:visibilitychange'] || []).forEach(f => f());
    ok('G4c video already playing -> tab shown again does not restart checks', e.timers.length === n1); }
  { const ss = mkStore({ 'ytEafgLever:G5G5G5G5G51': '2', 'ytFixLeverIds': '["G5G5G5G5G51"]' }); const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO'), ss });
    const raw = req('G5G5G5G5G51'); const out = send(e, raw);
    const a = e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"G5G5G5G5G51"}}');
    ok('G5 fallback finished, nothing to remove -> request sent exactly as made (same string)', out === raw);
    ok('G5b fallback finished -> muteOnStart for this video left alone', a.playerConfig.audioConfig.muteOnStart === true); }
  { const ss = mkStore({ 'ytEafgLever:G5G5G5G5G52': '2', 'ytFixLeverIds': '["G5G5G5G5G52"]' }); const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO'), ss });
    const out = P(send(e, req('G5G5G5G5G52', b => { b.params = 'eAFgAQ'; b.playbackContext.params = '8AUB'; })));
    ok('G5c fallback finished, own params left from a retry -> removed', out.params === undefined && out.playbackContext.params === undefined); }
  // --- muteOnStart, bounded state ---
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); send(e, req('IIIIIIIIIII'));
    const a = e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"IIIIIIIIIII"}}');
    const b = e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"ZZZZZZZZZZZ"}}');
    ok('T9 unmute levered video only', a.playerConfig.audioConfig.muteOnStart === undefined && b.playerConfig.audioConfig.muteOnStart === true); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') });
    for (let i = 0; i < 35; i++) { send(e, req(vidN(i))); }
    const pr = (v) => e.J.parse('{"playerConfig":{"audioConfig":{"muteOnStart":true}},"videoDetails":{"videoId":"' + v + '"}}').playerConfig.audioConfig.muteOnStart;
    ok('T11 only the last 30 videos are remembered', pr(vidN(0)) === true && pr(vidN(4)) === true && pr(vidN(5)) === undefined && pr(vidN(34)) === undefined);
    ok('T11b evicted videos have their checks cancelled', [1, 2, 3, 4, 5].every(id => e.cleared.indexOf(id) !== -1)); }
  { // 1-4 Response.text fallback accepts whitespace variants
    const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); send(e, req('WWWWWWWWWWW'));
    const body = ')]}\'\n{"playerConfig": {"audioConfig": {"muteOnStart" : true}}, "videoDetails": {"videoId": "WWWWWWWWWWW"}}';
    const out = await new e.w.Response('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', body).text();
    const other = await new e.w.Response('https://www.youtube.com/youtubei/v1/next', body).text();
    ok('T14 text(): "muteOnStart" : true with spaces is removed', out.indexOf('muteOnStart') === -1 && out.indexOf(')]}\'') === 0, out.slice(0, 80));
    ok('T14b text(): other endpoints untouched', other === body);
  }

  // --- Part 1: sandboxed frames ---
  {
    const cleared = []; let n = 300;
    const w = { top: {}, Function: Function, frameElement: { getAttribute: k => (k === 'sandbox' ? 'allow-same-origin' : null) },
      setTimeout: () => ++n, clearTimeout: id => cleared.push(id), setInterval: () => 'real' };
    run(w, { hostname: '', pathname: '' }, {}, { parse: JSON.parse, stringify: JSON.stringify });
    const lo = Math.min.apply(null, cleared), hi = Math.max.apply(null, cleared);
    ok('T10 clears only the last 256 ids', cleared.length === 256 && lo === 46 && hi === 301);
    const id = w.setInterval(() => { }, 1000); ok('T10b new interval swallowed', typeof id === 'number' && id > 0x40000000);
    ok('T10c string timers passed through', w.setInterval('x', 1) === 'real');
  }
  { const w = { top: {}, Function: Function, frameElement: { getAttribute: k => (k === 'sandbox' ? 'allow-scripts allow-same-origin' : null) }, setTimeout: () => 1, clearTimeout: () => { throw new Error('should not clear'); }, setInterval: () => 'real' };
    let threw = false; try { run(w, { hostname: '' }, {}, JSON); } catch (e) { threw = true; }
    ok('T10d frames that may run scripts are left alone', !threw && w.setInterval(() => { }, 1) === 'real'); }

  // --- v1.4.3: lactMilliseconds left as the page set it (a huge value triggers the "Video paused" prompt) ---
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const o = P(send(e, req('LACTLACT001', b => { b.playbackContext.contentPlaybackContext.lactMilliseconds = '-1'; b.playerRequest = { videoId: 'LACTLACT001', playbackContext: { contentPlaybackContext: { lactMilliseconds: '1234' } } }; })));
    ok('L1 lever applied, lactMilliseconds unchanged', o.params === 'eAFgAQ' && o.playbackContext.params === 'eAFgAQ' && o.playbackContext.contentPlaybackContext.lactMilliseconds === '-1' && o.playerRequest.playbackContext.contentPlaybackContext.lactMilliseconds === '1234', JSON.stringify(o.playbackContext)); }
  { const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); const o = P(send(e, req('LACTLACT002')));
    ok('L2 no lactMilliseconds added when the page sent none', o.params === 'eAFgAQ' && !('lactMilliseconds' in o.playbackContext.contentPlaybackContext)); }

  // --- v1.4.4 ---
  { // (1) tab shown while checks are still pending: they are cancelled and the start is re-timed
    infoLines = []; const { e, st } = pEnv({ vid: 'V1V1V1V1V11', st: { hidden: true }, env: { ls: { ytFixDebug: '1' } } }); const t0 = clock; send(e, req('V1V1V1V1V11'));
    for (const ms of [1500, 3000, 5000]) { clock = t0 + ms; at(e, ms)[0].fn(); }
    clock = t0 + 6400; st.hidden = false; const n1 = e.timers.length; (e.lis['doc:visibilitychange'] || []).forEach(f => f());
    ok('V1 tab shown with checks pending -> pending checks cancelled, 5 new ones', e.timers.length === n1 + 5 && e.cleared.indexOf(4) !== -1 && e.cleared.indexOf(5) !== -1 && infoLines.some(l => /V1V1V1V1V11: tab is visible - checking again/.test(l)), 'n1=' + n1 + ' now=' + e.timers.length + ' cleared=' + e.cleared.join(','));
    clock = t0 + 6400 + 1500; fire(e.timers.slice(n1).filter(x => x.ms === 1500)[0]);
    clock = t0 + 6400 + 3000; fire(e.timers.slice(n1).filter(x => x.ms === 3000)[0]);
    ok('V1b load just begun -> no fallback in the first seconds after the tab is shown', st.loads.length === 0);
    clock = t0 + 6400 + 6500; fire(e.timers.slice(n1).filter(x => x.ms === 6500)[0]);
    ok('V1c still no media 6.5 s after the tab is shown -> next lever', st.loads.length === 1); }
  { // (2) one network error right after the request: follow-up checks go on after the grace period
    const { e, st } = pEnv({ vid: 'V2V2V2V2V21', env: { fetchFail: () => Promise.reject(new TypeError('Failed to fetch')) } }); const t0 = clock; send(e, req('V2V2V2V2V21'));
    clock = t0 + 200; get(e, MU(40), {}); await tick();
    for (const ms of [1500, 3000, 5000, 6500, 9000]) { clock = t0 + ms; at(e, ms)[0].fn(); }
    ok('V2 network error 0.2 s after the request -> follow-up check after the last scheduled one', at(e, 3000).length === 2 && st.loads.length === 0, String(at(e, 3000).length));
    clock = t0 + 12000; fire(at(e, 3000)[1]);
    ok('V2b re-timed start not judged too early', st.loads.length === 0 && at(e, 3000).length === 3);
    clock = t0 + 15000; fire(at(e, 3000)[2]);
    ok('V2c still no media 8.5 s after the connection came back -> next lever', st.loads.length === 1); }
  { const { e, st } = pEnv({ vid: 'V2V2V2V2V22', st: { bufEnd: 0.8 } }); const t0 = clock; send(e, req('V2V2V2V2V22'));
    for (const ms of [1500, 3000, 5000, 6500, 9000]) { clock = t0 + ms; at(e, ms)[0].fn(); }
    ok('V2d no connection problem -> no follow-up checks (as before)', at(e, 3000).length === 1 && st.loads.length === 0); }
  { // (4) repeated requests after the start has played are not a refusal
    const ss = mkStore(); const { e, st } = pEnv({ vid: 'V4V4V4V4V41', ss, st: { state: 1, t: 1 } }); const ps = [];
    ps.push(P(send(e, req('V4V4V4V4V41'))).params); clock += 1500; at(e, 1500)[0].fn();
    for (let i = 0; i < 6; i++) { clock += 120; ps.push(P(send(e, req('V4V4V4V4V41'))).params); }
    ok('V4 playing, then 6 more requests within 5 s -> lever kept, nothing counted', ps.every(p => p === 'eAFgAQ') && ss._m['ytFixMiss:eafg'] === '0' && !('ytEafgLever:V4V4V4V4V41' in ss._m), ps.join(',')); }
  // --- v1.4.5: watch page opened directly ---
  const ipr = (vid, x) => Object.assign({ videoDetails: { videoId: vid }, playabilityStatus: { status: 'OK' }, adSlots: [1], playerAds: [1], adPlacements: [1] }, x || {});
  const frame = (e) => { const q = e.rafs.splice(0); q.forEach(f => f()); return q.length; };   // draw one frame
  const dEnv = (vid, o) => { o = o || {}; const p = pEnv({ vid, ss: o.ss, st: o.st, env: Object.assign({ search: '?v=' + vid }, o.env || {}) });
    const lp = p.st; p.calls = []; if (o.noPlayer) { p.hide = true; } return p; };
  { const { e, st } = dEnv('D1D1D1D1D11'); const r = ipr('D1D1D1D1D11'); e.w.ytInitialPlayerResponse = r;
    ok('D1 value stored unchanged, nothing done synchronously', e.w.ytInitialPlayerResponse === r && !!r.adSlots && !!r.playerAds && st.loads.length === 0 && e.rafs.length === 1);
    frame(e); ok('D1b ads in the page -> video loaded again once', st.loads.length === 1 && st.loads[0] === 'D1D1D1D1D11'); frame(e); ok('D1c not repeated', st.loads.length === 1 && e.rafs.length === 0);
    const o = P(send(e, req('D1D1D1D1D11'))); ok('D1d the new request gets the lever', o.params === 'eAFgAQ'); }
  { const { e, st } = dEnv('D2D2D2D2D21'); e.w.ytInitialPlayerResponse = ipr('D2D2D2D2D21', { adSlots: undefined, playerAds: undefined }); frame(e); ok('D2 no ads assigned (placements only) -> left alone', st.loads.length === 0 && e.rafs.length === 0); }
  { const { e, st } = dEnv('D3D3D3D3D31', { env: { yid: logo('YOUTUBE_PREMIUM_LOGO') } }); e.w.ytInitialPlayerResponse = ipr('D3D3D3D3D31'); frame(e); ok('D3 Premium -> left alone', st.loads.length === 0 && e.rafs.length === 0); }
  { const { e, st } = dEnv('D4D4D4D4D41', { env: { yid: undefined } }); e.w.ytInitialPlayerResponse = ipr('D4D4D4D4D41'); for (let i = 0; i < 5; i++) { frame(e); }
    ok('D4 Premium status unknown -> waits', st.loads.length === 0 && e.rafs.length === 1); e.w.ytInitialData = logo('YOUTUBE_LOGO'); frame(e); ok('D4b status known later -> loaded again', st.loads.length === 1); }
  { const { e, st } = dEnv('D5D5D5D5D51', { st: { cur: undefined } }); e.w.ytInitialPlayerResponse = ipr('D5D5D5D5D51'); let n = 0; while (n < 5000 && frame(e)) { n++; clock += 1000 / 60; } ok('D5 player never ready -> gives up after about 30 s', st.loads.length === 0 && n > 1750 && n < 1850, String(n)); }
  { const { e, st } = dEnv('D6D6D6D6D61'); e.w.ytInitialPlayerResponse = ipr('D6D6D6D6D61', { playabilityStatus: { status: 'LOGIN_REQUIRED' } }); frame(e); ok('D6 not playable -> left alone', st.loads.length === 0); }
  { const { e, st } = dEnv('D7D7D7D7D71', { env: { search: '?v=OTHEROTHER1' } }); e.w.ytInitialPlayerResponse = ipr('D7D7D7D7D71'); frame(e); ok('D7 page moved to another video -> left alone', st.loads.length === 0 && e.rafs.length === 0); }
  { const { e, st } = dEnv('D8D8D8D8D81', { st: { state: 1, t: 1.5 } }); e.w.ytInitialPlayerResponse = ipr('D8D8D8D8D81'); frame(e); ok('D8 already playing -> left alone', st.loads.length === 0); }
  { const { e, st } = dEnv('D8D8D8D8D82', { st: { bufEnd: 4 } }); e.w.ytInitialPlayerResponse = ipr('D8D8D8D8D82'); frame(e); ok('D8b data already arrived (background tab) -> left alone', st.loads.length === 0); }
  { const { e, st } = dEnv('D8D8D8D8D83', { st: { t: 60 } }); const g = []; e.w.ytInitialPlayerResponse = ipr('D8D8D8D8D83', { playerConfig: { playbackStartConfig: { startSeconds: 60 } } }); frame(e); ok('D8c start time 60 s, not playing yet -> loaded again', st.loads.length === 1); }
  { const { e, st } = dEnv('D9D9D9D9D91'); send(e, req('D9D9D9D9D91')); e.w.ytInitialPlayerResponse = ipr('D9D9D9D9D91'); frame(e); ok('D9 already requested again by the page -> left alone', st.loads.length === 0); }
  { const ss = mkStore({ 'ytEafgLever:DADADADADA1': '2' }); const { e, st } = dEnv('DADADADADA1', { ss }); e.w.ytInitialPlayerResponse = ipr('DADADADADA1'); frame(e); ok('D10 fallback for this video finished -> left alone', st.loads.length === 0); }
  { // an earlier trap (uBO set-constant) keeps working, and a later one can wrap ours
    let u1; const { e, st } = dEnv('DBDBDBDBDB1', { env: { pre: (w) => Object.defineProperty(w, 'ytInitialPlayerResponse', { configurable: true, get() { return u1; }, set(v) { if (v) { v.adSlots = undefined; v.playerAds = undefined; } u1 = v; } }) } });
    e.w.ytInitialPlayerResponse = ipr('DBDBDBDBDB1'); ok('D11 earlier trap still called', e.w.ytInitialPlayerResponse === u1 && u1.adSlots === undefined); frame(e); ok('D11b ads seen before the earlier trap hides them', st.loads.length === 1); }
  { const { e, st } = dEnv('DCDCDCDCDC1'); const d = Object.getOwnPropertyDescriptor(e.w, 'ytInitialPlayerResponse'); let u2; let thrown = '';
    try { Object.defineProperty(e.w, 'ytInitialPlayerResponse', { configurable: true, get() { return u2; }, set(v) { d.set(v); if (v) { v.adSlots = undefined; v.playerAds = undefined; } u2 = v; } }); e.w.ytInitialPlayerResponse = ipr('DCDCDCDCDC1'); } catch (x) { thrown = String(x); }
    frame(e); ok('D12 later trap wraps ours', st.loads.length === 1 && !thrown, thrown); }
  { // tab shown again without a visibilitychange event (Brave blocks it on YouTube)
    const { e, st } = pEnv({ vid: 'DDDDDDDDDD1', st: { hidden: true } }); const t0 = clock; send(e, req('DDDDDDDDDD1')); for (const ms of [1500, 3000, 5000, 6500, 9000]) { clock = t0 + ms; fire(at(e, ms)[0]); }
    ok('D13 hidden tab -> one frame request, no fallback', e.rafs.length === 1 && st.loads.length === 0, String(e.rafs.length)); st.hidden = false; clock = t0 + 60000; const n1 = e.timers.length; frame(e);
    ok('D13b first drawn frame -> checks start over', e.timers.length === n1 + 5); clock += 6500; fire(e.timers.slice(n1).filter(x => x.ms === 6500)[0]); ok('D13c still no media -> next lever', st.loads.length === 1); }
  // --- v1.4.6 ---
  { const { e, st } = pEnv({ vid: 'E1E1E1E1E11', st: { hidden: true } }); const t0 = clock; send(e, req('E1E1E1E1E11')); for (const ms of [1500, 3000, 5000]) { clock = t0 + ms; fire(at(e, ms)[0]); }
    st.hidden = false; clock = t0 + 6500; const n1 = e.timers.length; fire(at(e, 6500)[0]); ok('E1 check right after the tab is shown, no frame yet -> starts over, not judged', st.loads.length === 0 && e.timers.length === n1 + 5, st.loads.length + '/' + (e.timers.length - n1));
    frame(e); ok('E1b the frame after it does not start over again', e.timers.length === n1 + 5); clock += 6500; fire(e.timers.slice(n1).filter(x => x.ms === 6500)[0]); ok('E1c still no media 6.5 s later -> next lever once', st.loads.length === 1); }
  { const { e, st } = dEnv('E2E2E2E2E21', { st: { state: 1, t: 0.1 } }); e.w.ytInitialPlayerResponse = ipr('E2E2E2E2E21'); frame(e); ok('E2 just started playing -> left alone', st.loads.length === 0 && e.rafs.length === 0); }
  { const { e, st } = dEnv('E2E2E2E2E22', { st: { state: -1 } }); e.w.ytInitialPlayerResponse = ipr('E2E2E2E2E22'); frame(e); ok('E2b not started yet (state -1) -> loaded again', st.loads.length === 1); }
  { const { e, st } = dEnv('E3E3E3E3E31'); e.w.ytInitialPlayerResponse = ipr('E3E3E3E3E31', { adSlots: [], playerAds: [] }); frame(e); ok('E3 empty ad lists -> left alone', st.loads.length === 0 && e.rafs.length === 0); }
  { const { e, st } = dEnv('E3E3E3E3E32'); e.w.ytInitialPlayerResponse = ipr('E3E3E3E3E32', { adSlots: [] }); frame(e); ok('E3b one list filled -> loaded again', st.loads.length === 1); }
  for (const hz of [30, 60, 144, 240]) { const { e, st } = dEnv('E5E5E5E5E51', { st: { cur: undefined } }); e.w.ytInitialPlayerResponse = ipr('E5E5E5E5E51'); for (let i = 0; i < hz * 25; i++) { clock += 1000 / hz; frame(e); } st.cur = 'E5E5E5E5E51'; frame(e); ok('E5 ' + hz + ' Hz, player ready after 25 s -> loaded again', st.loads.length === 1); }
  { const { e, st } = dEnv('E5E5E5E5E52', { st: { cur: undefined } }); e.w.ytInitialPlayerResponse = ipr('E5E5E5E5E52'); frame(e); clock += 600000; frame(e); frame(e); st.cur = 'E5E5E5E5E52'; frame(e); ok('E5b 10 minutes in the background do not count', st.loads.length === 1); }
  { const ss = mkStore(); const { e, st } = pEnv({ vid: 'E6E6E6E6E61', ss }); const t0 = clock; send(e, req('E6E6E6E6E61')); clock = t0 + 500; st.state = 1; st.t = 0.4; for (const d of [600, 800, 1000, 1200]) { clock = t0 + d; send(e, req('E6E6E6E6E61')); } ok('E6 repeats while already playing, before the first check -> not a failure', !ss._m['ytFixMiss:eafg']); }
  { const ss = mkStore(); const { e, st } = pEnv({ vid: 'E6E6E6E6E62', ss }); const t0 = clock; send(e, req('E6E6E6E6E62')); for (const d of [200, 400, 600, 800]) { clock = t0 + d; send(e, req('E6E6E6E6E62')); } ok('E6b repeats while not playing -> still a refusal', ss._m['ytFixMiss:eafg'] === '1' || ss._m['ytFixMiss:eafg'] === 1, String(ss._m['ytFixMiss:eafg'])); }
  // --- v1.4.7 ---
  // plays the scheduled checks of one start; step(ms) may change the player state before each check
  const runChecks = (e, t0, step, from) => { const list = e.timers.slice(from || 0); for (const ms of [1500, 3000, 5000, 6500, 9000]) { clock = t0 + ms; if (step) { step(ms); } const i = list.findIndex(x => x.ms === ms); if (i >= 0 && !e.cleared.includes((from || 0) + i + 1)) { fire(list[i]); } } };
  const at60 = (vid, st, env) => { const p = pEnv({ vid, st: Object.assign({ t: 60, state: -1 }, st || {}), env }); p.t0 = clock; send(p.e, req(vid)); return p; };
  { const p = at60('F1F1F1F1F11'); runChecks(p.e, p.t0, ms => { if (ms === 6500) { ok('F1 start at 60 s, no media -> not judged before 6 s', p.st.loads.length === 0); } }); ok('F1b start at 60 s, no media -> next lever once', p.st.loads.length === 1, String(p.st.loads.length));
    const n = p.e.timers.length, t1 = clock; const o = P(send(p.e, req('F1F1F1F1F11'))); ok('F1c the reload uses 8AUB', o.params === '8AUB'); runChecks(p.e, t1, null, n); ok('F1d still nothing -> last step', p.st.loads.length === 2);
    const o2 = P(send(p.e, req('F1F1F1F1F11'))); ok('F1e then no lever', o2.params === undefined); }
  { const p = at60('F1F1F1F1F12', { paused: true }); runChecks(p.e, p.t0); ok('F2 autoplay blocked by the browser (paused) -> left alone', p.st.loads.length === 0); }
  { const p = at60('F1F1F1F1F13', { noVideo: true }); runChecks(p.e, p.t0); ok('F2b no <video> element yet -> left alone', p.st.loads.length === 0); }
  { const p = at60('F1F1F1F1F14', { ad: true }); runChecks(p.e, p.t0); ok('F2c ad showing -> left alone', p.st.loads.length === 0); }
  { const p = at60('F1F1F1F1F15', { hidden: true }); runChecks(p.e, p.t0); ok('F2d background tab -> left alone', p.st.loads.length === 0); }
  { const p = at60('F1F1F1F1F16', { snack: false }); p.st.snack = 'Experiencing interruptions?'; clock = p.t0 + 1500; fire(at(p.e, 1500)[0]); ok('F3 start at 60 s, snackbar -> next lever at once', p.st.loads.length === 1); }
  { const p = pEnv({ vid: 'F1F1F1F1F17' }); const t0 = clock; send(p.e, req('F1F1F1F1F17')); runChecks(p.e, t0, ms => { if (ms === 3000) { p.st.t = 60; p.st.state = -1; } }); ok('F4 position jumps 0 -> 60 s after the first check, no media -> next lever', p.st.loads.length === 1); }
  { const p = at60('F1F1F1F1F18', { state: 1, frac: 0 }); runChecks(p.e, p.t0, ms => { if (ms === 3000) { p.st.state = 3; } }); ok('F5 "playing" for a moment without any media at 60 s -> still next lever', p.st.loads.length === 1); }
  { const ss = mkStore({ 'ytFixMiss:eafg': '2' }); const p = pEnv({ vid: 'F1F1F1F1F19', ss, st: { t: 60, state: 3 } }); const t0 = clock; send(p.e, req('F1F1F1F1F19')); p.st.state = 1; p.st.t = 61; clock = t0 + 1500; fire(at(p.e, 1500)[0]); ok('F5b playing from 60 s -> healthy at the first check', ss._m['ytFixMiss:eafg'] === '0' && p.e.cleared.length === 5 && p.st.loads.length === 0); }
  { const p = pEnv({ vid: 'F1F1F1F1F20' }); const t0 = clock; send(p.e, req('F1F1F1F1F20')); p.st.state = 3; p.st.t = 1.2; p.st.frac = 0.02; p.st.snack = 'Experiencing interruptions?'; runChecks(p.e, t0); ok('F6 played before the first check, then buffering -> not reloaded', p.st.loads.length === 0); }
  { const p = at60('F1F1F1F1F21', { state: 3 }); get(p.e, MU(777)); runChecks(p.e, p.t0); ok('F7 start at 60 s on a slow connection (media request open) -> not reloaded', p.st.loads.length === 0); }
  { const ss = mkStore(); const { e } = pEnv({ vid: 'F8F8F8F8F80', ss }); send(e, req('F8F8F8F8F81')); ss.setItem('ytFixMiss:eafg', 3); clock += 20000; ok('F8 prefetched before the lever was given up -> next lever', P(send(e, req('F8F8F8F8F81'))).params === '8AUB'); }
  { const ss = mkStore(); const { e, st } = pEnv({ vid: 'F8F8F8F8F82', ss }); const t0 = clock; send(e, req('F8F8F8F8F82')); st.state = 1; st.t = 1.4; clock = t0 + 1500; fire(at(e, 1500)[0]); ss.setItem('ytFixMiss:eafg', 3); ok('F8b a video that played keeps its lever', P(send(e, req('F8F8F8F8F82'))).params === 'eAFgAQ'); }
  const urlReq = (vid, url, nested) => req(vid, b => { b.playbackContext.contentPlaybackContext.currentUrl = url; if (nested) { b.playerRequest = { videoId: vid, playbackContext: b.playbackContext }; delete b.playbackContext; delete b.videoId; } });
  { const { e } = pEnv({ vid: 'F9F9F9F9F90', env: { path: '/results' } }); let s = urlReq('F9F9F9F9F91', '/shorts/F9F9F9F9F91'); ok('F9 Short clicked on another page -> request untouched, no checks', send(e, s) === s && e.timers.length === 0);
    s = urlReq('F9F9F9F9F92', '/shorts/F9F9F9F9F92', true); ok('F9b the same inside playerRequest', send(e, s) === s); s = urlReq('F9F9F9F9F93', 'https://www.youtube.com/shorts/F9F9F9F9F93'); ok('F9c the same with a full address', send(e, s) === s);
    ok('F9d the same video opened as a normal video gets the lever', P(send(e, urlReq('F9F9F9F9F91', '/watch?v=F9F9F9F9F91'))).params === 'eAFgAQ'); }
  { const { e } = pEnv({ vid: 'F9F9F9F9F94', env: { path: '/shorts/F9F9F9F9F94' } }); const s = req('F9F9F9F9F94'); ok('F9e request of the Shorts player itself (no currentUrl) -> untouched', send(e, s) === s);
    ok('F9f normal video clicked on a Shorts page -> lever', P(send(e, urlReq('F9F9F9F9F95', '/watch?v=F9F9F9F9F95'))).params === 'eAFgAQ'); }
  // --- debug log ---
  { infoLines = []; const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO') }); send(e, req('LLLLLLLLLLL'));
    ok('T13 no console output without ytFixDebug', infoLines.length === 0); }
  { infoLines = []; const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO'), ls: { ytFixDebug: '1' } }); send(e, req('LLLLLLLLLLM')); send(e, req('LLLLLLLLLLM'));
    const lever = infoLines.filter(l => l.indexOf('LLLLLLLLLLM: lever eafg') !== -1).length;
    ok('T13b debug log: startup line + lever line once', infoLines[0].indexOf('[yt-fix ' + VER + '] active on /watch') === 0 && lever === 1, infoLines.join(' / ')); }
  { infoLines = []; const e = env({ cfg: A, ls: { ytFixDebug: '1' } }); send(e, req('LLLLLLLLLLN'));
    ok('T13c debug log explains a skip', infoLines.some(l => /LLLLLLLLLLN: skipped - Premium status unknown/.test(l))); }
  { infoLines = []; const e = env({ cfg: A, yid: logo('YOUTUBE_LOGO'), ls: { ytFixDebug: '1' } }); const s = JSON.stringify(e.w.localStorage._m) + infoLines.join(' ');
    ok('T13d raw account id never stored or logged', s.indexOf('accountA') === -1); }

  Date.now = realNow; console.info = realInfo;
  return { version: VER, results };
};

const { version, results } = await main();
const failed = results.filter(r => r.startsWith('FAIL'));
for (const r of args.includes('--all') ? results : failed) { console.log(r); }
console.log('user-yt-fix.js v' + version + ': ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed');
if (failed.length) { process.exitCode = 1; }
