# AI 작업 안내 (Neon · Gemini · Jules · Claude 등 이 저장소를 고치는 AI가 먼저 읽는 글)

이 저장소는 **광교차량기지 3D 지도 · 위험지점 찾기 시연 사이트**입니다. 사람이 읽는 설명은 `README.md`에 있고, 이 글은 AI가 고칠 때 지킬 규칙과 「무엇을 바꾸려면 어느 파일」입니다.

## 꼭 지킬 것
1. **한국어로.** 화면 글자, 코드 주석, 커밋 메시지를 모두 한국어로 씁니다.
2. **빌드 없는 정적 사이트.** `index.html`(실사 3D 첫 화면) · `map.html`(도면 지도 + 상세) · `suggest.html`(상시 제안) · `admin.html`(제안 관리) + `app/*.js`(ES 모듈) + `data/*.json` 이 전부입니다. 제안을 받는 작은 서버 코드 `worker/safemap-api.js` 만 따로 Cloudflare 에 붙여 넣습니다(zip 에는 안 넣음). npm·번들러·프레임워크를 들이지 말고, 패키지 설치 파일(package.json 등)도 만들지 않습니다.
3. **외부 주소를 쓰지 않음.** CDN 스크립트·웹 글꼴·외부 이미지를 넣지 않습니다. three.js 는 `app/vendor/` 에 있는 것(0.160)을 `import * as THREE from "three"` 로 씁니다.
4. **PC 화면 기준, 휴대폰은 간단히.** 가로 820px 이하에서는 처음엔 지도만 화면 가득, 핀을 누르면 위 지도 · 아래 상세창(`app/style.css` 맨 아래 「휴대폰 화면」, `app/main.js` `setSheet()`). 휴대폰에서도 핀을 누르면 상세가 보이는지 확인합니다.
5. **도면 자료는 사내용.** `data/` 의 도면 좌표를 외부 서비스에 올리거나, 공개 저장소로 바꾸지 않습니다.
6. **비밀번호 원문을 저장소에 쓰지 않음.** `app/config.js` 에는 SHA-256 값만 둡니다.
7. **작게 고치고 바로 확인.** 한 번에 한 가지만 고치고, 고친 뒤 아래 「확인하는 법」으로 화면이 뜨는지 봅니다. 고친 파일 말고 다른 파일은 건드리지 않습니다.
8. **main 에 올리면 1~2분 뒤 시연 사이트(Cloudflare)에 자동 반영**됩니다. 화면이 깨지면 바로 사람들이 보게 되니, 큰 변경은 새 가지(branch)에서 하고 PR 로 올립니다.

## 무엇을 바꾸려면 어느 파일
| 바꾸고 싶은 것 | 파일 | 위치 |
| --- | --- | --- |
| 비밀번호 | `app/config.js` | `passwordSha256` — 새 비밀번호의 SHA-256 값(소문자 16진수 64자)으로 바꿈. 원문은 사람에게만 알림 |
| 사이트 제목·부제 | `app/config.js` | `title`, `subtitle` (브라우저 탭 제목은 `map.html` · `index.html` 의 `<title>`) |
| 비밀번호 화면 글자 | `map.html` | `<!-- 비밀번호 화면 -->` 아래 |
| 위 단추(위험지점·전차선·전체 보기 …) | `map.html` `.chips` / 동작은 `app/main.js` 「── 위 단추 ──」 | |
| **실사 3D 첫 화면**(항공사진 조감도 · 위험지점 핀) | `index.html` · `app/photo.js` · `app/photo.css` · `data/aerial.jpg` | 핀이 어긋나면 `photo.js` 맨 위 `CTRL`(도면 좌표 ↔ 사진 픽셀 기준점)을 고치고 주소 끝 `?debug=1` 로 도면 건물선을 겹쳐 확인. 핀을 누르면 `map.html?h=번호` |
| 색·크기·글자 크기 | `app/style.css` | `:root` 의 색 값, 왼쪽 창 너비 `--panel-w` |
| 건물 색(종류별) | `app/main.js` 맨 위 | `KIND_COLOR`, `KIND_LABEL` |
| 위험 등급 이름·색 | `app/main.js` 맨 위 | `SEV` (high 🟥즉시개선 · mid 🟨주의관리 · low 🟦환경개선) |
| 처리 단계 이름 | `app/main.js` 맨 위 | `ST` (received 접수 · reviewing 현장확인·검토 · planned 조치 계획 · done 조치 완료 · rejected 반려) |
| 층 평면 벽 높이 | `app/main.js` 맨 위 | `WALL_H` (m) |
| 위험지점 목록·상세 화면 | `app/main.js` | `renderHazList()`, `renderHazDetail()` (「── 상세창 ──」) |
| 건물 탭 화면 | `app/main.js` | `renderBuildings()` |
| 지도 위 이름표·핀 | `app/main.js` | 「── 이름표 · 위험지점 핀 ──」 `rebuildLabels()`, `placeLabels()` |
| 카메라 움직임(전체 보기 등) | `app/main.js` | `flyTo()`, `viewAll()` |
| **위험지점 내용 고치기·추가** | `data/hazards.json` | 아래 「위험지점 한 건의 모양」 |
| 위험지점 사진 | `data/photos/` + `data/hazards.json` 의 `photos`·`planPhotos`·`afterPhotos` | 사진은 가로 1600px 이하 JPG 로 줄여서 넣기 |
| **위험지점 찾기 상시 제안**(근로자가 사진·글 보내기) | `suggest.html` · `app/suggest.js` · `app/suggest.css` / 첫 화면 단추는 `index.html` `.suggest-open` | 보낸 제안은 Cloudflare Worker `safemap-api`(`worker/safemap-api.js`, KV 저장소)가 받음. 받는 주소는 `app/config.js` `suggestApi`. 설치·고친 뒤 반영 순서는 `worker/설치 안내.md` |
| 상시 제안 접수 목록(중대재해팀) | `admin.html` · `app/admin.js` | 비밀번호는 Cloudflare 의 Secret `ADMIN_KEY` — 저장소에 쓰지 않음. 제안은 확인 후 `data/hazards.json` 에 옮겨야 지도에 나옴 |

