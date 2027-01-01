import { findSessionUser } from './sessions.js';
import {
  CATEGORY_ICON_KEYS,
  DEFAULT_PRODUCT_CATEGORIES,
  QUICK_CATEGORY_LIMIT,
  isValidCategoryIconKey,
  matchCategoryIcon,
  normalizeCategoryName
} from '../../shared/product-categories.js';

const MAX_CATEGORY_NAME_LENGTH = 16;

function json(data = null, message = 'success', code = 0, status = 200) {
  return Response.json({ code, message, data }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(status, message) {
  return json(null, message, status, status);
}

async function requireCurrentUser(db, request) {
  const user = await findSessionUser(db, request);
  return user ? { userId: user.id } : { response: fail(401, '请先登录') };
}

async function addColumnIfMissing(db, table, column, definition) {
  const { results } = await db.prepare(`PRAGMA table_info('${table}')`).run();
  if (!Array.isArray(results) || results.length === 0) return;
  if (results.some((item) => item.name === column)) return;
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  } catch (error) {
    if (!/duplicate column/i.test(String(error?.message || ''))) throw error;
  }
}

export async function ensureCategoryTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS product_categories (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      name TEXT NOT NULL,
      iconKey TEXT NOT NULL DEFAULT 'other',
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    )`),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_product_categories_user_name ON product_categories (userId, name)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_product_categories_user_sort ON product_categories (userId, sortOrder, createdAt)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS user_category_recent (
      userId TEXT NOT NULL,
      categoryId TEXT NOT NULL,
      usedAt TEXT NOT NULL,
      PRIMARY KEY (userId, categoryId)
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_user_category_recent_user_time ON user_category_recent (userId, usedAt DESC)')
  ]);
  await addColumnIfMissing(db, 'receipts', 'categoryId', 'TEXT');
  await addColumnIfMissing(db, 'receipt_items', 'categoryId', 'TEXT');
}

async function seedDefaultCategories(db, userId) {
  const existingResult = await db.prepare(
    'SELECT id, name FROM product_categories WHERE userId = ?'
  ).bind(userId).run();
  const rows = existingResult.results || [];
  const now = new Date().toISOString();
  if (!rows.length) {
    await db.batch(DEFAULT_PRODUCT_CATEGORIES.map((item, index) => db.prepare(
      `INSERT OR IGNORE INTO product_categories (id, userId, name, iconKey, sortOrder, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(`cat_${userId}_${item.iconKey}`, userId, item.name, item.iconKey, (index + 1) * 10, now, now)));
    return;
  }

  // 兼容已初始化旧版默认品类的账号：补齐白酒、啤酒，保留原「酒」及改名记录。
  // 固定 ID 已存在即视为已补齐，后续给白酒/啤酒改名不会触发重建。
  const ids = new Set(rows.map((row) => row.id));
  const names = new Set(rows.map((row) => row.name));
  const maxResult = await db.prepare(
    'SELECT COALESCE(MAX(sortOrder), 0) AS maxSort FROM product_categories WHERE userId = ?'
  ).bind(userId).run();
  let sortOrder = Number(maxResult.results?.[0]?.maxSort || 0);
  const missing = DEFAULT_PRODUCT_CATEGORIES.filter((item) =>
    ['liquor', 'beer'].includes(item.iconKey)
      && !ids.has(`cat_${userId}_${item.iconKey}`)
      && !names.has(item.name));
  if (!missing.length) return;
  await db.batch(missing.map((item) => {
    sortOrder += 10;
    return db.prepare(
      `INSERT OR IGNORE INTO product_categories (id, userId, name, iconKey, sortOrder, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(`cat_${userId}_${item.iconKey}`, userId, item.name, item.iconKey, sortOrder, now, now);
  }));
}

function normalizeCategoryRow(row) {
  return {
    id: row.id,
    name: row.name,
    iconKey: isValidCategoryIconKey(row.iconKey) ? row.iconKey : 'other',
    sortOrder: Number(row.sortOrder || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function listCategories(db, userId) {
  await seedDefaultCategories(db, userId);
  const categoriesResult = await db.prepare(
    `SELECT id, name, iconKey, sortOrder, createdAt, updatedAt
     FROM product_categories WHERE userId = ?
     ORDER BY sortOrder ASC, createdAt ASC, id ASC`
  ).bind(userId).run();
  const recentResult = await db.prepare(
    `SELECT c.id, c.name, c.iconKey, r.usedAt
     FROM user_category_recent r
     JOIN product_categories c ON c.id = r.categoryId AND c.userId = r.userId
     WHERE r.userId = ?
     ORDER BY r.usedAt DESC, c.sortOrder ASC, c.id ASC
     LIMIT ?`
  ).bind(userId, QUICK_CATEGORY_LIMIT).run();
  return {
    categories: (categoriesResult.results || []).map(normalizeCategoryRow),
    recent: (recentResult.results || []).map(normalizeCategoryRow)
  };
}

export async function handleProductCategoriesRead(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  return json(await listCategories(db, auth.userId));
}

export async function handleProductCategoriesWrite(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (!['create', 'update', 'reorder'].includes(action)) return fail(400, '无效的品类操作');
  if (action === 'reorder') {
    await seedDefaultCategories(db, auth.userId);
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 200
      || ids.some((id) => typeof id !== 'string' || !id)) {
      return fail(400, '排序列表格式不正确');
    }
    if (new Set(ids).size !== ids.length) return fail(400, '排序列表存在重复品类');
    const { results: rows } = await db.prepare(
      'SELECT id FROM product_categories WHERE userId = ?'
    ).bind(auth.userId).run();
    const existingIds = new Set((rows || []).map((row) => row.id));
    if (existingIds.size !== ids.length || ids.some((id) => !existingIds.has(id))) {
      return fail(409, '品类列表已变化，请刷新后重试');
    }
    await db.batch(ids.map((id, index) => db.prepare(
      'UPDATE product_categories SET sortOrder = ? WHERE userId = ? AND id = ?'
    ).bind((index + 1) * 10, auth.userId, id)));
    return json(await listCategories(db, auth.userId), '排序已保存');
  }
  const name = normalizeCategoryName(body.name);
  if (!name) return fail(400, '请输入品类名称');
  if ([...name].length > MAX_CATEGORY_NAME_LENGTH) return fail(400, `品类名称最多 ${MAX_CATEGORY_NAME_LENGTH} 个字`);
  if (body.iconKey !== undefined && !isValidCategoryIconKey(body.iconKey)) {
    return fail(400, '图标不在内置图标库中');
  }

  await seedDefaultCategories(db, auth.userId);
  const now = new Date().toISOString();

  if (action === 'create') {
    const duplicate = await db.prepare(
      'SELECT id FROM product_categories WHERE userId = ? AND name = ? COLLATE NOCASE'
    ).bind(auth.userId, name).run();
    if (duplicate.results?.length) return fail(409, '品类名称已存在');
    const maxResult = await db.prepare(
      'SELECT COALESCE(MAX(sortOrder), 0) AS maxSort FROM product_categories WHERE userId = ?'
    ).bind(auth.userId).run();
    const sortOrder = Number(maxResult.results?.[0]?.maxSort || 0) + 10;
    const iconKey = isValidCategoryIconKey(body.iconKey) ? body.iconKey : matchCategoryIcon(name);
    const category = {
      id: `cat_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      userId: auth.userId,
      name,
      iconKey,
      sortOrder,
      createdAt: now,
      updatedAt: now
    };
    try {
      await db.prepare(
        `INSERT INTO product_categories (id, userId, name, iconKey, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(category.id, category.userId, category.name, category.iconKey, category.sortOrder, now, now).run();
    } catch (error) {
      if (/unique/i.test(String(error?.message || ''))) return fail(409, '品类名称已存在');
      throw error;
    }
    return json({ category: normalizeCategoryRow(category), ...(await listCategories(db, auth.userId)) }, '已新增品类');
  }

  if (typeof body.id !== 'string' || !body.id) return fail(400, '缺少品类标识');
  const { results: rows } = await db.prepare(
    'SELECT id, name, iconKey, sortOrder, createdAt, updatedAt FROM product_categories WHERE userId = ? AND id = ?'
  ).bind(auth.userId, body.id).run();
  const existing = rows?.[0];
  if (!existing) return fail(404, '品类不存在');
  const duplicate = await db.prepare(
    'SELECT id FROM product_categories WHERE userId = ? AND id <> ? AND name = ? COLLATE NOCASE'
  ).bind(auth.userId, existing.id, name).run();
  if (duplicate.results?.length) return fail(409, '品类名称已存在');
  const iconKey = isValidCategoryIconKey(body.iconKey) ? body.iconKey : existing.iconKey;
  await db.prepare(
    'UPDATE product_categories SET name = ?, iconKey = ?, updatedAt = ? WHERE userId = ? AND id = ?'
  ).bind(name, iconKey, now, auth.userId, existing.id).run();
  return json({
    category: normalizeCategoryRow({ ...existing, name, iconKey, updatedAt: now }),
    ...(await listCategories(db, auth.userId))
  }, '已保存品类');
}

export async function resolveCategoryForWrite(db, userId, raw) {
  if (raw === undefined) return { provided: false, categoryId: null, error: '' };
  if (raw === null || raw === '') return { provided: true, categoryId: null, error: '' };
  if (typeof raw !== 'string') return { provided: true, categoryId: null, error: '商品品类格式不正确' };
  const categoryId = raw.trim();
  if (!categoryId) return { provided: true, categoryId: null, error: '' };
  const { results } = await db.prepare(
    'SELECT id FROM product_categories WHERE userId = ? AND id = ?'
  ).bind(userId, categoryId).run();
  if (!results?.length) return { provided: true, categoryId: null, error: '所选商品品类不存在，请刷新后重试' };
  return { provided: true, categoryId, error: '' };
}

export function recentCategoryStatement(db, userId, categoryId, usedAt = new Date().toISOString()) {
  if (!categoryId) return null;
  // 同一毫秒内连续保存时用递增序号打破并列，保证“最近使用”严格按最近一次选择排序。
  return db.prepare(
    `INSERT INTO user_category_recent (userId, categoryId, usedAt)
     VALUES (?, ?, ? || '-' || printf('%06d', (SELECT COALESCE(MAX(rowid), 0) + 1 FROM user_category_recent)))
     ON CONFLICT(userId, categoryId) DO UPDATE SET usedAt = excluded.usedAt`
  ).bind(userId, categoryId, usedAt);
}
