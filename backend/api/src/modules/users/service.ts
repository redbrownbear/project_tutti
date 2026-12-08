import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { VerifiedToken } from '../../lib/context.js';

export type Role = 'user' | 'expert' | 'admin';

export type CurrentUser = {
  id: string;
  uid: string;
  email: string | null;
  displayName: string | null;
  status: 'active' | 'suspended' | 'deleted';
  roles: Role[];
};

type UserRow = {
  id: string;
  firebase_uid: string;
  email: string | null;
  display_name: string | null;
  status: CurrentUser['status'];
  roles: Role[] | null;
};

const SELECT_USER = `
  select u.id, u.firebase_uid, u.email, u.display_name, u.status,
         array(select r.role from user_roles r where r.user_id = u.id order by r.role) as roles
    from users u
   where u.firebase_uid = $1`;

function toUser(row: UserRow): CurrentUser {
  return {
    id: row.id,
    uid: row.firebase_uid,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    roles: row.roles ?? [],
  };
}

/**
 * 확인된 토큰의 uid로 사용자를 찾고, 처음 보는 uid면 만든다. 새 사용자는 `user` 역할 하나로 시작한다.
 * 같은 사람이 동시에 두 번 들어와도 `on conflict`로 한 줄만 생긴다.
 */
export async function findOrCreateUser(db: SqlExecutor, token: VerifiedToken): Promise<CurrentUser> {
  let row = (await db.query<UserRow>(SELECT_USER, [token.uid])).rows[0];

  if (!row) {
    const created = await db.query<{ id: string }>(
      `insert into users (firebase_uid, email) values ($1, $2)
       on conflict (firebase_uid) do nothing returning id`,
      [token.uid, token.email],
    );
    const newId = created.rows[0]?.id;
    if (newId) {
      await db.query(`insert into user_roles (user_id, role) values ($1, 'user') on conflict do nothing`, [newId]);
    }
    row = (await db.query<UserRow>(SELECT_USER, [token.uid])).rows[0];
  } else if (token.email && token.email !== row.email) {
    // 로그인 계정의 이메일이 바뀌었으면 따라간다
    await db.query('update users set email = $2 where id = $1', [row.id, token.email]);
    row = { ...row, email: token.email };
  }

  if (!row) throw new Error(`user row missing after create: ${token.uid}`);
  return toUser(row);
}
