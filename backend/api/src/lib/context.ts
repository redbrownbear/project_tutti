import type { Hono } from 'hono';
import type { CurrentUser } from '../modules/users/service.js';
import type { Db } from './db/types.js';

/** 서버가 Firebase ID 토큰을 확인한 결과. 사용자 식별은 이 값만 쓴다. */
export type VerifiedToken = {
  uid: string;
  email: string | null;
};

/** 토큰을 확인하고, 유효하지 않으면 예외를 던진다. 테스트에서는 가짜로 바꿔 끼운다. */
export type VerifyIdToken = (idToken: string) => Promise<VerifiedToken>;

/** 앱이 바깥에서 받는 것. 테스트는 PGlite와 가짜 토큰 확인을 넘긴다. */
export type AppDeps = {
  verifyIdToken: VerifyIdToken;
  db: Db;
};

export type AppEnv = {
  Variables: {
    user: CurrentUser;
  };
};

export type App = Hono<AppEnv>;
