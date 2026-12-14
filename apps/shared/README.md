# apps/shared

웹(`apps/web`)과 관리자 웹(`apps/admin`)이 같이 쓰는 코드의 원본이다. Hosting은 앱 폴더만 올리므로
`node scripts/sync-shared.mjs`로 각 앱의 `js/shared/`에 복사해 쓴다. 복사본은 직접 고치지 않는다.

- `js/api/client.js` — API 호출(주소 설정 · Firebase ID 토큰 헤더 · 401이면 토큰 한 번 새로 받기 · 오류를 `ApiError`로 · 시간 초과 15초)
- `js/api/auth.js` — Firebase Auth(js/config.js 설정이 있을 때만 CDN에서 불러옴)

테스트(설치 없이 Node만):

```powershell
node scripts/sync-shared.mjs --check
node --test "apps/shared/test/*.test.mjs"
```

각 앱의 `js/api.js`가 화면이 쓰는 함수 목록이다. 서버에 아직 없는 API는 `notReady(...)`로 두고 `// TODO`를 붙였다.

## 다국어 문구(i18n)

화면 문구는 저장소 맨 위의 `i18n/strings.csv` 한 장에서 관리한다(웹 · 앱 공용). 열은 `key, ko, en, …, note`.

- 엑셀 · 구글 시트로 열어 고치고 CSV(UTF-8)로 저장한다. 언어를 늘리려면 열을 추가하고 `js/i18n.js`의 `LANGS`, 앱 `core/i18n/i18n.dart`에 이름을 넣는다.
- 키는 `영역.이름`(소문자 · 숫자 · `_`). 자리표시는 `{name}` — 번역에는 한국어 문구(또는 note 열)에 있는 자리만 쓸 수 있다.
- 단수 · 복수가 다른 언어는 `키_one` 줄을 더 둔다(`{n}`이 1이면 그 문구). 예: `home.teacher_count_one` = `1 teacher`
- 번역 칸이 비면 한국어 문구가 보인다. 그 언어에서 일부러 아무것도 안 보이게 하려면 `<empty>`라고 쓴다.
- 고친 뒤: `node scripts/build-i18n.mjs` → `node scripts/sync-shared.mjs` (웹 `js/shared/i18n/*.js`, 앱 `lib/core/i18n/strings.g.dart`가 새로 만들어진다).
- 화면 코드: 웹 `t("home.title")`, 앱 `tr('home.title')`. 테스트가 코드에서 쓰는 키가 테이블에 다 있는지 확인한다.
