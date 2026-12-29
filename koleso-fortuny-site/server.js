import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
await mkdir(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'wheel.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    button_label TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS prizes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 1 CHECK(weight BETWEEN 0 AND 100000),
    enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS spins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prize_id INTEGER,
    prize_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS spins_created_idx ON spins(created_at DESC);
`);
if (!db.prepare('SELECT id FROM settings WHERE id=1').get()) {
  db.prepare('INSERT INTO settings(id,title,subtitle,button_label) VALUES(1,?,?,?)')
    .run('Колесо Фортуны', 'Испытай удачу. Один поворот — один шанс!', 'Крутить колесо');
}
if (!db.prepare('SELECT id FROM prizes LIMIT 1').get()) {
  const seed = [
    ['Скидка 10%', '#0142E8', 30],
    ['Подарок', '#00C06D', 20],
    ['Ещё попытка', '#FF5100', 20],
    ['Главный приз', '#0142E8', 10],
    ['Сюрприз', '#00C06D', 20],
    ['Спасибо за участие', '#0D0D0D', 20]
  ];
  const insert = db.prepare('INSERT INTO prizes(name,color,weight,enabled,sort_order) VALUES(?,?,?,?,?)');
  seed.forEach(([name, color, weight], i) => insert.run(name, color, weight, 1, i));
}

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me-local';
// The beginner build is deliberately local-only: no password is needed on the
// same computer, and the server cannot be reached by other devices on the LAN.
const LOCAL_ONLY = process.env.LOCAL_ONLY !== '0';
if (!LOCAL_ONLY && !process.env.ADMIN_PASSWORD) {
  console.error('Set ADMIN_PASSWORD before allowing network access.');
  process.exit(1);
}
const sessions = new Map();
const spinsByIp = new Map();
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
function getCookie(req, key) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(new RegExp('(?:^|; )' + key + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : '';
}
function isAdmin(req) {
  if (LOCAL_ONLY) return true;
  const sid = getCookie(req, 'wheel_admin');
  const expires = sessions.get(sid);
  if (!expires || expires < Date.now()) {
    sessions.delete(sid);
    return false;
  }
  sessions.set(sid, Date.now() + 12 * 60 * 60 * 1000);
  return true;
}
function requireAdmin(req, res) {
  if (isAdmin(req)) return true;
  json(res, 401, { error: 'Нужно войти в админ-панель' });
  return false;
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error('Слишком большой запрос');
  }
  return raw ? JSON.parse(raw) : {};
}
function safeEqual(a, b) {
  const aa = createHash('sha256').update(String(a)).digest();
  const bb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(aa, bb);
}
function allPrizes(enabledOnly = false) {
  return db.prepare(`SELECT id,name,color,weight,enabled,sort_order FROM prizes ${enabledOnly ? 'WHERE enabled=1' : ''} ORDER BY sort_order,id`).all()
    .map(p => ({ ...p, enabled: Boolean(p.enabled) }));
}
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.pathname;
  try {
    if (req.method === 'GET' && route === '/api/config') {
      const settings = db.prepare('SELECT title,subtitle,button_label FROM settings WHERE id=1').get();
      return json(res, 200, { settings, prizes: allPrizes(true).filter(p => p.weight > 0) });
    }
    if (req.method === 'POST' && route === '/api/spin') {
      const ip = req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      if (now - (spinsByIp.get(ip) || 0) < 1500) return json(res, 429, { error: 'Подожди немного перед следующим вращением' });
      spinsByIp.set(ip, now);
      const prizes = allPrizes(true).filter(p => p.weight > 0);
      const total = prizes.reduce((sum, p) => sum + p.weight, 0);
      if (!total) return json(res, 400, { error: 'Сейчас нет доступных призов' });
      let draw = randomInt(total);
      let winnerIndex = 0;
      for (let i=0; i<prizes.length; i++) {
        draw -= prizes[i].weight;
        if (draw < 0) { winnerIndex = i; break; }
      }
      const winner = prizes[winnerIndex];
      db.prepare('INSERT INTO spins(prize_id,prize_name) VALUES(?,?)').run(winner.id, winner.name);
      return json(res, 200, { prize: winner, index: winnerIndex, count: prizes.length });
    }
    if (req.method === 'POST' && route === '/api/admin/login') {
      if (LOCAL_ONLY) return json(res, 200, { ok: true });
      const body = await readBody(req);
      if (!safeEqual(body.password || '', ADMIN_PASSWORD)) return json(res, 401, { error: 'Пароль не подошёл' });
      const sid = randomBytes(32).toString('base64url');
      sessions.set(sid, Date.now() + 12 * 60 * 60 * 1000);
      const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
      return json(res, 200, { ok: true }, { 'set-cookie': `wheel_admin=${encodeURIComponent(sid)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}` });
    }
    if (req.method === 'POST' && route === '/api/admin/logout') {
      const sid = getCookie(req, 'wheel_admin');
      sessions.delete(sid);
      return json(res, 200, { ok: true }, { 'set-cookie': 'wheel_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (route.startsWith('/api/admin/')) {
      if (!requireAdmin(req, res)) return;
      if (req.method === 'GET' && route === '/api/admin/data') {
        const settings = db.prepare('SELECT title,subtitle,button_label FROM settings WHERE id=1').get();
        const spins = db.prepare('SELECT id,prize_name,created_at FROM spins ORDER BY id DESC LIMIT 100').all();
        return json(res, 200, { settings, prizes: allPrizes(), spins });
      }
      if (req.method === 'PUT' && route === '/api/admin/settings') {
        const b = await readBody(req);
        const clean = [b.title, b.subtitle, b.button_label].map(x => String(x ?? '').trim());
        if (clean.some(x => !x) || clean.some(x => x.length > 180)) return json(res, 400, { error: 'Заполни все поля (до 180 символов)' });
        db.prepare('UPDATE settings SET title=?,subtitle=?,button_label=? WHERE id=1').run(...clean);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && route === '/api/admin/prizes') {
        const b = await readBody(req);
        const name = String(b.name || '').trim();
        const color = String(b.color || '').toUpperCase();
        const weight = Number(b.weight);
        if (!name || name.length > 80 || !/^#[0-9A-F]{6}$/.test(color) || !Number.isInteger(weight) || weight < 0 || weight > 100000) return json(res, 400, { error: 'Проверь название, цвет и вес приза' });
        const max = db.prepare('SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM prizes').get().next;
        const result = db.prepare('INSERT INTO prizes(name,color,weight,enabled,sort_order) VALUES(?,?,?,?,?)').run(name,color,weight,b.enabled === false ? 0 : 1,max);
        return json(res, 201, { id: Number(result.lastInsertRowid) });
      }
      const prizeMatch = route.match(/^\/api\/admin\/prizes\/(\d+)$/);
      if (prizeMatch) {
        const id = Number(prizeMatch[1]);
        if (req.method === 'PUT') {
          const b = await readBody(req);
          const name = String(b.name || '').trim();
          const color = String(b.color || '').toUpperCase();
          const weight = Number(b.weight);
          if (!name || name.length > 80 || !/^#[0-9A-F]{6}$/.test(color) || !Number.isInteger(weight) || weight < 0 || weight > 100000) return json(res, 400, { error: 'Проверь название, цвет и вес приза' });
          const r = db.prepare('UPDATE prizes SET name=?,color=?,weight=?,enabled=?,sort_order=? WHERE id=?')
            .run(name,color,weight,b.enabled ? 1 : 0,Number(b.sort_order)||0,id);
          return r.changes ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Приз не найден' });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM prizes WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if (req.method === 'DELETE' && route === '/api/admin/spins') {
        db.prepare('DELETE FROM spins').run();
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Не найдено' });
    }
    const file = route === '/' ? 'index.html' : route === '/admin' || route === '/admin/' ? 'admin.html' : route.replace(/^\//,'');
    const target = path.resolve(PUBLIC, file);
    if (!target.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: 'Нет доступа' });
    try {
      const data = await readFile(target);
      res.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
      return res.end(data);
    } catch {
      return json(res, 404, { error: 'Файл не найден' });
    }
  } catch (error) {
    console.error(error);
    return json(res, 400, { error: error.message || 'Ошибка запроса' });
  }
}
const port = Number(process.env.PORT || 3000);
const host = LOCAL_ONLY ? '127.0.0.1' : '0.0.0.0';
http.createServer(handle).listen(port, host, () => console.log(`Колесо Фортуны работает: http://localhost:${port}${LOCAL_ONLY ? ' (только на этом компьютере)' : ''}`));
