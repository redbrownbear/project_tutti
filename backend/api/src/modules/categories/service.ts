import type { SqlExecutor } from '../../lib/db/migrate.js';

export type Category = {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  mediaTypes: string[];
  sortOrder: number;
  /** false면 '오픈 예정' — 목록에만 보이고 등록 · 신청은 받지 않는다. */
  isOpen: boolean;
  /** 음악 악기의 장르(classical · popular · gugak). 그 밖에는 null */
  genre: string | null;
};

type CategoryRow = {
  id: string;
  parent_id: string | null;
  slug: string;
  name: string;
  media_types: string[];
  sort_order: number;
  is_open: boolean;
  genre: string | null;
};

const COLUMNS = 'id, parent_id, slug, name, media_types, sort_order, is_open, genre';

function toCategory(r: CategoryRow): Category {
  return {
    id: r.id,
    parentId: r.parent_id,
    slug: r.slug,
    name: r.name,
    mediaTypes: r.media_types,
    sortOrder: r.sort_order,
    isOpen: r.is_open,
    genre: r.genre,
  };
}

/** 켜져 있는 카테고리 전부. 계층은 parentId로 클라이언트가 묶는다. */
export async function listCategories(db: SqlExecutor): Promise<Category[]> {
  const { rows } = await db.query<CategoryRow>(
    `select ${COLUMNS} from categories where is_active order by sort_order, name`,
  );
  return rows.map(toCategory);
}

/** 켜져 있는 카테고리 하나와 그 바로 아래 카테고리들. 없거나 꺼져 있으면 null. */
export async function getCategory(
  db: SqlExecutor,
  id: string,
): Promise<(Category & { children: Category[] }) | null> {
  const row = (await db.query<CategoryRow>(`select ${COLUMNS} from categories where id = $1 and is_active`, [id]))
    .rows[0];
  if (!row) return null;
  const children = await db.query<CategoryRow>(
    `select ${COLUMNS} from categories where parent_id = $1 and is_active order by sort_order, name`,
    [id],
  );
  return { ...toCategory(row), children: children.rows.map(toCategory) };
}
