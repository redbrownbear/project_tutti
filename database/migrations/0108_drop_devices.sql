-- 안 쓰는 표 정리(2026-12-29 사용자 확인). devices는 처음 설계(0001) 때 만든 푸시 기기 표인데,
-- 실제 푸시는 push_tokens(0013)를 쓰고 이 표를 읽거나 쓰는 코드는 한 번도 없었다.
-- 비어 있을 때만 지운다. 혹시 줄이 있으면 멈춘다(자료를 모르고 지우지 않게).
do $$
begin
  if exists (select 1 from devices) then
    raise exception 'devices 표에 자료가 있어 지우지 않았어요';
  end if;
end $$;
drop table devices;
