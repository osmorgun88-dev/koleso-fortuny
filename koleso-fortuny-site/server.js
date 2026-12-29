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
`);
if (!db.prepare('SELECT id FROM settings WHERE id=1').get()) {
  db.prepare('INSERT INTO settings(id,title,subtitle,button_label) VALUES(1,?,?,?)')
    .run('Колесо Фортуны', 'Испытай удачу. Один поворот — один шанс!', 'Крутить колесо');
}
const ADMIN_PASSWORD=process.env.ADMIN_PASSWORD
if(!ADMIN_PASSWORD) throw Error('Задайте ADMIN_PASSWORD')
db.exec(`CREATE TABLE IF NOT EXISTS roster(id INTEGER PRIMARY KEY,rev INTEGER,body TEXT,options TEXT);
INSERT OR IGNORE INTO roster VALUES(1,0,'[]','{"exclude":false,"duration":5,"confetti":true,"sound":false,"counter":true}');
CREATE TABLE IF NOT EXISTS winners(id INTEGER PRIMARY KEY,name TEXT,num INTEGER,at INTEGER);`)
const read=()=>db.prepare('SELECT * FROM roster WHERE id=1').get()
function save(state,rows,options){
 const result=db.prepare('UPDATE roster SET body=?,options=?,rev=rev+1 WHERE id=1 AND rev=?').run(JSON.stringify(rows),JSON.stringify(options),state.rev)
 if(!result.changes)throw Error('Список изменился. Обновите страницу')
}
let event=null
db.exec('CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY, shape TEXT NOT NULL, expires INTEGER NOT NULL)')
function deviceId(token){
  return createHash('sha256').update(token).update(ADMIN_PASSWORD).digest('hex')
}
const sessions = new Map();
const failures = new Map();
setInterval(()=>{
 for(const [key,until] of sessions) if(until<Date.now()) sessions.delete(key)
 for(const [key,entry] of failures) if(entry.until<Date.now()) failures.delete(key)
},60000).unref();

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
  req.setEncoding("utf8")
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 600_000) throw new Error('Слишком большой запрос');
  }
  return raw ? JSON.parse(raw) : {};
}
function safeEqual(a, b) {
  const aa = createHash('sha256').update(String(a)).digest();
  const bb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(aa, bb);
}
async function handle(req, res) {
  const url = new URL('http://localhost'+req.url);
  const route = url.pathname;
  try {
    if(req.method!=='GET' && !req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'Нужен JSON'})
    if(route==='/api/config' || route==='/api/admin/data' || route==='/api/spin' || route==='/api/admin/list'){
      const admin=isAdmin(req)
      if(!admin && route!=='/api/config')return json(res,401,{error:'Войдите в админ-панель'})
      const b=req.method==='GET'?{}:await readBody(req)
      const state=read(),rows=JSON.parse(state.body),options=JSON.parse(state.options)
      const active=rows.map((p,i)=>({...p,num:i+1})).filter(p=>p.enabled)
      const settings=db.prepare('SELECT * FROM settings WHERE id=1').get()
      if(route==='/api/config'){
        return json(res,200,{admin,settings,options,rev:state.rev,count:active.length,
          active:admin?active:[],event:event?.end>Date.now()?(admin?event:{...event,active:event.active.map(({num})=>({num,name:'№ '+num}))}):null,now:Date.now()})
      }
      if(route==='/api/admin/data')return json(res,200,{settings,options,rows,rev:state.rev,spins:db.prepare('SELECT * FROM winners ORDER BY id DESC').all()})
      if(b.rev!==state.rev)throw Error('Список изменился на другом экране. Скопируйте правки и обновите страницу.')
      if(event?.end>Date.now())throw Error('Дождитесь конца вращения')
      if(route==='/api/admin/list' && req.method==='PUT'){
        if(!Array.isArray(b.rows)||b.rows.length>500)throw Error('Можно добавить до 500 участников')
        const clean=b.rows.map(p=>{
          const name=String(p.name??'').trim().replace(/\s+/g,' ')
          if(!name||name.length>160)throw Error('ФИО должно содержать от 1 до 160 символов')
          return {name,enabled:p.enabled===true}
        })
        save(state,clean,options)
        event=null
        return json(res,200,{rows:clean,rev:state.rev+1})
      }
      if(route==='/api/spin' && req.method==='POST'){
        if(!active.length)throw Error('Нет активных участников')
        const index=randomInt(active.length),winner=active[index],at=Date.now()
        if(options.exclude)rows[winner.num-1].enabled=false
        db.exec('BEGIN IMMEDIATE')
        try{
          save(state,rows,options)
          db.prepare('INSERT INTO winners(name,num,at) VALUES(?,?,?)').run(winner.name,winner.num,at)
          db.exec('COMMIT')
        }catch(e){db.exec('ROLLBACK');throw e}
        event={at,end:at+options.duration*1000,index,active,options}
        return json(res,200,{winner:{...winner,at},rev:state.rev+1,end:event.end})
      }
      throw Error('Неверный метод')
    }
    const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host)
    const flags='; HttpOnly; SameSite=Strict; Path=/'+(local?'':'; Secure')
    const device=deviceId(getCookie(req,'wheel_device'))
    if(req.method==='GET' && route==='/api/device'){
      const known=db.prepare('SELECT 1 FROM devices WHERE token=? AND expires>?').get(device,Date.now())
      return json(res,200,{trusted:!!known})
    }
    if (req.method === 'POST' && route === '/api/admin/login') {
      if(!local && req.headers['x-forwarded-proto']!=='https')
        return json(res,403,{error:'Для входа нужен HTTPS или SSH-туннель.'})
      const body = await readBody(req);
      const cookies=[]
      const shape=body.shape
      if(shape!==undefined && !['circle','square','triangle'].includes(shape))
        return json(res,400,{error:'Выберите фигуру'})
      if(shape && !body.password){
        // Consume the device credential before checking. Only one guess per token.
        const row=db.prepare('DELETE FROM devices WHERE token=? RETURNING shape, expires').get(device)
        if(!row || row.expires<=Date.now() || row.shape!==shape)
          return json(res,401,{error:'Подтвердите устройство паролем заново.'},{'set-cookie':'wheel_device=; Max-Age=0'+flags})
      }else{
      const ip=req.headers['x-real-ip']||req.socket.remoteAddress
      const entry=failures.get(ip)
      if(entry?.until>Date.now()&&entry.count>=10)return json(res,429,{error:'Повторите через минуту'})
      if (!safeEqual(body.password || '', ADMIN_PASSWORD)){
        failures.set(ip,{until:Date.now()+60000,count:entry?.until>Date.now()?entry.count+1:1})
        return json(res,401,{error:'Пароль не подошёл'})
      }
      failures.delete(ip)
      }
      if(shape){
        const token=randomBytes(32).toString('base64url')
        db.prepare('DELETE FROM devices WHERE token=? OR expires<=?').run(device,Date.now())
        db.prepare('INSERT INTO devices VALUES(?,?,?)').run(deviceId(token),shape,Date.now()+2592000000)
        cookies.push('wheel_device='+token+'; Max-Age=2592000'+flags)
      }
      const sid=randomBytes(32).toString('base64url')
      sessions.set(sid,Date.now()+43200000)
      cookies.unshift('wheel_admin='+sid+'; Max-Age=43200'+flags)
      return json(res,200,{ok:true},{'set-cookie':cookies})
    }
    if(req.method==='POST' && route==='/api/admin/forget'){
      db.prepare('DELETE FROM devices WHERE token=?').run(device)
      sessions.delete(getCookie(req,'wheel_admin'))
      return json(res,200,{ok:true},{'set-cookie':['wheel_device=; Max-Age=0'+flags,'wheel_admin=; Max-Age=0'+flags]})
    }
    if (req.method === 'POST' && route === '/api/admin/logout') {
      const sid = getCookie(req, 'wheel_admin');
      sessions.delete(sid);
      return json(res, 200, { ok: true }, { 'set-cookie': 'wheel_admin=; Max-Age=0'+flags });
    }
    if (route.startsWith('/api/admin/')) {
      if (!requireAdmin(req, res)) return;
      if (req.method === 'PUT' && route === '/api/admin/settings') {
        const b = await readBody(req);
        const clean = [b.title, b.subtitle, b.button_label].map(x => String(x ?? '').trim());
        if (clean.some(x => !x) || clean.some(x => x.length > 180)) return json(res, 400, { error: 'Заполни все поля (до 180 символов)' });
        const duration=Number(b.duration)
        if(!Number.isInteger(duration)||duration<3||duration>15)throw Error('Выберите от 3 до 15 секунд')
        db.prepare('UPDATE roster SET options=? WHERE id=1').run(JSON.stringify({duration,exclude:!!b.exclude,confetti:!!b.confetti,sound:!!b.sound,counter:!!b.counter}))
        db.prepare('UPDATE settings SET title=?,subtitle=?,button_label=? WHERE id=1').run(...clean);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && route === '/api/admin/spins') {
        db.prepare('DELETE FROM winners').run();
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
    return json(res, 400, { error: error.code || error instanceof SyntaxError ? 'Ошибка запроса' : error.message });
  }
}
const port = Number(process.env.PORT || 3000);
http.createServer(handle).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
