/* Optional installed-app tools. Permissions are requested only by explicit controls. */
(function () {
  'use strict';
  var script = document.currentScript.src;
  var ROOT = new URL('../',script).href, FA = document.documentElement.lang === 'fa';
  var T = function (en,fa) { return FA ? fa : en; };
  var API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin + '/epis-api/v1' : window.EpisPWAConfig.api;
  var core = window.EpisPWACore, db = window.EpisDB;
  var host = document.getElementById('epis-app'), authHost = document.getElementById('account');
  var installed = function () { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; };
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // On iPhone and iPad these exist only when the site was opened from its Home Screen icon.
  var canPush = function () { return 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window && 'pushManager' in ServiceWorkerRegistration.prototype; };
  var remindersOn = false, saidOn = false;
  var stateKey = 'epis-passkey-session', syncing = false, applying = false, syncAgain = false, syncTimer, backupTimer;
  var studyKeys = ['epis-notes','epis-progress','epis-review','epis-reader','epistemology-theme','epis-shade','epis-prefs-ts'];
  function read(key,fallback) { try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch (_) { return fallback; } }
  function value(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function write(key,data) { if (data === null) localStorage.removeItem(key); else localStorage.setItem(key,data); }
  function account() { return read(stateKey,null); }
  function status(id,message,error) {
    var el = document.getElementById(id); if (!el) return;
    el.textContent = message; el.classList.toggle('error',!!error);
  }
  // Messages of the study service and the device database, which are written in English.
  var KNOWN_FA = {
    'Please wait before trying again.':'کمی صبر کنید و دوباره امتحان کنید.',
    'Sign in with your passkey to continue.':'دوباره با کلیدِ عبور وارد شوید.',
    'This request expired. Please try again.':'مهلتِ این درخواست تمام شد. دوباره امتحان کنید.',
    'Passkey could not be verified.':'کلیدِ عبور تأیید نشد. دوباره امتحان کنید.',
    'Study data is too large. Export a backup first.':'حجمِ داده‌های مطالعه زیاد است. اول از دفترچه نسخهٔ پشتیبان بگیرید.',
    'Disable reminders in the previous account first.':'یادآوریِ این دستگاه به حسابِ دیگری وصل است. اول آنجا خاموشش کنید.',
    'Enable reminders on this device first.':'اول یادآوری را روی همین دستگاه فعال کنید.',
    'The notification could not be delivered. Try enabling reminders again.':'اعلان فرستاده نشد. یادآوری را خاموش و دوباره فعال کنید.',
    'The study service is temporarily unavailable.':'سرویسِ مطالعه فعلاً در دسترس نیست. کمی بعد دوباره امتحان کنید.',
    'Local database unavailable.':'حافظهٔ این مرورگر در دسترس نیست.',
    'Close other Epis tabs and try again.':'برگه‌های دیگرِ این سایت را ببندید و دوباره امتحان کنید.'
  };
  // Show only sentences written for readers. A browser's own error text goes to the console.
  function plain(e) {
    if (e && e.name === 'NotAllowedError') return T('Cancelled or not allowed. You can try again when ready.','لغو شد یا اجازه داده نشد. هر وقت آماده بودید دوباره امتحان کنید.');
    var message = e && Object.getPrototypeOf(e) === Error.prototype ? e.message : '';
    if (FA && message && !/[\u0600-\u06ff]/.test(message)) message = KNOWN_FA[message] || '';
    if (message) return message;
    console.error(e);
    return T('That did not work. Reopen this page and try again.','انجام نشد. این صفحه را دوباره باز کنید و از نو امتحان کنید.');
  }
  function emit(name,detail) { document.dispatchEvent(new CustomEvent(name,{detail:detail})); }
  async function api(path,body,method) {
    var a = account(), headers = {'Content-Type':'application/json'};
    if (a) headers.Authorization = 'Bearer ' + a.token;
    var controller = new AbortController(), timer = setTimeout(function () { controller.abort(); },20000);
    try {
      var response = await fetch(API + path,{method:method || (body === undefined ? 'GET':'POST'),headers:headers,
        credentials:'omit',cache:'no-store',signal:controller.signal,body:body === undefined ? undefined : JSON.stringify(body)});
      var result = await response.json();
      if (!response.ok) {
        if (response.status === 401 && a) { write(stateKey,null); paintAccount(); }
        throw new Error(result.error || T('The request failed.','درخواست انجام نشد.'));
      }
      return result;
    } catch (e) {
      if (['TypeError','AbortError','SyntaxError'].includes(e.name)) throw new Error(T('Cannot reach the study service. Your local work is safe; try again when connected.','اتصال به سرویسِ مطالعه برقرار نشد. کارِ محلیِ شما محفوظ است؛ پس از اتصال دوباره امتحان کنید.'));
      throw e;
    } finally { clearTimeout(timer); }
  }
  function googleActive() { return window.EpisAccount && window.EpisAccount.signedIn(); }
  function snapshot() {
    return {v:1,notes:read('epis-notes',{v:1,items:{}}),progress:read('epis-progress',{}),review:read('epis-review',{}),
      prefs:{ts:Number(value('epis-prefs-ts') || 0),reader:read('epis-reader',{}),theme:value('epistemology-theme') || 'system',shade:value('epis-shade') || ''}};
  }
  function applyState(remote) {
    var merged = core.merge(snapshot(),remote), before = JSON.stringify(snapshot().prefs);
    applying = true;
    write('epis-notes',JSON.stringify(merged.notes)); write('epis-progress',JSON.stringify(merged.progress)); write('epis-review',JSON.stringify(merged.review));
    if (merged.prefs.ts) {
      write('epis-reader',JSON.stringify(merged.prefs.reader || {})); write('epistemology-theme',merged.prefs.theme || 'system');
      write('epis-shade',merged.prefs.shade || ''); write('epis-prefs-ts',String(merged.prefs.ts));
    }
    if (before !== JSON.stringify(merged.prefs)) emit('epis:sync-prefs',merged.prefs);
    emit('epis:notes'); emit('epis:review'); emit('epis:synced');
    applying = false;
    return merged;
  }
  async function backup() {
    try {
      await Promise.all(studyKeys.map(function (key) {
        var v = value(key);
        return v === null ? Promise.resolve() : db.put('backups',{key:key,value:v,updated:Date.now()});
      }));
      status('backup-status',T('Study data is backed up on this device.','داده‌های مطالعه روی همین دستگاه پشتیبان دارند.'));
    } catch (_) { status('backup-status',T('Could not save a device backup. Check available storage.','پشتیبانِ دستگاه ذخیره نشد. فضای آزاد را بررسی کنید.'),true); }
  }
  function badge() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var n = core.dueCount(read('epis-review',{}));
    var task = n && navigator.setAppBadge ? navigator.setAppBadge(n) : navigator.clearAppBadge ? navigator.clearAppBadge() : null;
    if (task) task.catch(function () {});
  }
  async function sync() {
    if (!account() || syncing || !navigator.onLine) return;
    if (googleActive()) { status('passkey-status',T('Google Drive keeps your study in sync here. The passkey is used only for reminders.','مطالعه‌تان اینجا با گوگل‌درایو همگام می‌شود. کلیدِ عبور فقط برای یادآوری به کار می‌رود.')); return; }
    syncing = true;
    status('passkey-status',T('Syncing…','در حال همگام‌سازی…'));
    try {
      var sent = snapshot(), received = await api('/sync',sent);
      var current = snapshot();
      var merged = applyState(received);
      // Edits made while the request was in flight must also reach the server.
      if (JSON.stringify(current) !== JSON.stringify(sent)) {
        received = await api('/sync',merged); applyState(received);
      }
      status('passkey-status',T('Notes, progress, reviews and reading settings are synced.','یادداشت‌ها، پیشرفت، مرور و تنظیماتِ خواندن همگام شدند.'));
      await backup(); badge();
    } catch (e) { status('passkey-status',plain(e),true); }
    finally { syncing = false; if (syncAgain) { syncAgain=false; clearTimeout(syncTimer); syncTimer=setTimeout(sync,1000); } }
  }
  function changed() {
    if (applying) { badge(); return; }
    if (syncing) syncAgain=true;
    clearTimeout(backupTimer); backupTimer = setTimeout(backup,700); badge();
    if (!syncing) { clearTimeout(syncTimer); syncTimer = setTimeout(sync,4000); }
  }
  ['epis:notes','epis:review','epis:progress','epis:prefs'].forEach(function (event) { document.addEventListener(event,changed); });
  window.addEventListener('storage',function (event) { if (studyKeys.includes(event.key)) changed(); });
  window.addEventListener('online',sync);
  document.addEventListener('visibilitychange',function () { if (!document.hidden) { badge(); sync(); } });
  function paintAccount() {
    var a = account(), signedIn = document.getElementById('passkey-signed-in'), signedOut = document.getElementById('passkey-signed-out'), user = document.getElementById('passkey-user');
    if (signedIn) signedIn.hidden = !a;
    if (signedOut) signedOut.hidden = !!a || !!(authHost && googleActive());
    if (user) user.textContent = a ? a.user.name : '';
    emit('epis:passkey');
    paintReminders();
  }
  async function signIn(create) {
    if (!window.PublicKeyCredential || !window.SimpleWebAuthnBrowser || !isSecureContext) throw new Error(T('Passkeys need a secure, supported browser.','کلیدِ عبور به مرورگرِ امن و پشتیبانی‌شده نیاز دارد.'));
    var input = document.getElementById('passkey-name');
    var name = input ? input.value.trim() : '';
    if (create && input && !input.reportValidity()) return;
    if (create && !name) throw new Error(T('Enter a name for this account.','نامی برای این حساب بنویسید.'));
    var kind = create ? 'register':'login';
    status('passkey-status',T('Follow the passkey prompt on your device…','درخواستِ کلیدِ عبور را روی دستگاه دنبال کنید…'));
    var request = await api('/'+kind+'/options',create ? {name:name}:{});
    var response = await window.SimpleWebAuthnBrowser[create?'startRegistration':'startAuthentication']({optionsJSON:request.options});
    var result = await api('/'+kind+'/verify',{flow:request.flow,response:response});
    write(stateKey,JSON.stringify(result)); paintAccount(); await sync();
  }
  async function registration() {
    if (!('serviceWorker' in navigator)) throw new Error(T('Offline support is unavailable in this browser.','پشتیبانیِ بی‌اینترنت در این مرورگر در دسترس نیست.'));
    var timeout;
    try { return await Promise.race([navigator.serviceWorker.ready,new Promise(function (_,reject) { timeout=setTimeout(function () { reject(new Error(T('Reopen this page online and try again.','این صفحه را با اینترنت دوباره باز و امتحان کنید.'))); },15000); })]); }
    finally { clearTimeout(timeout); }
  }
  function noPush() {
    return new Error(ios && !installed() ? T('On iPhone and iPad, first open the app from its Home Screen icon.','در آیفون و آیپد، اول برنامه را از نمادش روی صفحهٔ اصلی باز کنید.') :
      T('This browser cannot show reminders.','این مرورگر نمی‌تواند یادآوری نشان دهد.'));
  }
  async function push() {
    if (!canPush()) throw noPush();
    var reg = await registration();
    return {manager:reg.pushManager,sub:await reg.pushManager.getSubscription()};
  }
  // The card shows only what can work here: the way to the installed app, or the buttons that fit the current state.
  async function paintReminders() {
    if (!document.getElementById('reminder-tools')) return;
    var show = function (id,on) { document.getElementById(id).hidden = !on; };
    var can = canPush(), needsApp = !can && ios && !installed(), sub = null;
    show('reminder-install',needsApp); show('reminder-none',!can && !needsApp); show('reminder-tools',can);
    if (!can) return;
    show('reminder-signin',!account());
    try { var reg = await navigator.serviceWorker.getRegistration(ROOT); sub = reg && await reg.pushManager.getSubscription(); } catch (_) { /* treated as off */ }
    remindersOn = !!(sub && account() && Notification.permission === 'granted');
    show('reminder-on',!remindersOn); show('reminder-test',remindersOn); show('reminder-off',remindersOn);
    var hour = document.getElementById('reminder-hour');
    if (remindersOn) { status('reminder-status',T('Reminders are on: every day at ','یادآوری روشن است: هر روز ساعتِ ') + hour.options[hour.selectedIndex].text + '.'); saidOn = true; return; }
    if (saidOn) { status('reminder-status',''); saidOn = false; }
    if (Notification.permission === 'denied') status('reminder-status',T('Notifications are blocked for this site. Allow them in your device or browser settings.','اعلان برای این سایت بسته است. در تنظیماتِ دستگاه یا مرورگر به آن اجازه بدهید.'),true);
  }
  async function enableReminders() {
    if (!canPush()) throw noPush();
    if (!account()) throw new Error(T('Sign in with a passkey first.','ابتدا با کلیدِ عبور وارد شوید.'));
    // Permission request is the first asynchronous operation in the button handler.
    var permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error(T('Notifications were not allowed. You can change this in device settings.','اجازهٔ اعلان داده نشد. می‌توانید از تنظیماتِ دستگاه تغییرش دهید.'));
    var config = await api('/config'), here = await push();
    var binary = atob(config.vapidPublicKey.replace(/-/g,'+').replace(/_/g,'/'));
    var key = Uint8Array.from(binary,function (c) { return c.charCodeAt(0); });
    var sub = here.sub || await here.manager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    await api('/push',{subscription:sub.toJSON(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',hour:+document.getElementById('reminder-hour').value,lang:FA?'fa':'en'});
    write('epis-reminder-hour',document.getElementById('reminder-hour').value);
    await paintReminders(); badge();
  }
  async function disableReminders() {
    if (!canPush()) return;
    var sub = (await push()).sub;
    if (sub) { await api('/push',{endpoint:sub.endpoint},'DELETE'); await sub.unsubscribe(); }
    if (navigator.clearAppBadge) await navigator.clearAppBadge().catch(function () {});
    await paintReminders(); status('reminder-status',T('Reminders are off on this device.','یادآوری روی این دستگاه خاموش شد.'));
  }
  async function offline() {
    var reg = await registration(), btn = document.getElementById('app-offline'), progress = document.getElementById('offline-progress');
    btn.disabled=true; progress.hidden=false;
    var channel = new MessageChannel();
    return new Promise(function (resolve,reject) {
    var deadline;
    function resetDeadline() { clearTimeout(deadline); deadline=setTimeout(function () { channel.port1.close(); reject(new Error(T('Saving was interrupted. Reopen the app online and retry.','ذخیره متوقف شد؛ برنامه را با اینترنت دوباره باز و امتحان کنید.'))); },90000); }
    resetDeadline();
    status('offline-status',T('Saving… Keep this app open.','در حال ذخیره… برنامه را باز نگه دارید.'));
    channel.port1.onmessage=function (event) {
      var d=event.data; resetDeadline();
      if (d.of) { progress.max=d.of; progress.value=d.n; status('offline-status',T('Saved ','ذخیره شد: ')+d.n+' / '+d.of); }
      if (d.done || d.error) {
        btn.disabled=false; channel.port1.close(); clearTimeout(deadline);
        status('offline-status',d.error ? T('Not everything was saved. Retry when connected.','همه‌چیز ذخیره نشد. پس از اتصال دوباره امتحان کنید.') : T('Saved for offline reading on this device.','برای خواندنِ بی‌اینترنت روی این دستگاه ذخیره شد.'),!!d.error); resolve();
      }
    };
    reg.active.postMessage({type:'save-offline'},[channel.port2]);
    });
  }
  var installPrompt;
  window.addEventListener('beforeinstallprompt',function (event) {
    event.preventDefault(); installPrompt=event;
    var btn=document.getElementById('app-install'); if (btn) btn.hidden=false;
  });
  window.addEventListener('appinstalled',function () { status('install-status',T('Epis is installed.','Epis نصب شد.')); });
  if (host || authHost) {
    if (installed()) status('install-status',T('You are using the installed app.','نسخهٔ نصب‌شده را به کار می‌برید.'));
    var hour = document.getElementById('reminder-hour');
    if (hour) hour.value=value('epis-reminder-hour') || '18';
    paintAccount();
    function action(id,work,output,eventType) {
      var control = document.getElementById(id);
      if (!control) return;
      control.addEventListener(eventType || 'click',async function (event) {
        if (control.type === 'submit') event.preventDefault();
        var btn=this; btn.disabled=true;
        try { await work(); }
        catch (e) { status(output,plain(e),true); }
        finally { btn.disabled=false; }
      });
    }
    action('app-install',async function () { if (installPrompt) { await installPrompt.prompt(); installPrompt=null; } },'install-status');
    action('app-offline',offline,'offline-status');
    action('app-persist',async function () {
      var kept=navigator.storage && navigator.storage.persist && await navigator.storage.persist();
      status('offline-status',kept ? T('The browser granted persistent storage.','مرورگر نگهداریِ پایدارِ حافظه را پذیرفت.') : T('The browser manages storage automatically. Keep an exported backup of important notes.','مرورگر خودش حافظه را مدیریت می‌کند. از یادداشت‌های مهم نسخهٔ پشتیبانِ جداگانه نگه دارید.'));
    },'offline-status');
    action('passkey-create',function () { return signIn(true); },'passkey-status');
    action('passkey-login',function () { return signIn(false); },'passkey-status');
    action('passkey-sync',sync,'passkey-status');
    action('passkey-logout',async function () {
      var remote=true;
      try { await disableReminders(); await api('/logout',{}); } catch (_) { remote=false; }
      write(stateKey,null); paintAccount();
      status('passkey-status',remote ? T('Signed out. Local study data remains on this device.','خارج شدید. داده‌های محلیِ مطالعه روی این دستگاه می‌مانند.') : T('Signed out on this device. The service was unreachable; remote session expiry and reminders may continue.','روی این دستگاه خارج شدید. سرویس در دسترس نبود؛ نشستِ سرور تا زمانِ انقضا و یادآوری‌ها ممکن است ادامه داشته باشند.'),!remote);
    },'passkey-status');
    action('passkey-delete',async function () {
      if (!confirm(T('Delete this passkey account and all its synced study data from the server? Device-local data and your saved passkey are not deleted.','این حساب و همهٔ داده‌های همگام‌شدهٔ آن از سرور حذف شوند؟ داده‌های محلی و کلیدِ عبورِ ذخیره‌شده روی دستگاه حذف نمی‌شوند.'))) return;
      await api('/me',{confirm:'delete'},'DELETE'); write(stateKey,null); paintAccount();
      status('passkey-status',T('Server account deleted. Remove its passkey from your password manager if no longer needed.','حساب از سرور حذف شد. اگر دیگر لازم نیست، کلیدِ عبورِ آن را از مدیرِ رمزهای خود پاک کنید.'));
    },'passkey-status');
    action('reminder-on',enableReminders,'reminder-status');
    action('reminder-hour',async function () {
      if (!remindersOn) return;
      try { await enableReminders(); }
      catch (e) { document.getElementById('reminder-hour').value=value('epis-reminder-hour') || '18'; throw e; }
    },'reminder-status','change');
    action('reminder-off',disableReminders,'reminder-status');
    action('reminder-test',async function () {
      var sub=(await push()).sub;
      if (!sub) throw new Error(T('Enable reminders first.','ابتدا یادآوری را فعال کنید.'));
      await api('/push/test',{endpoint:sub.endpoint});
      status('reminder-status',T('Test sent. Check your notifications.','اعلانِ آزمایشی فرستاده شد؛ اعلان‌های دستگاه را بررسی کنید.'));
    },'reminder-status');
    action('backup-restore',async function () {
      if (!confirm(T('Restore the saved device backup? Matching notes and progress will be merged with your current data.','پشتیبانِ دستگاه بازیابی شود؟ یادداشت‌ها و پیشرفت با داده‌های کنونی ادغام می‌شوند.'))) return;
      var saved=await db.all('backups'), data={}; saved.forEach(function (r) { data[r.key]=r.value; });
      if (!saved.length) throw new Error(T('No device backup has been saved yet.','هنوز پشتیبانی روی دستگاه ذخیره نشده است.'));
      var parse=function (k,fallback) { try { return JSON.parse(data[k] || 'null') || fallback; } catch (_) { return fallback; } };
      applyState({v:1,notes:parse('epis-notes',{}),progress:parse('epis-progress',{}),review:parse('epis-review',{}),prefs:{ts:+(data['epis-prefs-ts'] || 0),reader:parse('epis-reader',{}),theme:data['epistemology-theme'],shade:data['epis-shade']}});
      status('backup-status',T('Device backup restored.','پشتیبانِ دستگاه بازیابی شد.')); changed();
    },'backup-status');
    if (host) deviceNotebook(action);
    var form = document.getElementById('passkey-form');
    if (form) form.addEventListener('submit',function (event) { event.preventDefault(); document.getElementById('passkey-create').click(); });
  }
  document.addEventListener('epis:account',paintAccount);
  function deviceNotebook(action) {
    var photo=null,audio=null,position=null,recorder=null,stream=null,recordTimer,urls=[];
    var text=document.getElementById('device-text'),photoInput=document.getElementById('device-photo'),recordButton=document.getElementById('device-record');
    function stop() { clearTimeout(recordTimer); if (recorder && recorder.state==='recording') recorder.stop(); if (stream) stream.getTracks().forEach(function (track) { track.stop(); }); }
    window.addEventListener('pagehide',stop);
    photoInput.addEventListener('change',function () {
      var file=photoInput.files[0];
      if (file && (file.size>10*1024*1024 || !file.type.startsWith('image/') || file.type==='image/svg+xml')) {
        photoInput.value=''; photo=null; status('device-status',T('Choose a photo smaller than 10 MB.','عکسی کوچک‌تر از ۱۰ مگابایت انتخاب کنید.'),true); return;
      }
      photo=file || null; status('device-status',photo ? T('Photo attached. Save the note to keep it.','عکس افزوده شد؛ برای نگه‌داشتن، یادداشت را ذخیره کنید.'):'');
    });
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      recordButton.disabled=true; recordButton.title=T('Voice recording is unavailable in this browser.','ضبطِ صدا در این مرورگر در دسترس نیست.');
    } else recordButton.addEventListener('click',async function () {
      if (recorder && recorder.state==='recording') { stop(); return; }
      recordButton.disabled=true;
      try {
        stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        var mime=['audio/mp4','audio/webm'].find(function (type) { return MediaRecorder.isTypeSupported(type); });
        recorder=new MediaRecorder(stream,mime ? {mimeType:mime}:undefined); var chunks=[];
        recorder.ondataavailable=function (event) { if (event.data.size) chunks.push(event.data); };
        recorder.onstop=function () {
          stream.getTracks().forEach(function (track) { track.stop(); }); clearTimeout(recordTimer);
          audio=new Blob(chunks,{type:recorder.mimeType}); recordButton.textContent=T('Record again','ضبطِ دوباره');
          status('device-status',T('Recording attached. Save the note to keep it.','صدا افزوده شد؛ برای نگه‌داشتن، یادداشت را ذخیره کنید.'));
        };
        recorder.onerror=function () { stop(); status('device-status',T('Recording failed. Try again.','ضبط انجام نشد؛ دوباره امتحان کنید.'),true); };
        recorder.start(); recordButton.textContent=T('Stop recording','پایانِ ضبط');
        status('device-status',T('Recording… up to 60 seconds.','در حال ضبط… حداکثر ۶۰ ثانیه.')); recordTimer=setTimeout(stop,60000);
      } catch (_) { stop(); status('device-status',T('Microphone was not available or permission was declined.','میکروفن در دسترس نبود یا اجازه داده نشد.'),true); }
      finally { recordButton.disabled=false; }
    });
    action('device-location',function () {
      return new Promise(function (resolve,reject) {
        if (!navigator.geolocation) return reject(new Error(T('Location is unavailable in this browser.','موقعیت در این مرورگر در دسترس نیست.')));
        navigator.geolocation.getCurrentPosition(function (p) {
          position={latitude:+p.coords.latitude.toFixed(3),longitude:+p.coords.longitude.toFixed(3),accuracy:p.coords.accuracy};
          status('device-status',T('Approximate location attached. It stays on this device.','موقعیتِ تقریبی افزوده شد؛ روی همین دستگاه می‌ماند.')); resolve();
        },function () { reject(new Error(T('Location was unavailable or not allowed.','موقعیت در دسترس نبود یا اجازه داده نشد.'))); },{timeout:10000,maximumAge:60000,enableHighAccuracy:false});
      });
    },'device-status');
    action('device-save',async function () {
      if (recorder && recorder.state==='recording') throw new Error(T('Stop recording before saving.','پیش از ذخیره ضبط را پایان دهید.'));
      if (!text.value.trim() && !photo && !audio && !position) throw new Error(T('Add text, a photo, a recording or a location first.','ابتدا متن، عکس، صدا یا موقعیت اضافه کنید.'));
      if (audio && audio.size>20*1024*1024) throw new Error(T('The recording is too large. Please record a shorter note.','ضبط بزرگ است؛ یادداشتِ کوتاه‌تری ضبط کنید.'));
      await db.put('notes',{id:crypto.randomUUID(),created:Date.now(),text:text.value.trim(),photo:photo,audio:audio,location:position});
      text.value=''; photoInput.value=''; photo=null; audio=null; position=null;
      recordButton.textContent=T('Record voice note','ضبطِ یادداشتِ صوتی');
      status('device-status',T('Saved on this device.','روی همین دستگاه ذخیره شد.')); await render();
    },'device-status');
    async function render() {
      urls.forEach(function (url) { URL.revokeObjectURL(url); }); urls=[];
      var list=document.getElementById('device-notes'); list.replaceChildren();
      var notes=await db.all('notes'); notes.sort(function (a,b) { return b.created-a.created; });
      notes.forEach(function (note) {
        var li=document.createElement('li'); li.className='device-note';
        var time=document.createElement('time'); time.dateTime=new Date(note.created).toISOString(); time.textContent=new Date(note.created).toLocaleString(FA?'fa':'en'); li.append(time);
        var p=document.createElement('p'); p.textContent=note.text; li.append(p);
        if (note.photo) { var img=document.createElement('img'); img.alt=T('Photo attached to your note','عکسِ افزوده به یادداشتِ شما'); img.src=URL.createObjectURL(note.photo); urls.push(img.src); li.append(img); }
        if (note.audio) { var player=document.createElement('audio'); player.controls=true; player.src=URL.createObjectURL(note.audio); urls.push(player.src); li.append(player); }
        if (note.location) { var place=document.createElement('p'); place.dir='ltr'; place.textContent=note.location.latitude+', '+note.location.longitude; li.append(place); }
        var remove=document.createElement('button'); remove.type='button'; remove.textContent=T('Delete device note','حذفِ یادداشتِ دستگاه');
        remove.addEventListener('click',async function () {
          if (!confirm(T('Delete this device note and its attachments?','این یادداشت و پیوست‌هایش از دستگاه حذف شوند؟'))) return;
          try { await db.remove('notes',note.id); await render(); } catch (_) { status('device-status',T('Could not delete this note.','حذفِ این یادداشت انجام نشد.'),true); }
        }); li.append(remove); list.append(li);
      });
    }
    render().catch(function () { status('device-status',T('The local database is unavailable. Check browser storage settings.','پایگاهِ دادهٔ محلی در دسترس نیست؛ تنظیماتِ حافظهٔ مرورگر را بررسی کنید.'),true); });
  }
  // Swipe only in the installed chapter reader. Leave edge, selection, form, diagram and menu gestures alone.
  var start;
  document.addEventListener('touchstart',function (event) {
    start=null;
    if (!installed() || event.touches.length!==1 || !document.querySelector('article[data-slug]') || document.querySelector('#rpanel:not([hidden]),#umenu:not([hidden]),#mnav:not([hidden]),.chsw-pick[open],[role=dialog]:not([hidden])')) return;
    var touch=event.touches[0],target=event.target;
    if (touch.clientX<40 || touch.clientX>innerWidth-40 || target.closest('a,button,input,textarea,select,audio,video,figure,table,details,[role=dialog],#rpanel,#umenu') || String(getSelection())) return;
    start={x:touch.clientX,y:touch.clientY,time:Date.now()};
  },{passive:true});
  document.addEventListener('touchcancel',function () { start=null; },{passive:true});
  document.addEventListener('touchend',function (event) {
    if (!start || event.changedTouches.length!==1) return;
    var touch=event.changedTouches[0],dx=touch.clientX-start.x,dy=touch.clientY-start.y,elapsed=Date.now()-start.time; start=null;
    if (Math.abs(dx)<100 || Math.abs(dx)<Math.abs(dy)*2 || elapsed>650 || String(getSelection())) return;
    var next=FA ? dx>0 : dx<0,link=document.querySelector('.chsw-steps a[rel="'+(next?'next':'prev')+'"]');
    if (link) { document.documentElement.dataset.pwaLeaving=''; location.href=link.href; }
  },{passive:true});
  backup(); badge(); if (account()) sync();
})();
