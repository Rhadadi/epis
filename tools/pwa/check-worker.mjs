/* Exercise the actual service-worker handlers without a browser or external network. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const BASE='https://epis.example/';
const handlers={}, stores=new Map(), notifications=[], clicks=[], badges=[];
let offline=false, missing=false;
const content=new Map([
  [BASE+'precache.json',JSON.stringify(['offline.html','fa/offline.html','assets/site.css'])],
  [BASE+'offline.json',JSON.stringify(['guide/saved.html','missing.html'])],
  [BASE+'offline.html','English offline'],[BASE+'fa/offline.html','صفحهٔ بی‌اینترنت'],
  [BASE+'assets/site.css','body{}'],[BASE+'guide/saved.html','Saved chapter']
]);
const key=req=>typeof req==='string'?req:req.url;
const caches={open:async name=>{
  if (!stores.has(name)) stores.set(name,new Map()); const store=stores.get(name);
  return {
    put:async(req,response)=>store.set(key(req),response.clone()),
    match:async(req,options={})=>{
      const target=key(req), normalize=u=>options.ignoreSearch?u.split('?')[0]:u;
      for (const [url,response] of store) if (normalize(url)===normalize(target)) return response.clone();
    }
  };
}};
const fetch=async req=>{
  if (offline) throw new TypeError('Network unavailable');
  const url=key(req);const response=new Response(content.get(url) || 'Missing',{status:content.has(url)?200:404});
  Object.defineProperty(response,'type',{value:'basic'});return response;
};
const self={location:new URL(BASE+'sw.js'),addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{},
  navigator:{setAppBadge:async n=>badges.push(n),clearAppBadge:async()=>badges.push(0)},
  registration:{showNotification:async(title,opts)=>notifications.push({title,...opts})},
  clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async url=>clicks.push(url)}};
const context=vm.createContext({self,caches,fetch,URL,Response,Request,AbortController,console,setTimeout,clearTimeout});
vm.runInContext(readFileSync(new URL('../../sw.js',import.meta.url),'utf8'),context);
async function waitEvent(name,extra={}) {let pending;handlers[name]({...extra,waitUntil:p=>pending=p});await pending;}
async function request(url,headers={},navigate=false) {
  const req=new Request(BASE+url,{headers});if(navigate)Object.defineProperty(req,'mode',{value:'navigate'});
  let response;handlers.fetch({request:req,respondWith:p=>response=p,waitUntil:p=>p.catch(()=>{})});return response?await response:null;
}
await waitEvent('install');
await waitEvent('activate');
assert.equal(await (await request('guide/saved.html',{},true)).text(),'Saved chapter');
offline=true;
assert.equal(await (await request('guide/saved.html',{},true)).text(),'Saved chapter');
assert.equal(await (await request('fa/unvisited.html',{},true)).text(),'صفحهٔ بی‌اینترنت');
assert.equal(await (await request('unvisited.html',{},true)).text(),'English offline');
assert.equal(await (await request('assets/site.css?v=new')).text(),'body{}');
assert.equal(await request('api/private'),null);
const audio=await caches.open('epis-audio-v1');await audio.put(BASE+'guide/audio/example.mp3',new Response(new Uint8Array([0,1,2,3,4,5])));
const range=await request('guide/audio/example.mp3',{Range:'bytes=2-4'});
assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 2-4/6');assert.deepEqual([...new Uint8Array(await range.arrayBuffer())],[2,3,4]);
assert.equal((await request('guide/audio/example.mp3',{Range:'bytes=10-20'})).status,416);
offline=false;const progress=[];
await waitEvent('message',{data:{type:'save-offline'},ports:[{postMessage:value=>progress.push(value)}]});
assert.ok(progress.at(-1).error);assert.equal(progress.some(p=>p.done),false);
await waitEvent('push',{data:{json:()=>({title:'Review',body:'Ready',badge:3,url:'https://unrelated.example/'})}});
assert.equal(notifications.length,1);assert.equal(notifications[0].data.url,BASE);assert.equal(badges.at(-1),3);
await waitEvent('notificationclick',{notification:{data:{url:'https://unrelated.example/'},close:()=>{}}});
assert.deepEqual(clicks,[BASE]);
console.log('worker: passed precache, visited-page offline, bilingual fallback, assets, API exclusion, audio ranges, partial-save reporting, push, badges and safe notification navigation');
