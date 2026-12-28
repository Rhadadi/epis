/* Creates and deletes its own temporary accounts. Never logs session tokens or private keys. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {authenticator} from './test/authenticator.mjs';

if (process.env.EPIS_LIVE_CHECK !== '1') throw new Error('Set EPIS_LIVE_CHECK=1 to run the production self-check.');
const base=process.env.EPIS_API || 'https://booksumm.duckdns.org/epis-api/v1';
const origin='https://epis.duckdns.org', cleanup=[];
async function request(path,body,token,method,from=origin) {
  const response=await fetch(base+path,{method:method || (body?'POST':'GET'),headers:{Origin:from,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
  return {status:response.status,headers:response.headers,data:response.status===204?null:await response.json()};
}
async function create() {
  const device=authenticator('epis.duckdns.org',origin);
  const options=await request('/register/options',{name:'Deployment verification '+randomUUID().slice(0,8)});
  assert.equal(options.status,200);
  const result=await request('/register/verify',{flow:options.data.flow,response:device.register(options.data.options)});
  assert.equal(result.status,200);cleanup.push(result.data.token);
  return {device,session:result.data};
}
try {
  const health=await request('/health');assert.equal(health.data.ok,true);
  const config=await request('/config');assert.equal(config.data.rpID,'epis.duckdns.org');assert.equal(Buffer.from(config.data.vapidPublicKey,'base64url').length,65);
  assert.equal(config.headers.get('access-control-allow-origin'),origin);
  assert.equal((await request('/config',undefined,undefined,'GET','https://unrelated.example')).status,403);
  assert.equal((await request('/me')).status,401);
  const a=await create(), b=await create();
  const stamp=Date.now();
  const saved=await request('/sync',{v:1,notes:{items:{check:{text:'Temporary deployment verification',updated:stamp}}},progress:{check:{t:stamp,p:.25}},prefs:{ts:stamp,theme:'dark'}},a.session.token);
  assert.equal(saved.status,200);assert.equal(saved.data.notes.items.check.text,'Temporary deployment verification');
  const separate=await request('/sync',{v:1},b.session.token);assert.equal(separate.data.notes.items.check,undefined);
  const options=await request('/login/options',{});
  const login=await request('/login/verify',{flow:options.data.flow,response:a.device.authenticate(options.data.options)});
  assert.equal(login.status,200);assert.equal(login.data.user.id,a.session.user.id);
  await request('/logout',{},login.data.token);
  assert.equal((await request('/me',undefined,login.data.token)).status,401);
  const result={checkedAt:new Date().toISOString(),api:base,version:health.data.version,
    checks:['HTTPS health','CORS allowlist','unauthenticated access denied','WebAuthn registration','WebAuthn authentication','per-account sync isolation','study merge','session revocation'],
    limits:['Protocol fixture, not a physical iPhone Face ID check','No real device push subscription or APNs delivery tested']};
  writeFileSync('/private/tmp/epis-live-verification.json',JSON.stringify(result,null,2)+'\n');
  console.log('Live service: all production protocol, sync, isolation and session checks passed.');
} finally {
  for (const token of cleanup) {
    const removed=await request('/me',{confirm:'delete'},token,'DELETE');assert.equal(removed.status,200);
    assert.equal((await request('/me',undefined,token)).status,401);
  }
  console.log('Temporary production verification accounts removed.');
}
