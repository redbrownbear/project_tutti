# payments (자리만)

토스페이먼츠 결제(`POST /payments/prepare · confirm · webhook`)가 들어올 자리다.
다른 PC에서 진행 중인 결제 작업과 겹치지 않도록 지금은 비워 둔다. 그 작업을 합칠 때 이 폴더에
`service.ts`(금액 검증 · 멱등 처리)와 `routes.ts`를 두고 `app.ts`에 등록한다.
