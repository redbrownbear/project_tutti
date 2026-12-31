// 로컬 확인용 풍부한 데이터: 가입 7단계를 다 채운 선생님 여럿(사진 · 서류 확인 · 코멘트 상품 · 정산 계좌),
// 학생(w-buyer) 주문을 상태마다 하나씩(수락 대기 · 작성 중 · 자료 보완 요청 · 도착 · 학생 보완 요청 · 확인 완료 · 자동 환불).
// 시안(web_v16)과 화면을 나란히 놓고 볼 때 쓴다. 실패한 호출은 경고만 남기고 넘어간다.
import { deflateSync } from 'node:zlib';
import { transitionOrder } from '../../src/modules/orders/orderStates.js';
import type { World } from '../fixtures.js';

type Stored = Map<string, { body: Buffer; type: string }>;

/** 단색 PNG(사진 · 악보 자리 채움용) */
function png(w: number, h: number, [r, g, b]: [number, number, number]): Buffer {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

type Teacher = {
  uid: string;
  name: string;
  en?: string;
  gender: 'female' | 'male';
  birthYear: number;
  cat: string;
  headline: string;
  bio: string;
  line: string;
  goals: string[];
  levels: Record<string, string[]>;
  ages: string[];
  career: Record<string, unknown>;
  specialties: string[];
  style: string;
  price: number;
  perMinute: number;
  color: [number, number, number];
  docs: string[];
};

const TEACHERS: Teacher[] = [
  {
    uid: 't-yoon', name: '윤서진', en: 'Yoon Seojin', gender: 'female', birthYear: 1984, cat: 'music-piano',
    headline: '소리부터 해석까지 잡아 드려요', line: '한양대 겸임교수',
    bio: '서울예고와 서울대 음대를 거쳐 줄리아드와 쾰른에서 공부했어요. 지금은 한양대에서 학생들을 가르치고, 무대에서도 꾸준히 연주하고 있어요.\n입시와 콩쿠르를 준비하는 학생부터 수준급 곡에 도전하는 성인 학생까지, 지금 연주에서 가장 먼저 고칠 한 가지를 찾아 드려요.',
    goals: ['major', 'hadv'], levels: { major: ['음대 입시', '콩쿠르 · 유학'], hadv: ['수준급 곡 도전'] }, ages: ['teen', 'univ', 'adult'],
    career: {
      degree: 'dr',
      education: [
        { level: 'hs', school: '서울예술고등학교', status: 'graduated' },
        { level: 'un', school: '서울대학교 음악대학', major: '피아노', status: 'graduated' },
        { level: 'ms', school: '줄리아드 음악원', status: 'graduated' },
        { level: 'dr', school: '쾰른 음대 최고연주자과정', status: 'graduated' },
      ],
      teaching: [{ school: '한양대학교', role: 'adjunct' }, { school: '서울예술고등학교', role: 'arts_school' }],
      awards: [{ title: '쇼팽 국제 콩쿠르 3위', intl: true, year: 2010 }, { title: '동아음악콩쿠르 1위', year: 2006 }],
      judging: ['예고 · 음대 입시 심사 9년'],
      performing: ['서울시향 협연', '트리오 아르떼 단원'],
      management: '아르떼 매니지먼트',
    },
    specialties: ['입시', '콩쿠르', '음악 해석', '테크닉'],
    style: '처음에 영상을 끝까지 듣고 가장 먼저 고칠 한 가지를 정해요. 악보 위에는 마디 번호와 함께 운지 · 페달 · 프레이징을 직접 적고, 연습 순서까지 정리해 드려요.',
    price: 50000, perMinute: 10000, color: [214, 196, 178], docs: ['education', 'employment', 'award'],
  },
  {
    uid: 't-moon', name: '문태오', en: 'Taeo Moon', gender: 'male', birthYear: 1974, cat: 'music-piano',
    headline: '먼저 고칠 한 가지부터 짚어 드려요', line: '서울대 교수',
    bio: '서울예고와 서울대 음대를 거쳐 하노버 음대에서 공부했어요. 지금은 서울대 교수로 학생들을 가르치고 있어요.',
    goals: ['major'], levels: { major: ['콩쿠르 · 유학', '예중 · 예고 입시'] }, ages: ['ele', 'teen', 'univ'],
    career: {
      degree: 'dr',
      education: [{ level: 'hs', school: '서울예술고등학교' }, { level: 'un', school: '서울대학교 음악대학' }, { level: 'dr', school: '하노버 음대 최고연주자과정' }],
      teaching: [{ school: '서울대학교', role: 'full' }],
      awards: [{ title: '부조니 국제 콩쿠르 2위', intl: true }, { title: '리즈 국제 콩쿠르 입상', intl: true }, { title: '동아음악콩쿠르 1위' }],
      judging: ['음대 입시 · 국내외 콩쿠르 심사'],
    },
    specialties: ['입시', '콩쿠르', '반주', '이론 · 화성'],
    style: '악보 위에 마디 번호와 함께 운지 · 페달 · 프레이징을 직접 적고, 일주일 연습 계획을 함께 적어 드려요.',
    price: 150000, perMinute: 20000, color: [176, 186, 196], docs: ['education', 'employment', 'award'],
  },
  {
    uid: 't-jung', name: '정하린', en: 'Harin Jung', gender: 'female', birthYear: 1979, cat: 'music-violin',
    headline: '활 쓰는 법부터 무대 호흡까지', line: '이화여대 교수',
    bio: '이화여대와 쾰른 음대에서 공부했어요. 입시생과 전공생의 소리를 15년째 듣고 있어요.',
    goals: ['major', 'hobby'], levels: { major: ['음대 입시', '음대생 · 졸업 연주'], hobby: ['기초는 있음'] }, ages: ['teen', 'univ', 'adult'],
    career: {
      degree: 'ms',
      education: [{ level: 'un', school: '이화여자대학교 음악대학' }, { level: 'ms', school: '쾰른 음대' }],
      teaching: [{ school: '이화여자대학교', role: 'full' }],
      awards: [{ title: '고베 국제 콩쿠르 입상', intl: true }],
    },
    specialties: ['입시', '테크닉', '기초'],
    style: '한 번에 한 가지만 고쳐요. 영상에서 가장 눈에 띄는 습관 하나를 골라 악보 위에 표시해 드려요.',
    price: 80000, perMinute: 10000, color: [203, 184, 201], docs: ['education', 'employment'],
  },
  {
    uid: 't-han', name: '한상원', gender: 'male', birthYear: 1988, cat: 'music-piano',
    headline: '취미로 치는 분도 무대에 설 수 있게', line: '동아콩쿠르 1위',
    bio: '한예종을 졸업하고 독일에서 공부했어요. 성인 취미 학생을 많이 만나요.',
    goals: ['hobby', 'hadv'], levels: { hobby: ['완전 처음', '다시 시작'], hadv: ['꾸준히 하는 중', '발표회 · 연주회'] }, ages: ['adult', 'senior'],
    career: {
      degree: 'ms',
      education: [{ level: 'un', school: '한국예술종합학교' }, { level: 'ms', school: '베를린 한스 아이슬러 음대' }],
      awards: [{ title: '동아음악콩쿠르 1위' }],
      performing: ['실내악 트리오 활동'],
    },
    specialties: ['취미 · 성인', '기초', '음악 해석'],
    style: '어려운 말 없이, 오늘 연습할 것 세 가지만 적어 드려요.',
    price: 50000, perMinute: 10000, color: [186, 200, 184], docs: ['education', 'award'],
  },
  {
    uid: 't-lee', name: '이수정', en: 'Sujung Lee', gender: 'female', birthYear: 1981, cat: 'music-voice',
    headline: '한 곡을 끝까지 같이 봐요', line: '연세대 교수',
    bio: '이화여대와 빈 국립음대에서 공부했어요. 오페라 무대와 강단을 함께 지키고 있어요.',
    goals: ['major'], levels: { major: ['음대 입시', '콩쿠르 · 유학'] }, ages: ['teen', 'univ', 'adult'],
    career: {
      degree: 'dr',
      education: [{ level: 'un', school: '이화여자대학교 음악대학' }, { level: 'dr', school: '빈 국립음대' }],
      teaching: [{ school: '연세대학교', role: 'full' }],
      awards: [{ title: '퀸 엘리자베스 콩쿠르 성악 입상', intl: true }],
      performing: ['국립오페라단 주역'],
    },
    specialties: ['입시', '콩쿠르', '무대 · 오디션'],
    style: '가사와 호흡 자리를 악보에 직접 표시하고, 다시 녹음할 때 들을 곳을 적어 드려요.',
    price: 100000, perMinute: 15000, color: [221, 200, 176], docs: ['education', 'employment', 'award'],
  },
  {
    uid: 't-sung', name: '성정은', gender: 'female', birthYear: 1993, cat: 'music-piano',
    headline: '처음이어도 쉬운 말로 적어 드려요', line: '한예종 석사',
    bio: '한예종에서 석사를 마쳤어요. 초등 · 중등 학생과 다시 시작하는 성인을 가르쳐요.',
    goals: ['hobby', 'major'], levels: { hobby: ['완전 처음', '기초는 있음'], major: ['예중 · 예고 입시'] }, ages: ['kid', 'ele', 'teen'],
    career: {
      degree: 'ms',
      education: [{ level: 'un', school: '한국예술종합학교' }, { level: 'ms', school: '한국예술종합학교' }],
      awards: [{ title: '동아음악콩쿠르 2위' }],
      performing: ['실내악 트리오 활동'],
    },
    specialties: ['기초', '입시', '취미 · 성인'],
    style: '악보에 색을 나눠 적어요. 빨강은 꼭 고칠 곳, 파랑은 더 좋아질 곳이에요.',
    price: 50000, perMinute: 10000, color: [196, 204, 214], docs: ['education', 'award'],
  },
];

export async function seedRich(w: World, stored: Stored) {
  const warn = async (what: string, res: Response, ok = [200, 201]) => {
    if (!ok.includes(res.status)) console.warn('[seed]', what, res.status, (await res.clone().text()).slice(0, 200));
    return res;
  };
  const cat = async (slug: string) => (await w.db.query<{ id: string }>('select id from categories where slug = $1', [slug])).rows[0]!.id;
  /** 파일을 올린 것처럼 만들고, 브라우저가 실제로 받아 볼 수 있게 내용도 둔다 */
  const put = async (uid: string, purpose: string, fileName: string, mimeType: string, body: Buffer) => {
    const id = await w.upload(uid, { purpose, fileName, mimeType, sizeBytes: body.length });
    const path = (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [id])).rows[0]!.storage_path;
    stored.set(path, { body, type: mimeType });
    return id;
  };
  await w.db.query(`update app_settings set value = 'true' where key in ('trade_open', 'payout_account_open', 'self_settlement_enabled')`);

  const svc: Record<string, string> = {};
  const expert: Record<string, string> = {};
  for (const [i, tc] of TEACHERS.entries()) {
    const categoryId = await cat(tc.cat);
    const body = {
      displayName: tc.name, headline: tc.headline, bio: tc.bio, categoryIds: [categoryId], gender: tc.gender, birthYear: tc.birthYear, landingPhoto: true,
      englishName: tc.en ?? null, lessonGoals: tc.goals, lessonLevels: tc.levels, teachAges: tc.ages, lessonModes: ['comment'],
      career: tc.career, careerLine: tc.line, specialties: tc.specialties, teachingStyle: tc.style,
    };
    const created = await warn(`profile ${tc.name}`, await w.call('POST', '/experts/profile', tc.uid, body));
    if (created.status !== 201) continue;
    const id = (await w.json(created)).profile.id as string;
    expert[tc.uid] = id;
    await warn('contact', await w.call('PUT', '/experts/profile/contact', tc.uid, { phone: `010-5550-10${10 + i}`, email: `${tc.uid}@example.com` }));
    await warn('photo', await w.call('PUT', '/experts/profile/photo', tc.uid, { fileId: await put(tc.uid, 'profile', 'me.png', 'image/png', png(240, 300, tc.color)) }));
    for (const kind of tc.docs) {
      const title = { education: '학위증명서', employment: '재직증명서', award: '입상확인서' }[kind]!;
      const doc = await warn('doc', await w.call('POST', '/experts/profile/documents', tc.uid, { kind, title: `${title} · ${tc.name}.pdf`, fileId: await put(tc.uid, 'verification', `${kind}.pdf`, 'application/pdf', Buffer.from('%PDF-1.4 local')) }));
      if (doc.status === 201) await warn('doc verify', await w.call('POST', `/admin/expert-documents/${(await w.json(doc)).document.id}/verify`, 'w-admin', {}));
    }
    if (tc.uid === 't-yoon') await warn('media', await w.call('POST', '/experts/profile/media', tc.uid, { url: 'https://youtu.be/dQw4w9WgXcQ', title: '소개 영상' }));
    await warn('submit', await w.call('POST', '/experts/profile/submit', tc.uid));
    await warn('approve', await w.call('POST', `/admin/experts/${id}/approve`, 'w-admin', {}));
    await warn('career line', await w.call('POST', `/admin/experts/${id}/career-line`, 'w-admin', { action: 'verify', careerLine: tc.line }));
    const s = await warn('service', await w.call('POST', '/expert-services', tc.uid, { categoryId, title: '악보 코멘트', mediaType: 'video', priceKrw: tc.price, perMinuteKrw: tc.perMinute }));
    if (s.status === 201) svc[tc.uid] = (await w.json(s)).service.id;
    await warn('account', await w.call('PUT', '/payout-account', tc.uid, { bankCode: '004', accountNumber: `12345678${1000 + i}`, holderName: tc.name }));
  }

  // 악보마켓: 윤서진 2곡 · 문태오 1곡
  for (const [uid, title, composer, price] of [
    ['t-yoon', '쇼팽 발라드 1번', 'F. Chopin', 12000],
    ['t-yoon', '드뷔시 달빛', 'C. Debussy', 9000],
    ['t-moon', '베토벤 비창 2악장', 'L. v. Beethoven', 15000],
  ] as const) {
    const res = await warn('note', await w.call('POST', '/notes', uid, { categoryId: await cat('music-piano'), title, composer, priceKrw: price, previewPages: [1], copyrightConfirmed: true }));
    if (res.status !== 201) continue;
    const note = (await w.json(res)).note.id;
    for (const pg of [1, 2, 3]) await w.call('PUT', `/notes/${note}/pages/${pg}`, uid, { fileId: await put(uid, 'note_page', `p${pg}.png`, 'image/png', png(210, 297, [250, 249, 245])) });
    await warn('note submit', await w.call('POST', `/notes/${note}/submit`, uid));
    await warn('note approve', await w.call('POST', `/admin/notes/${note}/approve`, 'w-admin', {}));
  }

  // 주문: 학생 w-buyer, 선생님 윤서진(+ 문태오 1건)
  const B = 'w-buyer';
  const paid = async (teacher: string, buyer = B) => {
    const res = await warn('order', await w.call('POST', '/orders', buyer, { serviceId: svc[teacher] }));
    const id = (await w.json(res)).order.id as string;
    await w.db.transaction(async (tx) => {
      await transitionOrder(tx, id, 'paid', { actor: 'system', userId: null });
      await transitionOrder(tx, id, 'waiting_submission', { actor: 'system', userId: null });
    });
    return id;
  };
  const submit = async (id: string, buyer = B, extra: Record<string, unknown> = {}) => {
    const mediaId = await put(buyer, 'submission', 'ballade.mp4', 'video/mp4', Buffer.from('local video'));
    const res = await warn('submission', await w.call('POST', `/orders/${id}/submissions`, buyer, { mediaId, ...extra }));
    return (await w.json(res)).submission?.id as string;
  };
  const deliver = async (id: string, sub: string, teacher: string) => {
    await warn('accept', await w.call('POST', `/orders/${id}/review/start`, teacher));
    await warn('comment', await w.call('POST', `/submissions/${sub}/comments`, teacher, { targetType: 'general', body: '마디 12 — 페달을 반 박자 늦게 바꾸세요. 화음이 바뀌는 첫 박을 듣고 밟아요.' }));
    await warn('comment', await w.call('POST', `/submissions/${sub}/comments`, teacher, { targetType: 'time', timeMs: 42000, body: '여기서 템포가 급해져요. 70%로 낮춰 왼손만 먼저 연습해요.' }), [200, 201, 400]);
    // 코멘트 노트(악보 위 필기) 두 쪽 — 학생 화면의 「PDF 내려받기 · 이미지로 내려받기」 확인용
    for (const pageNo of [1, 2]) {
      const attachmentFileId = await put(teacher, 'feedback_page', `note-${pageNo}.png`, 'image/png', png(420, 594, [250, 249, 245]));
      await warn('page', await w.call('POST', `/submissions/${sub}/comments`, teacher, { targetType: 'general', attachmentFileId, pageNo }));
    }
    await warn('finish', await w.call('POST', `/orders/${id}/review/finish`, teacher));
  };
  const T = 't-yoon';
  if (svc[T]) {
    // 1) 수락 대기
    await submit(await paid(T));
    // 2) 작성 중(수락함)
    const o2 = await paid(T);
    await submit(o2);
    await warn('accept', await w.call('POST', `/orders/${o2}/review/start`, T));
    // 3) 선생님이 자료 보완 요청
    const o3 = await paid(T);
    await submit(o3);
    await w.call('POST', `/orders/${o3}/review/start`, T);
    await warn('revision', await w.call('POST', `/orders/${o3}/revision-request`, T, { reason: '악보 2쪽이 잘려 있어요. 전체가 보이게 다시 올려 주세요.' }));
    // 4) 도착(학생 확인 기다림)
    const o4 = await paid(T);
    await deliver(o4, await submit(o4), T);
    // 5) 학생이 보완 요청
    const o5 = await paid(T);
    await deliver(o5, await submit(o5), T);
    await warn('fix', await w.call('POST', `/orders/${o5}/fix-request`, B, { reasonCode: 'position', body: '2번 코멘트가 다른 마디에 적혀 있어요.' }));
    // 6) 확인 완료 + 리뷰
    const o6 = await paid(T);
    await deliver(o6, await submit(o6), T);
    await warn('complete', await w.call('POST', `/orders/${o6}/complete`, B));
    await warn('review', await w.call('POST', `/orders/${o6}/review`, B, { stars: 5, tags: [], body: '마디마다 뭘 고쳐야 하는지 한눈에 보여서 좋았어요.' }));
    // 7) 수락 기한이 지나 자동 환불
    const o7 = await paid(T);
    await submit(o7);
    await w.db.query(`update orders set due_at = now() - interval '1 minute' where id = $1`, [o7]);
    await w.app.request('/jobs/orders', { method: 'POST', headers: { 'X-Jobs-Token': 'local-jobs' } });
    // 시안 v17 「내 코멘트」의 나머지 경우. 신청 정보(목표별 칸 · 질문)도 채운다
    const jobs = () => w.app.request('/jobs/orders', { method: 'POST', headers: { 'X-Jobs-Token': 'local-jobs' } });
    const back = (what: string, id: string) => w.db.query(`update orders set ${what} = now() - interval '1 minute' where id = $1`, [id]);
    const EXAM = { pieceTitle: '발라드 1번 Op.23', composer: '쇼팽', request: { goal: '음대 입시', goalGroup: 'major', schools: ['서울대', '한예종'], track: 'susi', age: 18, currentSchool: 'high', questions: ['코다에서 왼손이 자꾸 늦어요. 어떻게 연습하면 좋을까요?', '도입부 루바토가 과한가요?'] }, wantScores: true };
    const CONTEST = { pieceTitle: '소나타 K.330 1악장', composer: '모차르트', request: { goal: '콩쿠르 · 유학', goalGroup: 'major', eventName: '음악춘추 콩쿠르', eventDate: '2027-03-14', eventPart: '고등부', age: 17, currentSchool: 'high', questions: ['반복할 때 무엇을 다르게 하면 좋을까요?'] } };
    const HOBBY = { pieceTitle: '달빛', composer: '드뷔시', request: { goal: '꾸준히 하는 중', goalGroup: 'hadv' }, anonymous: true };
    const askRevision = async (id: string) => {
      await w.call('POST', `/orders/${id}/review/start`, T);
      await warn('revision', await w.call('POST', `/orders/${id}/revision-request`, T, { reason: '연주 앞부분 소리가 끊겨요. 처음부터 다시 올려 주세요.' }));
    };
    const askFix = async (id: string) => warn('fix', await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer', body: '두 번째 질문 답이 없어요.' }));
    // 8) 자료를 다시 올렸고 선생님이 확인 중
    const o8 = await paid(T);
    await submit(o8, B, EXAM);
    await askRevision(o8);
    await submit(o8, B, { resubmitNote: '앞부분부터 다시 찍었어요.' });
    // 9) 자료를 안 올려 코멘트 없이 종료
    const o9 = await paid(T);
    await submit(o9, B, CONTEST);
    await askRevision(o9);
    await w.db.query(`update order_status_history set created_at = now() - interval '30 days' where order_id = $1 and to_status = 'revision_requested'`, [o9]);
    // 10) 마감이 지나 자동 환불
    const o10 = await paid(T);
    await submit(o10, B, HOBBY);
    await w.call('POST', `/orders/${o10}/review/start`, T);
    await back('due_at', o10);
    await jobs();
    // 11) 마감을 하루 미룸
    const o11 = await paid(T);
    await submit(o11, B, EXAM);
    await w.call('POST', `/orders/${o11}/review/start`, T);
    await warn('extend', await w.call('POST', `/orders/${o11}/extend-deadline`, T));
    // 12) 보완 답 도착(고친 코멘트) · 13) 답장
    const o12 = await paid(T);
    await deliver(o12, await submit(o12, B, EXAM), T);
    await askFix(o12);
    await warn('resend', await w.call('POST', `/orders/${o12}/fix-request/resend`, T));
    const o13 = await paid(T);
    await deliver(o13, await submit(o13, B, CONTEST), T);
    await askFix(o13);
    await warn('reply', await w.call('POST', `/orders/${o13}/fix-request/reply`, T, { body: '두 번째 질문은 2쪽 24마디 옆에 적어 두었어요.' }));
    // 14) 선생님이 3일 안에 답하지 않아 운영팀 확인 중
    const o14 = await paid(T);
    await deliver(o14, await submit(o14, B, EXAM), T);
    await askFix(o14);
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute' where order_id = $1`, [o14]);
    await jobs();
    // 15) 도착 7일 뒤 자동 확인
    const o15 = await paid(T);
    await deliver(o15, await submit(o15, B, HOBBY), T);
    await w.db.query(`update orders set delivered_at = now() - interval '30 days' where id = $1`, [o15]);
    await jobs();
    // 16) 수락 전에 직접 취소
    const o16 = await paid(T);
    await submit(o16, B, EXAM);
    await warn('cancel', await w.call('POST', `/orders/${o16}/cancel`, B, {}));
    // 다른 학생 주문 2건(선생님 화면이 비지 않게)
    for (const buyer of ['w-buyer2', 'w-buyer3']) {
      await w.call('GET', '/auth/me', buyer);
      const o = await paid(T, buyer);
      await submit(o, buyer);
    }
  }
  if (svc['t-moon']) {
    const o = await paid('t-moon');
    await deliver(o, await submit(o), 't-moon');
    await w.call('POST', `/orders/${o}/complete`, B);
    await w.call('POST', `/orders/${o}/review`, B, { stars: 5, tags: [], body: '입시곡 해석에 큰 도움이 됐어요.' });
  }
  // 찜
  for (const uid of ['t-yoon', 't-moon']) if (expert[uid]) await w.call('PUT', `/me/favorites/${expert[uid]}`, B);
  return { expert, svc };
}
