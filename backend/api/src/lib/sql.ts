// 여러 모듈이 같은 뜻으로 쓰는 SQL 조각. 기준이 바뀌면 여기 한 곳만 고친다.
//
// 기간 조건은 열을 바꾸지 말고 범위로 건다. (열 at time zone …)::date = 날짜 처럼 쓰면 행마다 계산하느라 인덱스를 못 쓴다.

/** 한국 시간으로 보기 / 한국 시각을 실제 시각으로 */
export const KST = `at time zone 'Asia/Seoul'`;

/** 오늘(한국 날짜) */
export const KST_TODAY = `(now() ${KST})::date`;

/** 한국 날짜(date 식)가 시작되는 순간. date::timestamp에 시간대를 붙이면 그날 0시가 된다 */
export const kstDayStart = (dateSql: string) => `((${dateSql})::timestamp ${KST})`;

/** 열의 시각이 한국 날짜 from ~ to(양 끝 포함) 안인지. from · to는 date 식(예: '$1::date') */
export const inKstDays = (col: string, from: string, to: string) => `(${col} >= ${kstDayStart(from)} and ${col} < ${kstDayStart(`${to} + 1`)})`;

/** 주문 종류: 코멘트(crit) · 레슨(lesson) · 악보(note). 종류를 적기 전 주문은 모두 코멘트다. a = 테이블 별칭(예: 'o.') */
export const orderKindSql = (a = '') => `coalesce(${a}service_snapshot->>'kind', 'crit')`;

/** 실제 돈이 오간 결제만(테스트 결제 제외). 결제 테이블 별칭은 p */
export const REAL_PAID = `p.status in ('done', 'canceled', 'partial_canceled') and p.provider <> 'test'`;

/** 매출로 세는 정산만(취소된 정산 · 테스트 정산 제외). 정산 테이블 별칭은 st */
export const REAL_SETTLED = `st.status <> 'cancelled' and not st.is_test`;
