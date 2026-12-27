-- 인적용역 사업소득 원천징수 세율 인하(소득세 3% → 2%, 지방소득세 포함 3.3% → 2.2%).
-- 2027-01-01 이후 지급분부터(소득세법 개정, 2026-12-02 국회 본회의 통과). 기타소득은 그대로.
-- 지금 적용 중인 사업소득 세율을 2026년 말로 끝내고, 2027-01-01 00:00(한국 시간)부터 새 세율을 둔다.
-- 세율은 지급을 만드는 때 기준으로 붙는다 — 2026년에 만든 지급을 2027년에 보내면 승인 전에 다시 만들어야 한다(docs/architecture/self-settlement.md).
update tax_rules
   set effective_to = timestamptz '2027-01-01 00:00:00+09'
 where income_type = 'business' and effective_to is null and effective_from < timestamptz '2027-01-01 00:00:00+09';

insert into tax_rules (income_type, income_rate_bp, local_rate_bp, effective_from, note)
select 'business', 200, 20, timestamptz '2027-01-01 00:00:00+09', '2027-01-01 지급분부터 2% + 0.2%(소득세법 개정)'
 where not exists (select 1 from tax_rules where income_type = 'business' and effective_to is null);

-- 지방소득세(위택스)도 달마다 따로 신고 · 납부한다 → 신고 확인 칸을 하나 더 둔다
alter table tax_filings drop constraint tax_filings_kind_check;
alter table tax_filings add constraint tax_filings_kind_check check (kind in ('withholding', 'local', 'statement'));

-- 2027년 뒤에 새로 만든 DB(테스트 · 새 환경)는 0075의 임시값 3% + 0.3%가 그대로 열려 있다 → 새 세율로 고친다
update tax_rules
   set income_rate_bp = 200, local_rate_bp = 20, note = '2027-01-01 지급분부터 2% + 0.2%(소득세법 개정)'
 where income_type = 'business' and effective_to is null and created_by is null
   and income_rate_bp = 300 and local_rate_bp = 30 and effective_from >= timestamptz '2027-01-01 00:00:00+09';
