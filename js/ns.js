/* KAKU ALL 移行検証版：保存場所を KAKU Gen（kaku_generation）と分ける（2026-12-10）
 *
 * 同じドメイン（katsu1007.github.io など）では、URL のパスが違っても IndexedDB・localStorage・キャッシュは分かれない。
 * そこで、この版の保存の名前を全部ここで決める。
 *   ・IndexedDB：store.js が KAKU_NS.db を使う
 *   ・キャッシュ：sw.js は名前を直に書いている（Service Worker からはこのファイルを読まない）。変える時は両方
 *   ・localStorage：このファイルが、画面（window）の localStorage を「名前の前に KAKU_NS.ls を付ける入れ物」に差し替える。
 *     前のKAKU（old/index.html、裏の iframe）と、その中の計算エンジン（srcdoc の枠）にも同じ物を入れる。
 *     読み取り・見積の中身は1行も変えずに、localStorage の名前だけが分かれる。
 *     getItem・setItem・removeItem・clear・key・length だけを用意する（KAKU の中で使っているのはこれだけ。2026-12-10 に確かめた）
 * このファイルは普通の script（module ではない）。どの画面でも、ほかの script より先に読むこと。 */
(function (w) {
  var NS = { id: 'allmig', name: 'KAKU 試し版', db: 'kaku_allmig', cache: 'kaku-allmig-', ls: 'kakuallmig:', bc: 'kaku-allmig' };
  w.KAKU_NS = NS;
  function wrap(real) {
    var P = NS.ls;
    function keys() { var o = []; for (var i = 0; i < real.length; i++) { var k = real.key(i); if (k != null && k.indexOf(P) === 0) o.push(k.slice(P.length)); } return o; }
    return {
      getItem: function (k) { return real.getItem(P + k); },
      setItem: function (k, v) { real.setItem(P + k, String(v)); },
      removeItem: function (k) { real.removeItem(P + k); },
      clear: function () { keys().forEach(function (k) { real.removeItem(P + k); }); },
      key: function (i) { var a = keys(); return i >= 0 && i < a.length ? a[i] : null; },
      get length() { return keys().length; },
      __kakuNS: P
    };
  }
  function install(win) {
    try {
      var real = win.localStorage;
      if (!real || real.__kakuNS) return;
      var s = wrap(real);
      Object.defineProperty(win, 'localStorage', { configurable: true, enumerable: true, get: function () { return s; } });
    } catch (e) { /* localStorage が使えない端末：差し替えずに続ける（保存しないだけ） */ }
  }
  install(w);
  w.__kakuNSInstall = install;
  /* srcdoc で作る枠（前のKAKUの計算エンジン・印刷の下見）にも、最初に同じ差し替えを入れる */
  try {
    var F = w.HTMLIFrameElement && w.HTMLIFrameElement.prototype, d = F && Object.getOwnPropertyDescriptor(F, 'srcdoc');
    if (d && d.set && !F.__kakuNS) {
      Object.defineProperty(F, 'srcdoc', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) {
        var tag = '<script>try{parent.__kakuNSInstall&&parent.__kakuNSInstall(window)}catch(e){}<\/script>', s = String(v == null ? '' : v);
        if (s) { var m = /<head[^>]*>/i.exec(s); s = m ? s.slice(0, m.index + m[0].length) + tag + s.slice(m.index + m[0].length) : tag + s; }
        d.set.call(this, s);
      } });
      F.__kakuNS = true;
    }
  } catch (e) { /* 枠に入れられなくても続ける */ }
})(window);
