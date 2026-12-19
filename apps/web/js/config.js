// Firebase 웹 설정과 API 주소. 값은 Firebase 콘솔에서 웹 앱을 등록한 뒤 채운다.
// Firebase 웹 설정은 공개 값이라 저장소에 둬도 되지만, 서버 비밀 값(서비스 계정 · 결제 시크릿 키)은 절대 넣지 않는다.
window.APP_CONFIG = {
  firebase: {
    apiKey: "AIzaSyCz7grBN0ASSA0a3FSkU6rvXU2qhyMe9y4",
    authDomain: "project-masters-dev.firebaseapp.com",
    projectId: "project-masters-dev",
    appId: "1:280254626815:web:00638bc8919bc96d4f05ca",
    messagingSenderId: "280254626815",
    // 웹 푸시 키(공개 값): Firebase 콘솔 → 프로젝트 설정 → 클라우드 메시징 → 웹 푸시 인증서. 비어 있으면 푸시를 켜지 않는다
    vapidKey: "BNGzbmVUKqdC4VuRDmXztEgYpt4GPvx9_NM7tSrrPHfhaC6V_ZAVoj9nxvYbP_9D1ftmqmEo7lia5RobWuPH8Bo",
  },
  apiBaseUrl: "https://lessonnote-api-280254626815.asia-northeast3.run.app",
  // 푸터 사업자 정보(전자상거래법 표시 사항). 빈 값은 화면에 나오지 않는다
  business: {
    name: "주식회사 마켓마일", // 상호
    ceo: "김태환", // 대표자
    bizNo: "838-87-03738", // 사업자등록번호(000-00-00000)
    mailOrderNo: "신고 진행 중", // 통신판매업 신고번호(2026-12-19 아직 없음 — 받으면 번호로 바꾼다)
    address: "서울특별시 서대문구 이화여대7길 37, 3층 J3호(대현동)", // 사업장 주소
    phone: "010-2695-2974", // 고객센터 전화
    email: "georgios2974@marketmile.net", // 고객센터 이메일
    privacyOfficer: "김태환", // 개인정보 보호책임자
    hosting: "Google Cloud", // 호스팅 서비스 제공자
  },
};
