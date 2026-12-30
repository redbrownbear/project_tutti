// 관리자 「출강 학교」 — 학교마다 출강 선생님 수, 선생님이 적었는데 목록에 없는 학교 찾기 · 있는 학교로 맞추기.
// 선생님의 출강 학교는 프로필 career.teaching에 글자로 있다. 학교 목록과는 이름 · 약칭 · 영문 표기로 견준다(띄어쓰기 · 대소문자는 보지 않는다).
import { audit } from '../../lib/audit.js';
import type { Db } from '../../lib/db/types.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { notify } from '../notifications/notify.js';
import { listSchools } from './credentials.js';
import type { TEACHING_ROLES } from './profileFields.js';

type TeachingRole = (typeof TEACHING_ROLES)[number];

const key = (sql: string) => `lower(regexp_replace(${sql}, '\\s', '', 'g'))`;
/** 학교마다 견줄 이름들(id, k) */
const SCHOOL_KEYS = `select s.id, ${key('n')} as k from schools s cross join lateral unnest(array[s.name, s.short_name, s.name_en]) n where n is not null`;
/** 프로필에 적은 출강 학교(user_id, status, school, role, k) */
const TAUGHT = `select p.user_id, p.status, btrim(t->>'school') as school, t->>'role' as role, ${key(`t->>'school'`)} as k
  from expert_profiles p cross join lateral jsonb_array_elements(coalesce(p.career->'teaching', '[]')) t
 where p.status in ('pending', 'approved')`;

export type SchoolTeachers = { total: number; prof: number; adj: number; lec: number };

/** 관리자 학교 목록: 숨긴 학교까지, 등록일과 활동 중인 출강 선생님 수(전체 · 교수 · 겸임/초빙 · 강사)를 붙여서 */
export async function listSchoolsForAdmin(db: SqlExecutor, q?: string | undefined) {
  const n = (roles: string) => `(count(distinct t.user_id) filter (where t.role in (${roles})))::int`;
  const [schools, { rows }] = await Promise.all([
    listSchools(db, q, true),
    db.query<SchoolTeachers & { id: string; at: string }>(
      `with t as (${TAUGHT}), k as (${SCHOOL_KEYS})
       select s.id, s.created_at::text as at, count(distinct t.user_id)::int as total, ${n(`'full', 'assoc'`)} as prof, ${n(`'adjunct'`)} as adj, ${n(`'lecturer', 'arts_school'`)} as lec
         from schools s left join k on k.id = s.id left join t on t.k = k.k and t.status = 'approved' group by s.id`,
    ),
  ]);
  const more = new Map(rows.map(({ id, at, ...teachers }) => [id, { createdAt: at, teachers }]));
  return schools.map((s) => ({ ...s, ...more.get(s.id) }));
}

export type UnlistedSchool = { name: string; teachers: { id: string; displayName: string | null; role: TeachingRole; status: 'pending' | 'approved' }[] };

/** 목록에 없는 학교 이름(심사 중 · 활동 중인 선생님이 적은 것). 같은 이름은 하나로 묶는다 */
const UNLISTED = `with t as (${TAUGHT}) select t.* from t where t.k <> '' and not exists (select 1 from (${SCHOOL_KEYS}) k where k.k = t.k)
  and not exists (select 1 from school_name_rejections x where x.expert_id = t.user_id and x.name_key = t.k)`;
export const UNLISTED_COUNT = `select count(distinct x.k) from (${UNLISTED}) x`;

export async function listUnlistedSchools(db: SqlExecutor): Promise<UnlistedSchool[]> {
  const { rows } = await db.query<UnlistedSchool>(
    `select min(x.school) as name,
            json_agg(json_build_object('id', x.user_id, 'displayName', u.display_name, 'role', x.role, 'status', x.status) order by u.display_name) as teachers
       from (${UNLISTED}) x join users u on u.id = x.user_id group by x.k order by count(*) desc, 1 limit 200`,
  );
  return rows;
}

export const linkSchoolName = (db: Db, adminId: string, schoolId: string, typed: string) => db.transaction((tx) => linkSchoolNameIn(tx, adminId, schoolId, typed));

/** 선생님들이 적은 학교 이름을 목록에 있는 학교의 정식 이름으로 맞춘다(트랜잭션 안에서) */
export async function linkSchoolNameIn(tx: SqlExecutor, adminId: string, schoolId: string, typed: string): Promise<{ changed: number }> {
  const school = (await tx.query<{ name: string }>('select name from schools where id = $1', [schoolId])).rows[0];
  if (!school) throw new ApiError(404, 'not_found', '학교가 없어요.');
  const same = `${key(`t->>'school'`)} = ${key('$1::text')}`;
  const rename = async (col: 'career' | 'career_next') =>
    (
      await tx.query<{ user_id: string }>(
        `update expert_profiles p
            set ${col} = jsonb_set(p.${col}, '{teaching}', (
                  select jsonb_agg(case when ${same} then t || jsonb_build_object('school', $2::text) else t end order by ord)
                    from jsonb_array_elements(p.${col}->'teaching') with ordinality x(t, ord)))
          where p.status in ('pending', 'approved') and exists (select 1 from jsonb_array_elements(coalesce(p.${col}->'teaching', '[]')) t where ${same})
          returning p.user_id`,
        [typed, school.name],
      )
    ).rows;
  const rows = await rename('career');
  // 고쳐서 확인을 기다리는 경력에도 같은 이름을 맞춘다
  await rename('career_next');
  if (!rows.length) throw new ApiError(409, 'school.name_not_found', '이 이름을 적은 선생님이 없어요. 새로 고친 뒤 다시 봐 주세요.');
  await audit(tx, { actorId: adminId, action: 'school.link', targetType: 'school', targetId: schoolId, detail: { from: typed, to: school.name, experts: rows.map((r) => r.user_id) } });
  return { changed: rows.length };
}

/** 학교 목록에 넣지 않기로 한다. 그 이름을 적은 선생님들에게 사유를 알리고 확인 목록에서 뺀다(프로필에 적은 글은 고치지 않는다) */
export async function rejectSchoolName(db: Db, adminId: string, input: { name: string; reason: string; note: string }): Promise<{ rejected: number }> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ expert_id: string; name: string }>(
      `insert into school_name_rejections (expert_id, name_key, name, reason, rejected_by)
       select distinct on (x.user_id) x.user_id, x.k, x.school, $2, $3::uuid from (${UNLISTED}) x where x.k = ${key('$1::text')}
       on conflict do nothing returning expert_id, name`,
      [input.name, input.reason, adminId],
    );
    if (!rows.length) throw new ApiError(409, 'school.name_not_found', '이 이름을 적은 선생님이 없어요. 새로 고친 뒤 다시 봐 주세요.');
    for (const r of rows) {
      await notify(tx, r.expert_id, { kind: 'notice', title: `적어 주신 학교를 목록에 넣지 못했어요: ${r.name}`, body: `${input.reason}. ${input.note}`, link: '#/pro/profile' });
    }
    await audit(tx, { actorId: adminId, action: 'school.reject', targetType: 'school', detail: { title: input.name, reason: input.reason, note: input.note, experts: rows.map((r) => r.expert_id) } });
    return { rejected: rows.length };
  });
}
