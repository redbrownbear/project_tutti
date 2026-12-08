import type { Db } from '../../lib/db/types.js';
import { socialUid } from './social.js';
import type { SocialProfile } from './social.js';

/**
 * 카카오 · 네이버로 확인한 사람을 회원 한 명에 잇는다. Firebase 토큰을 내줄 uid를 돌려준다.
 * 1) 이미 이은 회사 계정이면 그 회원
 * 2) 처음 보는 회사 계정인데 회사가 확인한 이메일이 같은 카카오 · 네이버 회원이 있으면 그 회원에 잇는다
 *    (그 회원이 이 회사 계정을 아직 갖고 있지 않을 때만)
 * 3) 아니면 새 회원(firebase_uid = <회사>:<번호>)
 */
export async function resolveSocialUid(db: Db, profile: SocialProfile): Promise<string> {
  const { provider, providerUserId, email } = profile;
  return db.transaction(async (tx) => {
    const linked = (await tx.query<{ firebase_uid: string }>(
      `select u.firebase_uid from user_identities i join users u on u.id = i.user_id
        where i.provider = $1 and i.provider_user_id = $2`,
      [provider, providerUserId],
    )).rows[0];
    if (linked) {
      if (email) await tx.query('update user_identities set email = $3 where provider = $1 and provider_user_id = $2', [provider, providerUserId, email]);
      return linked.firebase_uid;
    }

    if (email) {
      // 관리자(Google) · 테스트 계정 · 탈퇴 회원은 대상이 아니다. 정지 회원은 이어서 403(다른 회사로 새로 가입해 피하지 못하게) — 카카오 · 네이버로 가입한 회원끼리만 잇는다
      const same = (await tx.query<{ id: string; firebase_uid: string }>(
        `select u.id, u.firebase_uid from users u
          where lower(u.email) = lower($1) and u.status <> 'deleted' and u.firebase_uid ~ '^(kakao|naver):'
            and not exists (select 1 from user_identities i where i.user_id = u.id and i.provider = $2)
          order by u.created_at limit 1
          for update`,
        [email, provider],
      )).rows[0];
      if (same) {
        await tx.query(
          `insert into user_identities (provider, provider_user_id, user_id, email) values ($1, $2, $3, $4)
           on conflict do nothing`,
          [provider, providerUserId, same.id, email],
        );
        return same.firebase_uid;
      }
    }

    const uid = socialUid(provider, providerUserId);
    const created = (await tx.query<{ id: string }>(
      `insert into users (firebase_uid, email) values ($1, $2)
       on conflict (firebase_uid) do update set firebase_uid = excluded.firebase_uid returning id`,
      [uid, email],
    )).rows[0]!;
    await tx.query(`insert into user_roles (user_id, role) values ($1, 'user') on conflict do nothing`, [created.id]);
    await tx.query(
      `insert into user_identities (provider, provider_user_id, user_id, email) values ($1, $2, $3, $4)
       on conflict do nothing`,
      [provider, providerUserId, created.id, email],
    );
    return uid;
  });
}