`app/main.js` 의 큰 구역: 「── 1) 비밀번호 ──」 → 「── 2) 지도 ──」(`start()` 안에 장면·건물·전차선·층 평면, 그 뒤 상태 · 이름표 · 누르기 · 위험지점 고르기 · 상세창 · 위 단추 · 크기·그리기).

## 손으로 고치지 말 것
`data/buildings.json`, `data/site.json`, `data/catenary.json`, `data/floors/*.json`, `data/manifest.json` 은 원본 시설관리 앱의 도면 변환 프로그램이 준공도면에서 만든 자료입니다. 건물·층을 더 넣거나 도면을 바꾸려면 손으로 고치지 말고 **삼구INC 박주호 소장에게 다시 내보내기를 요청**합니다. (화면에서 쓰는 방식만 바꾸는 건 `app/main.js` 에서.)

## 좌표
- 단위 dm(10cm) 정수, 준공 배치도 A2300066-001 기준, x = 동쪽(+), y = 북쪽(+).
- 3D 로는 `x × 0.1`, 높이 = y(위), `−y × 0.1` = z.
- 위험지점 자리는 `place.pin = [x, y]` (같은 dm 좌표). `place.b` 건물 번호, `place.f` 층(`1F`, `B1`, `PIT`, `RF` …). 건물 번호와 층 목록은 `data/buildings.json`.
- 자리를 새로 정하려면 지도에서 가까운 방 이름의 좌표(`data/floors/<건물>-<층>.json` 의 `rooms[].p`)를 참고하면 됩니다.

## 위험지점 한 건의 모양 (`data/hazards.json` 은 이것들의 배열)
```json
{
  "no": 15,
  "risk": "위험 내용 한 줄",
  "zone": "주공장 및 검수고", "subzone": "1층", "location": "세부 위치",
  "place": { "b": 2, "f": "1F", "pin": [-2390, 556], "zone": null },
  "severity": "high",
  "status": "received",
  "due": null,
  "proposal": "개선 제안", "action": null, "reply": null,
  "depts": ["네오트랜스 차량팀"], "hazards": ["떨어짐"],
  "source": "board", "createdAt": "2026-12-01",
  "photos": [], "planPhotos": [], "afterPhotos": [],
  "history": [
    { "at": "2026-12-01", "status": "received", "kind": "step", "team": "네오트랜스 중대재해팀", "person": "홍길동 대리", "note": "내용", "due": null }
  ]
}
```
- `no` 는 겹치지 않게 마지막 번호 다음으로.
- 날짜는 `YYYY-MM-DD`. 자리를 모르면 `place.pin` 을 `null` 로.
- **신고자 이름·연락처는 넣지 않습니다**(시연 사이트는 누구나 비밀번호만 알면 봄).
- JSON 문법(쉼표·따옴표)이 하나라도 틀리면 지도 전체가 안 뜹니다. 고친 뒤 꼭 확인.

## 확인하는 법
- 내 컴퓨터: 저장소 폴더에서 `python -m http.server 8000` → 브라우저 `http://localhost:8000` → 비밀번호 → 지도가 뜨고, 위험지점 목록이 나오고, 핀을 누르면 상세가 열리는지.
- 브라우저 개발자 도구(F12) 콘솔에 빨간 오류가 없어야 합니다.
- 화면 안에서 상태를 볼 때는 `window.__safemap` 을 쓸 수 있습니다.
- 사람이 웹에서만 고친 경우: main 에 올린 뒤 1~2분 지나 시연 사이트를 새로고침해서 확인.

## 커밋 메시지
한국어 한 줄로 무엇을 바꿨는지. 예: `위험지점 15번 추가 (주공장 1층 계단)`, `비밀번호 변경`, `왼쪽 창 글자 크게`.
