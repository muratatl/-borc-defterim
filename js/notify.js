/*
 * Borç Defterim – bildirim servisi arayüzü (adapter).
 * Her adapter dört işlev sunar: schedule(list), cancelAll(), getPermission(), requestPermission().
 * Web/PWA adapter'ı yerel bildirim planlayamaz: her işlem "desteklenmiyor" döner.
 * Mobil uygulama (Capacitor) kendi adapter'ını window.BDNotifyAdapter olarak verir; testler sahte adapter kullanır.
 * Bildirim içeriği ağa, konsola veya depolamaya yazılmaz.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BDNotify = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const UNSUPPORTED = 'unsupported';
  const UNSUPPORTED_MESSAGE = 'Bildirimler yalnızca mobil uygulamada. Şimdilik takvime ekleyebilirsin.';
  const METHODS = ['schedule', 'cancelAll', 'getPermission', 'requestPermission'];

  function createWebAdapter() {
    const no = async () => ({ ok: false, reason: UNSUPPORTED });
    return { supported: false, schedule: no, cancelAll: no, getPermission: async () => UNSUPPORTED, requestPermission: async () => UNSUPPORTED };
  }
  const isAdapter = a => !!a && typeof a === 'object' && METHODS.every(k => typeof a[k] === 'function');
  // Dışarıdan verilen geçerli adapter yoksa web adapter'ı.
  function pick(root) { const a = root && root.BDNotifyAdapter; return isAdapter(a) ? a : createWebAdapter(); }
  // Yeniden planlama: önce hepsini iptal et, sonra listeyi kur. Aynı liste her seferinde aynı sonucu verir.
  async function resync(adapter, list) {
    await adapter.cancelAll();
    return adapter.schedule(Array.isArray(list) ? list : []);
  }
  return { UNSUPPORTED, UNSUPPORTED_MESSAGE, createWebAdapter, isAdapter, pick, resync };
});
