import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse} from '@simplewebauthn/server';
import webpush from 'web-push';
import core from './sync.cjs';

const VERSION = '1.0.0';
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };

export function createService(options = {}) {
  const dir = options.dataDir || process.env.EPIS_DATA || './data';
  const now = options.now || Date.now;
  const rpID = options.rpID || process.env.EPIS_RP_ID || 'epis.duckdns.org';
  const origins = options.origins || (process.env.EPIS_ORIGINS || 'https://epis.duckdns.org').split(',');
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const db = new DatabaseSync(join(dir, 'study.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS credentials(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      public_key BLOB NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      value TEXT NOT NULL, timezone TEXT NOT NULL, hour INTEGER NOT NULL, lang TEXT NOT NULL, last_day TEXT NOT NULL DEFAULT '');`);
  chmodSync(join(dir, 'study.sqlite'), 0o600);
  const keyPath = join(dir, 'vapid.json');
  if (!existsSync(keyPath)) writeFileSync(keyPath, JSON.stringify(webpush.generateVAPIDKeys()), {mode: 0o600});
  const keys = JSON.parse(readFileSync(keyPath, 'utf8'));
  webpush.setVapidDetails('https://epis.duckdns.org/privacy.html', keys.publicKey, keys.privateKey);
  const send = options.send || ((sub, payload) => webpush.sendNotification(sub, JSON.stringify(payload), {TTL: 86400, timeout: 10000}));
  const limits = new Map();

  function rate(req, family, max, duration) {
    // Only the loopback-bound reverse proxy can reach this service in production.
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').at(-1).trim();
    const key = `${family}:${ip}`;
    let item = limits.get(key);
    if (!item || item.until < now()) { item = {count: 0, until: now() + duration}; limits.set(key, item); }
    if (++item.count > max) fail(429, 'Please wait before trying again.');
    if (limits.size > 10000) for (const [k,v] of limits) if (v.until < now()) limits.delete(k);
  }
  function user(req) {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1];
    const row = token && db.prepare('SELECT u.id,u.name,u.state FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.id=? AND s.expires>?').get(hash(token), now());
    if (!row) fail(401, 'Sign in with your passkey to continue.');
    return row;
  }
  function session(id) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), id, now() + 30 * 86400000);
    return token;
  }
  function flow(kind, value) {
    db.prepare('DELETE FROM challenges WHERE expires < ?').run(now());
    const id = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO challenges VALUES(?,?,?,?)').run(id, kind, JSON.stringify(value), now() + 180000);
    return id;
  }
  function consume(id, kind) {
    const row = typeof id === 'string' && db.prepare('DELETE FROM challenges WHERE id=? AND kind=? RETURNING value,expires').get(id, kind);
    if (!row || row.expires < now()) fail(400, 'This request expired. Please try again.');
    return JSON.parse(row.value);
  }
  async function body(req) {
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > 524288) fail(413, 'Study data is too large. Export a backup first.'); chunks.push(chunk); }
    try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Expected an object.');
      return value;
    } catch (e) { if (e.status) throw e; fail(400, 'Invalid request.'); }
  }
  function subscription(input) {
    const sub = input?.subscription;
    const decode = (v, length) => typeof v === 'string' && /^[\w-]+={0,2}$/.test(v) && Buffer.from(v, 'base64url').length === length;
    if (!core.pushHost(sub?.endpoint) || !decode(sub?.keys?.p256dh, 65) || !decode(sub?.keys?.auth, 16)) fail(400, 'Invalid notification subscription.');
    return {endpoint: sub.endpoint, keys: {p256dh: sub.keys.p256dh, auth: sub.keys.auth}, expirationTime: null};
  }
  async function notify(row, test = false) {
    const u = db.prepare('SELECT state FROM users WHERE id=?').get(row.user_id);
    const count = core.dueCount(JSON.parse(u?.state || '{}').review, now());
    const fa = row.lang === 'fa';
    const payload = {
      title: fa ? 'تسلط بر معرفت‌شناسی' : 'Mastering Epistemology',
      body: test ? (fa ? 'اعلان‌ها آماده‌اند.' : 'Notifications are ready.') :
        (count ? (fa ? `${count} پرسش برای مرور دارید.` : `${count} questions are ready for review.`) :
          (fa ? 'چند دقیقه برای مطالعه کنار بگذارید.' : 'Make a little time for reading.')),
      url: `/${fa ? 'fa/' : ''}review/`, badge: count, tag: 'epis-study'
    };
    try { await send(JSON.parse(row.value), payload); return true; }
    catch (e) { if ([404,410].includes(e.statusCode)) db.prepare('DELETE FROM subscriptions WHERE endpoint=?').run(row.endpoint); return false; }
  }
  async function reminders() {
    const date = new Date(now());
    for (const row of db.prepare('SELECT * FROM subscriptions').all()) {
      const parts = new Intl.DateTimeFormat('en-CA', {timeZone: row.timezone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(date);
      const get = key => parts.find(x => x.type === key).value;
      const day = `${get('year')}-${get('month')}-${get('day')}`;
      if (+get('hour') === row.hour && day !== row.last_day && await notify(row))
        db.prepare('UPDATE subscriptions SET last_day=? WHERE endpoint=?').run(day, row.endpoint);
    }
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(now());
  }
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
    if (origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    const reply = (status, value) => { res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'}); res.end(JSON.stringify(value)); };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (origin && !origins.includes(origin)) fail(403, 'This origin is not allowed.');
      if (req.method === 'OPTIONS') { if (!origin) fail(403, 'Origin required.'); res.writeHead(204); return res.end(); }
      rate(req, 'request', 180, 60000);
      if (req.method === 'GET' && path === '/v1/health') return reply(200, {ok: true, version: VERSION});
      if (req.method === 'GET' && path === '/v1/config') return reply(200, {version: VERSION, rpID, vapidPublicKey: keys.publicKey});
      if (req.method !== 'GET' && !origin) fail(403, 'Origin required.');
      if (req.method === 'POST' && path === '/v1/register/options') {
        rate(req, 'register', 10, 3600000);
        const input = await body(req);
        const name = typeof input.name === 'string' ? input.name.trim().slice(0,80) : '';
        if (!name) fail(400, 'Please enter a name for this account.');
        const id = randomUUID();
        const opts = await generateRegistrationOptions({rpName: 'Mastering Epistemology', rpID, userID: Buffer.from(id),
          userName: `${name} (${id.slice(0,8)})`, userDisplayName: name, attestationType: 'none',
          authenticatorSelection: {residentKey:'required',userVerification:'required'}});
        return reply(200, {flow: flow('register', {challenge: opts.challenge, id, name}), options: opts});
      }
      if (req.method === 'POST' && path === '/v1/register/verify') {
        const input = await body(req); const pending = consume(input.flow, 'register');
        let result;
        try { result = await verifyRegistrationResponse({response: input.response, expectedChallenge: pending.challenge,
          expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true}); } catch (_) { fail(400, 'Passkey could not be verified.'); }
        if (!result.verified) fail(400, 'Passkey could not be verified.');
        const c = result.registrationInfo.credential;
        db.exec('BEGIN');
        try {
          db.prepare('INSERT INTO users(id,name) VALUES(?,?)').run(pending.id,pending.name);
          db.prepare('INSERT INTO credentials VALUES(?,?,?,?,?)').run(c.id,pending.id,c.publicKey,c.counter,JSON.stringify(c.transports || []));
          db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); throw e; }
        return reply(200, {token: session(pending.id), user:{id:pending.id,name:pending.name}});
      }
      if (req.method === 'POST' && path === '/v1/login/options') {
        const opts = await generateAuthenticationOptions({rpID,userVerification:'required'});
        return reply(200, {flow:flow('login', {challenge:opts.challenge}),options:opts});
      }
      if (req.method === 'POST' && path === '/v1/login/verify') {
        const input = await body(req); const pending = consume(input.flow,'login');
        const c = typeof input.response?.id === 'string' && db.prepare('SELECT * FROM credentials WHERE id=?').get(input.response.id);
        if (!c) fail(401, 'Passkey could not be verified.');
        const handle = input.response.response?.userHandle;
        if (handle && handle !== Buffer.from(c.user_id).toString('base64url')) fail(401,'Passkey could not be verified.');
        let result;
        try { result = await verifyAuthenticationResponse({response:input.response,expectedChallenge:pending.challenge,
          expectedOrigin:origins,expectedRPID:rpID,requireUserVerification:true,
          credential:{id:c.id,publicKey:new Uint8Array(c.public_key),counter:c.counter,transports:JSON.parse(c.transports)}}); }
        catch (_) { fail(401,'Passkey could not be verified.'); }
        if (!result.verified) fail(401,'Passkey could not be verified.');
        db.prepare('UPDATE credentials SET counter=? WHERE id=?').run(result.authenticationInfo.newCounter,c.id);
        const u = db.prepare('SELECT id,name FROM users WHERE id=?').get(c.user_id);
        return reply(200, {token:session(u.id),user:u});
      }
      const u = user(req);
      if (req.method === 'GET' && path === '/v1/me') return reply(200,{user:{id:u.id,name:u.name}});
      if (req.method === 'POST' && path === '/v1/logout') {
        db.prepare('DELETE FROM sessions WHERE id=?').run(hash(req.headers.authorization.slice(7)));
        return reply(200,{ok:true});
      }
      if (req.method === 'POST' && path === '/v1/sync') {
        const input = await body(req);
        if (input.v !== 1) fail(400,'Unsupported study data format.');
        const latest = db.prepare('SELECT state FROM users WHERE id=?').get(u.id);
        const state = core.merge(JSON.parse(latest.state),input);
        const encoded = JSON.stringify(state);
        if (Buffer.byteLength(encoded) > 524288) fail(413,'Study data is too large. Export a backup first.');
        db.prepare('UPDATE users SET state=? WHERE id=?').run(encoded,u.id);
        return reply(200,state);
      }
      if (req.method === 'POST' && path === '/v1/push') {
        const input = await body(req); const sub = subscription(input);
        const timezone = String(input.timezone || 'UTC');
        try { new Intl.DateTimeFormat('en',{timeZone:timezone}).format(); } catch (_) { fail(400,'Invalid time zone.'); }
        const hour = input.hour;
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) fail(400,'Invalid reminder hour.');
        const existing = db.prepare('SELECT user_id FROM subscriptions WHERE endpoint=?').get(sub.endpoint);
        if (existing && existing.user_id !== u.id) fail(409,'Disable reminders in the previous account first.');
        db.prepare(`INSERT INTO subscriptions(endpoint,user_id,value,timezone,hour,lang) VALUES(?,?,?,?,?,?)
          ON CONFLICT(endpoint) DO UPDATE SET value=excluded.value,timezone=excluded.timezone,hour=excluded.hour,lang=excluded.lang`).run(
            sub.endpoint,u.id,JSON.stringify(sub),timezone,hour,input.lang === 'fa'?'fa':'en');
        return reply(200,{ok:true});
      }
      if (req.method === 'DELETE' && path === '/v1/push') {
        const input = await body(req);
        if (typeof input.endpoint !== 'string') fail(400,'Subscription required.');
        db.prepare('DELETE FROM subscriptions WHERE endpoint=? AND user_id=?').run(input.endpoint,u.id);
        return reply(200,{ok:true});
      }
      if (req.method === 'POST' && path === '/v1/push/test') {
        rate(req,'push-test',5,60000);
        const input = await body(req);
        const row = typeof input.endpoint === 'string' && db.prepare('SELECT * FROM subscriptions WHERE endpoint=? AND user_id=?').get(input.endpoint,u.id);
        if (!row) fail(404,'Enable reminders on this device first.');
        if (!await notify(row,true)) fail(503,'The notification could not be delivered. Try enabling reminders again.');
        return reply(200,{ok:true});
      }
      if (req.method === 'DELETE' && path === '/v1/me') {
        const input = await body(req);
        if (input.confirm !== 'delete') fail(400,'Confirmation required.');
        db.prepare('DELETE FROM users WHERE id=?').run(u.id);
        return reply(200,{ok:true});
      }
      fail(404,'Not found.');
    } catch (e) { reply(e.status || 500,{error:e.status ? e.message : 'The study service is temporarily unavailable.'}); }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  let tick;
  function startReminders() { if (!tick) tick = setInterval(() => reminders().catch(() => {}),60000).unref(); }
  function close() { clearInterval(tick); return new Promise(resolve => server.close(() => { db.close(); resolve(); })); }
  return {server,db,reminders,startReminders,close};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = createService();
  app.server.listen(Number(process.env.PORT || 9031),process.env.HOST || '127.0.0.1',() => console.log('Epis study service ready'));
  app.startReminders();
  for (const signal of ['SIGTERM','SIGINT']) process.on(signal,() => app.close().then(() => process.exit(0)));
}
