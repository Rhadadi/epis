/* Shared by the study service and browser. The build copies this file to assets/pwa-core.js. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.EpisPWACore = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function object(value) { return value && typeof value === "object" && !Array.isArray(value); }
  function safeKey(k) { return !["__proto__", "constructor", "prototype"].includes(k); }
  function mergeMap(a, b, field, progress) {
    var out = Object.create(null);
    [a, b].forEach(function (map) {
      if (!object(map)) return;
      Object.keys(map).filter(safeKey).forEach(function (key) {
        var value = map[key];
        if (!object(value)) return;
        var prev = out[key];
        var next = !prev || Number(value[field] || 0) > Number(prev[field] || 0) ? value : prev;
        out[key] = progress ? Object.assign({}, next, {p: Math.max(Number(prev && prev.p || 0), Number(value.p || 0))}) : next;
      });
    });
    return out;
  }
  function newer(a, b, field) {
    a = object(a) ? a : {}; b = object(b) ? b : {};
    return Number(b[field] || 0) > Number(a[field] || 0) ? b : a;
  }
  function merge(a, b) {
    a = object(a) ? a : {}; b = object(b) ? b : {};
    var notes = mergeMap(a.notes && a.notes.items, b.notes && b.notes.items, "updated");
    return {
      v: 1,
      notes: {v: 1, items: notes},
      progress: mergeMap(a.progress, b.progress, "t", true),
      review: mergeMap(a.review, b.review, "last"),
      prefs: newer(a.prefs, b.prefs, "ts")
    };
  }
  function dueCount(review, now) {
    now = now === undefined ? Date.now() : now;
    return Object.values(object(review) ? review : {}).filter(function (card) {
      return object(card) && Number.isFinite(card.due) && card.due <= now;
    }).length;
  }
  function pushHost(endpoint) {
    try {
      var u = new URL(endpoint);
      var h = u.hostname;
      return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443") &&
        (h === "fcm.googleapis.com" || h.endsWith(".push.apple.com") || h === "web.push.apple.com" ||
         h === "updates.push.services.mozilla.com" || h.endsWith(".notify.windows.com"));
    } catch (_) { return false; }
  }
  return {merge: merge, dueCount: dueCount, pushHost: pushHost};
});
