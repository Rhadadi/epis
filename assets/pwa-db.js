/* Device-only photos, audio notes and study backups. No credentials are stored here. */
(function () {
  'use strict';
  var pending;
  function open() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('Local database unavailable.'));
    if (!pending) pending = new Promise(function (resolve, reject) {
      var req = indexedDB.open('epis-device', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        db.createObjectStore('notes', {keyPath:'id'});
        db.createObjectStore('backups', {keyPath:'key'});
      };
      req.onsuccess = function () { req.result.onversionchange = function () { req.result.close(); pending = null; }; resolve(req.result); };
      req.onerror = function () { pending = null; reject(req.error); };
      req.onblocked = function () { pending = null; reject(new Error('Close other Epis tabs and try again.')); };
    });
    return pending;
  }
  async function run(store, action, value, mode) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, mode || 'readonly');
      var request = tx.objectStore(store)[action](value);
      tx.oncomplete = function () { resolve(request.result); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('Storage request cancelled.')); };
    });
  }
  window.EpisDB = {
    all: function (store) { return run(store,'getAll'); },
    get: function (store,key) { return run(store,'get',key); },
    put: function (store,value) { return run(store,'put',value,'readwrite'); },
    remove: function (store,key) { return run(store,'delete',key,'readwrite'); }
  };
})();
