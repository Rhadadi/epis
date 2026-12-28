import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createService} from '../server.mjs';
import core from '../sync.cjs';
import {authenticator} from './authenticator.mjs';

test('study merge preserves deleted notes, concurrent edits, furthest progress and new review results',() => {
  const a={v:1,notes:{items:{old:{updated:2,text:'old'},deleted:{updated:5,deleted:true}}},progress:{chapter:{t:1,p:.8}},review:{q:{last:4,due:8}},prefs:{ts:2,theme:'dark'}};
  const b={v:1,notes:{items:{new:{updated:3,text:'new'},deleted:{updated:1,text:'deleted earlier'}}},progress:{chapter:{t:2,p:.2}},review:{q:{last:3,due:1}},prefs:{ts:1,theme:'light'},token:'must not sync',ai:{keys:{secret:'must not sync'}}};
  const merged=core.merge(a,b);
  assert.equal(merged.notes.items.deleted.deleted,true);
  assert.equal(merged.notes.items.old.text,'old'); assert.equal(merged.notes.items.new.text,'new');
  assert.equal(merged.progress.chapter.p,.8); assert.equal(merged.progress.chapter.t,2);
  assert.equal(merged.review.q.due,8); assert.equal(merged.prefs.theme,'dark');
  assert.equal(merged.token,undefined); assert.equal(merged.ai,undefined);
  assert.equal(core.dueCount({a:{due:1},b:{due:3},c:{},d:{due:'1'}},2),1);
  const malicious=JSON.parse('{"__proto__":{"updated":9,"polluted":true},"constructor":{"updated":9}}');
  assert.equal(Object.keys(core.merge({notes:{items:malicious}},{}).notes.items).length,0);
  assert.equal({}.polluted,undefined);
});

test('push endpoint validation only accepts supported HTTPS push providers',() => {
  assert.equal(core.pushHost('https://web.push.apple.com/QH/test'),true);
  assert.equal(core.pushHost('https://fcm.googleapis.com/fcm/send/test'),true);
  for (const endpoint of ['http://127.0.0.1/','https://127.0.0.1/','https://web.push.apple.com.evil.test/','https://evil.test/','https://web.push.apple.com:8443/','https://user:pass@web.push.apple.com/']) assert.equal(core.pushHost(endpoint),false);
});

test('service isolates accounts, consumes challenges, merges concurrent requests and sends opt-in reminders once per day',async t => {
  const dir=mkdtempSync(join(tmpdir(),'epis-test-'));
  const deliveries=[];
  let clock=Date.UTC(2026,11,28,18,0,0);
  const app=createService({dataDir:dir,rpID:'localhost',origins:['http://localhost:8765'],now:()=>clock,send:async (subscription,payload)=>deliveries.push({subscription,payload})});
  app.server.listen(0,'127.0.0.1'); await once(app.server,'listening');
  t.after(async () => {await app.close(); rmSync(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${app.server.address().port}/v1`;
  const request=async (path,{body,token,method,origin='http://localhost:8765'}={}) => {
    const res=await fetch(base+path,{method:method || (body?'POST':'GET'),headers:{Origin:origin,'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});
    return {status:res.status,headers:res.headers,data:res.status===204?null:await res.json()};
  };
  const issue=(id,token) => {app.db.prepare('INSERT INTO users(id,name) VALUES(?,?)').run(id,id);app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),id,clock+86400000);};
  const A='A'.repeat(43), B='B'.repeat(43); issue('alice',A);issue('bob',B);
  const device=authenticator('localhost','http://localhost:8765');
  const enrol=await request('/register/options',{body:{name:'Protocol test'}});
  const registered=await request('/register/verify',{body:{flow:enrol.data.flow,response:device.register(enrol.data.options)}});
  assert.equal(registered.status,200);assert.equal(registered.data.token.length,43);
  assert.equal((await request('/me',{token:registered.data.token})).data.user.name,'Protocol test');
  const login=await request('/login/options',{body:{}});
  const signed=await request('/login/verify',{body:{flow:login.data.flow,response:device.authenticate(login.data.options)}});
  assert.equal(signed.status,200);assert.equal(signed.data.user.id,registered.data.user.id);
  await request('/logout',{body:{},token:signed.data.token});
  assert.equal((await request('/me',{token:signed.data.token})).status,401);
  assert.equal((await request('/health')).status,200);
  assert.equal((await request('/config')).headers.get('cache-control'),'no-store');
  assert.equal((await request('/config',{origin:'https://unrelated.example'})).status,403);
  assert.equal((await request('/sync',{body:{v:1}})).status,401);
  const options=await request('/register/options',{body:{name:'Reader'}});
  assert.equal(options.status,200); assert.equal(options.data.options.authenticatorSelection.userVerification,'required');
  assert.equal(options.data.options.authenticatorSelection.residentKey,'required');
  const first=await request('/register/verify',{body:{flow:options.data.flow,response:{}}});assert.equal(first.status,400);
  const replay=await request('/register/verify',{body:{flow:options.data.flow,response:{}}});assert.equal(replay.status,400);assert.match(replay.data.error,/expired/);
  const expired=await request('/login/options',{body:{}});clock+=180001;
  assert.equal((await request('/login/verify',{body:{flow:expired.data.flow,response:{}}})).status,400);
  await Promise.all([
    request('/sync',{token:A,body:{v:1,notes:{items:{first:{text:'First device',updated:1}}}}}),
    request('/sync',{token:A,body:{v:1,notes:{items:{second:{text:'Second device',updated:2}}}}})
  ]);
  const merged=(await request('/sync',{token:A,body:{v:1}})).data;
  assert.equal(Object.keys(merged.notes.items).length,2);
  const bob=(await request('/sync',{token:B,body:{v:1}})).data;assert.equal(Object.keys(bob.notes.items).length,0);
  const sub={endpoint:'https://web.push.apple.com/test-only',keys:{p256dh:Buffer.alloc(65,1).toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}};
  const push={subscription:sub,hour:18,timezone:'UTC',lang:'fa'};
  assert.equal((await request('/push',{token:A,body:push})).status,200);
  assert.equal((await request('/push/test',{token:B,body:{endpoint:sub.endpoint}})).status,404);
  await app.reminders();await app.reminders();assert.equal(deliveries.length,1);assert.equal(deliveries[0].payload.title,'تسلط بر معرفت‌شناسی');
  assert.equal((await request('/push/test',{token:A,body:{endpoint:sub.endpoint}})).status,200);
  assert.equal(deliveries.length,2);
  await request('/push',{token:A,body:{endpoint:sub.endpoint},method:'DELETE'});
  app.db.prepare('UPDATE sessions SET expires=?').run(clock+3*86400000);
  clock+=86400000;await app.reminders();assert.equal(deliveries.length,2);
  // Deleting an account cascades its credentials, sessions and subscriptions.
  app.db.prepare('UPDATE sessions SET expires=?').run(clock+86400000);
  assert.equal((await request('/me',{token:A,body:{confirm:'delete'},method:'DELETE'})).status,200);
  assert.equal((await request('/me',{token:A})).status,401);
  assert.equal((await request('/me',{token:B})).status,200);
});
