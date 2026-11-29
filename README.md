# Brave YouTube Fix: slow loading, "Experiencing interruptions?" popup and `about:blank` console error

[![Latest release](https://img.shields.io/github/v/release/jongmin2804-droid/brave-youtube-fix?label=latest)](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest)
[![License: MIT](https://img.shields.io/github/license/jongmin2804-droid/brave-youtube-fix)](LICENSE)

> **Latest version: v1.3 (2026-11-29)** — **[Download `user-yt-fix.js`](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)** · [What's new](#changelog) · [Install](#quick-install)
>
> v1.3 makes the automatic fallback reliable: it no longer mistakes a slow connection for a failure, the second option (`8AUB`) works again, and requests for other videos can no longer disturb a video that is starting. Updating from an older version: replace the scriptlet content with the pencil icon in `brave://settings/shields/filters`; the filter line stays the same.

**Brave browser + YouTube:** this scriptlet fixes slow video start and buffering delays, the "Experiencing interruptions?" snackbar, and the "Blocked script execution in 'about:blank'" console spam. It is a Brave Shields custom scriptlet (`user-yt-fix.js`).

*브레이브(Brave) 유튜브 영상 로딩 지연, "동영상 끊김 현상이 발생하나요?" 알림, about:blank 콘솔 오류 해결*

This is a Brave **custom scriptlet**. It fixes three YouTube problems that show up in Brave with Shields on:

1. **Slow video start.** You click a video and wait several seconds before it plays.
2. **The "Experiencing interruptions?" snackbar.** In Korean it reads "동영상 끊김 현상이 발생하나요?". It appears even when your connection is fine.
3. **Console spam.** DevTools shows this message, and its counter goes up once per second for as long as the tab is open:
   ```
   Blocked script execution in 'about:blank' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.
   ```

Other ad blockers that ask YouTube for an ad-free playback context up front (AdGuard, for example) do not show these symptoms. This scriptlet brings the same approach to Brave.

> **Tested on (Windows 11, 2026-11-29):** Brave Origin 1.100.59, Brave 1.100.59 (Release), Brave Beta 1.101.58 and Brave Nightly 1.102.48 (Chromium 158–159) with v1.1; v1.2 and v1.3 on Brave Origin 1.100.59 (v1.2 also in daily signed-in use). See [Test results](#test-results).
> YouTube changes its player often, so this may stop working in the future. See [Limitations](#limitations).
> This project is not affiliated with Brave Software or Google/YouTube. Use at your own risk.

한국어 설명은 [아래](#한국어)에 있습니다.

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

> **Safety note:** pasting code from strangers into your browser can be dangerous, and Brave warns you about this in the dialog. Please read the script before you paste it. It is about 200 lines of plain, unminified JavaScript. It runs only on `www.youtube.com`, it sends nothing anywhere, and it does not load any other code.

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
- It sets `contentPlaybackContext.lactMilliseconds` to a fresh value.
- It removes `context.client.configInfo.appInstallData`.

**2. Keep your volume.**

The ad-free context is the one YouTube uses for muted thumbnail previews, so the server adds `playerConfig.audioConfig.muteOnStart: true` to the response. Left alone, every video would start muted. The script hooks `JSON.parse`, plus `Response.json()` / `Response.text()` as a fallback, and removes `muteOnStart` **only from responses for the video IDs it changed** (it remembers the last 30 of them, so memory does not grow during a long session). The player then uses your saved volume and mute setting. Hover previews send their own preview `params` and are not modified, so they stay muted.

**3. Fall back if something breaks, or if the fix stops helping.**

Each video has its own state (the option in use, when it was applied, its pending checks), so requests for other videos (prefetch, previews) never cancel or confuse a video that is still starting. After a changed request, the script checks the player at 1.5, 3, 5, 6.5 and 9 seconds. A check only acts while its video is the one in the player. It moves that video to the next option when:

- the player reports an **error**, or
- the change **did not help**: the video is still buffering before its first frame, in a visible tab, not paused and no ad showing, and either
  - a **new** "Experiencing interruptions?" snackbar is open (one still left over from the previous attempt does not count), or
  - after 6 seconds **no media data is arriving at all**: nothing buffered, loaded fraction 0, and no media request downloading for more than 1 second. During YouTube's ad penalty the media server answers at once with a tiny "back off" reply; on a slow connection a media request stays open while data trickles in. So a slow network is not mistaken for a failure. (Only the request URL and start time are tracked, never the media itself.)

Then the video is reloaded at the same position with the next option, and the choice is remembered for that video in `sessionStorage`. In a playlist or mix the reload keeps the playlist, the selected item and autoplay to the next item.

The server can also **refuse** an option outright: the player then repeats the request many times a second. If the same start sends 5 requests within 5 seconds, that very request already gets the next option (no reload needed).

If an option fails **3 times in a row**, new videos start with the next option for the rest of the browser session. A normal start resets the count, and a new browser session tries `eAFgAQ` again.

| Step | Request change |
|---|---|
| 1 | `params: eAFgAQ` (default) |
| 2 | `params: 8AUB` (up to v1.2 also `clientScreen: CHANNEL`, which YouTube now answers with "unplayable") |
| 3 | no change: Brave's normal behaviour |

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

Versions v1.0 to v1.2 were also confirmed in a real, signed-in Brave Origin profile, where the user reported fast starts, no snackbar, no console spam, and normal sound.

### Brave versions (v1.1)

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

and reload the tab. Lines starting with `[yt-fix 1.3]` then show, for example:

```
[yt-fix 1.3] active on /watch, first lever this session: eafg
[yt-fix 1.3] dQw4w9WgXcQ: lever eafg (params eAFgAQ)
[yt-fix 1.3] dQw4w9WgXcQ: removed muteOnStart
[yt-fix 1.3] dQw4w9WgXcQ: playing 1509 ms after the request (lever eafg)
```

Other lines explain skips (`Premium account`, `Premium status unknown`, `request already has uBO/preview params`), slow starts (`slow start (6516 ms), media is arriving … - waiting`) and fallbacks (`lever eafg did not help (snackbar shown) -> retrying with 8aub`, `lever 8aub was refused (5 requests for one start) -> retrying with none`). The log contains video IDs, but no account information.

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

**Does it work on YouTube Music or embedded videos?**
It is not designed for them. The filter only targets `www.youtube.com`, and the request changes only apply in the top-level YouTube page.

## Changelog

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

---

## 한국어

> **최신 버전: v1.3 (2026-11-29)** — **[`user-yt-fix.js` 다운로드](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)**
> 이전 버전에서 업데이트: `brave://settings/shields/filters`에서 `user-yt-fix.js` 옆 연필 아이콘을 눌러 내용을 새 파일로 바꿔 붙여넣고 저장하세요. 필터 한 줄은 그대로 둡니다.

Brave에서 YouTube 영상이 늦게 시작하고, "동영상 끊김 현상이 발생하나요?" 알림이 뜨고, 콘솔에 `Blocked script execution in 'about:blank'…` 가 1초마다 쌓이는 문제를 고치는 사용자 지정 스크립트릿입니다.

**원인**
1. YouTube 서버가 광고를 배정하고 Brave가 그 광고를 지웁니다. 그러면 서버가 벌칙으로 영상 데이터를 12~16초 늦게 보내고 끊김 알림을 띄웁니다. Brave 기본 목록의 우회 코드는 벌칙을 받은 뒤에야 작동합니다.
2. YouTube가 만드는 스크립트 금지 iframe 안에도 Brave가 스크립틀릿을 넣습니다. 그중 극장 모드 기억 기능의 1초 타이머가 매번 막히면서 콘솔 메시지가 쌓입니다.

**하는 일**
- 첫 요청부터 광고 없는 재생(`eAFgAQ`)을 요청해서, 광고 배정 자체를 막습니다.
- 그 모드에서 서버가 붙이는 "음소거로 시작" 플래그를 본 영상에서만 지웁니다. 썸네일 미리보기는 그대로 음소거입니다.
- 스크립트 금지 iframe 안의 죽은 타이머를 정리합니다.
- 오류가 나거나, 우회 방법이 더는 통하지 않으면(새 알림이 뜨거나, 6초 동안 영상 데이터가 전혀 오지 않으면) 그 영상만 자동으로 다른 방식, 그다음 원래 방식으로 물러납니다. 인터넷이 느릴 뿐이면 기다립니다. 재생목록과 믹스에서는 목록과 다음 곡 자동 재생이 그대로 유지됩니다.

**설치**
1. `brave://settings/shields/filters`를 엽니다.
2. **개발자 모드 (사용자 지정 필터 및 스크립트릿 추가 허용)** 를 켭니다. 계속 켜 두어야 합니다.
3. **사용자 지정 스크립트릿 → 새 스크립트릿 추가**를 누르고, 이름은 `yt-fix`, 콘텐츠는 `user-yt-fix.js` 전체를 붙여넣은 뒤 저장합니다. 파일은 **[최신 릴리스 다운로드](https://github.com/jongmin2804-droid/brave-youtube-fix/releases/latest/download/user-yt-fix.js)** 에서 받아 메모장으로 열고 전체 복사하면 됩니다.
4. **맞춤 필터 만들기** 칸에 `www.youtube.com##+js(user-yt-fix.js)` 한 줄을 추가하고 저장합니다.
5. YouTube 탭을 새로고침합니다.

음소거로 시작하면 플레이어에서 한 번만 음소거를 풀어 주세요. 제거할 때는 같은 화면에서 스크립트릿과 필터 한 줄을 지우면 됩니다.

확인 환경은 Windows 11입니다 (2026-11-29). v1.1은 Brave Origin 1.100.59, Brave 1.100.59 (정식), Beta 1.101.58, Nightly 1.102.48에서, v1.2와 v1.3은 Brave Origin 1.100.59에서 확인했습니다 (v1.2는 로그인 상태 실사용 포함). 이후 YouTube 변경으로 동작하지 않을 수 있습니다.

**v1.3 변경 사항:**
- 영상별로 상태를 따로 관리합니다. 영상이 시작되는 동안 다른 영상 요청(미리 불러오기, 미리보기)이 와도 검사가 끊기지 않습니다.
- 느린 인터넷을 실패로 착각하지 않습니다. 알림이 없으면 6초 동안 영상 데이터가 전혀 오지 않을 때만(버퍼 0, 로드 0, 다운로드 중인 영상 요청 없음) 다음 방법으로 넘어갑니다. 12 KB/s로 제한한 테스트에서 v1.2는 3개 중 2개를 잘못 다시 불러왔고, v1.3은 한 번도 그러지 않았습니다.
- 이전 시도에서 남아 있던 알림은 다음 방법의 실패로 세지 않습니다.
- 두 번째 방법을 `8AUB` 단독으로 바꿨습니다. 함께 쓰던 `clientScreen: CHANNEL`을 YouTube가 이제 "재생 불가"로 답하기 때문입니다. 서버가 방법을 거부해 요청이 반복되면 바로 다음 방법으로 넘어갑니다.
- 응답에 공백이 있어도(`"muteOnStart" : true`) 음소거 플래그를 찾아 지웁니다.
- 재생목록(`list=PL…`)과 믹스(`list=RD…`)에서 다시 불러와도 목록, 선택 항목, 다음 곡 자동 재생이 유지되는 것을 확인했습니다.

**v1.2 변경 사항:**
- 우회 방법이 안 통하게 되면(오류 없이 다시 느려지고 알림이 뜨면) 스스로 알아차리고 그 영상을 다음 방법(`8AUB`)으로 다시 불러옵니다. 3번 연속 실패하면 그 브라우저 세션 동안 새 영상은 처음부터 다음 방법으로 시작합니다.
- 디버그 로그: 유튜브 탭의 콘솔(F12)에서 `localStorage.setItem('ytFixDebug', '1')` 실행 후 새로고침하면 `[yt-fix 1.3]`처럼 버전이 붙은 기록이 나옵니다. 끄려면 `localStorage.removeItem('ytFixDebug')`.
- Premium 판정 캐시를 계정별로 분리했습니다(계정 id는 해시로만 저장). 로그아웃 상태는 항상 Premium 아님으로 봅니다.
- 음소거 해제용으로 기억하는 영상 ID를 최근 30개로 제한했습니다.
- 문제 제보는 [버그 제보 양식](https://github.com/jongmin2804-droid/brave-youtube-fix/issues/new?template=bug_report.yml)을 써 주세요.

**v1.1 변경 사항:** 영상별로 검사 타이머 분리, Premium 여부를 알 수 없으면 아무것도 바꾸지 않음, iframe 타이머 정리 범위를 최근 256개로 축소, 요청 안쪽(`playerRequest`, `playbackContext`)에 있는 uBlock 매개변수도 보호.

## License
MIT — see [LICENSE](LICENSE).
