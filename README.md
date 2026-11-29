# Brave YouTube fix (`user-yt-fix.js`)

Brave에서 YouTube 영상을 열 때 생기는 다음 증상을 없애는 Brave **사용자 지정 스크립트릿**입니다.

- 영상을 누르면 재생까지 몇 초씩 걸림
- "동영상 끊김 현상이 발생하나요?" (*Experiencing interruptions?*) 알림이 뜸
- 개발자 도구 콘솔에 `Blocked script execution in 'about:blank' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.` 가 1초에 하나씩 쌓임

> 확인 환경: Brave Origin 1.100.59 (Chromium 158), Windows 11, 2026-11-29.
> YouTube는 방식을 자주 바꿉니다. 이후 버전에서 동작한다는 보장은 없습니다.
> Brave, Google/YouTube와 관계없는 개인 프로젝트이며, 사용에 따른 책임은 사용자에게 있습니다.

English summary is [below](#english).

---

## 원인

### 1. 재생 지연과 "끊김" 알림
1. YouTube 서버가 영상 응답에 광고를 배정합니다.
2. Brave Shields가 그 광고를 지웁니다.
3. 서버는 광고가 사라진 것을 알아채고 영상 데이터를 늦게 보냅니다(SABR 응답의 대기 지시 12~16초). 그리고 "끊김 현상이 발생하나요?" 알림을 띄웁니다.

Brave 기본 필터 목록에도 우회 코드가 있지만, 이 벌칙을 한 번 받은 **뒤에야** 작동합니다.

### 2. `about:blank` 콘솔 메시지
1. YouTube는 스크립트 실행이 금지된 숨은 iframe(`sandbox="allow-same-origin"`)을 하나 만듭니다.
2. Brave는 그 iframe 안에도 자기 스크립틀릿을 넣습니다.
3. 그중 `brave-youtube-theater-fix`(극장 모드 기억)가 그 안에 1초 간격 타이머를 겁니다.
4. 타이머가 울릴 때마다 실행이 막히고 메시지가 하나씩 남습니다.

기능상 해는 없지만 계속 쌓입니다.

## 이 스크립트가 하는 일
| 부분 | 동작 |
|---|---|
| 1. 숨은 iframe | 스크립트 실행이 금지된 iframe 안에서, 어차피 실행될 수 없는 타이머만 정리합니다. 극장 모드 기능 자체는 그대로 둡니다. |
| 2. 영상 요청 | 플레이어 요청(`/youtubei/v1/player`, `get_watch`)을 보낼 때 처음부터 광고 없는 재생 컨텍스트(`params: "eAFgAQ"`)를 요청합니다. 그래서 서버가 광고를 배정하지 않습니다. |
| 3. 음소거 플래그 | 이 컨텍스트는 YouTube의 미리보기용이라 서버가 `muteOnStart`를 붙입니다. 스크립트가 바꾼 영상의 응답에서만 이 플래그를 지워서, 평소 볼륨과 음소거 설정이 유지됩니다. 썸네일 미리보기는 그대로 음소거입니다. |
| 4. 자동 후퇴 | 어떤 영상이 오류를 내면 그 영상만 `8AUB`+`CHANNEL` 방식으로, 그래도 안 되면 원래 방식으로 자동 전환합니다. |

YouTube Premium 사용자나 `/tv` 페이지에서는 영상 요청을 바꾸지 않습니다.

테스트 결과 (로그아웃 테스트 프로필, 영상 3~4개):

| 항목 | 적용 전 | 적용 후 |
|---|---|---|
| 서버 광고 배정 | 1~3개 | 0개 |
| 대기 지시 | 12~16초 | 2초 (정상값) |
| 끊김 알림 | 뜸 | 안 뜸 |
| `about:blank` 메시지 | 영상당 6~7개 이상 | 0개 |
| 재생 시작 | 2초 이상 | 0.7~1.0초 |
| 소리 / 화질 | 정상 | 정상 (같은 화질 목록) |

## 설치
1. Brave 주소창에 `brave://settings/shields/filters`를 입력합니다.
2. **개발자 모드 — "사용자 지정 필터 및 스크립트릿 추가 허용"** 을 켭니다.
3. **사용자 지정 스크립트릿 → 새 스크립트릿 추가**를 누릅니다.
   - 이름: `yt-fix` (앞의 `user-`와 뒤의 `.js`는 자동으로 붙습니다)
   - 콘텐츠: [`user-yt-fix.js`](user-yt-fix.js)의 내용을 전부 붙여넣습니다.
   - **저장**을 누릅니다.
4. **맞춤 필터 만들기** 칸에 아래 한 줄을 추가하고 **변경사항 저장**을 누릅니다.
   ```
   www.youtube.com##+js(user-yt-fix.js)
   ```
5. YouTube 탭을 새로고침합니다.

> 남이 준 코드를 브라우저에 붙여넣는 것은 위험할 수 있습니다. 붙여넣기 전에 코드를 직접 읽어 보세요. 이 스크립트는 `www.youtube.com`에서만 동작하고, 외부로 아무것도 보내지 않습니다.

## 확인
- 영상을 눌렀을 때 1초 안팎으로 바로 시작합니다.
- "끊김 현상이 발생하나요?" 알림이 뜨지 않습니다.
- F12 콘솔의 `about:blank` 메시지 개수가 더 늘지 않습니다.
- 소리가 평소대로 나옵니다. 음소거로 시작하면 플레이어에서 한 번 음소거를 풀어 주세요. YouTube가 그 설정을 기억합니다.

## 제거
같은 설정 화면에서 스크립트릿을 휴지통 아이콘으로 지우고, 필터 한 줄을 지운 뒤 저장합니다.

## 참고
- 일반 Brave에서도 같은 설정 메뉴(개발자 모드, 사용자 지정 스크립트릿)가 있지만, 직접 확인한 것은 Brave Origin뿐입니다.
- 맞춤 필터의 예외 규칙(`#@#+js(brave-youtube-theater-fix)`)으로 Brave 스크립틀릿을 끄는 방법은 쓰지 않았습니다. 기본 목록과 맞춤 필터가 서로 다른 엔진에서 처리되어 예외가 적용되지 않을 수 있고, 극장 모드 기억 기능도 잃게 되기 때문입니다.

---

## English

A Brave **custom scriptlet** that fixes three YouTube problems in Brave:
- slow video start (several seconds)
- the "Experiencing interruptions?" snackbar
- a console message `Blocked script execution in 'about:blank' …` that repeats every second

**Causes**
- **Slow start and snackbar:** YouTube assigns ads, Shields strips them, and the SABR stream answers with a long backoff plus the snackbar. The lever logic in Brave's default list only reacts after this penalty.
- **Console spam:** YouTube creates a hidden `<iframe sandbox="allow-same-origin">` (no `allow-scripts`). Brave still injects its scriptlets there, and `brave-youtube-theater-fix` starts a 1 s `setInterval`. Every tick is blocked and logged.

**What the script does**
1. In sandboxed frames that cannot run scripts, it cancels the dead timers.
2. On `www.youtube.com`, it asks the player API for an ad-free playback context (`params: "eAFgAQ"`) on the first request, so no ads are assigned.
3. That context is YouTube's muted-preview mode, so the script removes `playerConfig.audioConfig.muteOnStart` only for the videos it changed. Hover previews stay muted.
4. If a video errors, it falls back per video: first `8AUB`+`CHANNEL`, then no change.

**Install**
1. Open `brave://settings/shields/filters`.
2. Enable **Developer mode** ("Allow adding custom filters and scriptlets").
3. Under **Custom scriptlets**, choose **Add new scriptlet**. Use the name `yt-fix` (it becomes `user-yt-fix.js`), paste [`user-yt-fix.js`](user-yt-fix.js), and save.
4. Add this line to **Create custom filters** and save:
   ```
   www.youtube.com##+js(user-yt-fix.js)
   ```
5. Reload YouTube.

**Remove:** delete the scriptlet and the filter line.

Tested on Brave Origin 1.100.59 (Chromium 158), Windows 11, 2026-11-29. YouTube changes often, so there is no guarantee for later versions. This project is not affiliated with Brave or Google/YouTube. Use at your own risk.

## License
MIT — see [LICENSE](LICENSE).
