-- 화상 레슨 시간제한(사용자 요청 2026-12-10).
-- 테스트 모드는 예약 시각과 상관없이 들어가므로, 처음 들어간 시각부터 레슨 길이만큼을 레슨 시간으로 센다.
-- 레슨 시간이 지난 뒤 다시 들어가면(테스트 모드만) 그때부터 다시 센다.
alter table lesson_bookings add column if not exists room_started_at timestamptz;
