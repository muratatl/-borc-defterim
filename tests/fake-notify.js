// Testler için sahte bildirim adapter'ı (Tur 6 #3). Gerçek bildirim göndermez; çağrıları sırayla kaydeder.
// Tarayıcıda (Playwright addInitScript) window.BDNotifyAdapter olarak kurulur; seçenekler window.__FAKE_NOTIFY_OPTS'tan okunur.
// Node'da require ile createFakeNotifyAdapter verilir.
(function (root) {
  function createFakeNotifyAdapter(opts) {
    opts = opts || {};
    const log = [];
    let permission = opts.permission || 'prompt', scheduled = [];
    return {
      supported: true,
      log,
      get scheduled() { return scheduled.slice(); },
      async getPermission() { log.push('getPermission'); return permission; },
      async requestPermission() { log.push('requestPermission'); permission = opts.grant === false ? 'denied' : 'granted'; return permission; },
      async schedule(list) { log.push('schedule:' + list.length); scheduled = scheduled.concat(list.map(x => ({ ...x }))); return { ok: true, count: list.length }; },
      async cancelAll() { log.push('cancelAll'); scheduled = []; return { ok: true }; }
    };
  }
  if (typeof module === 'object' && module.exports) module.exports = { createFakeNotifyAdapter };
  else root.BDNotifyAdapter = createFakeNotifyAdapter(root.__FAKE_NOTIFY_OPTS);
})(this);
