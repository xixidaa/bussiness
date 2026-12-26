import { browserLogin, sessionCookie } from '../../../shared/web-session.js';
import express from 'express';
import { nanoid } from 'nanoid';
import { createHash, randomBytes } from 'crypto';
import {
  DEFAULT_ADMIN,
  findUserByAccount,
  isReservedAdminAccount,
  MAX_STORE_NAME_LENGTH,
  normalizeStoreName
} from '../../../shared/user-account.js';
import { createUser, readUsers, readUsersWithSecrets, updateUserStoreName } from '../storage.js';

import { issueSession, requireSession, revokeSession } from '../sessions.js';

const router = express.Router();

const ok = (res, data = null, message = 'success') => res.json({ code: 0, message, data });
const fail = (res, status, message) => res.status(status).json({ code: status, message, data: null });

function normalizeUserId(value) {
  const text = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{2,32}$/.test(text) ? text : '';
}

function normalizeUserName(value) {
  return String(value || '').trim().slice(0, 24);
}

function normalizePassword(value) {
  return String(value || '');
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, passwordSalt, ...safeUser } = user;
  return safeUser;
}

function hashPassword(password, salt = randomBytes(12).toString('hex')) {
  return {
    passwordSalt: salt,
    passwordHash: createHash('sha256').update(`${salt}:${password}`).digest('hex')
  };
}

router.get('/', requireSession, async (req, res, next) => {
  try {
    if (req.authUser.role !== 'admin') return fail(res, 403, '仅管理员可以查看用户列表');
    ok(res, await readUsers());
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const account = String(req.body?.account || req.body?.userId || '').trim();
    const password = normalizePassword(req.body?.password);
    if (!account || !password) return fail(res, 400, '请输入账号和密码');

    const user = findUserByAccount(await readUsersWithSecrets(), account);
    if (!user || (user.id === DEFAULT_ADMIN.id && password === 'admin123')) return fail(res, 401, '账号或密码不正确');

    const expected = hashPassword(password, user.passwordSalt || '').passwordHash;
    if (!user.passwordHash || expected !== user.passwordHash) {
      return fail(res, 401, '账号或密码不正确');
    }

    const data = { ...sanitizeUser(user), ...await issueSession(user.id) };
    if (req.webSession?.login) {
      const login = await browserLogin(data);
      res.set('Set-Cookie', login.cookie);
      return ok(res, login.data, '登录成功');
    }
    ok(res, data, '登录成功');
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireSession, (req, res) => ok(res, req.authUser));

router.patch('/me', requireSession, async (req, res, next) => {
  try {
    const storeName = normalizeStoreName(req.body?.storeName);
    if (storeName === null) return fail(res, 400, `请输入最多 ${MAX_STORE_NAME_LENGTH} 字的单行商店名称`);

    const user = await updateUserStoreName(req.authUser.id, storeName);
    if (!user) return fail(res, 401, '请先登录');
    ok(res, user, '商店名称已保存');
  } catch (error) {
    next(error);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    await revokeSession(req);
    if (req.webSession?.logout) res.set('Set-Cookie', sessionCookie('', 0));
    ok(res);
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const name = normalizeUserName(req.body?.name);
    const id = normalizeUserId(req.body?.id) || `user-${nanoid(8).toLowerCase()}`;
    const password = normalizePassword(req.body?.password);

    if (!name) return fail(res, 400, '用户名称不能为空');
    if (isReservedAdminAccount(id, name)) return fail(res, 400, '该账号名称为系统保留');
    if (password.length < 6) return fail(res, 400, '密码至少 6 位');

    const users = await readUsers();
    if (users.some((item) => item.id === id || item.name === name)) return fail(res, 409, '用户已存在');

    const now = new Date().toISOString();
    const user = {
      id,
      name,
      role: 'user',
      storeName: '',
      ...hashPassword(password),
      createdAt: now,
      updatedAt: now
    };

    ok(res, sanitizeUser(await createUser(user)), '新增成功');
  } catch (error) {
    next(error);
  }
});

export default router;
