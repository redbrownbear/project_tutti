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
