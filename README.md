# Brave YouTube Fix: slow loading, "Experiencing interruptions?" popup and `about:blank` console error

[![Latest release](https://img.shields.io/github/v/release/jongmin2804-droid/brave-youtube-fix?label=latest)](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest)
[![Tests](https://github.com/jongmin2804-droid/brave-youtube-fix/actions/workflows/tests.yml/badge.svg)](https://github.com/jongmin2804-droid/brave-youtube-fix/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/github/license/jongmin2804-droid/brave-youtube-fix)](LICENSE)

> **Latest version: v1.4.7 (2026-12-26)** — **[Download `user-yt-fix.js`](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)** · [Install](#quick-install) · [What's new](#changelog) · [한국어](#한국어)

A Brave Shields **custom scriptlet** that fixes slow YouTube video start, the "Experiencing interruptions?" snackbar, and the "Blocked script execution in 'about:blank'" console spam in the Brave browser.

*브레이브(Brave) 유튜브 영상 로딩 지연, "동영상 끊김 현상이 발생하나요?" 알림, about:blank 콘솔 오류 해결*

The three problems it fixes, all seen in Brave with Shields on:

1. **Slow video start.** You click a video and wait several seconds before it plays.
2. **The "Experiencing interruptions?" snackbar.** In Korean it reads "동영상 끊김 현상이 발생하나요?". It appears even when your connection is fine.
3. **Console spam.** DevTools shows this message, and its counter goes up once per second for as long as the tab is open:
   ```
   Blocked script execution in 'about:blank' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.
   ```

Other ad blockers that ask YouTube for an ad-free playback context up front (AdGuard, for example) do not show these symptoms. This scriptlet brings the same approach to Brave.

**When it happens**

| | Slow start + snackbar (1, 2) | Console spam (3) |
|---|---|---|
| Browser | Brave desktop, Shields on for `www.youtube.com` (the default), Standard or Aggressive ([tested](#shields-standard-vs-aggressive-2026-12-13)) | same |
| YouTube account | signed in or signed out, **without** Premium | any, Premium included |
| Which videos | views where YouTube assigns ads, so not every video | every YouTube tab |
| Not affected | Shields off for YouTube (ads play instead), YouTube Premium | Shields off for YouTube |
| Not covered by this fix | mobile Brave (it has no custom scriptlets setting), YouTube Music, YouTube videos embedded on other sites | same |

Seen on Windows 11 with Brave 1.100 to 1.102 (Chromium 158–159). The console spam is only visible with DevTools open. macOS and Linux were not tested: if you use one of them, please [tell me whether it works](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new).

> YouTube changes its player often, so this may stop working in the future. See [Limitations](#limitations).
> This project is not affiliated with Brave Software or Google/YouTube. Use at your own risk.

---

## Contents
- [Quick install](#quick-install)
- [How to check that it works](#how-to-check-that-it-works)
- [Why this happens](#why-this-happens)
- [What the scriptlet does](#what-the-scriptlet-does)
- [Test results](#test-results)
- [How it was investigated](#how-it-was-investigated)
- [Troubleshooting](#troubleshooting)
- [Debug log and reporting problems](#debug-log-and-reporting-problems)
- [Uninstall](#uninstall)
- [Limitations](#limitations)
- [FAQ](#faq)
- [Changelog](#changelog)
- [한국어](#한국어)

---

## Quick install

1. Open `brave://settings/shields/filters` in Brave.
2. Turn on **Developer mode** ("Allow adding custom filters and scriptlets").
3. Under **Custom scriptlets**, click **Add new scriptlet**.
   - **Name:** `yt-fix`. Brave adds the `user-` prefix and the `.js` suffix itself, so the full name becomes `user-yt-fix.js`.
   - **Content:** paste the whole contents of `user-yt-fix.js`. **[Download the latest release](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)**, open it in a text editor and copy everything. You can also copy it from the [raw file](https://raw.githubusercontent.com/jongmin2804-droid/brave-youtube-fix/main/user-yt-fix.js).
   - Click **Save**.
4. In **Create custom filters**, add this line and click **Save changes**:
   ```
   www.youtube.com##+js(user-yt-fix.js)
   ```
5. Reload any open YouTube tabs.

Leave Developer mode **on**. The scriptlet is only used while that setting is enabled.

**Step 3: the "Add new scriptlet" window.** `user-` and `.js` are already there, so type only `yt-fix`.

<img src="images/install-scriptlet-en.png" width="420" alt="Add new scriptlet window: name yt-fix between the fixed user- and .js parts, and the script pasted into Content">

**What the page looks like when you are done.** The numbers are the steps above; Brave shows the filter box (4) above the scriptlet list (3).

<img src="images/install-settings-en.png" width="600" alt="Shields content filters page: Developer mode on, the filter line in Create custom filters, and user-yt-fix.js under Custom scriptlets">

> **Safety note:** pasting code from strangers into your browser can be dangerous, and Brave warns you about this in the dialog. Please read the script before you paste it: [`user-yt-fix.js`](https://github.com/jongmin2804-droid/brave-youtube-fix/blob/main/user-yt-fix.js), the same file as the release download. It is a single file of plain, unminified, commented JavaScript. It runs only on `www.youtube.com`, it sends nothing anywhere, and it does not load any other code.

### Updating

Custom scriptlets do not update by themselves. Click the pencil icon next to `user-yt-fix.js` in `brave://settings/shields/filters`, replace the whole content with the new file and save. The filter line stays the same. The installed version is in the second line of the script.

To hear about new versions, use **Watch → Custom → Releases** at the top of this GitHub page.

## How to check that it works

Open a few videos from the home page or from search results:

- Playback starts in about a second.
- The "Experiencing interruptions?" snackbar does not appear.
- Press **F12** → **Console**. The `Blocked script execution in 'about:blank' …` counter no longer increases.
- Sound plays at your usual volume, and quality options are unchanged.
- Thumbnail hover previews still play muted, as usual.

---

## Why this happens

There are two unrelated causes.

### Cause 1 — ads are assigned, then stripped, then the server penalizes you

YouTube's web player gets its playback configuration from the InnerTube API (`/youtubei/v1/player`, and `/youtubei/v1/get_watch` for in-app navigation). For most videos the response includes ad placements (`adSlots`, `adPlacements`, `playerAds`).

Brave's default filter lists include uBlock Origin scriptlets that **remove those ad entries from the response** before the player sees them. The video data is streamed through YouTube's SABR protocol (Server-side ABR, the `sabr=1` requests to `googlevideo.com`), and the streaming server knows ads were assigned to this playback session. When the client never plays them, the server responds as follows:

- It returns a **backoff instruction** (a UMP "SABR context update" plus a backoff of roughly 12–16 seconds in our tests) instead of the video data.
- It sends a **snackbar message**: "Experiencing interruptions?".

uBlock Origin's lists contain a workaround: "levers" that change the request so the server stops assigning ads. In Brave's default list, this logic is **reactive**. It watches for the penalty or snackbar, and only then switches the lever and reloads the video. So the first load of a video still takes the penalty.

AdGuard's approach is proactive: it asks for an ad-free playback context in the **first** request. No ads are assigned, so nothing is stripped and there is no penalty.

### Cause 2 — a hidden sandboxed iframe and a 1-second timer

YouTube creates a hidden `<iframe sandbox="allow-same-origin" src="about:blank">`, used by its history/navigation code. Because the sandbox has no `allow-scripts`, page scripts can never run inside it.

Brave, however, **still injects its scriptlets into this frame**. Brave matches `about:blank` frames against the parent page's URL, and its injection mechanism runs even in frames that block scripts. One of Brave's own YouTube scriptlets, `brave-youtube-theater-fix`, remembers theater mode by checking a cookie every second with `setInterval(…, 1000)`. Inside the sandboxed frame, that timer is registered on the frame's window.

Every second the timer fires. Chromium checks whether the frame may execute scripts, sees that it may not, skips the callback, and logs:

```
Blocked script execution in 'about:blank' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.
```

The timer can never do anything useful there, but it never stops either. The result is a console message every second, forever. It is harmless apart from the noise.

---

## What the scriptlet does

The script has two independent parts.

### Part 1 — dead timers in sandboxed frames

This part runs only in a child frame whose `<iframe>` has a `sandbox` attribute **without** `allow-scripts`:

- It cancels timers that were already registered in that frame by other injected scriptlets. Their callbacks can never run anyway. Timer IDs are numbered per frame from 1, and only the frame's most recent 256 IDs are cleared.
- It makes new `setTimeout` / `setInterval` calls that come **from code running inside that frame** return a dummy ID instead of registering a timer that would only produce errors.
- Timers that the parent page itself registers on that frame are passed through unchanged.

Nothing else is touched. In the main page, Brave's theater-mode fix keeps working as before.

### Part 2 — ad-free playback context from the first request (top frame of `www.youtube.com` only)

**1. Edit the player request.**

The current web client builds the request body like this: JSON → `TextEncoder.encode` → gzip → `fetch`. The script hooks `TextEncoder.prototype.encode`, with fallbacks on `XMLHttpRequest.prototype.send`, `Request` and `fetch` for string bodies. It looks for player request bodies (JSON containing `"contentPlaybackContext"`, client `WEB`) and changes them as follows:

- It sets `params` to `eAFgAQ` on the request, on `playerRequest` (for `get_watch`), and on each `playbackContext`. This is the ad-free playback context.
- It leaves `contentPlaybackContext.lactMilliseconds` (the time since your last activity) exactly as the page set it. Before v1.4.3 it was overwritten with a timestamp, which YouTube read as decades of inactivity.
- It removes `context.client.configInfo.appInstallData`.

Requests for **Shorts** are left as they are (since v1.4.7): Shorts start without the delay, so there is nothing to fix.

**2. Keep your volume.**

The ad-free context is the one YouTube uses for muted thumbnail previews, so the server adds `playerConfig.audioConfig.muteOnStart: true` to the response. Left alone, every video would start muted. The script hooks `JSON.parse`, plus `Response.json()` / `Response.text()` as a fallback, and removes `muteOnStart` **only from responses for the video IDs it changed** (it remembers the last 30 of them, so memory does not grow during a long session). The player then uses your saved volume and mute setting. Hover previews send their own preview `params` and are not modified, so they stay muted.

**3. Fall back if something breaks, or if the fix stops helping.**

Each video has its own state (the option in use, when it was applied, its pending checks), so requests for other videos (prefetch, previews) never cancel or confuse a video that is still starting. After a changed request, the script checks the player at 1.5, 3, 5, 6.5 and 9 seconds. A check only acts while its video is the one in the player. It moves that video to the next option when:

- the player reports an **error**, or
- the change **did not help**: the video is still waiting for its first frame, in a visible tab, not paused and no ad showing, and either
  - a **new** "Experiencing interruptions?" snackbar is open. YouTube shows other messages in the same place ("Saved to Watch later", "Link copied"), so a snackbar counts only if its text is the interruptions message (English or Korean) or, in any language, if no media data is arriving at the same time. One still left over from the previous attempt does not count. Or:
  - after 6 seconds **no media data is arriving at all**: nothing buffered, loaded fraction 0, and no media request downloading for more than 1 second. During YouTube's ad penalty the media server answers at once with a tiny "back off" reply; on a slow connection a media request stays open while data trickles in. So a slow network is not mistaken for a failure. (Only the request URL and start time are tracked, never the media itself.)

**A connection problem is never counted as a failure.** Under YouTube's penalty the servers still answer; when the connection is down they do not. So while the browser is offline, or a media or player request made after this video's request got no answer in the last 8 seconds, nothing is judged: no reload, no failure count. Checks continue every 3 seconds, and when the connection is back (the browser's `online` event) the video is checked again from that moment. A start that had a connection problem keeps these 3-second checks going after the problem is over, until the video plays or a decision is made. Only media and player requests count here, because Shields blocks some other YouTube requests (`log_event`, stats) and a blocked request fails the same way; aborted requests (seeking, switching videos) do not count either. A video that is already playing is always recognised as playing first.

**A start at a later position** (a resumed video, `&t=60s`, or a reload by this script) is checked the same way since v1.4.7. Such a video already reports 60 seconds before anything has loaded, so the time alone does not show that it played; the script also looks at whether media data has arrived. A video that is waiting because the browser blocks autoplay is left alone.

**A video started in a background tab** does not load until the tab is shown. When the tab is shown, checks still pending are cancelled and the start is checked again from that moment, so a load that has only just begun is not judged. Brave blocks the page's `visibilitychange` event on YouTube (for background play), so since v1.4.5 the script notices this from the first frame the page draws.

Then the video is reloaded at the same position with the next option, and the choice is remembered for that video in `sessionStorage`, for at most 30 videos: older entries, and those of videos dropped from memory, are deleted, so the stored data cannot grow during a long session. In a playlist or mix the reload keeps the playlist, the selected item and autoplay to the next item.

The server can also **refuse** an option outright: the player then repeats the request many times a second. If the same start sends 5 requests within 5 seconds before the video has started playing, that very request already gets the next option (no reload needed).

If an option fails **3 times in a row**, new videos start with the next option for the rest of the browser session. A normal start resets the count, and a new browser session tries `eAFgAQ` again. A video that was prefetched earlier but has not played yet follows the same rule (since v1.4.7).

| Step | Request change |
|---|---|
| 1 | `params: eAFgAQ` (default) |
| 2 | `params: 8AUB` (up to v1.2 also `clientScreen: CHANNEL`, which YouTube now answers with "unplayable") |
| 3 | no change: Brave's normal behaviour |

**4. Videos opened directly (since v1.4.5).**

When a watch page is opened in a new tab, from another site or by a reload, the first player response is already part of the page (`ytInitialPlayerResponse`), so there is no request to edit. The script looks at that response when the page sets it, without changing it. If ads were assigned in it (`adSlots` or `playerAds`), the script asks the player to load the video again, once, as soon as the player is ready and the tab is shown. That request gets the ad-free context like any other. Start times (`&t=60s`) and playlists are kept. The page is left alone when no ads were assigned, for Premium accounts, and when the video is already playing or its data has already arrived.

**What it does not touch:**

- Requests that already carry uBlock Origin lever params (`YAHI…`, `oAEB…`) anywhere in the body: at the top level, in `playerRequest`, or in a `playbackContext`. These include YouTube's own preview requests.
- YouTube Premium accounts (they get no ads, so there is nothing to fix). Signed-out pages are never Premium. Signed in, Premium is detected from the masthead logo (`YOUTUBE_PREMIUM_LOGO`) or its tooltip. The last definite answer is kept **per account** in `localStorage` (`ytFixPremium:<hash>`, a short hash of YouTube's account id, never the id itself) for days when the logo is a doodle, so switching accounts never reuses another account's answer. **If the status cannot be determined, the script changes nothing** and you get Brave's normal behaviour.
- Non-`WEB` clients and `/tv`.
- `music.youtube.com`, and YouTube embeds on other sites.

---

## Test results

Measured in an automated test profile (signed out), 3–4 videos per run. Brave's real YouTube scriptlets were present in both runs.

| | Without this scriptlet | With this scriptlet |
|---|---|---|
| Ad slots assigned by the server | 1–3 | 0 |
| SABR backoff | 12–16 s | 2 s (normal) |
| "Experiencing interruptions?" | shown | not shown |
| `about:blank` console messages per video | 6–14 and growing | 0 |
| Click to first frame | 2 s or more | 0.7–1.0 s |
| Starts muted | no | no (after the `muteOnStart` fix) |
| Available formats / max quality | e.g. 26 formats, 2160p | identical |

Versions v1.0 to v1.4.7 were also confirmed in a real, signed-in Brave Origin profile, where the user reported fast starts, no snackbar, no console spam, and normal sound.

**Tested on (Windows 11, 2026-11-29 to 12-26):** Brave Origin 1.100.59, Brave 1.100.59 (Release), Brave Beta 1.101.58 and Brave Nightly 1.102.48 (Chromium 158–159) with v1.1; v1.2 to v1.4.4 on Brave Origin 1.100.59 and v1.4.5 and v1.4.6 on Brave Origin 1.101.67, v1.4.7 on Brave Origin 1.101.68 (all also in daily signed-in use; v1.4.3 and later also by unit tests, v1.4.3 also by a direct comparison of YouTube's responses). See [why later versions were tested on Brave Origin only](#brave-versions-v11).

Brave Origin is a slimmed-down edition of Brave with the same Shields and the same scriptlet settings.

### Unit tests

The unit tests are in [`tests/unit.test.mjs`](tests/unit.test.mjs) and run on GitHub after every change. They need only Node, no packages:

```
node tests/unit.test.mjs
```

They run the script against a mock page and a fake player with a virtual clock, so they check the script's decisions. They do not contact YouTube: whether videos really start fast was measured separately, as described in this section. To test another version, pass its file, for example `git show v1.4.5:user-yt-fix.js > old.js` and `node tests/unit.test.mjs old.js`; the tests for later fixes then fail, as expected.

### Brave versions (v1.1)

> **Why later versions were tested on Brave Origin only.** What can differ between Brave channels (Release, Beta, Nightly, Origin) is *how the scriptlet gets into the page*: the custom-scriptlet setting, the filter line, injection into frames, and the Chromium version. That was verified on all four channels with v1.1, installed the normal way. Since then:
> - The installation and injection are unchanged: same single file, same scriptlet name, same filter line. Part 1 (sandboxed frames) is unchanged since v1.1.
> - What changed in v1.2–v1.4 is the decision logic in the page: which option to send, when a start counts as failed, and connection handling. That depends on YouTube's servers and player, which answer every browser channel the same way. For example, the "unplayable" answer to `clientScreen: CHANNEL` comes from the server.
> - The browser features the new code uses (`Proxy`, `Map`, `URL`, `PerformanceObserver` resource entries, `navigator.onLine` and the `online` event, `sessionStorage`) have been in Chromium for many years. All current channels run Chromium 158–159.
>
> So a test on Brave Origin covers the other channels for these changes. All four channels will be tested again when Brave changes its custom-scriptlet mechanism, or when this project changes how the scriptlet is installed or what it does in frames. If a channel behaves differently, please report it with the [bug report form](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new?template=bug_report.yml) (it asks for the Brave version).

Regular Brave builds were tested with the scriptlet **installed the normal way** (Developer mode on, scriptlet added through Brave's settings, filter line in custom filters), so Brave itself injected it. Fresh signed-out profile per run, the same 4 videos, Windows 11, 2026-11-29.

| Brave build | Chromium | Without: start / snackbar / `about:blank` msgs | With v1.1: start / snackbar / `about:blank` msgs |
|---|---|---|---|
| Release 1.100.59 | 158 | 1.3–2.5 s / 4 of 4 / 7–8 | 0.9–1.1 s / 0 / 0 |
| Beta 1.101.58 | 159 | 1.1–3.0 s / 4 of 4 / 7–9 | 0.9–1.3 s / 0 / 0 |
| Nightly 1.102.48 | 159 | 1.4–2.5 s / 4 of 4 / 7–8 | 0.8–1.1 s / 0 / 0 |
| Brave Origin 1.100.59 (emulated injection) | 158 | — | 0.8–1.3 s / 0 / 0 (6 videos) |

In all v1.1 runs in this table: no ad context from the server, normal sound (`muteOnStart` removed), playback continued normally.

### v1.2 checks

- **Normal use** (Brave Origin 1.100.59, emulated injection, 5 videos): no ad context, no snackbar, 0 `about:blank` messages, normal sound. The debug log showed `eAFgAQ` applied and playback about 1.5 s after the request.
- **Simulated dead lever**: a test build left the request unchanged at the `eAFgAQ` step, like a YouTube that ignores it. On the first 3 videos YouTube assigned ads and showed the snackbar; the script noticed it about 1.5 s after the request, reloaded with `8AUB`, and the video played. After the third failure, videos 4 and 5 started with `8AUB` directly: no ad context, no snackbar.
- **Unit tests**: 41 tests with mocked page objects cover Premium detection and the per-account cache, uBO params, per-video checks, stall and snackbar detection, the 3-failure rule, the 30-ID limit, frame timer cleanup and the debug log.

### v1.3 checks

Brave Origin 1.100.59, emulated injection, signed-out test profile, 2026-11-29.

| Scenario | v1.2 | v1.3 |
|---|---|---|
| Normal use (5 videos) | no ads, no snackbar | no ads, no snackbar, start 0.9–1.9 s, 0 `about:blank` messages, normal sound |
| Slow network: media throttled to 12 KB/s + 1.5 s latency (3 videos) | 2 of 3 wrongly judged as failed: reloaded with `8AUB`, then with no change; playing after 15–23 s | no false fallback (log: "media request open 5513 ms - waiting"); playing after 6–13 s with `eAFgAQ` |
| Simulated dead `eAFgAQ` (3 videos) | `8AUB` + `CHANNEL` answered "unplayable"; played only when Brave's own lever happened to retry | snackbar noticed, reloaded with `8AUB`, playing about 1.5 s later on every video |
| Server refuses an option (player repeats the request) | loops until the 4.5 s check | next option after 5 requests (about 0.5 s) |
| Playlist (`list=PL…`) and mix (`list=RD…`), reload of the 2nd item | — | URL `list`/`index`, playlist panel selection and autoplay to the 3rd item all kept |

**Unit tests**: 60 tests, including a prefetch for another video during a start, the leftover snackbar, slow networks (buffered data, loaded fraction, open media request), the refusal loop guard with double-encoded bodies, and `"muteOnStart" : true` with spaces.

### v1.4 checks

Brave Origin 1.100.59, emulated injection, signed-out test profile, 2026-11-29. Connection loss was simulated with the DevTools "offline" network setting, counted from the click on the video.

| Scenario | v1.3 | v1.4 |
|---|---|---|
| Offline from 0.5 s to 10 s (3 videos) | 2 of 3 wrongly counted as failed (`no media data after 6509 ms`), reloaded with `8AUB`; failure count reached 2 | 0 failures counted: "offline … waiting", then "connection is back - checking again"; all played with `eAFgAQ` 1.5–6.5 s after the connection returned |
| Offline from 0.2 s to 3.5 s, during the first media request (3 videos) | no fallback, but only just: playing at the 6.5 s check, right at the limit | no fallback; playing 3–5 s after the connection returned |
| Short drop from 1.5 s to 4 s (3 videos) | normal start | normal start |
| Slow network: media throttled to 12 KB/s + 1.5 s latency (3 videos) | no false fallback | no false fallback ("media is arriving … waiting"), playing after 6.6–13.4 s |
| Normal use (5 videos) | no ads, no snackbar | no ads, no snackbar, playing 1.5–3.0 s after the request, normal sound, 0 `about:blank` messages |
| Simulated dead `eAFgAQ` (4 videos) | snackbar → `8AUB` | snackbar ("interruptions" text) → `8AUB`, playing about 1.5 s later; after 3 failures the 4th video started with `8AUB` directly |
| Playlist (`list=PL…`) and mix (`list=RD…`), reload of the 2nd item | context kept | URL, playlist panel selection and autoplay to the 3rd item all kept |

One real-world detail found during these tests: on the search page, YouTube sometimes has a `/videoplayback` request fail about a second *before* a video is clicked. v1.4 only counts failures that happen after the video's own request, so this does not delay anything.

**Unit tests**: 88 tests. New in v1.4: offline and network-error handling (including aborted requests, requests blocked by Shields, an error from before the request, and a video that already plays), the `online` event, 105 videos stored with only 30 entries kept, repeats and reload persistence, snackbar text in English, Korean and other languages, consecutive snackbars, and a snackbar lookup that throws.

### v1.4.1 checks

Same setup, 2026-11-30, 4 videos per run. uBO's fallback was simulated by adding its marker to the player's `userAgent` (and, for `eafg`, `params: eAFgAQ` to the player request), the way uBO's quick-fix filters do.

| Scenario | Result |
|---|---|
| Normal use | unchanged: `eAFgAQ` applied, playing about 1.5 s after the request, no ads, no snackbar, normal sound |
| uBO marker `; oaeb` | every request left to uBO (`skipped - uBO fallback active (oaeb)`); no reload or failure count by this script |
| uBO marker `; eafg` with `eAFgAQ` | left to uBO; `muteOnStart` still removed, so no video started muted |

**Unit tests**: 93 (5 new for the uBO marker: left alone, checks stop when uBO takes over a video, mute fix with and without `eAFgAQ`, no false match on a similar word).

### v1.4.2 checks

Same setup, 2026-12-01. By now the Brave filter lists in the test profile already contained uBO's new YouTube fallback.

| Scenario | Result |
|---|---|
| Normal use (5 videos) | `eAFgAQ` applied, playing 1.5–1.8 s after the request, no ads, no snackbar, normal sound; uBO's fallback never started |
| Simulated dead `eAFgAQ` (4 videos) | uBO's own fallback noticed the stall first (about 0.8 s after the request) and went `channel` → `oaeb`; this script recognised both steps (`skipped - uBO fallback active`), stopped its checks and did not reload anything; all played 1.2–2.0 s after the click |
| uBO `oaeb` step simulated (marker + `params: oAEBogYBLg`) | recognised as uBO's fallback (v1.4.1 saw only "uBO params" here and kept its checks running) |
| Slow network: media at 12 KB/s + 1.5 s latency (3 videos) | no false fallback, playing after 6.2–13.3 s |

The dead-lever run shows why the uBO recognition matters: with today's lists, uBO reacts to a dead `eAFgAQ` before this script's first check, and the two now take turns instead of both reloading the video. This script's own fallback (snackbar or no media → `8AUB`) still covers profiles without uBO's new rules; it is covered by the unit tests.

**Unit tests**: 103 (10 new: uBO's `oaeb` step, requests 30 ms apart, a media request left over from an earlier video and one opened for this start, a background tab shown later, a tab switch when nothing was hidden or the video already plays, and the finished fallback). The tests for the uBO step, the 30 ms loop, the leftover media request and the background tab fail on v1.4.1, as expected. The reset on `online` is a one-line consistency change without its own test.

### v1.4.4 checks

The three cases were reported by an outside review of v1.4.3 and reproduced with unit tests (a virtual clock and a mock player); v1.4.4 was then used in a real, signed-in Brave Origin profile with no problems.

**Unit tests**: 113 (8 new: a tab shown while checks are still pending, a network error 0.2 s after the request, the same start without a network error, and repeated requests after the video has played). 6 of the new tests fail on v1.4.3, as expected; the other 2 check behaviour that did not change.

### v1.4.5 checks

Watch pages opened directly by URL, signed out, Brave Origin 1.101.67, 6 videos per round, 2 rounds per version, alternating. Brave's YouTube scriptlets were re-created in the test profile. YouTube assigned ads to 5 of the 6 videos in every round:

| Videos with ads assigned (10 per version) | v1.4.4 | v1.4.5 |
|---|---|---|
| Start time, range | 1.8–9.0 s | 1.2–2.0 s |
| Start time, average | 3.2 s | 1.5 s |
| Server held back the stream | 10 of 10 | 0 of 10 |

The video without ads started in 1.2–1.4 s with both versions. Start times, a mix playlist, sound, and clicks inside YouTube were checked as well. A really hidden tab could not be reproduced in the test profile; that case is covered by unit tests and by signed-in use, with no problems.

**Unit tests**: 135 (22 new, for directly opened pages and for tabs shown without a `visibilitychange` event). 12 of the new tests fail on v1.4.4, as expected.

### v1.4.6 checks

The cases come from an outside review of v1.4.5 and were reproduced with unit tests (a virtual clock and a mock player). None of them was seen in 8 direct page loads on the real site. v1.4.6 was then used in a real, signed-in Brave Origin profile with no problems.

**Unit tests**: 149 (14 new). 7 of the new tests fail on v1.4.5, as expected; the other 7 check behaviour that must not change.

**Start times** for directly opened videos with ads assigned (10 starts, same setup as above): 1.3–2.0 s, and the server never held back the stream. Same as v1.4.5.

**Seen during these tests:**
- One start of a video opened with `&t=60s` never began: the player stayed in its "cued" state. It did not happen again in 18 more starts per version. The cause is unknown.
- For one other video opened with `&t=60s`, uBlock Origin's own fallback also stepped in, and it started in 2.1–2.5 s (once 4.7 s). v1.4.5 behaves the same way.

### v1.4.7 checks

Signed out, Brave Origin 1.101.68, 2026-12-26. v1.4.7 was then used in a real, signed-in Brave Origin profile with no problems.

**A start at 60 s that gets no media.** The test browser answered every media request with an empty reply, and no filter-list scriptlets were loaded, so uBlock Origin's own fallback could not step in:

| | v1.4.6 | v1.4.7 |
|---|---|---|
| Video started at 60 s | still stuck after 17 s, no fallback | next option after 6.5 s |

**Normal starts** (Brave's YouTube scriptlets re-created in the test profile, one round per version):

| | v1.4.6 | v1.4.7 |
|---|---|---|
| Opened directly, from 0 s and from 60 s (8 starts), average | 1.7 s | 1.8 s |
| Clicked in the search results (4 starts), average | 1.4 s | 1.5 s |
| "Experiencing interruptions?" shown, or a needless fallback by this script | 0 of 12 | 0 of 12 |

The differences are smaller than those between single starts. One video opened with `&t=60s` started in 2.3 s (v1.4.6) and 2.9 s (v1.4.7), because uBlock Origin's own fallback stepped in with both versions.

**Shorts:** moving to the next Short took about 0.4 s (median, 30 Shorts each) with v1.4.6 and without any script, with no snackbar in either case. That is why v1.4.7 leaves Shorts alone.

**Unit tests**: 172 (23 new). 12 of the new tests fail on v1.4.6, as expected; the other 11 check behaviour that must not change. Blocked autoplay during a stalled start is covered by unit tests only.

### Shields Standard vs Aggressive (2026-12-13)

Brave's default lists without this scriptlet, Brave Origin 1.100.59, signed out, 4 popular videos per round, 2 rounds per mode. The level was set through Brave's own settings handler and read back before each round. Brave's YouTube scriptlets were re-created in the test profile, because Brave Origin does not run scriptlets in a fresh profile.

| | Standard | Aggressive |
|---|---|---|
| Ads assigned by YouTube | 4 of 8 | 8 of 8 |
| "Experiencing interruptions?" when ads were assigned | 4 of 4 | 8 of 8 |
| Start time when ads were assigned | 1.4–1.7 s | 1.3–1.7 s |
| Start time with no ads assigned | 1.1–1.25 s | – |
| `about:blank` console messages per video | 6–7 | 7 |

The Shields level made no difference. What mattered was whether YouTube assigned ads to the view: in one Standard round it assigned none, and there was no snackbar and no penalty. The start penalty is smaller than in November (5–6 s then), because uBlock Origin's fallback in Brave's lists now reloads the video sooner; the snackbar and the console messages are unchanged. Signed-in use was not part of this test.

## How it was investigated

For anyone who wants to reproduce or extend this:

1. **Test harness.** A separate Brave instance with its own profile was driven over the Chrome DevTools Protocol. The harness searched YouTube, clicked a result with real mouse events, and recorded the following:
   - time from click to first frame
   - player and `get_watch` request and response bodies
   - UMP parts in the SABR responses (backoff, context updates, snackbar)
   - snackbar visibility
   - console messages
2. **Scriptlet emulation.** Brave Origin does not run Shields scriptlets in a fresh, unactivated profile. So the scriptlets that Brave injects on `www.youtube.com` were rebuilt from Brave's installed filter lists and `resources.json`, and injected with `Page.addScriptToEvaluateOnNewDocument`. These were 43 scriptlets, including the uBlock Origin YouTube scriptlets and Brave's own `brave-*` scriptlets. The emulated profile reproduced the same three symptoms.
3. **Cause 1.** The recorded responses showed ad slots assigned, the backoff, and the snackbar message in the SABR stream. Sending `eAFgAQ` up front removed all three.
4. **Cause 2.** Removing groups of scriptlets (bisection) showed that the messages came from Brave's own scriptlets, and then from `brave-youtube-theater-fix` alone. An instrumented build traced its `setInterval(…, 1000)` call to the sandboxed `about:blank` frame that YouTube creates.
5. **Muted start.** Comparing responses showed `muteOnStart: true` only when the ad-free context was used. Variants of the param that dropped the "muted" bit did not help (field 15 alone still mutes), which led to the targeted removal of `muteOnStart`.

## Troubleshooting

- **The video still starts muted.**
  The YouTube player may have a saved "muted" state. Unmute once in the player and YouTube remembers it.
- **Nothing changed at all.**
  - Developer mode must be on.
  - The scriptlet must be listed as `user-yt-fix.js`.
  - The filter line must be exactly `www.youtube.com##+js(user-yt-fix.js)`.
  - Reload the tab afterwards.
- **A specific video shows an error.**
  The scriptlet falls back automatically within a few seconds. If an error stays, please open an issue with the video URL.
- **The snackbar or slow start came back after some weeks.**
  YouTube probably changed something. Turn on the debug log (below) and please open an issue.

## Debug log and reporting problems

The scriptlet is silent by default. To see what it does, open a YouTube tab, press **F12** → **Console**, run:

```js
localStorage.setItem('ytFixDebug', '1')
```

and reload the tab. Lines starting with `[yt-fix 1.4.7]` then show, for example:

```
[yt-fix 1.4.7] active on /watch, first lever this session: eafg
[yt-fix 1.4.7] dQw4w9WgXcQ: lever eafg (params eAFgAQ)
[yt-fix 1.4.7] dQw4w9WgXcQ: removed muteOnStart
[yt-fix 1.4.7] dQw4w9WgXcQ: playing 1509 ms after the request (lever eafg)
```

Other lines explain skips (`Premium account`, `Premium status unknown`, `request already has uBO/preview params`, `uBO fallback active (oaeb)`, `Shorts`), slow starts (`slow start (6516 ms), media is arriving … - waiting`) fallbacks (`lever eafg did not help (snackbar shown) -> retrying with 8aub`, `lever 8aub was refused (5 requests for one start) -> retrying with none`), a video opened directly (`opened directly, ads assigned in the page -> loading again with the lever`), a video opened in a background tab (`tab is visible - checking again`) and connection problems (`request failed: /videoplayback (TypeError)`, `offline - connection problem, not counted as a failure; waiting`, `connection is back - checking again`; a failed request is logged with its path only). `other snackbar while media is arriving - ignored` means a different YouTube message was shown and did not count. The log contains video IDs, but no account information.

Turn it off with `localStorage.removeItem('ytFixDebug')`.

**To report a problem**, use the [bug report form](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new?template=bug_report.yml). It asks for your Brave version, the video URL and the debug log lines.

## Uninstall

Open `brave://settings/shields/filters`. Delete the scriptlet with its trash-can icon, remove the filter line, and click **Save changes**.

## Limitations

- Tested on **Windows** only, with Brave 1.100 to 1.102 (see [Brave versions](#brave-versions-v11)). macOS, Linux and Android were not tested. Mobile Brave has no custom scriptlets setting.
- The version tests used signed-out profiles. Signed-in use was confirmed on Brave Origin only. A YouTube Premium account was not available for testing; Premium detection is covered by unit tests.
- YouTube changes its player and its anti-adblock measures frequently. The `eAFgAQ` context or the response layout may change. The fallback chain means that, at worst, you get Brave's normal behaviour back.
- The `muteOnStart` fix depends on YouTube parsing the player response with `JSON.parse`, which was the case at the time of testing.

## FAQ

**Why not just add an exception such as `www.youtube.com#@#+js(brave-youtube-theater-fix)`?**
Brave handles its default lists and your custom filters in separate engines, so an exception in custom filters may not disable a scriptlet from the default list. An exception would also lose Brave's theater-mode memory in the main page. The scriptlet only cleans up the dead timers and leaves the feature working.

**Does it collect anything or contact other servers?**
No. It only modifies YouTube's own requests and responses inside the page, and it has no network code of its own. For the stall check it notes when YouTube's media requests start and finish (URL and time only, kept in memory for at most 20 seconds).

**Does Shields Aggressive mode fix it?**
No. In a side-by-side test both levels showed the snackbar every time YouTube assigned ads, and the same console messages. See [Shields Standard vs Aggressive](#shields-standard-vs-aggressive-2026-12-13).

**Does it change Shorts?**
Not since v1.4.7. In tests, Shorts started just as fast without the script, so their requests are left alone.

**Does it work on YouTube Music or embedded videos?**
It is not designed for them. The filter only targets `www.youtube.com`, and the request changes only apply in the top-level YouTube page.

## Changelog

**[v1.4.7](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.7)** (2026-12-26) — fallback for videos that start in the middle
- Resumed videos and `&t=60s` links: if such a start got no media, the script did not notice and never tried its next option. It now does, after about 6.5 seconds, like for a start at 0. A video that waits because the browser blocks autoplay is left alone.
- Prefetched videos no longer use an option that has been given up in the meantime.
- Shorts are left alone: they start without the delay, so there is nothing to fix.
- Start times are the same as in v1.4.6. Unit tests: 172 (23 new); 12 of them fail on v1.4.6 and all pass on v1.4.7.

**[v1.4.6](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.6)** (2026-12-20) — small robustness fixes
- Tab shown again: a check that ran after the tab was shown but before its first frame was drawn could still judge too early. The start is now timed again from that moment.
- Videos opened directly: a video that is already playing is never loaded again, empty ad lists no longer count as ads, and the wait for the player is 30 seconds on every monitor (it used to depend on the refresh rate). Time in the background does not count.
- Loop guard: repeated requests while the video is already playing no longer count as a refusal, even before the first check.
- Found by an outside review of v1.4.5. Unit tests: 149 (14 new); 7 of them fail on v1.4.5 and all pass on v1.4.6.

<details>
<summary>Older versions (v1.0 to v1.4.5)</summary>

**[v1.4.5](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.5)** (2026-12-20) — videos opened directly
- Videos opened in a new tab (middle click), from a link on another site or by a reload still had the slow start: their first player response is part of the page, so there was no request for the script to change. If ads were assigned in it, the video is now loaded again once with the ad-free context as soon as the player is ready. In tests these videos started in 1.2–2.0 s instead of 1.8–9.0 s.
- Background tabs: the check after a tab is shown (added in v1.4.2) relied on an event that Brave blocks on YouTube, so it most likely never ran in practice. It no longer depends on that event.
- Unit tests: 135 (22 new); 12 of them fail on v1.4.4 and all pass on v1.4.5.

**[v1.4.4](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.4)** (2026-12-13) — fallback timing fixes
- Tab shown again while checks were still pending: those checks used to run on schedule and could judge a load that had only just begun (for example 0.1 s after the tab was shown), and switch to the next option for nothing. Pending checks are now cancelled, and the start is timed from when the tab is shown.
- A single network error right after the request could end the checks early: the start was re-timed while the error was recent, the last scheduled check then came too early to judge, and no follow-up check came after it. A video that stayed stuck was not retried. A start that had a connection problem now keeps the 3-second follow-up checks going until the video plays or a decision is made.
- Loop guard: repeated requests after the video has started playing no longer count as the server refusing the option.
- Found by an outside review of v1.4.3. Unit tests: 113 (8 new); 6 of them fail on v1.4.3 and all pass on v1.4.4.

**[v1.4.3](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.3)** (2026-12-08) — no more instant "Video paused" prompt
- Some videos, most often ones already watched to the end, opened with "Video paused. Continue watching?" right away. Clicking Yes showed "Thanks for confirming".
- Cause: the script overwrote `contentPlaybackContext.lactMilliseconds` with the current timestamp. That field is the time since your last activity, so YouTube read it as decades without activity and attached its "are you still watching?" prompt, with the threshold set to that value and no delay.
- The field is now left exactly as YouTube's page sets it. The ad-free context does not need it: compared directly against YouTube's player API, `eAFgAQ` still returned no ads with the page's own value, and the prompt was gone.
- Unit tests: 105 (2 new); the new ones fail on v1.4.2 and pass on v1.4.3.

**[v1.4.2](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.2)** (2026-12-01) — tighter fallback checks
- Videos opened in a background tab (for example with a middle click) do not start loading until the tab is shown, so their checks used to run out while hidden. They are now checked again when the tab becomes visible.
- uBO's fallback is recognised in every step: its `yahi`/`oaeb` steps also add uBO params to the request, which used to be caught by the older "uBO params" rule first, so this script's checks for that video did not stop.
- Loop guard: the 50 ms window is measured from the last counted request, so a refusal loop with requests less than 50 ms apart is still noticed.
- A media request left open from an earlier video no longer counts as "media is arriving" for the video that is starting.
- After the fallback has finished (no option left), the request is sent exactly as YouTube made it, and the `muteOnStart` fix is off for that video.
- When the connection comes back, the 3-second follow-up count starts over.

**[v1.4.1](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4.1)** (2026-11-30) — works alongside uBO's new fallback
- uBlock Origin's YouTube quick-fixes (late November 2026) now have their own fallback: after a stall they mark the request's `userAgent` (`; channel`, `; oaeb`, `; eafg`, ...) and reload the video, with `eAFgAQ` as one of the steps. Requests with such a marker are now left to uBO, and this script's checks for that video stop, so the two never reload a video against each other.
- When uBO itself chose `eAFgAQ`, YouTube marks the response "start muted" just as it does for this script, so the `muteOnStart` fix still applies to that video.

**[v1.4](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.4)** (2026-11-29) — connection-aware fallback
- A connection problem is no longer counted as a failure: while the browser is offline, or shortly after a media or player request for that start failed with a network error, the checks wait (every 3 s) instead of switching options, and check again as soon as the connection is back.
- The remembered video IDs in `sessionStorage` are now capped at 30: the oldest entry is deleted, not just forgotten in memory.
- The snackbar only triggers a fallback when its text is the "interruptions" message (English or Korean), or when no media data is arriving. Other YouTube snackbars are ignored, and a page change that breaks the snackbar lookup is harmless.
- Documented why later versions are tested on Brave Origin only (see [Brave versions](#brave-versions-v11)).

**[v1.3](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.3)** (2026-11-29) — reliable fallback
- Per-video state: a request for another video (prefetch, preview) no longer cancels or confuses the checks of a video that is starting.
- Slow networks are no longer mistaken for a failure: without the snackbar, a fallback needs 6 s with no media data arriving at all (nothing buffered, loaded fraction 0, no media request downloading).
- A snackbar left over from the previous attempt no longer counts against the next option.
- Second option is now `8AUB` without `clientScreen: CHANNEL`, which YouTube answers with "unplayable"; a loop guard moves on at once when the server refuses an option.
- `muteOnStart` is also found when the response text has spaces (`"muteOnStart" : true`).
- Checked: the fallback reload keeps playlist (`list=PL…`) and mix (`list=RD…`) context and autoplay.

**[v1.2](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.2)** (2026-11-29) — self-healing fallback, debug log
- Notices when the fix stops helping (stall before the first frame with the snackbar, or after 4.5 s) and reloads that video with the next option; after 3 failures in a row, new videos start with the next option for the session.
- Opt-in debug log (`localStorage.setItem('ytFixDebug', '1')`).
- Premium cache kept per account (hashed account id); signed-out pages count as not Premium.
- At most 30 changed video IDs remembered.
- GitHub bug report form.

**[v1.1](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.1)** (2026-11-29) — safer edges
- Fallback checks bound to one video.
- Does nothing when Premium status cannot be determined.
- Timer cleanup in sandboxed frames limited to the last 256 IDs.
- uBO params protected anywhere in the request body.
- Tested on Brave Release 1.100, Beta 1.101 and Nightly 1.102.

**[v1.0](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/tag/v1.0)** (2026-11-29) — first release
- Ad-free playback context (`eAFgAQ`) from the first request, `muteOnStart` fix, fallback on player errors.
- Dead-timer cleanup in YouTube's sandboxed `about:blank` frame.

</details>

---

## 한국어

> **최신 버전: v1.4.7 (2026-12-26)** — **[`user-yt-fix.js` 다운로드](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)**

Brave에서 YouTube 영상이 늦게 시작하고, "동영상 끊김 현상이 발생하나요?" 알림이 뜨고, 콘솔에 `Blocked script execution in 'about:blank'…` 가 1초마다 쌓이는 문제를 고치는 사용자 지정 스크립트릿입니다.

**발생 환경**
- 영상 지연·끊김 알림: Brave 데스크톱, YouTube에서 Shields 켜짐(기본값), YouTube Premium이 아닌 계정(로그인 여부 무관). 서버가 광고를 배정한 영상에서만 생기므로 매번 생기지는 않습니다.
- 콘솔 오류: Shields가 켜져 있으면 Premium을 포함해 모든 YouTube 탭에서 생깁니다. 개발자 도구를 열어야 보입니다.
- Shields를 끄면(광고가 대신 재생됨) 두 증상 모두 없습니다. 확인한 환경은 Windows 11, Brave 1.100~1.102입니다.
- 지원하지 않음: 모바일 Brave(사용자 지정 스크립트릿 설정이 없음), YouTube Music, 다른 사이트에 삽입된 YouTube 영상.
- Shields 표준 모드와 공격적 모드는 차이가 없었습니다 (2026-12-13, 로그아웃 상태 비교). 광고가 배정되면 두 모드 모두 끊김 알림이 매번 떴고 콘솔 오류도 같았습니다.

**원인**
1. YouTube 서버가 광고를 배정하고 Brave가 그 광고를 지웁니다. 그러면 서버가 벌칙으로 영상 데이터를 12~16초 늦게 보내고 끊김 알림을 띄웁니다. Brave 기본 목록의 우회 코드는 벌칙을 받은 뒤에야 작동합니다.
2. YouTube가 만드는 스크립트 금지 iframe 안에도 Brave가 스크립틀릿을 넣습니다. 그중 극장 모드 기억 기능의 1초 타이머가 매번 막히면서 콘솔 메시지가 쌓입니다.

**하는 일**
- 첫 요청부터 광고 없는 재생(`eAFgAQ`)을 요청해서, 광고 배정 자체를 막습니다.
- 새 탭(휠클릭), 다른 사이트의 링크, 새로고침으로 바로 연 영상은 광고가 배정돼 있을 때만 같은 방식으로 한 번 다시 불러옵니다 (v1.4.5부터).
- 그 모드에서 서버가 붙이는 "음소거로 시작" 플래그를 본 영상에서만 지웁니다. 썸네일 미리보기는 그대로 음소거입니다.
- 스크립트 금지 iframe 안의 죽은 타이머를 정리합니다.
- 오류가 나거나, 우회 방법이 더는 통하지 않으면(새 알림이 뜨거나, 6초 동안 영상 데이터가 전혀 오지 않으면) 그 영상만 자동으로 다른 방식, 그다음 원래 방식으로 물러납니다. 인터넷이 느릴 뿐이면 기다립니다. 재생목록과 믹스에서는 목록과 다음 곡 자동 재생이 그대로 유지됩니다.

**설치**
1. `brave://settings/shields/filters`를 엽니다.
2. **개발자 모드 (사용자 지정 필터 및 스크립트릿 추가 허용)** 를 켭니다. 계속 켜 두어야 합니다.
3. **사용자 지정 스크립트릿 → 새 스크립트릿 추가**를 누르고, 이름은 `yt-fix`, 콘텐츠는 `user-yt-fix.js` 전체를 붙여넣은 뒤 저장합니다. 파일은 **[최신 릴리스 다운로드](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)** 에서 받아 메모장으로 열고 전체 복사하면 됩니다.
4. **맞춤 필터 만들기** 칸에 `www.youtube.com##+js(user-yt-fix.js)` 한 줄을 추가하고 저장합니다.
5. YouTube 탭을 새로고침합니다.

3번의 **새 스크립트릿 추가** 창입니다. `user-`와 `.js`는 이미 들어 있으니 `yt-fix`만 입력하세요.

<img src="images/install-scriptlet-ko.png" width="420" alt="새 스크립트릿 추가 창: 이름에 yt-fix, 콘텐츠에 스크립트 전체를 붙여넣은 모습">

모두 마치면 이렇게 보입니다. 번호는 위의 단계이고, 화면에서는 필터 칸(4)이 스크립트릿 목록(3)보다 위에 있습니다.

<img src="images/install-settings-ko.png" width="600" alt="콘텐츠 필터 화면: 개발자 모드 켜짐, 맞춤 필터 한 줄, 사용자 지정 스크립트릿에 user-yt-fix.js가 등록된 모습">

**업데이트**

자동으로 업데이트되지 않습니다. 같은 화면에서 `user-yt-fix.js` 옆 연필 아이콘을 눌러 내용을 새 파일로 모두 바꾸고 저장하세요. 필터 한 줄은 그대로 둡니다. 새 버전 알림을 받으려면 이 GitHub 페이지 위쪽의 **Watch → Custom → Releases**를 켜세요.

음소거로 시작하면 플레이어에서 한 번만 음소거를 풀어 주세요. 제거할 때는 같은 화면에서 스크립트릿과 필터 한 줄을 지우면 됩니다. 문제가 있으면 [버그 제보 양식](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new?template=bug_report.yml)으로 알려 주세요.

단위 테스트는 [`tests/unit.test.mjs`](tests/unit.test.mjs)에 있고, 저장소가 바뀔 때마다 GitHub에서 자동으로 실행됩니다. 직접 돌리려면 `node tests/unit.test.mjs`를 실행하세요. 가짜 페이지와 플레이어로 스크립트의 판단만 검사하며, YouTube에는 접속하지 않습니다.

확인 환경은 Windows 11입니다 (2026-11-29~12-26). v1.1은 Brave Origin 1.100.59, Brave 1.100.59 (정식), Beta 1.101.58, Nightly 1.102.48에서, v1.2부터 v1.4.4까지는 Brave Origin 1.100.59, v1.4.5와 v1.4.6은 1.101.67, v1.4.7은 1.101.68에서 확인했습니다 (모두 로그인 상태 실사용 포함, v1.4.3부터는 단위 테스트, v1.4.3은 YouTube 응답 직접 비교도 함께). 이후 YouTube 변경으로 동작하지 않을 수 있습니다.

**v1.4.7 변경 사항:** (평소 시작 속도는 v1.4.6과 같습니다)
- 중간부터 시작하는 영상(이어보기, `&t=60s` 링크)이 데이터를 못 받고 멈추면 알아차리지 못해 다음 방법으로 넘어가지 않았습니다. 이제 처음부터 시작한 영상처럼 약 6.5초 뒤 넘어갑니다. 브라우저가 자동재생을 막아서 기다리는 영상은 건드리지 않습니다.
- 미리 불러온 영상이 그사이 포기한 방법을 다시 쓰지 않습니다.
- Shorts는 건드리지 않습니다. 지연 없이 시작하므로 고칠 것이 없습니다.
- 단위 테스트 172개(새 테스트 23개 중 12개는 v1.4.6에서 실패, v1.4.7에서는 전부 통과).

**v1.4.6 변경 사항:** (드문 오작동을 막는 수정이며, 시작 속도는 v1.4.5와 같습니다)
- 탭으로 돌아온 직후 첫 화면이 그려지기 전에 검사가 돌면 너무 일찍 실패로 볼 수 있었습니다. 이제 그때부터 다시 잽니다.
- 바로 연 영상: 이미 재생 중이면 다시 불러오지 않고, 광고 목록이 비어 있으면 광고가 없는 것으로 봅니다. 플레이어를 기다리는 한도는 모니터 주사율과 상관없이 30초이며, 탭이 가려져 있던 시간은 세지 않습니다.
- 이미 재생 중일 때 들어온 반복 요청은 첫 검사 전이라도 실패로 세지 않습니다.
- 외부 검토 보고서에서 찾은 문제입니다. 단위 테스트 149개(새 테스트 14개 중 7개는 v1.4.5에서 실패, v1.4.6에서는 전부 통과).

<details>
<summary>이전 버전 변경 사항 (v1.1 ~ v1.4.5)</summary>

**v1.4.5 변경 사항:**
- 새 탭(휠클릭), 다른 사이트의 링크, 새로고침으로 바로 연 영상도 빨리 시작합니다. 이런 영상은 첫 영상 정보가 페이지 안에 이미 들어 있어서, 예전에는 고칠 요청이 없었습니다. 이제 광고가 배정돼 있으면 플레이어가 준비되는 즉시 광고 없는 방식으로 한 번 다시 불러옵니다. 테스트에서 1.8~9.0초 걸리던 시작이 1.2~2.0초로 줄었습니다.
- 배경 탭: v1.4.2에 넣은 "탭이 보이면 다시 검사"는 Brave가 YouTube에서 막는 이벤트에 의존해서 실제로는 작동하지 않았을 가능성이 큽니다. 이제 그 이벤트 없이 작동합니다.
- 단위 테스트 135개(새 테스트 22개 중 12개는 v1.4.4에서 실패, v1.4.5에서는 전부 통과).

**v1.4.4 변경 사항:**
- 다른 탭에서 연 영상: 확인이 아직 남아 있을 때 그 탭으로 돌아오면, 남은 확인이 예정대로 실행돼 막 불러오기 시작한 영상(예: 돌아온 지 0.1초)을 실패로 보고 다음 방법으로 넘어갈 수 있었습니다. 이제 탭이 보이면 남은 확인을 취소하고 그때부터 다시 잽니다.
- 요청 직후 네트워크 오류가 한 번 나면 확인이 일찍 끝나, 영상이 계속 멈춰 있어도 다시 시도하지 않을 수 있었습니다. 이제 연결 문제가 있었던 시작은 재생되거나 판단이 날 때까지 3초 간격 확인을 이어 갑니다.
- 영상이 재생된 뒤에 들어오는 반복 요청은 더 이상 "서버가 거절했다"로 세지 않습니다.
- 외부 검토 보고서에서 찾은 문제입니다. 단위 테스트 113개(새 테스트 8개 중 6개는 v1.4.3에서 실패, v1.4.4에서는 전부 통과).

**v1.4.3 변경 사항:**
- 일부 영상(주로 끝까지 본 영상)을 열자마자 "동영상이 일시중지되었습니다. 이어서 시청하시겠어요?" 창이 뜨던 문제를 고쳤습니다.
- 원인: 스크립트가 요청의 `lactMilliseconds`(마지막 조작 이후 지난 시간)를 현재 시각 값으로 덮어써서, YouTube가 수십 년 동안 조작이 없었다고 판단하고 "아직 보고 계신가요?" 확인 창을 바로 띄웠습니다.
- 이제 이 값은 YouTube 페이지가 넣은 그대로 둡니다. 광고 없는 재생 방식에는 필요 없는 값이라, 직접 비교했을 때 광고 없음은 그대로이고 확인 창만 사라졌습니다.

**v1.4.2 변경 사항:**
- 새 탭(백그라운드)으로 연 영상은 탭을 볼 때까지 로딩이 시작되지 않아 검사가 그 전에 끝나 버렸습니다. 이제 탭이 보이면 다시 검사합니다.
- uBO 대체 방식의 모든 단계를 알아봅니다. `yahi`/`oaeb` 단계는 uBO 매개변수도 함께 붙이는데, 예전에는 그것만 보고 넘어가서 이 스크립트의 검사가 멈추지 않았습니다.
- 서버가 방법을 거부해 요청이 50ms보다 짧은 간격으로 반복돼도 알아차립니다.
- 이전 영상에서 남은 영상 요청을 "데이터가 오는 중"으로 착각하지 않습니다.
- 모든 대체 방법이 끝난 영상은 요청을 YouTube가 만든 그대로 보내고, 음소거 해제도 하지 않습니다.
- 연결이 돌아오면 3초 간격 재확인 횟수를 처음부터 다시 셉니다.
- 테스트하면서 확인한 점: Brave 필터 목록에 이미 uBO의 새 대체 방식이 들어와 있었습니다. 우회 방법이 안 통하는 상황을 흉내 내자 uBO가 먼저(약 0.8초) 반응했고, v1.4.2는 uBO의 모든 단계를 알아보고 물러났습니다. 다시 불러오기가 겹치지 않았고, 모든 영상이 1.2~2.0초 만에 재생됐습니다.

**v1.4.1 변경 사항:**
- uBlock Origin의 YouTube 빠른 수정 필터에 자체 대체 방식이 생겼습니다(멈춤을 감지하면 요청의 `userAgent`에 `; channel`, `; oaeb`, `; eafg` 같은 표시를 붙이고 다시 불러옴). 이런 표시가 있는 요청은 uBO에 맡기고, 이 스크립트는 그 영상의 검사를 멈춥니다. 두 스크립트가 같은 영상을 동시에 다시 불러오는 일이 없습니다.
- uBO가 직접 `eAFgAQ`를 고른 경우에도 YouTube가 "음소거로 시작"을 붙이므로, 그 영상의 음소거 해제는 계속 적용합니다.

**v1.4 변경 사항:**
- 인터넷 연결 문제를 실패로 세지 않습니다. 브라우저가 오프라인이거나, 그 영상을 요청한 뒤 영상·플레이어 요청이 네트워크 오류로 실패했다면 다음 방법으로 넘어가지 않고 3초마다 다시 확인하며 기다립니다. 연결이 돌아오면 바로 다시 확인합니다. 0.5~10초 동안 연결을 끊은 테스트에서 v1.3은 3개 중 2개를 실패로 잘못 셌고, v1.4는 하나도 세지 않았습니다.
- 탭에 저장하는 영상 ID(`sessionStorage`)를 최근 30개로 제한합니다. 오래된 항목은 실제로 지웁니다.
- 알림은 "동영상 끊김 현상이 발생하나요?"(영어 "interruptions") 문구일 때만, 또는 영상 데이터가 전혀 오지 않을 때만 실패로 봅니다. 다른 YouTube 알림은 무시하고, 페이지 구조가 바뀌어 알림을 못 찾아도 오류가 나지 않습니다.
- Brave 채널별(정식, Beta, Nightly, Origin) 테스트를 다시 하지 않은 이유: 채널마다 다를 수 있는 것은 스크립트릿이 페이지에 들어가는 방식(설정, 필터 한 줄, iframe 주입, Chromium 버전)이고, 이것은 v1.1에서 네 채널 모두 확인했으며 그 뒤로 바뀌지 않았습니다. v1.2~v1.4의 변경은 페이지 안의 판단 로직이고, 이것은 모든 채널에 똑같이 답하는 YouTube 서버와 플레이어에 달려 있습니다. 사용하는 브라우저 기능도 오래전부터 Chromium에 있던 것들입니다. 설치·주입 방식이나 Brave의 스크립트릿 기능이 바뀌면 네 채널을 다시 테스트합니다.

**v1.3 변경 사항:**
- 영상별로 상태를 따로 관리합니다. 영상이 시작되는 동안 다른 영상 요청(미리 불러오기, 미리보기)이 와도 검사가 끊기지 않습니다.
- 느린 인터넷을 실패로 착각하지 않습니다. 알림이 없으면 6초 동안 영상 데이터가 전혀 오지 않을 때만(버퍼 0, 로드 0, 다운로드 중인 영상 요청 없음) 다음 방법으로 넘어갑니다. 12 KB/s로 제한한 테스트에서 v1.2는 3개 중 2개를 잘못 다시 불러왔고, v1.3은 한 번도 그러지 않았습니다.
- 이전 시도에서 남아 있던 알림은 다음 방법의 실패로 세지 않습니다.
- 두 번째 방법을 `8AUB` 단독으로 바꿨습니다. 함께 쓰던 `clientScreen: CHANNEL`을 YouTube가 이제 "재생 불가"로 답하기 때문입니다. 서버가 방법을 거부해 요청이 반복되면 바로 다음 방법으로 넘어갑니다.
- 응답에 공백이 있어도(`"muteOnStart" : true`) 음소거 플래그를 찾아 지웁니다.
- 재생목록(`list=PL…`)과 믹스(`list=RD…`)에서 다시 불러와도 목록, 선택 항목, 다음 곡 자동 재생이 유지되는 것을 확인했습니다.

**v1.2 변경 사항:**
- 우회 방법이 안 통하게 되면(오류 없이 다시 느려지고 알림이 뜨면) 스스로 알아차리고 그 영상을 다음 방법(`8AUB`)으로 다시 불러옵니다. 3번 연속 실패하면 그 브라우저 세션 동안 새 영상은 처음부터 다음 방법으로 시작합니다.
- 디버그 로그: 유튜브 탭의 콘솔(F12)에서 `localStorage.setItem('ytFixDebug', '1')` 실행 후 새로고침하면 `[yt-fix 1.4.7]`처럼 버전이 붙은 기록이 나옵니다. 끄려면 `localStorage.removeItem('ytFixDebug')`.
- Premium 판정 캐시를 계정별로 분리했습니다(계정 id는 해시로만 저장). 로그아웃 상태는 항상 Premium 아님으로 봅니다.
- 음소거 해제용으로 기억하는 영상 ID를 최근 30개로 제한했습니다.
- 문제 제보는 [버그 제보 양식](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new?template=bug_report.yml)을 써 주세요.

**v1.1 변경 사항:** 영상별로 검사 타이머 분리, Premium 여부를 알 수 없으면 아무것도 바꾸지 않음, iframe 타이머 정리 범위를 최근 256개로 축소, 요청 안쪽(`playerRequest`, `playbackContext`)에 있는 uBlock 매개변수도 보호.

</details>

## License
MIT — see [LICENSE](LICENSE).
