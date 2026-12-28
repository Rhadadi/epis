/* Mastering Epistemology — offline support.

   Pages, styles and scripts come from the network when there is one (so updates
   show at once) and from the cache when there is not. Images and fonts come from
   the cache first. "Save the whole guide for offline reading" in the reading
   settings sends a message here to fetch everything listed in offline.json.
   Audio is large, so it is saved only when asked, one chapter at a time: the
   page puts the whole MP3 into the AUDIO cache, and from then on it is played
   from there, including the byte ranges a player asks for when it seeks. */

const CACHE = "epis-v1";
const AUDIO = "epis-audio-v1";
const CORE = "epis-core-v2";
const BASE = new URL("./", self.location).href;

self.addEventListener("install", event => event.waitUntil((async () => {
  const list = await (await fetch(BASE + "precache.json", {cache:"no-store"})).json();
  const cache = await caches.open(CORE);
  await Promise.all(list.map(async path => {
    const response = await fetch(BASE + path, {cache:"reload"});
    if (!response.ok) throw new Error("App shell unavailable");
    await cache.put(BASE + path, response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!url.href.startsWith(BASE) || /\/(?:api|epis-api)\//.test(url.pathname)) return;
  if (/\.mp3$/i.test(url.pathname)) { event.respondWith(audio(req, url)); return; }
  if (req.headers.has("range") || /\.epub$/i.test(url.pathname)) return;
  if (/\.(jpe?g|png|webp|svg|woff2)$/i.test(url.pathname)) event.respondWith(cacheFirst(req, url));
  else event.respondWith(networkFirst(req, event));
});

// A saved chapter comes from the audio cache, whole or in the byte range asked for; any other
// MP3 streams from the network as usual.
async function audio(req, url) {
  const hit = await (await caches.open(AUDIO)).match(url.origin + url.pathname);
  if (!hit) return fetch(req);
  const body = await hit.blob();
  const size = body.size;
  const headers = { "Content-Type": hit.headers.get("Content-Type") || "audio/mpeg", "Accept-Ranges": "bytes" };
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get("range") || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) {
    return new Response(body, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
  }
  let start, end;
  if (m[1] === "") { start = Math.max(0, size - Number(m[2])); end = size - 1; }  // the last n bytes
  else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
  });
}

async function fetchBounded(req, milliseconds = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try { return await fetch(req, {signal:controller.signal}); }
  finally { clearTimeout(timer); }
}

async function networkFirst(req, event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, {ignoreSearch:true}) || await (await caches.open(CORE)).match(req, {ignoreSearch:true});
  const network = (async () => {
    const res = await fetchBounded(req);
    if (res.ok && res.type === "basic") { try { await cache.put(req,res.clone()); } catch (_) {} }
    return res;
  })();
  if (event) event.waitUntil(network.then(() => {}).catch(() => {}));
  let timer;
  try {
    // A slow or disconnected network must not hold a saved chapter hostage.
    return hit ? await Promise.race([network,new Promise(resolve => { timer=setTimeout(() => resolve(hit),2500); })]) : await network;
  } catch (err) {
    if (hit) return hit;
    if (req.mode === "navigate") {
      const page = new URL(req.url).pathname.includes("/fa/") ? "fa/offline.html" : "offline.html";
      return await (await caches.open(CORE)).match(BASE + page) || new Response("Offline", {status:503});
    }
    throw err;
  } finally { clearTimeout(timer); }
}

async function cacheFirst(req, url) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req) || await (await caches.open(CORE)).match(req, {ignoreSearch:true});
  if (hit) return hit;
  try {
    const res = await fetchBounded(req);
    if (res.ok && res.type === "basic") { try { await cache.put(req, res.clone()); } catch (_) { /* a full cache must not break online reading */ } }
    return res;
  } catch (err) {
    // Artwork comes in several widths; offline, any saved width will do.
    const m = url.pathname.match(/^(.*\/assets\/art\/[\w-]+?)(?:-(?:640|1200|2000|thumb))?\.jpg$/);
    if (m) {
      for (const suffix of ["-1200", "-640", "-2000", "-thumb", ""]) {
        const other = await cache.match(url.origin + m[1] + suffix + ".jpg");
        if (other) return other;
      }
    }
    throw err;
  }
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "save-offline" && event.ports[0]) event.waitUntil(saveAll(event.ports[0]));
  if (event.data && event.data.type === "cache-page") {
    let url;
    try { url=new URL(event.data.url); } catch (_) { return; }
    if (!url.href.startsWith(BASE) || !/\/$|\.html$/.test(url.pathname)) return;
    event.waitUntil((async () => {
      try { const res=await fetch(url.href); if (res.ok && res.type === "basic") await (await caches.open(CACHE)).put(url.href,res); } catch (_) {}
    })());
  }
});

async function saveAll(port) {
  try {
    const response = await fetch(BASE + "offline.json", {cache:"no-store"});
    if (!response.ok) throw new Error("Offline list unavailable");
    const list = await response.json();
    const cache = await caches.open(CACHE), queue = list.slice();
    let n = 0, failed = 0;
    const worker = async () => {
      while (queue.length) {
        const path = queue.shift(), url = new URL(path, BASE);
        if (!url.href.startsWith(BASE) || /\.(mp3|mp4|wav|m4a)$/i.test(url.pathname)) { failed++; continue; }
        try {
          const res = await fetchBounded(new Request(url.href, {cache:"no-cache"}));
          if (!res.ok) throw new Error("Download failed");
          await cache.put(url.href, res);
        } catch (_) { failed++; }
        n++;
        if (n % 8 === 0 || n === list.length) port.postMessage({n,of:list.length,failed});
      }
    };
    await Promise.all([worker(),worker(),worker(),worker()]);
    if (failed) port.postMessage({error:"Some files were not saved. Retry when connected.",failed});
    else port.postMessage({done:true,n,of:list.length});
  } catch (_) { port.postMessage({error:"Could not save the offline copy. Check connection and storage."}); }
}

function notificationURL(value) {
  try {
    const url = new URL(value || "review/", BASE);
    return url.href.startsWith(BASE) && url.origin === new URL(BASE).origin ? url.href : BASE;
  } catch (_) { return BASE; }
}
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (_) { /* show a safe default */ }
    const count = Number.isInteger(data.badge) && data.badge > 0 ? Math.min(data.badge,9999) : 0;
    await self.registration.showNotification(String(data.title || "Mastering Epistemology").slice(0,120), {
      body:String(data.body || "Your study reminder is ready.").slice(0,300),
      icon:BASE + "assets/icon-192.png", badge:BASE + "assets/icon-192.png",
      tag:"epis-study", data:{url:notificationURL(data.url)}
    });
    try {
      if (count && self.navigator.setAppBadge) await self.navigator.setAppBadge(count);
      else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
    } catch (_) { /* notification delivery is independent of badge support */ }
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = notificationURL(event.notification.data && event.notification.data.url);
    const tabs = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const tab = tabs.find(client => client.url.startsWith(BASE));
    if (tab) { await tab.navigate(url); await tab.focus(); }
    else await self.clients.openWindow(url);
  })());
});
